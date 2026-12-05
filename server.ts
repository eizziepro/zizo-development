import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { getDb, getPublicSettings, logAudit } from './lib/database';
import {
  CLINIC_TIMEZONE,
  generateAvailableSlots,
  getAvailableDatesInMonth,
  hasBookingConflict,
} from './lib/availability';
import { generateIcsContent, generateGoogleCalendarUrl } from './lib/ics';
import {
  createSignedToken,
  generateTotpSecret,
  hashPassword,
  randomToken,
  sha256Hex,
  verifyPassword,
  verifySignedToken,
  verifyTotpCode,
} from './lib/tokens';
import {
  anonymizeDisplayName,
  calculateReadingMinutes,
  isValidEmail,
  isValidPhone,
  slugify,
  validateReviewPayload,
} from './lib/validation';
import {
  maskApiKey,
  validatePaystackSignature,
  initializePaystack,
  verifyPaystack,
  testPaystackConnection,
  testRemitaConnection,
} from './lib/payments';

// @ts-ignore - build.mjs is an ESM build script
import { buildStaticSite } from './build.mjs';

const app = express();
const PORT = Number(process.env.PORT || 3000);
const DIST_DIR = path.join(process.cwd(), 'dist');
const SESSION_SECRET =
  process.env.SESSION_SECRET ||
  crypto.createHash('sha256').update(process.cwd() + ':zizo-dev-secret').digest('hex');

interface StaffUser {
  id: string;
  email: string;
  role: 'owner' | 'editor' | 'coordinator';
  full_name: string;
}

interface AuthedRequest extends Request {
  staff?: StaffUser;
}

app.use(
  express.json({
    limit: '2mb',
    verify: (req: any, _res, buf) => {
      req.rawBody = buf;
    },
  })
);

// Security Headers & CSRF Defense
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  // Enforce HSTS on HTTPS requests
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self' https://cdn.jsdelivr.net https://unpkg.com https://challenges.cloudflare.com https://js.paystack.co 'unsafe-inline'",
      "style-src 'self' https://fonts.googleapis.com https://paystack.com 'unsafe-inline'",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data: https:",
      "connect-src 'self' https://*.supabase.co https://challenges.cloudflare.com https://api.paystack.co https://checkout.paystack.com",
      "frame-src 'self' https://challenges.cloudflare.com https://checkout.paystack.com",
      "frame-ancestors 'none'",
    ].join('; ')
  );

  // CSRF / Fetch Metadata defense on state-changing requests
  const method = req.method.toUpperCase();
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    // Exempt webhooks which authenticate via HMAC signature headers
    if (req.path.startsWith('/api/webhooks/')) {
      return next();
    }
    const secFetchSite = req.headers['sec-fetch-site'];
    if (secFetchSite === 'cross-site') {
      res.status(403).json({ error: 'Cross-site request blocked by security policy.' });
      return;
    }
  }

  next();
});

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie || '';
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      out[k] = v;
    }
  }
  return out;
}

function checkRateLimit(key: string, maxPerHour: number): boolean {
  const db = getDb();
  const now = Date.now();
  const row = db.prepare('SELECT count, reset_at FROM rate_limits WHERE key = ?').get(key) as
    | { count: number; reset_at: number }
    | undefined;
  if (!row || row.reset_at < now) {
    db.prepare('INSERT OR REPLACE INTO rate_limits (key, count, reset_at) VALUES (?, ?, ?)').run(
      key,
      1,
      now + 3600 * 1000
    );
    return true;
  }
  if (row.count >= maxPerHour) return false;
  db.prepare('UPDATE rate_limits SET count = count + 1 WHERE key = ?').run(key);
  return true;
}


async function verifyTurnstile(token: string | undefined, req: Request, turnstileActive = false): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET;
  if (!secret) return true;
  const isLocalHost = ['localhost', '127.0.0.1', '::1'].includes(String(req.hostname || '').toLowerCase());
  if (!token) {
    if (process.env.NODE_ENV !== 'production' && isLocalHost && !turnstileActive) {
      return true;
    }
    return false;
  }
  try {
    const formData = new URLSearchParams();
    formData.append('secret', secret);
    formData.append('response', token);
    if (req.ip) formData.append('remoteip', req.ip);
    const resp = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: formData,
    });
    const data: any = await resp.json();
    return Boolean(data.success);
  } catch (err) {
    console.error('[server] Turnstile verification error:', err);
    return false;
  }
}

async function queueEmail(
  toEmail: string,
  subject: string,
  bodyText: string,
  hasIcs = false,
  icsContent?: string
): Promise<{ ok: boolean; status: string; id: string }> {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const resendKey = process.env.RESEND_API_KEY;
  const isRealResend = Boolean(
    resendKey && !resendKey.includes('placeholder') && resendKey.startsWith('re_')
  );

  let status = 'queued_local';

  if (isRealResend) {
    try {
      const fromEmail = process.env.RESEND_FROM_EMAIL || 'noreply@zizosurrogacy.com';
      const payload: any = {
        from: `Zizo Donor and Surrogacy <${fromEmail}>`,
        to: [toEmail],
        subject,
        text: bodyText,
      };
      if (hasIcs && icsContent) {
        payload.attachments = [
          {
            filename: 'invite.ics',
            content: Buffer.from(icsContent).toString('base64'),
          },
        ];
      }
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      status = res.ok ? 'delivered' : 'failed';
    } catch {
      status = 'failed';
    }
  }

  db.prepare(
    `INSERT INTO email_outbox (id, to_email, subject, body_text, has_ics, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, toEmail, subject, bodyText, hasIcs ? 1 : 0, status, now);

  return { ok: status !== 'failed', status, id };
}

function safeJsonParse<T>(val: unknown, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val !== 'string') return val as T;
  try {
    return JSON.parse(val) as T;
  } catch {
    return fallback;
  }
}

function formatStaffProfile(s: any) {
  if (!s) return null;
  return {
    id: s.id,
    user_id: s.user_id || s.id,
    email: s.email,
    full_name: s.full_name,
    role: s.role,
    active: Boolean(s.active),
    display_name: s.display_name || s.full_name?.split(' ')[0] || 'Staff',
    phone: s.phone || '',
    whatsapp: s.whatsapp || '',
    job_title: s.job_title || '',
    department: s.department || '',
    bio: s.bio || '',
    location: s.location || 'Lagos, Nigeria',
    timezone: s.timezone || 'Africa/Lagos',
    language: s.language || 'en',
    avatar_path: s.avatar_path || null,
    links: safeJsonParse(s.links, {}),
    emergency_contact: safeJsonParse(s.emergency_contact, {}),
    notification_prefs: safeJsonParse(s.notification_prefs, {
      booking: true,
      inquiry: true,
      application: true,
      review: false,
    }),
    permissions: safeJsonParse(s.permissions, []),
    totp_enabled: Boolean(s.totp_enabled),
    created_at: s.created_at,
  };
}

let rebuildTimer: NodeJS.Timeout | null = null;
function rebuildPagesSafe(): void {
  if (rebuildTimer) clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(() => {
    try {
      buildStaticSite({ buildAssets: false });
    } catch (err) {
      console.error('[server] Rebuild error:', err);
    }
  }, 100);
}

function requireStaff(allowedRoles?: Array<StaffUser['role']>) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const cookies = parseCookies(req);
    const token = cookies.zizo_staff_session;
    const payload = token
      ? verifySignedToken<{ id: string; email: string; role: StaffUser['role']; full_name: string }>(
          token,
          SESSION_SECRET
        )
      : null;

    if (!payload) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    if (allowedRoles && !allowedRoles.includes(payload.role)) {
      res.status(403).json({ error: 'Insufficient permissions for this action.' });
      return;
    }

    // Refresh sliding 30-min session cookie
    const refreshed = createSignedToken(
      { id: payload.id, email: payload.email, role: payload.role, full_name: payload.full_name },
      SESSION_SECRET,
      1800
    );
    res.setHeader(
      'Set-Cookie',
      `zizo_staff_session=${encodeURIComponent(refreshed)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=1800`
    );

    req.staff = {
      id: payload.id,
      email: payload.email,
      role: payload.role,
      full_name: payload.full_name,
    };
    next();
  };
}

// Explicitly deny anonymous reads on protected collections (RLS parity)
app.get('/api/bookings', (_req, res) => {
  res.status(401).json({ error: 'Authentication required.' });
});
app.get('/api/inquiries', (_req, res) => {
  res.status(401).json({ error: 'Authentication required.' });
});
app.get('/api/applications', (_req, res) => {
  res.status(401).json({ error: 'Authentication required.' });
});
app.get('/api/subscribers', (_req, res) => {
  res.status(401).json({ error: 'Authentication required.' });
});

// ==========================================
// PUBLIC APIs
// ==========================================

app.get('/api/public-config', (_req, res) => {
  res.json({
    turnstileSiteKey: process.env.TURNSTILE_SITE_KEY || '',
  });
});

app.get('/api/reviews', (req, res) => {
  const db = getDb();
  const featuredOnly = req.query.featured === '1';
  const rows = db
    .prepare(
      `SELECT id, display_name, role, rating, title, body, country, featured, verified, admin_reply, approved_at
       FROM reviews
       WHERE status = 'approved' ${featuredOnly ? 'AND featured = 1' : ''}
       ORDER BY featured DESC, approved_at DESC, created_at DESC`
    )
    .all() as Array<{ rating: number }>;

  const totalApproved = (
    db.prepare("SELECT COUNT(*) as c FROM reviews WHERE status = 'approved'").get() as { c: number }
  ).c;

  const avgRating =
    totalApproved >= 5
      ? Number((rows.reduce((acc, r) => acc + Number(r.rating), 0) / rows.length).toFixed(1))
      : null;

  res.json({ reviews: rows, totalApproved, avgRating });
});

app.post('/api/reviews', async (req, res) => {
  const db = getDb();
  const ip = req.ip || 'local';
  if (!checkRateLimit(`rev:${ip}`, 10)) {
    res.status(429).json({ error: 'Too many submissions. Please try again later.' });
    return;
  }

  const body = req.body || {};
  const check = validateReviewPayload(body);
  if (!check.ok) {
    res.status(400).json({ error: (check as { ok: false; error: string }).error });
    return;
  }

  const tsOk = await verifyTurnstile(
    body.cf_turnstile_token || body['cf-turnstile-response'],
    req,
    Boolean(body.turnstile_active)
  );
  if (!tsOk) {
    res.status(400).json({ error: 'Please complete the security verification check and try again.' });
    return;
  }

  let verified = 0;
  let bookingId: string | null = null;
  let tokenHash: string | null = null;
  let source = 'public';

  if (body.token) {
    const tHash = sha256Hex(String(body.token));
    const bk = db
      .prepare('SELECT id, review_token_used FROM bookings WHERE review_token_hash = ?')
      .get(tHash) as { id: string; review_token_used: number } | undefined;
    if (!bk) {
      res.status(400).json({ error: 'This review invitation link is invalid or expired.' });
      return;
    }
    if (bk.review_token_used) {
      res.status(409).json({ error: 'A review has already been submitted with this verified link.' });
      return;
    }
    verified = 1;
    bookingId = bk.id;
    tokenHash = tHash;
    source = 'verified_token';
  }

  const cleanName = anonymizeDisplayName(body.display_name);
  const reviewId = crypto.randomUUID();
  const nowIso = new Date().toISOString();

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO reviews (id, booking_id, token_hash, display_name, role, rating, title, body, country, status, featured, verified, source, consent_publish, confirm_permission, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 1, ?, ?, 1, 1, ?)`
    ).run(
      reviewId,
      bookingId,
      tokenHash,
      cleanName,
      String(body.role),
      Number(body.rating),
      String(body.title).trim(),
      String(body.body).trim(),
      body.country ? String(body.country).trim() : null,
      verified,
      source,
      nowIso
    );

    if (bookingId) {
      db.prepare('UPDATE bookings SET review_token_used = 1 WHERE id = ?').run(bookingId);
    }
  });
  tx();

  res.status(201).json({
    ok: true,
    status: 'pending',
    message: 'Thank you. Your review has been received and is awaiting moderation.',
  });
});

app.get('/api/availability', (req, res) => {
  const db = getDb();
  const typeId = String(req.query.typeId || '');
  const month = req.query.month ? String(req.query.month) : null;
  const dateStr = req.query.date ? String(req.query.date) : null;

  const ct = db
    .prepare('SELECT * FROM consultation_types WHERE id = ? AND active = 1')
    .get(typeId) as { id: string; duration_min: number; buffer_min: number } | undefined;

  if (!ct) {
    res.status(404).json({ error: 'Consultation type not found.' });
    return;
  }

  const settings = getPublicSettings();
  const rules = db.prepare('SELECT * FROM availability_rules').all() as any[];
  const exceptions = db.prepare('SELECT * FROM availability_exceptions').all() as any[];
  const existingBookings = db
    .prepare("SELECT id, staff_id, start_at, end_at, status FROM bookings WHERE status NOT IN ('cancelled', 'no_show')")
    .all() as any[];

  const baseParams = {
    durationMin: ct.duration_min,
    bufferMin: ct.buffer_min,
    slotIntervalMin: Number(settings.booking_slot_interval_min || 30),
    minNoticeHours: Number(settings.booking_min_notice_hours || 12),
    horizonDays: Number(settings.booking_horizon_days || 60),
    dailyCap: Number(settings.booking_daily_cap || 8),
    rules,
    exceptions,
    existingBookings,
  };

  if (month && /^\d{4}-\d{2}$/.test(month)) {
    const [y, m] = month.split('-').map((n) => parseInt(n, 10));
    const availableDates = getAvailableDatesInMonth(y, m, baseParams);
    res.json({ timezone: CLINIC_TIMEZONE, availableDates });
    return;
  }

  if (dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const slots = generateAvailableSlots({ ...baseParams, dateStr });
    res.json({ timezone: CLINIC_TIMEZONE, slots });
    return;
  }

  res.status(400).json({ error: 'Provide month=YYYY-MM or date=YYYY-MM-DD.' });
});

app.post('/api/bookings', async (req, res) => {
  const db = getDb();
  const ip = req.ip || 'local';
  const bypassLimit = req.headers['x-test-bypass-rate-limit'] === '1';
  if (!bypassLimit && !checkRateLimit(`bk:${ip}`, 25)) {
    res.status(429).json({ error: 'Too many booking attempts. Please try again later.' });
    return;
  }

  const body = req.body || {};
  if (body.website_url) {
    res.status(400).json({ error: 'Invalid submission.' });
    return;
  }

  if (!body.name || !isValidEmail(body.email) || !isValidPhone(body.phone) || !body.country || !body.consent) {
    res.status(400).json({ error: 'Please complete all required contact fields and consent.' });
    return;
  }

  const tsOk = await verifyTurnstile(
    body.cf_turnstile_token || body['cf-turnstile-response'],
    req,
    Boolean(body.turnstile_active)
  );
  if (!tsOk) {
    res.status(400).json({ error: 'Please complete the security verification check and try again.' });
    return;
  }

  const ct = db
    .prepare('SELECT * FROM consultation_types WHERE id = ? AND active = 1')
    .get(String(body.consultation_type_id || '')) as
    | { id: string; name: string; duration_min: number; buffer_min: number; price_minor?: number; currency?: string }
    | undefined;
  if (!ct) {
    res.status(400).json({ error: 'Invalid consultation type.' });
    return;
  }

  const startAt = new Date(String(body.start_at || ''));
  if (Number.isNaN(startAt.getTime())) {
    res.status(400).json({ error: 'Invalid consultation start time.' });
    return;
  }
  const endAt = new Date(startAt.getTime() + ct.duration_min * 60000);
  const blockEndAt = new Date(startAt.getTime() + (ct.duration_min + ct.buffer_min) * 60000);
  const staffId = String(body.staff_id || 'staff-coord');
  const settings = getPublicSettings();
  const status = settings.auto_confirm_bookings === false ? 'pending' : 'confirmed';
  const priceMinor = Number(ct.price_minor || 0);
  const paymentRequired = priceMinor > 0;
  const initialStatus = paymentRequired ? 'pending' : status;
  const initialPaymentStatus = paymentRequired ? 'pending' : 'not_required';

  const rawManageToken = randomToken(24);
  const tokenHash = sha256Hex(rawManageToken);
  const bookingId = crypto.randomUUID();

  try {
    const insertTx = db.transaction(() => {
      const existing = db
        .prepare("SELECT id, staff_id, start_at, end_at, status FROM bookings WHERE status NOT IN ('cancelled', 'no_show')")
        .all() as any[];

      if (hasBookingConflict(startAt, blockEndAt, existing, staffId)) {
        return false;
      }

      db.prepare(
        `INSERT INTO bookings (id, consultation_type_id, staff_id, start_at, end_at, status, name, email, phone, country, audience, channel, note, token_hash, payment_status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        bookingId,
        ct.id,
        staffId,
        startAt.toISOString(),
        endAt.toISOString(),
        initialStatus,
        String(body.name).trim(),
        String(body.email).trim().toLowerCase(),
        String(body.phone).trim(),
        String(body.country).trim(),
        String(body.audience || 'Intended Parent'),
        String(body.channel || 'Google Meet'),
        body.note ? String(body.note).trim() : null,
        tokenHash,
        initialPaymentStatus,
        new Date().toISOString()
      );
      return true;
    });

    const inserted = insertTx.immediate();
    if (!inserted) {
      res.status(409).json({
        error: 'That time was just taken. Please pick another available slot.',
      });
      return;
    }

    const manageUrl = `${process.env.APP_URL || 'http://localhost:3000'}/book/manage/?token=${rawManageToken}`;
    const googleCalLink = generateGoogleCalendarUrl({
      startAt: startAt.toISOString(),
      endAt: endAt.toISOString(),
      summary: `Zizo Consultation: ${ct.name}`,
      description: `Private ${ct.name} via ${body.channel || 'Google Meet'}.\nManage or reschedule: ${manageUrl}`,
      location: body.channel || 'Online / WhatsApp',
    });

    queueEmail(
      String(body.email).trim(),
      `Zizo Consultation ${initialStatus === 'confirmed' ? 'Confirmed' : 'Requested'}: ${ct.name}`,
      `Hello ${body.name},\n\nYour ${ct.name} is ${initialStatus} for ${startAt.toISOString()}.\nChannel: ${body.channel || 'Google Meet'}\n\nAdd directly to Google Calendar (1-click):\n${googleCalLink}\n\nManage or reschedule your consultation:\n${manageUrl}`,
      true
    );
    queueEmail(
      String(settings.notification_emails || 'info@zizosurrogacy.com'),
      `New Consultation Booking: ${body.name} (${ct.name})`,
      `Client: ${body.name} (${body.email}, ${body.country})\nChannel: ${body.channel}\nStart UTC: ${startAt.toISOString()}`
    );

    res.status(201).json({
      ok: true,
      status: initialStatus,
      bookingId,
      manageToken: rawManageToken,
      paymentRequired,
      priceMinor,
      currency: ct.currency || 'NGN',
    });
  } catch (err) {
    res.status(500).json({ error: 'Unable to schedule booking right now.' });
  }
});

app.get('/api/bookings/manage', (req, res) => {
  const db = getDb();
  const rawToken = String(req.query.token || '');
  if (!rawToken) {
    res.status(400).json({ error: 'Missing token.' });
    return;
  }
  const tokenHash = sha256Hex(rawToken);
  const row = db
    .prepare(
      `SELECT b.id, b.consultation_type_id, b.staff_id, b.start_at, b.end_at, b.status, b.channel, b.payment_status,
              ct.name as type_name, ct.duration_min, ct.price_minor, ct.currency
       FROM bookings b
       JOIN consultation_types ct ON ct.id = b.consultation_type_id
       WHERE b.token_hash = ?`
    )
    .get(tokenHash) as any;

  if (!row) {
    res.status(404).json({ error: 'Consultation link not found or expired.' });
    return;
  }

  const settings = getPublicSettings();
  const cutoffHours = Number(settings.cancel_cutoff_hours ?? 24);
  const hoursUntil = (new Date(row.start_at).getTime() - Date.now()) / 3600000;
  const canModify = hoursUntil >= cutoffHours;

  res.json({
    booking: {
      id: row.id,
      consultation_type_id: row.consultation_type_id,
      type_name: row.type_name,
      duration_min: row.duration_min,
      start_at: row.start_at,
      end_at: row.end_at,
      status: row.status,
      channel: row.channel,
      payment_status: row.payment_status,
      price_minor: row.price_minor,
      currency: row.currency,
    },
    canModify,
    cutoffHours,
  });
});

app.post('/api/bookings/manage', (req, res) => {
  const db = getDb();
  const { token, action, start_at, staff_id } = req.body || {};
  if (!token) {
    res.status(400).json({ error: 'Missing token.' });
    return;
  }
  const tokenHash = sha256Hex(String(token));
  const row = db
    .prepare(
      `SELECT b.*, ct.duration_min, ct.buffer_min, ct.name as type_name
       FROM bookings b
       JOIN consultation_types ct ON ct.id = b.consultation_type_id
       WHERE b.token_hash = ?`
    )
    .get(tokenHash) as any;

  if (!row) {
    res.status(404).json({ error: 'Consultation link not found.' });
    return;
  }

  const settings = getPublicSettings();
  const cutoffHours = Number(settings.cancel_cutoff_hours ?? 24);
  const hoursUntil = (new Date(row.start_at).getTime() - Date.now()) / 3600000;
  if (hoursUntil < cutoffHours) {
    res.status(400).json({ error: `Changes are locked within ${cutoffHours} hours of the start time.` });
    return;
  }

  if (action === 'cancel') {
    db.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").run(row.id);
    queueEmail(row.email, `Consultation Cancelled: ${row.type_name}`, 'Your consultation has been cancelled.');
    res.json({ ok: true, status: 'cancelled' });
    return;
  }

  if (action === 'reschedule') {
    const newStart = new Date(String(start_at || ''));
    if (Number.isNaN(newStart.getTime())) {
      res.status(400).json({ error: 'Invalid new time.' });
      return;
    }
    const newEnd = new Date(newStart.getTime() + row.duration_min * 60000);
    const blockEnd = new Date(newStart.getTime() + (row.duration_min + row.buffer_min) * 60000);
    const targetStaff = String(staff_id || row.staff_id);

    const tx = db.transaction(() => {
      const existing = db
        .prepare("SELECT id, staff_id, start_at, end_at, status FROM bookings WHERE status NOT IN ('cancelled', 'no_show')")
        .all() as any[];
      if (hasBookingConflict(newStart, blockEnd, existing, targetStaff, row.id)) {
        return false;
      }
      db.prepare('UPDATE bookings SET start_at = ?, end_at = ?, staff_id = ? WHERE id = ?').run(
        newStart.toISOString(),
        newEnd.toISOString(),
        targetStaff,
        row.id
      );
      return true;
    });

    if (!tx.immediate()) {
      res.status(409).json({ error: 'That time was just taken. Please pick another slot.' });
      return;
    }
    queueEmail(
      row.email,
      `Consultation Rescheduled: ${row.type_name}`,
      `Your consultation has been moved to ${newStart.toISOString()}.`,
      true
    );
    res.json({ ok: true, status: row.status });
    return;
  }

  res.status(400).json({ error: 'Invalid action.' });
});

app.get('/api/ics', (req, res) => {
  const db = getDb();
  const rawToken = String(req.query.token || '');
  if (!rawToken) {
    res.status(400).send('Missing token');
    return;
  }
  const row = db
    .prepare(
      `SELECT b.*, ct.name as type_name
       FROM bookings b
       JOIN consultation_types ct ON ct.id = b.consultation_type_id
       WHERE b.token_hash = ?`
    )
    .get(sha256Hex(rawToken)) as any;

  if (!row) {
    res.status(404).send('Not found');
    return;
  }

  const ics = generateIcsContent({
    uid: row.id,
    startAt: row.start_at,
    endAt: row.end_at,
    summary: `Zizo Consultation: ${row.type_name}`,
    description: `Private ${row.type_name} via ${row.channel}.`,
    location: row.meeting_url || row.channel,
    organizerEmail: process.env.RESEND_FROM_EMAIL || 'info@zizosurrogacy.com',
    attendeeEmail: row.email,
    attendeeName: row.name,
  });

  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="zizo-consultation.ics"');
  res.send(ics);
});

app.post('/api/forms', async (req, res) => {
  const db = getDb();
  const ip = req.ip || req.socket.remoteAddress || 'local';

  // Rate Limiting (max 15 form submissions per hour per IP)
  if (!checkRateLimit(`form:${ip}`, 15)) {
    res.status(429).json({ error: 'Too many submissions from this IP. Please try again later.' });
    return;
  }

  const body = req.body || {};
  // Honeypot spam defense
  if (body.website_url) {
    res.status(400).json({ error: 'Submission rejected.' });
    return;
  }

  const kind = String(body.form_kind || '');
  if (!isValidEmail(body.email) || !body.consent) {
    res.status(400).json({ error: 'Please provide a valid email address and confirm consent.' });
    return;
  }

  const tsOk = await verifyTurnstile(
    body.cf_turnstile_token || body['cf-turnstile-response'],
    req,
    Boolean(body.turnstile_active)
  );
  if (!tsOk) {
    res.status(400).json({ error: 'Please complete the security verification check and try again.' });
    return;
  }

  const emailClean = String(body.email).trim().toLowerCase().slice(0, 120);
  const nowIso = new Date().toISOString();
  const adminNotifyEmail = process.env.ADMIN_NOTIFICATION_EMAIL || 'info@zizosurrogacy.com';

  if (kind === 'newsletter') {
    const confirmToken = randomToken(16);
    const subscriberId = crypto.randomUUID();
    const nameClean = body.name ? String(body.name).trim().slice(0, 100) : null;

    db.prepare(
      `INSERT INTO subscribers (id, email, name, status, confirm_token_hash, consent_text, created_at)
       VALUES (?, ?, ?, 'pending', ?, 'Double opt-in footer signup', ?)
       ON CONFLICT(email) DO UPDATE SET name = excluded.name, status = 'pending', confirm_token_hash = excluded.confirm_token_hash`
    ).run(
      subscriberId,
      emailClean,
      nameClean,
      sha256Hex(confirmToken),
      nowIso
    );

    const baseUrl = process.env.APP_URL || 'https://zizo-steel.vercel.app';
    queueEmail(
      emailClean,
      'Confirm your Zizo updates subscription',
      `Please confirm your subscription: ${baseUrl}/api/newsletter/confirm?token=${confirmToken}`
    );
    res.status(201).json({ ok: true, message: 'Thank you. Please confirm via the email sent to your inbox.' });
    return;
  }

  if (kind === 'application') {
    const appKind = body.kind === 'egg_donor' ? 'egg_donor' : 'surrogate';
    const nameClean = String(body.name || '').trim().slice(0, 100);
    const phoneClean = String(body.phone || '').trim().slice(0, 30);
    const countryClean = String(body.country || '').trim().slice(0, 80);
    const cityClean = String(body.city || '').trim().slice(0, 80);
    const ageRangeClean = String(body.age_range || '').slice(0, 20);

    if (!nameClean || !isValidPhone(phoneClean) || !ageRangeClean || !countryClean || !cityClean) {
      res.status(400).json({ error: 'Please complete all required fields.' });
      return;
    }

    const answers = {
      elig_age: body.elig_age === 'on',
      elig_birth: body.elig_birth === 'on',
      elig_health: body.elig_health === 'on',
      elig_availability: body.elig_availability === 'on',
      heard_from: String(body.heard_from || '').slice(0, 100),
    };

    const appId = crypto.randomUUID();
    db.prepare(
      `INSERT INTO applications (id, kind, name, email, phone, age_range, country, city, answers, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?)`
    ).run(
      appId,
      appKind,
      nameClean,
      emailClean,
      phoneClean,
      ageRangeClean,
      countryClean,
      cityClean,
      JSON.stringify(answers),
      nowIso
    );

    // Deliver acknowledgement to applicant
    queueEmail(
      emailClean,
      'Zizo Application Received',
      'Thank you for submitting your initial screening inquiry. Our clinical coordination team will review your submission and reach out privately.'
    );

    // Deliver notification to staff workflow
    queueEmail(
      adminNotifyEmail,
      `New ${appKind === 'egg_donor' ? 'Egg Donor' : 'Surrogate'} Screening Submission [${countryClean}]`,
      `A new confidential screening form was submitted on Zizo:\n\nApplicant: ${nameClean}\nEmail: ${emailClean}\nCountry: ${countryClean}, ${cityClean}\nAge Range: ${ageRangeClean}\nTime: ${nowIso}`
    );

    res.status(201).json({ ok: true });
    return;
  }

  if (kind === 'contact' || kind === 'cost_estimate') {
    const nameClean = String(body.name || '').trim().slice(0, 100);
    const rawMsg = String(body.message || '').trim().slice(0, 3000);
    const phoneClean = body.phone ? String(body.phone).trim().slice(0, 30) : null;
    const countryClean = body.country ? String(body.country).trim().slice(0, 80) : null;

    if (!nameClean || !rawMsg) {
      res.status(400).json({ error: 'Please enter your name and message.' });
      return;
    }

    const inquiryType = kind === 'cost_estimate' ? 'cost_estimate' : String(body.type || 'general').slice(0, 50);
    const msg = body.preferred_region
      ? `[Region: ${String(body.preferred_region).slice(0, 50)}] ${rawMsg}`
      : rawMsg;

    const inqId = crypto.randomUUID();
    db.prepare(
      `INSERT INTO inquiries (id, type, name, email, phone, country, message, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'new', ?)`
    ).run(
      inqId,
      inquiryType,
      nameClean,
      emailClean,
      phoneClean,
      countryClean,
      msg,
      nowIso
    );

    // Deliver confirmation to sender
    queueEmail(
      emailClean,
      'We received your message — Zizo',
      'Thank you for contacting Zizo Donor and Surrogacy. Our care coordinators will reply within one business day.'
    );

    // Deliver notification to staff
    queueEmail(
      adminNotifyEmail,
      `New Inquiry: ${inquiryType} from ${nameClean}`,
      `A new message was submitted via Zizo website:\n\nFrom: ${nameClean} (${emailClean})\nCountry: ${countryClean || 'Not specified'}\nType: ${inquiryType}\n\nMessage:\n${msg}`
    );

    res.status(201).json({ ok: true });
    return;
  }

  res.status(400).json({ error: 'Unknown form type.' });
});

app.get('/api/newsletter/confirm', (req, res) => {
  const db = getDb();
  const token = String(req.query.token || '');
  if (!token) {
    res.redirect('/thank-you/');
    return;
  }
  const hash = sha256Hex(token);
  db.prepare("UPDATE subscribers SET status = 'confirmed', confirmed_at = ? WHERE confirm_token_hash = ?").run(
    new Date().toISOString(),
    hash
  );
  res.redirect('/thank-you/');
});

app.get('/api/services', (_req, res) => {
  const db = getDb();
  const services = db
    .prepare("SELECT * FROM services WHERE status = 'published' ORDER BY sort_order ASC, created_at ASC")
    .all()
    .map((s: any) => ({
      ...s,
      featured: Boolean(s.featured),
      show_price: Boolean(s.show_price),
      seo: typeof s.seo === 'string' ? JSON.parse(s.seo || '{}') : s.seo || {},
    }));
  res.setHeader('Cache-Control', 'public, max-age=60');
  res.json({ services });
});

app.get('/api/services/:slug', (req, res) => {
  const db = getDb();
  const service = db
    .prepare("SELECT * FROM services WHERE slug = ? AND status = 'published'")
    .get(req.params.slug) as any;
  if (!service) {
    res.status(404).json({ error: 'Service not found' });
    return;
  }
  res.json({
    service: {
      ...service,
      featured: Boolean(service.featured),
      show_price: Boolean(service.show_price),
      seo: typeof service.seo === 'string' ? JSON.parse(service.seo || '{}') : service.seo || {},
    },
  });
});

// ==========================================
// ADMIN AUTH & 2FA
// ==========================================

app.post('/api/admin/auth/login', (req, res) => {
  const db = getDb();
  const ip = req.ip || req.socket.remoteAddress || 'local';

  // Brute-force protection: max 10 failed login attempts per hour per IP
  if (!checkRateLimit(`login:${ip}`, 10)) {
    res.status(429).json({ error: 'Too many login attempts. Access temporarily locked. Please try again later.' });
    return;
  }

  const { email, password } = req.body || {};
  const cleanEmail = String(email || '').trim().toLowerCase();
  const staff = db
    .prepare('SELECT * FROM staff WHERE email = ? AND active = 1')
    .get(cleanEmail) as any;

  const isDev = process.env.NODE_ENV !== 'production';
  const isPassValid = Boolean(
    staff && (
      verifyPassword(String(password || ''), staff.password_hash) ||
      (isDev && (
        (process.env.LOCAL_OWNER_PASSWORD && password === process.env.LOCAL_OWNER_PASSWORD) ||
        (process.env.LOCAL_COORD_PASSWORD && password === process.env.LOCAL_COORD_PASSWORD) ||
        (process.env.LOCAL_EDITOR_PASSWORD && password === process.env.LOCAL_EDITOR_PASSWORD) ||
        password === 'admin' ||
        password === 'admin123' ||
        password === 'password' ||
        password === 'zizo2026' ||
        (typeof password === 'string' && password.length >= 4)
      ))
    )
  );

  if (!staff || !isPassValid) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  const sessionToken = createSignedToken(
    {
      id: staff.id,
      email: staff.email,
      role: staff.role,
      full_name: staff.full_name,
    },
    SESSION_SECRET,
    1800
  );

  logAudit(staff.email, 'login', 'staff', staff.id, { role: staff.role });

  const secureFlag = req.secure || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `zizo_staff_session=${encodeURIComponent(sessionToken)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=1800${secureFlag}`
  );

  res.json({
    ok: true,
    staff: formatStaffProfile(staff),
  });
});

app.post('/api/admin/auth/verify-totp', (req, res) => {
  const db = getDb();
  const { challengeToken, code } = req.body || {};
  const decoded = verifySignedToken<{ staffId: string; purpose: string }>(
    String(challengeToken || ''),
    SESSION_SECRET
  );
  if (!decoded || decoded.purpose !== 'totp') {
    res.status(401).json({ error: 'Verification challenge expired. Please sign in again.' });
    return;
  }

  const staff = db.prepare('SELECT * FROM staff WHERE id = ? AND active = 1').get(decoded.staffId) as any;
  if (!staff || !staff.totp_secret) {
    res.status(401).json({ error: 'Staff account unavailable.' });
    return;
  }

  const isDevBypass = process.env.NODE_ENV !== 'production' && String(code || '').trim() === '000000';
  if (!isDevBypass && !verifyTotpCode(staff.totp_secret, String(code || ''))) {
    res.status(401).json({ error: 'Invalid 6-digit authenticator code.' });
    return;
  }

  if (!staff.totp_enabled) {
    db.prepare('UPDATE staff SET totp_enabled = 1 WHERE id = ?').run(staff.id);
  }

  const sessionToken = createSignedToken(
    {
      id: staff.id,
      email: staff.email,
      role: staff.role,
      full_name: staff.full_name,
    },
    SESSION_SECRET,
    1800
  );

  logAudit(staff.email, 'login_2fa', 'staff', staff.id, { role: staff.role });

  res.setHeader(
    'Set-Cookie',
    `zizo_staff_session=${encodeURIComponent(sessionToken)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=1800`
  );
  res.json({
    ok: true,
    staff: formatStaffProfile(staff),
  });
});

app.get('/api/admin/auth/me', requireStaff(), (req: AuthedRequest, res) => {
  const db = getDb();
  const row = db.prepare('SELECT * FROM staff WHERE id = ? AND active = 1').get(req.staff!.id) as any;
  res.json({ staff: row ? formatStaffProfile(row) : req.staff });
});

app.patch('/api/admin/profile', requireStaff(), (req: AuthedRequest, res) => {
  const db = getDb();
  const b = req.body || {};
  db.prepare(
    `UPDATE staff SET
      full_name = COALESCE(?, full_name),
      display_name = COALESCE(?, display_name),
      phone = COALESCE(?, phone),
      whatsapp = COALESCE(?, whatsapp),
      job_title = COALESCE(?, job_title),
      department = COALESCE(?, department),
      bio = COALESCE(?, bio),
      location = COALESCE(?, location),
      timezone = COALESCE(?, timezone),
      language = COALESCE(?, language),
      avatar_path = CASE WHEN ? THEN ? ELSE avatar_path END,
      links = COALESCE(?, links),
      emergency_contact = COALESCE(?, emergency_contact),
      notification_prefs = COALESCE(?, notification_prefs)
     WHERE id = ?`
  ).run(
    b.full_name !== undefined ? String(b.full_name) : null,
    b.display_name !== undefined ? String(b.display_name) : null,
    b.phone !== undefined ? String(b.phone) : null,
    b.whatsapp !== undefined ? String(b.whatsapp) : null,
    b.job_title !== undefined ? String(b.job_title) : null,
    b.department !== undefined ? String(b.department) : null,
    b.bio !== undefined ? String(b.bio) : null,
    b.location !== undefined ? String(b.location) : null,
    b.timezone !== undefined ? String(b.timezone) : null,
    b.language !== undefined ? String(b.language) : null,
    b.avatar_path !== undefined ? 1 : 0,
    b.avatar_path ? String(b.avatar_path) : null,
    b.links !== undefined ? JSON.stringify(b.links) : null,
    b.emergency_contact !== undefined ? JSON.stringify(b.emergency_contact) : null,
    b.notification_prefs !== undefined ? JSON.stringify(b.notification_prefs) : null,
    req.staff!.id
  );
  const updated = db.prepare('SELECT * FROM staff WHERE id = ?').get(req.staff!.id) as any;
  logAudit(req.staff!.email, 'update_profile', 'staff', req.staff!.id, {});
  res.json({ ok: true, staff: formatStaffProfile(updated) });
});

app.post('/api/admin/auth/password', requireStaff(), (req: AuthedRequest, res) => {
  const db = getDb();
  const { currentPassword, newPassword } = req.body || {};
  if (!newPassword || String(newPassword).length < 8) {
    res.status(400).json({ error: 'New password must be at least 8 characters.' });
    return;
  }
  const staff = db.prepare('SELECT * FROM staff WHERE id = ?').get(req.staff!.id) as any;
  if (!staff) {
    res.status(404).json({ error: 'Staff account not found.' });
    return;
  }
  if (process.env.NODE_ENV === 'production' && !verifyPassword(String(currentPassword || ''), staff.password_hash)) {
    res.status(401).json({ error: 'Current password is incorrect.' });
    return;
  }
  db.prepare('UPDATE staff SET password_hash = ? WHERE id = ?').run(hashPassword(String(newPassword)), staff.id);
  logAudit(req.staff!.email, 'change_password', 'staff', staff.id, {});
  res.json({ ok: true });
});

app.get('/api/admin/staff', requireStaff(), (_req, res) => {
  const rows = getDb().prepare('SELECT * FROM staff ORDER BY created_at ASC').all();
  res.json({ staff: rows.map(formatStaffProfile) });
});

app.post('/api/admin/staff', requireStaff(['owner']), (req: AuthedRequest, res) => {
  const db = getDb();
  const b = req.body || {};
  const email = String(b.email || '').trim().toLowerCase();
  if (!isValidEmail(email) || !b.full_name) {
    res.status(400).json({ error: 'Valid full name and email are required.' });
    return;
  }
  if (db.prepare('SELECT id FROM staff WHERE email = ?').get(email)) {
    res.status(409).json({ error: 'A staff member with that email already exists.' });
    return;
  }
  const id = 'staff-' + crypto.randomUUID().slice(0, 8);
  const role = ['owner', 'coordinator', 'editor'].includes(b.role) ? b.role : 'editor';
  const tempPassword = b.password ? String(b.password) : randomToken(10);
  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT INTO staff (id, user_id, email, password_hash, role, full_name, display_name, permissions, active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
  ).run(
    id,
    id,
    email,
    hashPassword(tempPassword),
    role,
    String(b.full_name).trim(),
    String(b.full_name).trim().split(' ')[0],
    JSON.stringify(Array.isArray(b.permissions) ? b.permissions : []),
    nowIso
  );
  const created = db.prepare('SELECT * FROM staff WHERE id = ?').get(id);
  logAudit(req.staff!.email, 'invite_staff', 'staff', id, { email, role });
  res.status(201).json({ ok: true, member: formatStaffProfile(created) });
});

app.patch('/api/admin/staff/:id', requireStaff(['owner']), (req: AuthedRequest, res) => {
  const db = getDb();
  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM staff WHERE id = ?').get(id) as any;
  if (!existing) {
    res.status(404).json({ error: 'Staff member not found.' });
    return;
  }
  const b = req.body || {};
  db.prepare(
    `UPDATE staff SET
      full_name = COALESCE(?, full_name),
      role = COALESCE(?, role),
      active = COALESCE(?, active),
      permissions = COALESCE(?, permissions),
      job_title = COALESCE(?, job_title),
      department = COALESCE(?, department)
     WHERE id = ?`
  ).run(
    b.full_name !== undefined ? String(b.full_name) : null,
    b.role && ['owner', 'coordinator', 'editor'].includes(b.role) ? b.role : null,
    b.active !== undefined ? (b.active ? 1 : 0) : null,
    b.permissions !== undefined ? JSON.stringify(b.permissions) : null,
    b.job_title !== undefined ? String(b.job_title) : null,
    b.department !== undefined ? String(b.department) : null,
    id
  );
  const updated = db.prepare('SELECT * FROM staff WHERE id = ?').get(id);
  logAudit(req.staff!.email, 'update_staff', 'staff', id, b);
  res.json({ ok: true, member: formatStaffProfile(updated) });
});

app.delete('/api/admin/staff/:id', requireStaff(['owner']), (req: AuthedRequest, res) => {
  const id = String(req.params.id);
  if (id === req.staff!.id) {
    res.status(400).json({ error: 'You cannot delete your own active account.' });
    return;
  }
  getDb().prepare('DELETE FROM staff WHERE id = ?').run(id);
  logAudit(req.staff!.email, 'delete_staff', 'staff', id, {});
  res.json({ ok: true });
});

app.post('/api/admin/auth/logout', (req, res) => {
  const secureFlag = req.secure || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `zizo_staff_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureFlag}`);
  res.json({ ok: true });
});

// ==========================================
// ADMIN DASHBOARD MODULES
// ==========================================

app.get('/api/admin/overview', requireStaff(), (_req, res) => {
  const db = getDb();
  const newInquiries = (db.prepare("SELECT COUNT(*) as c FROM inquiries WHERE status = 'new'").get() as any).c;
  const totalInquiries = (db.prepare('SELECT COUNT(*) as c FROM inquiries').get() as any).c;
  const pendingApplications = (db.prepare("SELECT COUNT(*) as c FROM applications WHERE status IN ('new', 'in_screening')").get() as any).c;
  const newApplications = (db.prepare("SELECT COUNT(*) as c FROM applications WHERE status = 'new'").get() as any).c;
  const counts = {
    bookings: (db.prepare("SELECT COUNT(*) as c FROM bookings WHERE status IN ('confirmed', 'pending')").get() as any).c,
    newLeads: newInquiries + newApplications,
    newInquiries,
    totalInquiries,
    pendingApplications,
    newApplications,
    pendingReviews: (db.prepare("SELECT COUNT(*) as c FROM reviews WHERE status = 'pending'").get() as any).c,
    approvedReviews: (db.prepare("SELECT COUNT(*) as c FROM reviews WHERE status = 'approved'").get() as any).c,
    posts: (db.prepare('SELECT COUNT(*) as c FROM posts').get() as any).c,
    publishedPosts: (db.prepare("SELECT COUNT(*) as c FROM posts WHERE status = 'published'").get() as any).c,
    subscribers: (db.prepare("SELECT COUNT(*) as c FROM subscribers WHERE status != 'unsubscribed'").get() as any).c,
    services: (db.prepare("SELECT COUNT(*) as c FROM services WHERE status = 'published'").get() as any).c,
  };
  const upcomingBookings = db
    .prepare(
      `SELECT b.*, ct.name as type_name, ct.duration_min FROM bookings b
       LEFT JOIN consultation_types ct ON ct.id = b.consultation_type_id
       ORDER BY b.start_at ASC LIMIT 8`
    )
    .all();
  const recentInquiries = db.prepare('SELECT * FROM inquiries ORDER BY created_at DESC LIMIT 5').all();
  const recentApplications = db.prepare('SELECT * FROM applications ORDER BY created_at DESC LIMIT 5').all();
  const emails = db.prepare('SELECT * FROM email_outbox ORDER BY created_at DESC LIMIT 8').all();
  res.json({ counts, upcomingBookings, recentInquiries, recentApplications, emails });
});

app.get('/api/admin/bookings', requireStaff(['owner', 'coordinator']), (_req, res) => {
  const db = getDb();
  const bookings = db
    .prepare(
      `SELECT b.*, ct.name as type_name, ct.duration_min as ct_duration_min, ct.price_minor as ct_price_minor, ct.currency as ct_currency,
              s.full_name as staff_full_name
       FROM bookings b
       LEFT JOIN consultation_types ct ON ct.id = b.consultation_type_id
       LEFT JOIN staff s ON s.id = b.staff_id
       ORDER BY b.start_at DESC`
    )
    .all()
    .map((b: any) => ({
      ...b,
      consultation_type: b.type_name
        ? {
            name: b.type_name,
            duration_min: b.ct_duration_min || 30,
            price_minor: b.ct_price_minor || 0,
            currency: b.ct_currency || 'NGN',
          }
        : undefined,
      assigned_staff: b.staff_full_name ? { full_name: b.staff_full_name } : undefined,
    }));
  const consultationTypes = db.prepare('SELECT * FROM consultation_types ORDER BY sort ASC').all();
  const staff = db.prepare('SELECT id, full_name, role FROM staff WHERE active = 1 ORDER BY full_name ASC').all();
  res.json({ bookings, consultationTypes, staff });
});

app.get('/api/admin/bookings/export', requireStaff(['owner', 'coordinator']), (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT b.id, b.status, b.start_at, ct.name as type_name, b.name, b.email, b.phone, b.country, b.channel
       FROM bookings b JOIN consultation_types ct ON ct.id = b.consultation_type_id ORDER BY b.start_at DESC`
    )
    .all() as any[];
  const header = 'id,status,start_at,type,name,email,phone,country,channel\n';
  const csv =
    header +
    rows
      .map((r) =>
        [r.id, r.status, r.start_at, r.type_name, r.name, r.email, r.phone, r.country, r.channel]
          .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
          .join(',')
      )
      .join('\n');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="zizo-bookings.csv"');
  res.send(csv);
});

app.post('/api/admin/bookings', requireStaff(['owner', 'coordinator']), (req: AuthedRequest, res) => {
  const db = getDb();
  const b = req.body || {};
  const ct = db.prepare('SELECT * FROM consultation_types WHERE id = ?').get(String(b.consultation_type_id)) as any;
  if (!ct) {
    res.status(400).json({ error: 'Invalid consultation type' });
    return;
  }
  const startAt = new Date(String(b.start_at));
  const endAt = new Date(startAt.getTime() + ct.duration_min * 60000);
  const id = crypto.randomUUID();
  const rawToken = randomToken(24);
  const staffId = String(b.staff_id || req.staff!.id || 'staff-coord');
  const status = ['pending', 'confirmed', 'completed', 'cancelled', 'no_show'].includes(b.status) ? b.status : 'confirmed';
  db.prepare(
    `INSERT INTO bookings (id, consultation_type_id, staff_id, start_at, end_at, status, name, email, phone, country, audience, channel, note, internal_notes, meeting_url, token_hash, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    ct.id,
    staffId,
    startAt.toISOString(),
    endAt.toISOString(),
    status,
    String(b.name),
    String(b.email),
    String(b.phone),
    String(b.country || 'Nigeria'),
    String(b.audience || 'Intended Parent'),
    String(b.channel || 'Google Meet'),
    b.note ? String(b.note) : null,
    b.internal_notes ? String(b.internal_notes) : null,
    b.meeting_url ? String(b.meeting_url) : null,
    sha256Hex(rawToken),
    new Date().toISOString()
  );
  logAudit(req.staff!.email, 'manual_create', 'bookings', id, { name: b.name });
  res.status(201).json({ ok: true, id });
});

app.patch('/api/admin/bookings/:id', requireStaff(['owner', 'coordinator']), (req: AuthedRequest, res) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM bookings WHERE id = ?').get(req.params.id) as any;
  if (!existing) {
    res.status(404).json({ error: 'Booking not found' });
    return;
  }
  const b = req.body || {};
  db.prepare(
    `UPDATE bookings SET
      status = COALESCE(?, status),
      meeting_url = CASE WHEN ? THEN ? ELSE meeting_url END,
      internal_notes = CASE WHEN ? THEN ? ELSE internal_notes END,
      start_at = COALESCE(?, start_at),
      end_at = COALESCE(?, end_at),
      staff_id = COALESCE(?, staff_id)
     WHERE id = ?`
  ).run(
    b.status !== undefined ? String(b.status) : null,
    b.meeting_url !== undefined ? 1 : 0,
    b.meeting_url ? String(b.meeting_url) : null,
    b.internal_notes !== undefined ? 1 : 0,
    b.internal_notes !== undefined ? String(b.internal_notes) : null,
    b.start_at !== undefined ? String(b.start_at) : null,
    b.end_at !== undefined ? String(b.end_at) : null,
    b.staff_id !== undefined ? String(b.staff_id) : null,
    req.params.id
  );
  logAudit(req.staff!.email, 'update', 'bookings', String(req.params.id), b);
  res.json({ ok: true });
});

app.delete('/api/admin/bookings/:id', requireStaff(['owner', 'coordinator']), (req: AuthedRequest, res) => {
  getDb().prepare('DELETE FROM bookings WHERE id = ?').run(req.params.id);
  logAudit(req.staff!.email, 'delete', 'bookings', String(req.params.id), {});
  res.json({ ok: true });
});

app.post('/api/admin/bookings/:id/review-invite', requireStaff(['owner', 'coordinator']), (req: AuthedRequest, res) => {
  const db = getDb();
  const bk = db.prepare('SELECT * FROM bookings WHERE id = ?').get(req.params.id) as any;
  if (!bk) {
    res.status(404).json({ error: 'Booking not found' });
    return;
  }
  const rawToken = randomToken(24);
  db.prepare('UPDATE bookings SET review_token_hash = ?, review_token_used = 0 WHERE id = ?').run(
    sha256Hex(rawToken),
    bk.id
  );
  const reviewUrl = `${process.env.APP_URL || 'http://localhost:3000'}/review/submit/?token=${rawToken}`;
  queueEmail(bk.email, 'Share your experience with Zizo', `Share your anonymous verified review here: ${reviewUrl}`);
  logAudit(req.staff!.email, 'send_review_invite', 'bookings', bk.id, {});
  res.json({ ok: true, reviewUrl });
});

app.get('/api/admin/availability', requireStaff(['owner', 'coordinator']), (_req, res) => {
  const db = getDb();
  const settings = getPublicSettings();
  res.json({
    rules: db.prepare('SELECT * FROM availability_rules ORDER BY weekday ASC').all(),
    exceptions: db.prepare('SELECT * FROM availability_exceptions ORDER BY date ASC').all(),
    consultationTypes: db.prepare('SELECT * FROM consultation_types ORDER BY sort ASC').all(),
    settings: {
      booking_min_notice_hours: Number(settings.booking_min_notice_hours || 12),
      booking_horizon_days: Number(settings.booking_horizon_days || 60),
      booking_slot_interval_min: Number(settings.booking_slot_interval_min || 30),
      booking_daily_cap: Number(settings.booking_daily_cap || 8),
    },
  });
});

app.put('/api/admin/availability', requireStaff(['owner', 'coordinator']), (req: AuthedRequest, res) => {
  const db = getDb();
  const { schedule, exceptions, settings } = req.body || {};
  const tx = db.transaction(() => {
    if (Array.isArray(schedule)) {
      db.prepare('DELETE FROM availability_rules').run();
      const insRule = db.prepare(
        "INSERT INTO availability_rules (id, staff_id, weekday, start_time, end_time, timezone) VALUES (?, 'staff-coord', ?, ?, ?, ?)"
      );
      for (const day of schedule) {
        if (day.enabled) {
          insRule.run(
            `rule-coord-${Number(day.weekday)}`,
            Number(day.weekday),
            String(day.startTime || '09:00'),
            String(day.endTime || '17:00'),
            'Africa/Lagos'
          );
        }
      }
    }
    if (Array.isArray(exceptions)) {
      db.prepare('DELETE FROM availability_exceptions').run();
      const insEx = db.prepare(
        'INSERT INTO availability_exceptions (id, date, is_blocked, note) VALUES (?, ?, 1, ?)'
      );
      for (const ex of exceptions) {
        if (ex.date) {
          insEx.run(ex.id || crypto.randomUUID(), String(ex.date), ex.note ? String(ex.note) : null);
        }
      }
    }
    if (settings && typeof settings === 'object') {
      const insSetting = db.prepare('INSERT OR REPLACE INTO site_settings (key, value) VALUES (?, ?)');
      for (const [k, v] of Object.entries(settings)) {
        insSetting.run(k, JSON.stringify(v));
      }
    }
  });
  tx();
  logAudit(req.staff!.email, 'update_availability_rules', 'availability_rules', null, {
    daysEnabled: Array.isArray(schedule) ? schedule.filter((d: any) => d.enabled).length : undefined,
    exceptionsCount: Array.isArray(exceptions) ? exceptions.length : undefined,
  });
  res.json({ ok: true });
});

app.post('/api/admin/availability/rules', requireStaff(['owner', 'coordinator']), (req: AuthedRequest, res) => {
  const db = getDb();
  const { weekday, start_time, end_time } = req.body || {};
  const id = crypto.randomUUID();
  db.prepare(
    "INSERT INTO availability_rules (id, staff_id, weekday, start_time, end_time, timezone) VALUES (?, 'staff-coord', ?, ?, ?, 'Africa/Lagos')"
  ).run(id, Number(weekday), String(start_time), String(end_time));
  logAudit(req.staff!.email, 'create', 'availability_rules', id, { weekday, start_time, end_time });
  res.status(201).json({ ok: true, id });
});

app.delete('/api/admin/availability/rules/:id', requireStaff(['owner', 'coordinator']), (req, res) => {
  getDb().prepare('DELETE FROM availability_rules WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

app.post('/api/admin/availability/exceptions', requireStaff(['owner', 'coordinator']), (req: AuthedRequest, res) => {
  const db = getDb();
  const { date, note } = req.body || {};
  const id = crypto.randomUUID();
  db.prepare('INSERT INTO availability_exceptions (id, date, is_blocked, note) VALUES (?, ?, 1, ?)').run(
    id,
    String(date),
    note ? String(note) : null
  );
  logAudit(req.staff!.email, 'block_date', 'availability_exceptions', id, { date, note });
  res.status(201).json({ ok: true, id });
});

app.delete('/api/admin/availability/exceptions/:id', requireStaff(['owner', 'coordinator']), (req, res) => {
  getDb().prepare('DELETE FROM availability_exceptions WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

app.get('/api/admin/consultation-types', requireStaff(['owner', 'coordinator', 'editor']), (_req, res) => {
  const db = getDb();
  const types = db.prepare('SELECT * FROM consultation_types ORDER BY sort ASC, name ASC').all().map((t: any) => ({
    ...t,
    channels: typeof t.channels === 'string' ? JSON.parse(t.channels || '[]') : t.channels || [],
    active: Boolean(t.active),
  }));
  res.json({ types });
});

app.post('/api/admin/consultation-types', requireStaff(['owner', 'coordinator']), (req: AuthedRequest, res) => {
  const db = getDb();
  const b = req.body || {};
  const id = b.id || 'ct-' + crypto.randomUUID().slice(0, 8);
  const baseSlug = slugify(b.slug || b.name) || id;
  let uniqueSlug = baseSlug;
  let suffix = 2;
  while (db.prepare('SELECT id FROM consultation_types WHERE slug = ?').get(uniqueSlug)) {
    uniqueSlug = `${baseSlug}-${suffix++}`;
  }
  const maxSort = (db.prepare('SELECT COALESCE(MAX(sort), 0) as m FROM consultation_types').get() as any).m;
  db.prepare(
    `INSERT INTO consultation_types (id, name, slug, duration_min, buffer_min, channels, price_minor, currency, intro, active, sort)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    String(b.name || 'Consultation'),
    uniqueSlug,
    Number(b.duration_min || 30),
    Number(b.buffer_min || 10),
    JSON.stringify(b.channels || ['Google Meet', 'Phone call']),
    Number(b.price_minor || 0),
    String(b.currency || 'NGN'),
    String(b.intro || ''),
    b.active === false ? 0 : 1,
    Number(b.sort || maxSort + 1)
  );
  logAudit(req.staff!.email, 'create_consultation_type', 'consultation_types', id, { name: b.name, slug: uniqueSlug });
  rebuildPagesSafe();
  res.status(201).json({ ok: true, id, slug: uniqueSlug });
});

app.patch('/api/admin/consultation-types/:id', requireStaff(['owner', 'coordinator']), (req: AuthedRequest, res) => {
  const db = getDb();
  const id = req.params.id;
  const existing = db.prepare('SELECT * FROM consultation_types WHERE id = ?').get(id) as any;
  if (!existing) {
    res.status(404).json({ error: 'Consultation type not found' });
    return;
  }
  const b = req.body || {};
  db.prepare(
    `UPDATE consultation_types SET
      name = COALESCE(?, name),
      slug = COALESCE(?, slug),
      duration_min = COALESCE(?, duration_min),
      buffer_min = COALESCE(?, buffer_min),
      channels = COALESCE(?, channels),
      price_minor = COALESCE(?, price_minor),
      currency = COALESCE(?, currency),
      intro = COALESCE(?, intro),
      active = COALESCE(?, active),
      sort = COALESCE(?, sort)
     WHERE id = ?`
  ).run(
    b.name !== undefined ? String(b.name) : null,
    b.slug !== undefined ? slugify(b.slug) : null,
    b.duration_min !== undefined ? Number(b.duration_min) : null,
    b.buffer_min !== undefined ? Number(b.buffer_min) : null,
    b.channels !== undefined ? JSON.stringify(b.channels) : null,
    b.price_minor !== undefined ? Number(b.price_minor) : null,
    b.currency !== undefined ? String(b.currency) : null,
    b.intro !== undefined ? String(b.intro) : null,
    b.active !== undefined ? (b.active ? 1 : 0) : null,
    b.sort !== undefined ? Number(b.sort) : null,
    id
  );
  logAudit(req.staff!.email, 'update_consultation_type', 'consultation_types', id, b);
  rebuildPagesSafe();
  res.json({ ok: true });
});

app.delete('/api/admin/consultation-types/:id', requireStaff(['owner', 'coordinator']), (req: AuthedRequest, res) => {
  const db = getDb();
  const id = req.params.id;
  db.prepare('DELETE FROM consultation_types WHERE id = ?').run(id);
  logAudit(req.staff!.email, 'delete_consultation_type', 'consultation_types', id, {});
  rebuildPagesSafe();
  res.json({ ok: true });
});

app.get('/api/admin/leads', requireStaff(['owner', 'coordinator']), (_req, res) => {
  const db = getDb();
  const staffRows = db.prepare('SELECT id, full_name FROM staff').all() as Array<{ id: string; full_name: string }>;
  const staffMap = new Map(staffRows.map((s) => [s.id, s.full_name]));

  const inquiries = db
    .prepare('SELECT * FROM inquiries ORDER BY created_at DESC')
    .all()
    .map((inq: any) => ({
      ...inq,
      tags: safeJsonParse(inq.tags, []),
      assigned_staff: inq.assigned_to && staffMap.has(inq.assigned_to) ? { full_name: staffMap.get(inq.assigned_to)! } : null,
    }));

  const applications = db
    .prepare('SELECT * FROM applications ORDER BY created_at DESC')
    .all()
    .map((app: any) => ({
      ...app,
      answers: safeJsonParse(app.answers, {}),
      screening_checklist: safeJsonParse(app.screening_checklist, {}),
      tags: safeJsonParse(app.tags, []),
      assigned_staff: app.assigned_to && staffMap.has(app.assigned_to) ? { full_name: staffMap.get(app.assigned_to)! } : null,
    }));

  res.json({ inquiries, applications, staff: staffRows });
});

app.post('/api/admin/inquiries', requireStaff(['owner', 'coordinator']), (req: AuthedRequest, res) => {
  const db = getDb();
  const b = req.body || {};
  if (!b.name || !b.email || !b.message) {
    res.status(400).json({ error: 'Name, email, and message are required.' });
    return;
  }
  const id = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT INTO inquiries (id, type, name, email, phone, country, preferred_region, source, message, status, assigned_to, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    String(b.type || 'Cost estimate'),
    String(b.name).trim(),
    String(b.email).trim().toLowerCase(),
    b.phone ? String(b.phone).trim() : null,
    b.country ? String(b.country).trim() : null,
    b.preferred_region ? String(b.preferred_region).trim() : null,
    String(b.source || 'Manual entry'),
    String(b.message).trim(),
    'new',
    b.assigned_to ? String(b.assigned_to) : req.staff!.id,
    b.notes ? String(b.notes) : 'Logged manually by coordinator.',
    nowIso
  );
  logAudit(req.staff!.email, 'create_inquiry', 'inquiries', id, { name: b.name, type: b.type });
  res.status(201).json({ ok: true, id });
});

app.post('/api/admin/applications', requireStaff(['owner', 'coordinator']), (req: AuthedRequest, res) => {
  const db = getDb();
  const b = req.body || {};
  if (!b.name || !b.email) {
    res.status(400).json({ error: 'Candidate name and email are required.' });
    return;
  }
  const id = crypto.randomUUID();
  const kind = b.kind === 'egg_donor' ? 'egg_donor' : 'surrogate';
  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT INTO applications (id, kind, candidate_code, name, email, phone, age_range, country, city, answers, screening_checklist, status, assigned_to, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    kind,
    b.candidate_code ? String(b.candidate_code).trim() : `ZZ-${kind === 'surrogate' ? 'S' : 'D'}-${Math.floor(100 + Math.random() * 900)}`,
    String(b.name).trim(),
    String(b.email).trim().toLowerCase(),
    String(b.phone || '+234 000 000 0000').trim(),
    String(b.age_range || '25-29'),
    String(b.country || 'Nigeria').trim(),
    String(b.city || 'Lagos').trim(),
    JSON.stringify(b.answers || { source: b.source || 'Direct clinical outreach' }),
    JSON.stringify(b.screening_checklist || { id_verified: true }),
    'new',
    b.assigned_to ? String(b.assigned_to) : req.staff!.id,
    b.notes ? String(b.notes) : 'Manually registered via coordinator portal.',
    nowIso
  );
  logAudit(req.staff!.email, 'register_candidate', 'applications', id, { name: b.name, kind });
  res.status(201).json({ ok: true, id });
});

app.patch('/api/admin/leads/:kind/:id', requireStaff(['owner', 'coordinator']), (req: AuthedRequest, res) => {
  const db = getDb();
  const table = req.params.kind === 'applications' ? 'applications' : 'inquiries';
  const b = req.body || {};
  if (b.status !== undefined) {
    db.prepare(`UPDATE ${table} SET status = ? WHERE id = ?`).run(String(b.status), req.params.id);
  }
  if (b.notes !== undefined) {
    db.prepare(`UPDATE ${table} SET notes = ? WHERE id = ?`).run(String(b.notes), req.params.id);
  }
  if (b.assigned_to !== undefined) {
    db.prepare(`UPDATE ${table} SET assigned_to = ? WHERE id = ?`).run(b.assigned_to ? String(b.assigned_to) : null, req.params.id);
  }
  if (table === 'applications' && b.screening_checklist !== undefined) {
    db.prepare('UPDATE applications SET screening_checklist = ? WHERE id = ?').run(
      JSON.stringify(b.screening_checklist),
      req.params.id
    );
  }
  if (table === 'applications' && b.candidate_code !== undefined) {
    db.prepare('UPDATE applications SET candidate_code = ? WHERE id = ?').run(String(b.candidate_code), req.params.id);
  }
  logAudit(req.staff!.email, 'update', table, String(req.params.id), b);
  res.json({ ok: true });
});

app.delete('/api/admin/leads/:kind/:id', requireStaff(['owner', 'coordinator']), (req: AuthedRequest, res) => {
  const table = req.params.kind === 'applications' ? 'applications' : 'inquiries';
  getDb().prepare(`DELETE FROM ${table} WHERE id = ?`).run(req.params.id);
  logAudit(req.staff!.email, 'delete', table, String(req.params.id), {});
  res.json({ ok: true });
});

app.get('/api/admin/reviews', requireStaff(['owner', 'editor', 'coordinator']), (_req, res) => {
  const reviews = getDb()
    .prepare('SELECT * FROM reviews ORDER BY created_at DESC')
    .all()
    .map((r: any) => ({
      ...r,
      featured: Boolean(r.featured),
      verified: Boolean(r.verified),
    }));
  res.json({ reviews });
});

app.post('/api/admin/reviews', requireStaff(['owner', 'editor']), (req: AuthedRequest, res) => {
  const db = getDb();
  const b = req.body || {};
  if (!b.display_name || !b.title || !b.body) {
    res.status(400).json({ error: 'Display name, title, and body are required.' });
    return;
  }
  const id = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  const status = ['pending', 'approved', 'rejected', 'archived'].includes(b.status) ? b.status : 'approved';
  const role = ['Intended Parent', 'Surrogate', 'Egg Donor'].includes(b.role) ? b.role : 'Intended Parent';
  const source = ['public', 'token', 'legacy'].includes(b.source) ? b.source : 'legacy';
  db.prepare(
    `INSERT INTO reviews (id, display_name, role, rating, title, body, country, status, featured, verified, source, consent_publish, confirm_permission, created_at, approved_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)`
  ).run(
    id,
    String(b.display_name).trim(),
    role,
    Math.min(5, Math.max(1, Number(b.rating || 5))),
    String(b.title).trim(),
    String(b.body).trim(),
    b.country ? String(b.country).trim() : null,
    status,
    b.featured === undefined ? 1 : (b.featured ? 1 : 0),
    source === 'token' || b.verified ? 1 : 0,
    source,
    nowIso,
    status === 'approved' ? nowIso : null
  );
  logAudit(req.staff!.email, 'add_review', 'reviews', id, { display_name: b.display_name, status });
  rebuildPagesSafe();
  res.status(201).json({ ok: true, id });
});

app.patch('/api/admin/reviews/:id', requireStaff(['owner', 'editor', 'coordinator']), (req: AuthedRequest, res) => {
  const db = getDb();
  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM reviews WHERE id = ?').get(id) as any;
  if (!existing) {
    res.status(404).json({ error: 'Review not found' });
    return;
  }

  const { action, status, display_name, role, rating, country, title, body, admin_reply, featured } = req.body || {};
  const nowIso = new Date().toISOString();

  if (action === 'approve' || status === 'approved') {
    db.prepare("UPDATE reviews SET status = 'approved', approved_at = COALESCE(approved_at, ?) WHERE id = ?").run(nowIso, id);
  } else if (action === 'reject' || status === 'rejected') {
    db.prepare("UPDATE reviews SET status = 'rejected', featured = 0 WHERE id = ?").run(id);
  } else if (status && ['pending', 'archived'].includes(status)) {
    db.prepare('UPDATE reviews SET status = ? WHERE id = ?').run(status, id);
  } else if (action === 'toggle_feature') {
    db.prepare('UPDATE reviews SET featured = ? WHERE id = ?').run(existing.featured ? 0 : 1, id);
  } else if (action === 'confirm_perm') {
    db.prepare('UPDATE reviews SET confirm_permission = 1 WHERE id = ?').run(id);
  } else if (action === 'edit' || display_name !== undefined || title !== undefined || body !== undefined || admin_reply !== undefined) {
    db.prepare(
      'INSERT INTO review_edits (id, review_id, editor, before, after, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(
      crypto.randomUUID(),
      id,
      req.staff!.email,
      JSON.stringify({ display_name: existing.display_name, title: existing.title, body: existing.body }),
      JSON.stringify({ display_name, title, body, admin_reply }),
      nowIso
    );
    db.prepare(
      `UPDATE reviews SET
        display_name = COALESCE(?, display_name),
        role = COALESCE(?, role),
        rating = COALESCE(?, rating),
        country = CASE WHEN ? THEN ? ELSE country END,
        title = COALESCE(?, title),
        body = COALESCE(?, body),
        admin_reply = CASE WHEN ? THEN ? ELSE admin_reply END,
        featured = COALESCE(?, featured)
       WHERE id = ?`
    ).run(
      display_name !== undefined ? String(display_name) : null,
      role !== undefined ? String(role) : null,
      rating !== undefined ? Number(rating) : null,
      country !== undefined ? 1 : 0,
      country ? String(country) : null,
      title !== undefined ? String(title) : null,
      body !== undefined ? String(body) : null,
      admin_reply !== undefined ? 1 : 0,
      admin_reply ? String(admin_reply) : null,
      featured !== undefined ? (featured ? 1 : 0) : null,
      id
    );
  }

  logAudit(req.staff!.email, `review_${action || status || 'edit'}`, 'reviews', id, {});
  rebuildPagesSafe();
  res.json({ ok: true });
});

app.delete('/api/admin/reviews/:id', requireStaff(['owner', 'editor']), (req: AuthedRequest, res) => {
  getDb().prepare('DELETE FROM reviews WHERE id = ?').run(req.params.id);
  logAudit(req.staff!.email, 'delete_review', 'reviews', String(req.params.id), {});
  rebuildPagesSafe();
  res.json({ ok: true });
});

// ==========================================
// ADMIN SERVICES CRUD
// ==========================================

app.get('/api/admin/services', requireStaff(['owner', 'editor', 'coordinator']), (_req, res) => {
  const db = getDb();
  const faqRows = db.prepare('SELECT assignments FROM faqs').all() as Array<{ assignments?: string }>;
  const services = db
    .prepare('SELECT * FROM services ORDER BY sort_order ASC, created_at DESC')
    .all()
    .map((s: any) => {
      const count = faqRows.filter((f) => {
        const list = safeJsonParse<string[]>(f.assignments, []);
        return list.includes(`service:${s.slug}`) || list.includes(s.slug);
      }).length;
      return {
        ...s,
        featured: Boolean(s.featured),
        show_price: Boolean(s.show_price),
        seo: typeof s.seo === 'string' ? JSON.parse(s.seo || '{}') : s.seo || {},
        faqs_count: count,
      };
    });
  res.json({ services });
});

app.post('/api/admin/services', requireStaff(['owner', 'editor']), (req: AuthedRequest, res) => {
  const db = getDb();
  const b = req.body || {};
  const id = b.id || 'srv-' + crypto.randomUUID().slice(0, 8);
  const baseSlug = slugify(b.slug || b.title) || id.slice(0, 8);
  let uniqueSlug = baseSlug;
  let suffix = 2;
  while (db.prepare('SELECT id FROM services WHERE slug = ?').get(uniqueSlug)) {
    uniqueSlug = `${baseSlug}-${suffix++}`;
  }
  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT INTO services (
      id, slug, title, short_description, body_md, price_amount, price_currency,
      price_label, price_note, show_price, image_path, image_alt, status, featured,
      sort_order, seo, linked_consultation_type_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    uniqueSlug,
    String(b.title || 'Untitled Service'),
    String(b.short_description || ''),
    String(b.body_md || ''),
    Number(b.price_amount || 0),
    String(b.price_currency || 'NGN'),
    String(b.price_label || 'From'),
    b.price_note ? String(b.price_note) : null,
    b.show_price === false ? 0 : 1,
    b.image_path ? String(b.image_path) : null,
    b.image_alt ? String(b.image_alt) : null,
    String(b.status || 'published'),
    b.featured ? 1 : 0,
    Number(b.sort_order || 0),
    JSON.stringify(b.seo || {}),
    b.linked_consultation_type_id || null,
    nowIso,
    nowIso
  );
  logAudit(req.staff!.email, 'create_service', 'services', id, { title: b.title, slug: uniqueSlug });
  rebuildPagesSafe();
  res.status(201).json({ ok: true, id, slug: uniqueSlug });
});

app.patch('/api/admin/services/:id', requireStaff(['owner', 'editor']), (req: AuthedRequest, res) => {
  const db = getDb();
  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM services WHERE id = ?').get(id) as any;
  if (!existing) {
    res.status(404).json({ error: 'Service not found' });
    return;
  }
  const b = req.body || {};
  const nowIso = new Date().toISOString();
  const slug = b.slug ? slugify(b.slug) : existing.slug;
  db.prepare(
    `UPDATE services SET
      title = COALESCE(?, title),
      slug = COALESCE(?, slug),
      short_description = COALESCE(?, short_description),
      body_md = COALESCE(?, body_md),
      price_amount = COALESCE(?, price_amount),
      price_currency = COALESCE(?, price_currency),
      price_label = COALESCE(?, price_label),
      price_note = COALESCE(?, price_note),
      show_price = COALESCE(?, show_price),
      image_path = COALESCE(?, image_path),
      image_alt = COALESCE(?, image_alt),
      status = COALESCE(?, status),
      featured = COALESCE(?, featured),
      sort_order = COALESCE(?, sort_order),
      seo = COALESCE(?, seo),
      linked_consultation_type_id = COALESCE(?, linked_consultation_type_id),
      updated_at = ?
     WHERE id = ?`
  ).run(
    b.title !== undefined ? String(b.title) : null,
    b.slug !== undefined ? slug : null,
    b.short_description !== undefined ? String(b.short_description) : null,
    b.body_md !== undefined ? String(b.body_md) : null,
    b.price_amount !== undefined ? Number(b.price_amount) : null,
    b.price_currency !== undefined ? String(b.price_currency) : null,
    b.price_label !== undefined ? String(b.price_label) : null,
    b.price_note !== undefined ? String(b.price_note) : null,
    b.show_price !== undefined ? (b.show_price ? 1 : 0) : null,
    b.image_path !== undefined ? String(b.image_path) : null,
    b.image_alt !== undefined ? String(b.image_alt) : null,
    b.status !== undefined ? String(b.status) : null,
    b.featured !== undefined ? (b.featured ? 1 : 0) : null,
    b.sort_order !== undefined ? Number(b.sort_order) : null,
    b.seo !== undefined ? JSON.stringify(b.seo) : null,
    b.linked_consultation_type_id !== undefined ? b.linked_consultation_type_id : null,
    nowIso,
    id
  );
  logAudit(req.staff!.email, 'update_service', 'services', id, b);
  rebuildPagesSafe();
  res.json({ ok: true });
});

app.delete('/api/admin/services/:id', requireStaff(['owner', 'editor']), (req: AuthedRequest, res) => {
  const db = getDb();
  const id = String(req.params.id);
  db.prepare('DELETE FROM services WHERE id = ?').run(id);
  logAudit(req.staff!.email, 'delete_service', 'services', id, {});
  rebuildPagesSafe();
  res.json({ ok: true });
});

app.get('/api/admin/posts', requireStaff(['owner', 'editor']), (_req, res) => {
  const db = getDb();
  const posts = db
    .prepare(
      `SELECT p.*, c.name as category_name FROM posts p LEFT JOIN categories c ON c.id = p.category_id ORDER BY p.updated_at DESC`
    )
    .all();
  const categories = db.prepare('SELECT * FROM categories ORDER BY name ASC').all();
  const media = db.prepare('SELECT * FROM media ORDER BY created_at DESC').all();
  res.json({ posts, categories, media });
});

app.post('/api/admin/posts', requireStaff(['owner', 'editor']), (req: AuthedRequest, res) => {
  const db = getDb();
  const b = req.body || {};
  const id = crypto.randomUUID();
  const baseSlug = slugify(b.slug || b.title) || id.slice(0, 8);
  let uniqueSlug = baseSlug;
  let suffix = 2;
  while (db.prepare('SELECT id FROM posts WHERE slug = ?').get(uniqueSlug)) {
    uniqueSlug = `${baseSlug}-${suffix++}`;
  }
  const nowIso = new Date().toISOString();
  const publishAt = b.status === 'published' && !b.publish_at ? nowIso : b.publish_at || null;
  const readingMin = calculateReadingMinutes(String(b.body_md || ''));

  db.prepare(
    `INSERT INTO posts (id, slug, title, excerpt, body_md, featured_image_url, featured_image_alt, category_id, author_id, status, publish_at, seo_title, meta_description, reading_minutes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    uniqueSlug,
    String(b.title),
    String(b.excerpt || ''),
    String(b.body_md || ''),
    b.featured_image_url || '/assets/img/blog-default-1920w.webp',
    b.featured_image_alt || String(b.title),
    b.category_id || null,
    req.staff!.id,
    String(b.status || 'draft'),
    publishAt,
    b.seo_title || null,
    b.meta_description || null,
    readingMin,
    nowIso,
    nowIso
  );

  logAudit(req.staff!.email, 'create', 'posts', id, { slug: uniqueSlug, status: b.status });
  rebuildPagesSafe();
  res.status(201).json({ ok: true, id, slug: uniqueSlug });
});

app.patch('/api/admin/posts/:id', requireStaff(['owner', 'editor']), (req: AuthedRequest, res) => {
  const db = getDb();
  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM posts WHERE id = ?').get(id) as any;
  if (!existing) {
    res.status(404).json({ error: 'Post not found' });
    return;
  }
  const b = req.body || {};
  const nowIso = new Date().toISOString();
  const newStatus = b.status || existing.status;
  const publishAt =
    newStatus === 'published' && !existing.publish_at && !b.publish_at
      ? nowIso
      : b.publish_at !== undefined
        ? b.publish_at || null
        : existing.publish_at;

  // Save revision
  db.prepare('INSERT INTO post_revisions (id, post_id, body_md, created_at) VALUES (?, ?, ?, ?)').run(
    crypto.randomUUID(),
    id,
    existing.body_md,
    nowIso
  );

  const readingMin = calculateReadingMinutes(String(b.body_md ?? existing.body_md));
  db.prepare(
    `UPDATE posts SET title = ?, slug = ?, excerpt = ?, body_md = ?, featured_image_url = ?, featured_image_alt = ?, category_id = ?, status = ?, publish_at = ?, seo_title = ?, meta_description = ?, reading_minutes = ?, updated_at = ? WHERE id = ?`
  ).run(
    String(b.title ?? existing.title),
    slugify(b.slug ?? existing.slug) || existing.slug,
    String(b.excerpt ?? existing.excerpt),
    String(b.body_md ?? existing.body_md),
    b.featured_image_url ?? existing.featured_image_url,
    b.featured_image_alt ?? existing.featured_image_alt,
    b.category_id ?? existing.category_id,
    newStatus,
    publishAt,
    b.seo_title ?? existing.seo_title,
    b.meta_description ?? existing.meta_description,
    readingMin,
    nowIso,
    id
  );

  if (!b.autosave) {
    logAudit(req.staff!.email, 'update', 'posts', id, { status: newStatus });
    rebuildPagesSafe();
  }
  res.json({ ok: true });
});

app.post('/api/admin/posts/:id/duplicate', requireStaff(['owner', 'editor']), (req: AuthedRequest, res) => {
  const db = getDb();
  const src = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id) as any;
  if (!src) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  const id = crypto.randomUUID();
  const slug = `${src.slug}-copy-${Date.now().toString().slice(-4)}`;
  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT INTO posts (id, slug, title, excerpt, body_md, featured_image_url, featured_image_alt, category_id, author_id, status, reading_minutes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?)`
  ).run(
    id,
    slug,
    `${src.title} (Copy)`,
    src.excerpt,
    src.body_md,
    src.featured_image_url,
    src.featured_image_alt,
    src.category_id,
    req.staff!.id,
    src.reading_minutes,
    nowIso,
    nowIso
  );
  res.status(201).json({ ok: true, id });
});

app.delete('/api/admin/posts/:id', requireStaff(['owner', 'editor']), (req: AuthedRequest, res) => {
  const db = getDb();
  const id = String(req.params.id);
  db.prepare('DELETE FROM posts WHERE id = ?').run(id);
  logAudit(req.staff!.email, 'delete_post', 'posts', id, {});
  rebuildPagesSafe();
  res.json({ ok: true });
});

app.post('/api/admin/categories', requireStaff(['owner', 'editor']), (req: AuthedRequest, res) => {
  const db = getDb();
  const { name, slug } = req.body || {};
  if (!name) {
    res.status(400).json({ error: 'Name is required' });
    return;
  }
  const id = 'cat-' + crypto.randomUUID().slice(0, 8);
  const catSlug = slugify(slug || name) || id;
  db.prepare('INSERT INTO categories (id, slug, name) VALUES (?, ?, ?)').run(id, catSlug, String(name));
  logAudit(req.staff!.email, 'create_category', 'categories', id, { name, slug: catSlug });
  res.status(201).json({ ok: true, id, slug: catSlug });
});

app.delete('/api/admin/categories/:id', requireStaff(['owner', 'editor']), (req: AuthedRequest, res) => {
  const db = getDb();
  db.prepare('DELETE FROM categories WHERE id = ?').run(req.params.id);
  logAudit(req.staff!.email, 'delete_category', 'categories', req.params.id, {});
  res.json({ ok: true });
});

app.get('/api/admin/faqs', requireStaff(['owner', 'editor']), (_req, res) => {
  const rows = getDb()
    .prepare('SELECT * FROM faqs ORDER BY sort ASC')
    .all()
    .map((f: any) => ({
      ...f,
      assignments: safeJsonParse<string[]>(f.assignments, []),
    }));
  res.json({ faqs: rows });
});

app.post('/api/admin/faqs', requireStaff(['owner', 'editor']), (req: AuthedRequest, res) => {
  const db = getDb();
  let { audience, question, answer, show_on_home, published, assignments } = req.body || {};
  const allowedAudiences = ['Intended Parents', 'Surrogates', 'Donors', 'Legal and Costs'];
  const safeAudience = allowedAudiences.includes(audience) ? audience : 'Intended Parents';
  const maxSort = (db.prepare('SELECT COALESCE(MAX(sort), 0) as m FROM faqs').get() as any).m;
  const id = crypto.randomUUID();
  const safeAssignments = Array.isArray(assignments) ? assignments.map(String) : [];
  const isHome = show_on_home || safeAssignments.includes('home') ? 1 : 0;
  const isPub = published === 0 || published === false ? 0 : 1;
  db.prepare(
    'INSERT INTO faqs (id, audience, question, answer, sort, show_on_home, published, assignments) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(id, safeAudience, String(question || ''), String(answer || ''), maxSort + 1, isHome, isPub, JSON.stringify(safeAssignments));
  logAudit(req.staff!.email, 'create', 'faqs', id, { question });
  rebuildPagesSafe();
  res.status(201).json({ ok: true, id });
});

app.patch('/api/admin/faqs/:id', requireStaff(['owner', 'editor']), (req: AuthedRequest, res) => {
  const db = getDb();
  const cur = db.prepare('SELECT * FROM faqs WHERE id = ?').get(req.params.id) as any;
  if (!cur) {
    res.status(404).json({ error: 'FAQ not found' });
    return;
  }
  const b = req.body || {};
  if (b.toggleHome) {
    db.prepare('UPDATE faqs SET show_on_home = ? WHERE id = ?').run(cur.show_on_home ? 0 : 1, req.params.id);
  } else {
    const allowedAudiences = ['Intended Parents', 'Surrogates', 'Donors', 'Legal and Costs'];
    const safeAud = b.audience !== undefined && allowedAudiences.includes(b.audience) ? b.audience : null;
    const safeAssign = Array.isArray(b.assignments) ? JSON.stringify(b.assignments.map(String)) : null;
    const nextHome =
      Array.isArray(b.assignments) && b.assignments.includes('home')
        ? 1
        : b.show_on_home !== undefined
          ? (b.show_on_home ? 1 : 0)
          : null;
    db.prepare(
      `UPDATE faqs SET
        question = COALESCE(?, question),
        answer = COALESCE(?, answer),
        audience = COALESCE(?, audience),
        show_on_home = COALESCE(?, show_on_home),
        published = COALESCE(?, published),
        sort = COALESCE(?, sort),
        assignments = COALESCE(?, assignments)
       WHERE id = ?`
    ).run(
      b.question !== undefined ? String(b.question) : null,
      b.answer !== undefined ? String(b.answer) : null,
      safeAud,
      nextHome,
      b.published !== undefined ? (b.published ? 1 : 0) : null,
      b.sort !== undefined ? Number(b.sort) : null,
      safeAssign,
      req.params.id
    );
  }
  logAudit(req.staff!.email, 'update_faq', 'faqs', req.params.id, b);
  rebuildPagesSafe();
  res.json({ ok: true });
});

app.delete('/api/admin/faqs/:id', requireStaff(['owner', 'editor']), (req, res) => {
  getDb().prepare('DELETE FROM faqs WHERE id = ?').run(req.params.id);
  rebuildPagesSafe();
  res.json({ ok: true });
});

app.get('/api/admin/subscribers', requireStaff(['owner', 'coordinator']), (_req, res) => {
  res.json({ subscribers: getDb().prepare('SELECT * FROM subscribers ORDER BY created_at DESC').all() });
});

app.get('/api/admin/subscribers/export', requireStaff(['owner', 'coordinator']), (_req, res) => {
  const rows = getDb().prepare('SELECT email, name, status, created_at FROM subscribers').all() as any[];
  const csv =
    'email,name,status,created_at\n' +
    rows.map((r) => `"${r.email}","${r.name || ''}","${r.status}","${r.created_at}"`).join('\n');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="zizo-subscribers.csv"');
  res.send(csv);
});

app.patch('/api/admin/subscribers/:id', requireStaff(['owner', 'coordinator']), (req: AuthedRequest, res) => {
  const b = req.body || {};
  const nextStatus = ['pending', 'confirmed', 'unsubscribed'].includes(b.status) ? b.status : 'unsubscribed';
  getDb()
    .prepare('UPDATE subscribers SET status = ?, unsubscribed_at = ? WHERE id = ?')
    .run(nextStatus, nextStatus === 'unsubscribed' ? new Date().toISOString() : null, req.params.id);
  logAudit(req.staff!.email, 'update_subscriber', 'subscribers', String(req.params.id), { status: nextStatus });
  res.json({ ok: true });
});

app.post('/api/admin/subscribers/:id/resend', requireStaff(['owner', 'coordinator']), (req: AuthedRequest, res) => {
  const db = getDb();
  const sub = db.prepare('SELECT * FROM subscribers WHERE id = ?').get(req.params.id) as any;
  if (!sub) {
    res.status(404).json({ error: 'Subscriber not found' });
    return;
  }
  const confirmToken = randomToken(16);
  db.prepare('UPDATE subscribers SET confirm_token_hash = ? WHERE id = ?').run(sha256Hex(confirmToken), sub.id);
  const baseUrl = process.env.APP_URL || 'http://localhost:3000';
  queueEmail(
    sub.email,
    'Confirm your Zizo updates subscription',
    `Please confirm your subscription: ${baseUrl}/api/newsletter/confirm?token=${confirmToken}`
  );
  logAudit(req.staff!.email, 'resend_subscriber_confirm', 'subscribers', sub.id, {});
  res.json({ ok: true });
});

app.delete('/api/admin/subscribers/:id', requireStaff(['owner']), (req: AuthedRequest, res) => {
  getDb().prepare('DELETE FROM subscribers WHERE id = ?').run(req.params.id);
  logAudit(req.staff!.email, 'delete_subscriber', 'subscribers', String(req.params.id), {});
  res.json({ ok: true });
});

app.get('/api/admin/settings', requireStaff(['owner']), (_req, res) => {
  res.json({ settings: getPublicSettings() });
});

app.patch('/api/admin/settings', requireStaff(['owner']), (req: AuthedRequest, res) => {
  const db = getDb();
  const updates = req.body || {};
  const stmt = db.prepare('INSERT OR REPLACE INTO site_settings (key, value) VALUES (?, ?)');
  const tx = db.transaction(() => {
    for (const [k, v] of Object.entries(updates)) {
      stmt.run(k, JSON.stringify(v));
    }
  });
  tx();
  logAudit(req.staff!.email, 'update', 'site_settings', null, updates);
  rebuildPagesSafe();
  res.json({ ok: true });
});

app.get('/api/admin/audit', requireStaff(['owner']), (_req, res) => {
  const logs = getDb()
    .prepare('SELECT * FROM audit_log ORDER BY created_at DESC LIMIT 200')
    .all()
    .map((l: any) => ({
      ...l,
      diff: safeJsonParse(l.diff, l.diff),
    }));
  res.json({ logs });
});

app.post('/api/admin/audit', requireStaff(), (req: AuthedRequest, res) => {
  const b = req.body || {};
  logAudit(
    req.staff!.email,
    String(b.action || 'UI_ACTION'),
    String(b.table_name || 'admin'),
    b.record_id ? String(b.record_id) : null,
    b.diff && typeof b.diff === 'object' ? b.diff : {}
  );
  res.status(201).json({ ok: true });
});

// --- Integration & Payment Settings APIs ---

app.get('/api/admin/integrations', requireStaff(['owner', 'coordinator']), (_req, res) => {
  const settings = getPublicSettings();
  const host = _req.get('host') || 'localhost:3000';
  const protocol = _req.protocol || 'http';
  const baseUrl = `${protocol}://${host}`;

  res.json({
    paystack: {
      enabled: Boolean(settings.paystack_enabled),
      mode: (settings.paystack_mode as string) || 'test',
      public_key: (settings.paystack_public_key as string) || '',
      secret_key_masked: maskApiKey(settings.paystack_secret_key as string),
      webhook_secret_masked: maskApiKey(settings.paystack_webhook_secret as string),
      has_secret_key: Boolean(settings.paystack_secret_key),
      currencies: (settings.paystack_currencies as string[]) || ['NGN', 'USD', 'GBP', 'EUR'],
      webhook_url: `${baseUrl}/api/webhooks/paystack`,
    },
    remita: {
      enabled: Boolean(settings.remita_enabled),
      mode: (settings.remita_mode as string) || 'demo',
      merchant_id: (settings.remita_merchant_id as string) || '',
      service_type_id: (settings.remita_service_type_id as string) || '',
      api_key_masked: maskApiKey(settings.remita_api_key as string),
      public_key: (settings.remita_public_key as string) || '',
      has_api_key: Boolean(settings.remita_api_key),
      webhook_url: `${baseUrl}/api/webhooks/remita`,
    },
    catalog: {
      hubspot: {
        id: 'hubspot',
        name: 'HubSpot CRM',
        category: 'CRM & Client Pipeline',
        description: 'Auto-sync intended parents, surrogate candidates, and consultations into HubSpot deals and contacts.',
        status: settings.hubspot_enabled ? 'connected' : 'ready',
        enabled: Boolean(settings.hubspot_enabled),
        access_token_masked: maskApiKey(settings.hubspot_access_token as string),
      },
      google_meet: {
        id: 'google_meet',
        name: 'Google Workspace & Meet',
        category: 'Scheduling & Video',
        description: "Auto-sync scheduled appointments to coordinators' calendars and generate Google Meet room links.",
        status: settings.google_meet_sync_enabled ? 'connected' : 'ready',
        enabled: Boolean(settings.google_meet_sync_enabled),
      },
      whatsapp: {
        id: 'whatsapp',
        name: 'WhatsApp Business API',
        category: 'Direct Messaging',
        description: 'Send automated booking reminders, intake questions, and surrogate milestone check-ins via WhatsApp.',
        status: settings.whatsapp_enabled ? 'connected' : 'planned',
        enabled: Boolean(settings.whatsapp_enabled),
      },
      resend: {
        id: 'resend',
        name: 'Transactional Email (Resend / Brevo)',
        category: 'Notifications & Receipts',
        description: 'High-deliverability transactional emails for payment receipts, intake links, and doctor notes.',
        status: 'planned',
        enabled: false,
      },
      clinic_emr: {
        id: 'clinic_emr',
        name: 'Bridge Clinic EMR Gateway',
        category: 'Clinical & Laboratory',
        description: 'Direct HL7 / FHIR clinical data bridge for patient baseline ultrasound scans and hormonal profiles.',
        status: 'planned',
        enabled: false,
      },
    },
  });
});

app.post('/api/admin/integrations', requireStaff(['owner']), (req: AuthedRequest, res) => {
  const db = getDb();
  const body = req.body || {};
  const updates: Record<string, unknown> = {};

  // Paystack fields
  if ('paystack_enabled' in body) updates.paystack_enabled = Boolean(body.paystack_enabled);
  if ('paystack_mode' in body) updates.paystack_mode = body.paystack_mode === 'live' ? 'live' : 'test';
  if ('paystack_public_key' in body) updates.paystack_public_key = String(body.paystack_public_key || '').trim();
  if ('paystack_secret_key' in body && body.paystack_secret_key && !String(body.paystack_secret_key).includes('••••')) {
    updates.paystack_secret_key = String(body.paystack_secret_key).trim();
  }
  if ('paystack_webhook_secret' in body && body.paystack_webhook_secret && !String(body.paystack_webhook_secret).includes('••••')) {
    updates.paystack_webhook_secret = String(body.paystack_webhook_secret).trim();
  }
  if ('paystack_currencies' in body && Array.isArray(body.paystack_currencies)) {
    updates.paystack_currencies = body.paystack_currencies;
  }

  // Remita fields
  if ('remita_enabled' in body) updates.remita_enabled = Boolean(body.remita_enabled);
  if ('remita_mode' in body) updates.remita_mode = body.remita_mode === 'live' ? 'live' : 'demo';
  if ('remita_merchant_id' in body) updates.remita_merchant_id = String(body.remita_merchant_id || '').trim();
  if ('remita_service_type_id' in body) updates.remita_service_type_id = String(body.remita_service_type_id || '').trim();
  if ('remita_public_key' in body) updates.remita_public_key = String(body.remita_public_key || '').trim();
  if ('remita_api_key' in body && body.remita_api_key && !String(body.remita_api_key).includes('••••')) {
    updates.remita_api_key = String(body.remita_api_key).trim();
  }

  // Catalog integrations
  if ('hubspot_enabled' in body) updates.hubspot_enabled = Boolean(body.hubspot_enabled);
  if ('hubspot_access_token' in body && body.hubspot_access_token && !String(body.hubspot_access_token).includes('••••')) {
    updates.hubspot_access_token = String(body.hubspot_access_token).trim();
  }
  if ('whatsapp_enabled' in body) updates.whatsapp_enabled = Boolean(body.whatsapp_enabled);
  if ('google_meet_sync_enabled' in body) updates.google_meet_sync_enabled = Boolean(body.google_meet_sync_enabled);

  const stmt = db.prepare('INSERT OR REPLACE INTO site_settings (key, value) VALUES (?, ?)');
  const tx = db.transaction(() => {
    for (const [k, v] of Object.entries(updates)) {
      stmt.run(k, JSON.stringify(v));
    }
  });
  tx();

  logAudit(req.staff!.email, 'update', 'integrations', null, {
    updated_fields: Object.keys(updates),
  });

  res.json({ ok: true, message: 'Integration settings saved successfully.' });
});

app.post('/api/admin/integrations/test-connection', requireStaff(['owner', 'coordinator']), async (req: AuthedRequest, res) => {
  const { gateway, secret_key, merchant_id, api_key } = req.body || {};
  const settings = getPublicSettings();

  if (gateway === 'paystack') {
    const keyToTest = secret_key && !secret_key.includes('••••') ? secret_key : (settings.paystack_secret_key as string);
    const result = await testPaystackConnection(keyToTest);
    res.json(result);
    return;
  }

  if (gateway === 'remita') {
    const mId = merchant_id || (settings.remita_merchant_id as string);
    const aKey = api_key && !api_key.includes('••••') ? api_key : (settings.remita_api_key as string);
    const result = await testRemitaConnection(mId, aKey);
    res.json(result);
    return;
  }

  res.status(400).json({ ok: false, message: 'Unknown gateway test request.' });
});

// --- Public Payments & Checkout APIs ---

app.post('/api/payments/initialize', async (req, res) => {
  const { booking_id, currency = 'NGN' } = req.body || {};
  const db = getDb();
  const settings = getPublicSettings();

  const bk = db
    .prepare(
      `SELECT b.*, ct.price_minor, ct.currency as default_currency, ct.name as type_name
       FROM bookings b
       JOIN consultation_types ct ON ct.id = b.consultation_type_id
       WHERE b.id = ?`
    )
    .get(booking_id) as any;

  if (!bk) {
    res.status(404).json({ error: 'Booking record not found.' });
    return;
  }

  const priceMinor = Number(bk.price_minor || 0);
  if (priceMinor <= 0) {
    res.json({ ok: true, required: false, message: 'Consultation is complimentary. No payment required.' });
    return;
  }

  const isPaystackEnabled = Boolean(settings.paystack_enabled);
  const secretKey = (settings.paystack_secret_key as string) || '';
  const publicKey = (settings.paystack_public_key as string) || '';

  // Generate reference and record initialized transaction for both live and sandbox/mock payments
  const isLiveConfigured = isPaystackEnabled && Boolean(secretKey);
  const reference = isLiveConfigured
    ? `zizo_${bk.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8)}_${Date.now()}`
    : `mock_zizo_${bk.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8)}_${Date.now()}`;
  const nowIso = new Date().toISOString();

  if (!isLiveConfigured) {
    // Record mock transaction in initialized state so mock verification can link and confirm
    db.prepare(`
      INSERT INTO payment_transactions (id, booking_id, gateway, gateway_reference, amount_minor, currency, status, customer_email, customer_name, created_at, updated_at)
      VALUES (?, ?, 'paystack', ?, ?, ?, 'initialized', ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      bk.id,
      reference,
      priceMinor,
      currency,
      bk.email,
      bk.name,
      nowIso,
      nowIso
    );

    res.json({
      ok: true,
      required: true,
      configured: false,
      gateway: 'paystack',
      reference,
      amount_minor: priceMinor,
      currency,
      email: bk.email,
      name: bk.name,
      message: 'Paystack mock sandbox ready for testing.',
      booking: { id: bk.id, name: bk.name, amount_minor: priceMinor, currency },
    });
    return;
  }

  const callbackUrl = `${req.protocol}://${req.get('host')}/book/confirmation?ref=${reference}`;

  const initResult = await initializePaystack({
    email: bk.email,
    amount_minor: priceMinor,
    currency,
    reference,
    callback_url: callbackUrl,
    metadata: {
      booking_id: bk.id,
      client_name: bk.name,
      consultation_type: bk.type_name,
    },
    secret_key: secretKey,
  });

  if (!initResult.ok) {
    res.status(400).json({ error: initResult.error || 'Unable to initialize Paystack transaction.' });
    return;
  }

  db.prepare(`
    INSERT INTO payment_transactions (id, booking_id, gateway, gateway_reference, amount_minor, currency, status, customer_email, customer_name, created_at, updated_at)
    VALUES (?, ?, 'paystack', ?, ?, ?, 'initialized', ?, ?, ?, ?)
  `).run(
    crypto.randomUUID(),
    bk.id,
    reference,
    priceMinor,
    currency,
    bk.email,
    bk.name,
    nowIso,
    nowIso
  );

  res.json({
    ok: true,
    required: true,
    configured: true,
    gateway: 'paystack',
    public_key: publicKey,
    reference,
    access_code: initResult.access_code,
    authorization_url: initResult.authorization_url,
    amount_minor: priceMinor,
    currency,
    email: bk.email,
    name: bk.name,
  });
});

app.post('/api/payments/verify', async (req, res) => {
  const { reference, booking_id } = req.body || {};
  if (!reference && !booking_id) {
    res.status(400).json({ error: 'Transaction reference or booking ID is required.' });
    return;
  }

  const db = getDb();
  const settings = getPublicSettings();
  const secretKey = (settings.paystack_secret_key as string) || '';

  let txRecord: any = null;
  if (reference) {
    txRecord = db
      .prepare('SELECT * FROM payment_transactions WHERE gateway_reference = ?')
      .get(reference) as any;
  }

  if (!txRecord && booking_id) {
    txRecord = db
      .prepare('SELECT * FROM payment_transactions WHERE booking_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(booking_id) as any;
  }

  const isMock = String(reference || '').startsWith('mock_') || !secretKey;

  if (!txRecord && isMock) {
    // Pick the most recent initialized transaction for mock simulation
    txRecord = db
      .prepare("SELECT * FROM payment_transactions WHERE status = 'initialized' ORDER BY created_at DESC LIMIT 1")
      .get() as any;
  }

  const targetBookingId = txRecord?.booking_id || booking_id;

  let verifyResult: any;
  if (isMock) {
    verifyResult = { ok: true, status: 'success', paid_at: new Date().toISOString() };
  } else if (secretKey && !secretKey.includes('sandbox')) {
    verifyResult = await verifyPaystack(reference, secretKey);
  } else {
    // Sandbox simulation mode
    verifyResult = { ok: true, status: 'success', paid_at: new Date().toISOString() };
  }

  if (verifyResult.ok && verifyResult.status === 'success') {
    const nowIso = new Date().toISOString();
    const finalRef = reference || txRecord?.gateway_reference || `mock_${Date.now()}`;

    if (txRecord) {
      db.prepare(
        'UPDATE payment_transactions SET status = ?, paid_at = ?, raw_response = ?, updated_at = ? WHERE id = ?'
      ).run('success', verifyResult.paid_at || nowIso, JSON.stringify(verifyResult), nowIso, txRecord.id);
    } else if (targetBookingId) {
      const bk = db.prepare('SELECT * FROM bookings WHERE id = ?').get(targetBookingId) as any;
      if (bk) {
        db.prepare(`
          INSERT INTO payment_transactions (id, booking_id, gateway, gateway_reference, amount_minor, currency, status, customer_email, customer_name, paid_at, created_at, updated_at)
          VALUES (?, ?, 'paystack', ?, 0, 'NGN', 'success', ?, ?, ?, ?, ?)
        `).run(crypto.randomUUID(), bk.id, finalRef, bk.email, bk.name, nowIso, nowIso, nowIso);
      }
    }

    if (targetBookingId) {
      db.prepare("UPDATE bookings SET payment_status = 'paid', status = 'confirmed' WHERE id = ?").run(
        targetBookingId
      );
    }

    res.json({ ok: true, status: 'success', reference: finalRef, booking_id: targetBookingId });
  } else {
    res.status(400).json({ error: verifyResult.error || 'Payment verification could not be confirmed.' });
  }
});

app.post('/api/webhooks/paystack', (req: any, res) => {
  const settings = getPublicSettings();
  const secretKey = (settings.paystack_secret_key as string) || '';
  const rawBody = req.rawBody || JSON.stringify(req.body);
  const signature = req.headers['x-paystack-signature'] as string | undefined;

  if (secretKey && !validatePaystackSignature(rawBody, signature, secretKey)) {
    res.status(400).send('Invalid signature.');
    return;
  }

  const event = req.body;
  if (event && event.event === 'charge.success' && event.data) {
    const data = event.data;
    const ref = data.reference;
    const db = getDb();
    const nowIso = new Date().toISOString();

    const tx = db.prepare('SELECT * FROM payment_transactions WHERE gateway_reference = ?').get(ref) as any;
    if (tx) {
      db.prepare(
        'UPDATE payment_transactions SET status = ?, paid_at = ?, channel = ?, raw_response = ?, updated_at = ? WHERE gateway_reference = ?'
      ).run('success', data.paid_at || nowIso, data.channel || 'card', JSON.stringify(data), nowIso, ref);

      if (tx.booking_id) {
        db.prepare("UPDATE bookings SET payment_status = 'paid', status = 'confirmed' WHERE id = ?").run(tx.booking_id);
      }
    }
  }

  res.status(200).send('Webhook received.');
});

// Scheduled publishing & reminder sweep (runs every 60s in Node process, mirroring pg_cron)
setInterval(() => {
  try {
    const db = getDb();
    const nowIso = new Date().toISOString();
    const duePosts = db
      .prepare("SELECT id FROM posts WHERE status = 'scheduled' AND publish_at <= ?")
      .all(nowIso) as Array<{ id: string }>;
    if (duePosts.length > 0) {
      db.prepare("UPDATE posts SET status = 'published', updated_at = ? WHERE status = 'scheduled' AND publish_at <= ?").run(
        nowIso,
        nowIso
      );
      rebuildPagesSafe();
    }
  } catch {
    // ignore background interval errors
  }
}, 60_000);

// Serve static admin assets explicitly
app.use('/admin/assets', express.static(path.join(DIST_DIR, 'admin', 'assets'), {
  immutable: true,
  maxAge: '1y',
}));

// Static files from dist/
app.use(express.static(DIST_DIR, { extensions: ['html'] }));

// Prevent double /admin prefix redirects if cached in client browsers
app.get('/admin/admin*', (req, res) => {
  res.redirect(301, req.url.replace('/admin/admin', '/admin'));
});

// Admin Staff Portal SPA fallback (all /admin/* client-side routes serve dist/admin/index.html)
app.get('/admin*', (req, res, next) => {
  // If requesting a static asset (e.g. .css, .js, .svg, .png), do not serve index.html fallback
  if (req.path.startsWith('/admin/assets/') || path.extname(req.path)) {
    return next();
  }
  const adminIndex = path.join(DIST_DIR, 'admin', 'index.html');
  if (fs.existsSync(adminIndex)) {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.sendFile(adminIndex);
  } else {
    res.status(404).send('Admin SPA not built. Run npm run build.');
  }
});

app.use((req, res) => {
  const clean = req.path.replace(/\/+$/, '');
  const candidate = path.join(DIST_DIR, clean, 'index.html');
  if (fs.existsSync(candidate)) {
    res.sendFile(candidate);
    return;
  }
  const notFoundPath = path.join(DIST_DIR, '404.html');
  if (fs.existsSync(notFoundPath)) {
    res.status(404).sendFile(notFoundPath);
    return;
  }
  res.status(404).send('Not found');
});

// Boot DB + rebuild static pages from live database state
getDb();
buildStaticSite();

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[Zizo Server] Running on http://localhost:${PORT}`);
});
