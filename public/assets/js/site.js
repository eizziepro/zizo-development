function showToast(msg, kind = 'info') {
  const el = document.getElementById('zizo-toast');
  if (!el) return;

  const isError = kind === 'error';
  const iconSvg = isError
    ? '<svg class="w-4 h-4 text-[#f87171] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>'
    : '<svg class="w-4 h-4 text-[#8BB2AF] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';

  el.innerHTML = `
    <div class="flex items-center gap-3">
      ${iconSvg}
      <span class="flex-1 leading-snug">${escapeClient(msg)}</span>
      <button type="button" aria-label="Dismiss notification" class="text-white/60 hover:text-white p-1 -mr-1 transition-colors" onclick="document.getElementById('zizo-toast').classList.add('hidden')">
        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    </div>
  `;
  el.classList.remove('hidden');
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.add('hidden'), 5000);
}

window.zizoToast = showToast;

const zizoTurnstile = (() => {
  let configPromise = null;
  let scriptPromise = null;
  const isLocalHost = ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname);

  function getConfig() {
    if (!configPromise) {
      configPromise = fetch('/api/public-config')
        .then((r) => (r.ok ? r.json() : { turnstileSiteKey: '' }))
        .catch(() => ({ turnstileSiteKey: '' }));
    }
    return configPromise;
  }

  function loadScript() {
    if (window.turnstile) return Promise.resolve(window.turnstile);
    if (!scriptPromise) {
      scriptPromise = new Promise((resolve) => {
        const script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.defer = true;
        script.onload = () => resolve(window.turnstile || null);
        script.onerror = () => resolve(null);
        document.head.appendChild(script);
      });
    }
    return scriptPromise;
  }

  async function mountForm(form) {
    if (!form || form._turnstileMounting || form._turnstileMounted) return;
    if (form.closest('.hidden')) return;
    form._turnstileMounting = true;

    try {
      const cfg = await getConfig();
      const siteKey = cfg && cfg.turnstileSiteKey ? String(cfg.turnstileSiteKey).trim() : '';
      if (!siteKey) {
        form._turnstileActive = false;
        return;
      }

      const submitBtn = form.querySelector('button[type="submit"]');
      if (!submitBtn) return;

      let wrap = form.querySelector('.zizo-turnstile-wrap');
      if (!wrap) {
        wrap = document.createElement('div');
        wrap.className = 'zizo-turnstile-wrap pt-1';
        wrap.innerHTML =
          '<div class="zizo-turnstile-box"></div><p class="text-xs text-[#5D5E5F] mt-1 hidden" data-turnstile-note></p>';

        let anchor = submitBtn;
        while (anchor.parentElement && anchor.parentElement !== form) {
          anchor = anchor.parentElement;
        }
        form.insertBefore(wrap, anchor);
      }

      const box = wrap.querySelector('.zizo-turnstile-box');
      const note = wrap.querySelector('[data-turnstile-note]');
      const ts = await loadScript();
      if (!ts || typeof ts.render !== 'function') {
        form._turnstileErrored = true;
        if (note) {
          note.classList.remove('hidden');
          note.textContent = isLocalHost
            ? 'Turnstile script could not load locally; verification stays enforced on your live domain.'
            : 'Security check could not load. Please check your connection or disable blockers and refresh.';
        }
        return;
      }

      form._turnstileToken = '';
      form._turnstileErrored = false;
      form._turnstileActive = true;
      form._turnstileWidgetId = ts.render(box, {
        sitekey: siteKey,
        theme: 'light',
        callback: (token) => {
          form._turnstileToken = token || '';
          form._turnstileErrored = false;
          if (note) note.classList.add('hidden');
        },
        'expired-callback': () => {
          form._turnstileToken = '';
        },
        'error-callback': (code) => {
          form._turnstileToken = '';
          form._turnstileErrored = true;
          if (note) {
            note.classList.remove('hidden');
            note.textContent = isLocalHost
              ? `Cloudflare Turnstile reported code ${code || '110200'} on localhost (add localhost in Cloudflare Hostname Management to test locally; active on your live domain).`
              : 'Security verification failed to load. Please refresh and try again.';
          }
        },
      });
      form._turnstileMounted = true;
    } finally {
      form._turnstileMounting = false;
    }
  }

  function isRequired(form) {
    if (!form) return false;
    if (!form._turnstileActive) return false;
    if (isLocalHost && form._turnstileErrored) return false;
    return true;
  }

  function getToken(form) {
    return (form && form._turnstileToken) || '';
  }

  function resetForm(form) {
    if (!form) return;
    form._turnstileToken = '';
    if (window.turnstile && form._turnstileWidgetId !== undefined) {
      try {
        window.turnstile.reset(form._turnstileWidgetId);
      } catch {}
    }
  }

  return { mountForm, isRequired, getToken, resetForm };
})();

window.zizoTurnstile = zizoTurnstile;

function refreshIcons() {
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
}

function initHeaderAndParallax() {
  const header = document.getElementById('site-header');
  const heroMedia = document.getElementById('hero-media');
  const isHome = header?.dataset.home === 'true';
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let ticking = false;
  function update() {
    ticking = false;
    const y = window.scrollY || 0;
    if (header && isHome) {
      if (y > 100) {
        header.classList.remove('header-transparent');
        header.classList.add('header-scrolled');
      } else {
        header.classList.add('header-transparent');
        header.classList.remove('header-scrolled');
      }
    }
    if (heroMedia && !reducedMotion && window.innerWidth >= 1024) {
      heroMedia.style.transform = `translateY(${y * 0.06}px) scale(1.01)`;
    } else if (heroMedia) {
      heroMedia.style.transform = '';
    }
  }

  window.addEventListener(
    'scroll',
    () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(update);
      }
    },
    { passive: true }
  );
  update();
}

function initMenus() {
  // Desktop dropdown keyboard navigation
  const dropdowns = document.querySelectorAll('[data-dropdown]');
  dropdowns.forEach((group) => {
    const trigger = group.querySelector('button');
    const links = Array.from(group.querySelectorAll('a'));
    if (!trigger) return;

    function setOpen(open) {
      group.setAttribute('data-open', open ? 'true' : 'false');
      trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
    }

    trigger.addEventListener('click', () => {
      const open = group.getAttribute('data-open') === 'true';
      dropdowns.forEach((g) => {
        if (g !== group) {
          g.setAttribute('data-open', 'false');
          g.querySelector('button')?.setAttribute('aria-expanded', 'false');
        }
      });
      setOpen(!open);
    });

    trigger.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setOpen(true);
        links[0]?.focus();
      } else if (e.key === 'Escape') {
        setOpen(false);
        trigger.focus();
      }
    });

    group.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
        trigger.focus();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const idx = links.indexOf(document.activeElement);
        if (idx !== -1) {
          e.preventDefault();
          const next = e.key === 'ArrowDown' ? (idx + 1) % links.length : (idx - 1 + links.length) % links.length;
          links[next]?.focus();
        }
      }
    });
  });

  document.addEventListener('click', (e) => {
    dropdowns.forEach((group) => {
      if (!group.contains(e.target)) {
        group.setAttribute('data-open', 'false');
        group.querySelector('button')?.setAttribute('aria-expanded', 'false');
      }
    });
  });

  // Mobile Menu Toggle
  const toggleBtn = document.getElementById('mobile-menu-toggle');
  const mobileMenu = document.getElementById('mobile-menu');
  const iconMenu = toggleBtn?.querySelector('[data-icon-menu]');
  const iconClose = toggleBtn?.querySelector('[data-icon-close]');

  function setMobileOpen(open) {
    if (!toggleBtn || !mobileMenu) return;
    toggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    mobileMenu.classList.toggle('hidden', !open);
    iconMenu?.classList.toggle('hidden', open);
    iconClose?.classList.toggle('hidden', !open);
    document.body.style.overflow = open ? 'hidden' : '';
  }

  toggleBtn?.addEventListener('click', () => {
    const open = toggleBtn.getAttribute('aria-expanded') === 'true';
    setMobileOpen(!open);
  });

  mobileMenu?.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => setMobileOpen(false));
  });

  mobileMenu?.querySelectorAll('[data-mobile-accordion]').forEach((acc) => {
    const btn = acc.querySelector('button');
    const panel = acc.querySelector('div');
    const icon = btn?.querySelector('[data-lucide="chevron-down"]');
    btn?.addEventListener('click', () => {
      const expanded = btn.getAttribute('aria-expanded') === 'true';
      btn.setAttribute('aria-expanded', expanded ? 'false' : 'true');
      panel?.classList.toggle('hidden', expanded);
      if (icon) {
        icon.style.transform = expanded ? 'rotate(0deg)' : 'rotate(180deg)';
      }
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && toggleBtn?.getAttribute('aria-expanded') === 'true') {
      setMobileOpen(false);
      toggleBtn.focus();
    }
  });

  window.addEventListener('resize', () => {
    if (window.innerWidth >= 1024 && toggleBtn?.getAttribute('aria-expanded') === 'true') {
      setMobileOpen(false);
    }
  });
}

function initRevealObserver() {
  const els = document.querySelectorAll('.reveal');
  if (els.length === 0) return;

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced || !('IntersectionObserver' in window)) {
    els.forEach((el) => el.classList.add('is-visible'));
    return;
  }

  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          io.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.02, rootMargin: '0px 0px -20px 0px' }
  );

  els.forEach((el) => io.observe(el));
}

function initFaqAccordions() {
  document.querySelectorAll('[data-faq-group]').forEach((group) => {
    const items = group.querySelectorAll('.faq-item');
    items.forEach((item) => {
      const btn = item.querySelector('[data-faq-trigger]');
      if (!btn) return;
      btn.addEventListener('click', () => {
        const isOpen = item.getAttribute('data-open') === 'true';
        items.forEach((other) => {
          other.setAttribute('data-open', 'false');
          other.querySelector('[data-faq-trigger]')?.setAttribute('aria-expanded', 'false');
        });
        if (!isOpen) {
          item.setAttribute('data-open', 'true');
          btn.setAttribute('aria-expanded', 'true');
        }
      });
    });
  });
}

function initReviewsCarousel() {
  const container = document.getElementById('reviews-carousel');
  const prevBtn = document.getElementById('reviews-prev');
  const nextBtn = document.getElementById('reviews-next');
  if (!container) return;

  let allReviews = [];
  let offset = 0;

  function renderSlice() {
    if (allReviews.length === 0) return;
    const count = Math.min(3, allReviews.length);
    const items = [];
    for (let i = 0; i < count; i++) {
      items.push(allReviews[(offset + i) % allReviews.length]);
    }
    container.innerHTML = items
      .map((rev) => {
        const initials = (rev.display_name || 'Z')
          .replace(/[^A-Za-z]/g, '')
          .slice(0, 2)
          .toUpperCase() || 'Z';
        const verifiedText = rev.verified ? ' · Verified client' : '';
        const countryHtml = rev.country
          ? `<p class="text-xs text-[#FAF9F6]/70">${escapeClient(rev.country)}</p>`
          : '';
        return `<article class="bg-[#FAF9F6]/5 border border-[#FAF9F6]/15 rounded-[var(--radius)] p-6 flex flex-col justify-between gap-6 transition-opacity duration-300">
          <div class="space-y-4">
            <div class="flex items-center justify-between">
              <i data-lucide="quote" class="w-6 h-6 text-[#8BB2AF]"></i>
              <span class="text-xs text-[#FAF9F6]/70">${escapeClient(rev.role)}${verifiedText}</span>
            </div>
            <p class="text-[length:var(--fs-body)] text-[#FAF9F6]/90 leading-relaxed">“${escapeClient(rev.body)}”</p>
          </div>
          <div class="flex items-center gap-3 pt-2 border-t border-[#FAF9F6]/10">
            <span class="w-10 h-10 rounded-full bg-[#8BB2AF] text-[#17191A] font-semibold text-xs inline-flex items-center justify-center shrink-0 tabular-nums">${escapeClient(initials)}</span>
            <div>
              <p class="font-medium text-[length:var(--fs-small)] text-[#FAF9F6]">${escapeClient(rev.display_name)}</p>
              ${countryHtml}
            </div>
          </div>
        </article>`;
      })
      .join('');
    refreshIcons();
  }

  fetch('/api/reviews?featured=1')
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (data?.reviews?.length) {
        allReviews = data.reviews;
        renderSlice();
      }
    })
    .catch(() => {});

  prevBtn?.addEventListener('click', () => {
    if (allReviews.length === 0) return;
    offset = (offset - 1 + allReviews.length) % allReviews.length;
    renderSlice();
  });

  nextBtn?.addEventListener('click', () => {
    if (allReviews.length === 0) return;
    offset = (offset + 1) % allReviews.length;
    renderSlice();
  });

  container.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') nextBtn?.click();
    if (e.key === 'ArrowLeft') prevBtn?.click();
  });

  // Touch swipe support for mobile carousel
  let touchStartX = 0;
  container.addEventListener(
    'touchstart',
    (e) => {
      touchStartX = e.changedTouches[0].clientX;
    },
    { passive: true }
  );

  container.addEventListener(
    'touchend',
    (e) => {
      const touchEndX = e.changedTouches[0].clientX;
      const diff = touchEndX - touchStartX;
      if (Math.abs(diff) > 40) {
        if (diff < 0) nextBtn?.click();
        else prevBtn?.click();
      }
    },
    { passive: true }
  );
}

function escapeClient(s = '') {
  const div = document.createElement('div');
  div.textContent = String(s);
  return div.innerHTML;
}

function initFiltersAndSearch() {
  // Blog live search
  const blogInput = document.getElementById('blog-search-input');
  const blogCards = document.querySelectorAll('[data-post-card]');
  const blogEmpty = document.getElementById('blog-empty-msg');
  blogInput?.addEventListener('input', () => {
    const q = blogInput.value.trim().toLowerCase();
    let visible = 0;
    blogCards.forEach((card) => {
      const match =
        !q ||
        (card.dataset.title || '').includes(q) ||
        (card.dataset.excerpt || '').includes(q);
      card.classList.toggle('hidden', !match);
      if (match) visible++;
    });
    blogEmpty?.classList.toggle('hidden', visible > 0);
  });

  // FAQ live search
  const faqInput = document.getElementById('faq-search-input');
  faqInput?.addEventListener('input', () => {
    const q = faqInput.value.trim().toLowerCase();
    document.querySelectorAll('[data-faq-section]').forEach((sec) => {
      let sectionMatches = 0;
      sec.querySelectorAll('.faq-item').forEach((item) => {
        const hay = item.dataset.faqSearch || '';
        const match = !q || hay.includes(q);
        item.classList.toggle('hidden', !match);
        if (match) sectionMatches++;
      });
      sec.classList.toggle('hidden', sectionMatches === 0);
    });
  });

  // Stories & Reviews role filter
  const reviewFilterBtns = document.querySelectorAll('[data-review-filter]');
  const reviewCards = document.querySelectorAll('[data-review-card]');
  reviewFilterBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const role = btn.dataset.reviewFilter;
      reviewFilterBtns.forEach((b) => {
        const active = b === btn;
        b.classList.toggle('bg-[#17645F]', active);
        b.classList.toggle('text-[#FAF9F6]', active);
        b.classList.toggle('bg-[#E1E0DD]', !active);
        b.classList.toggle('text-[#17191A]', !active);
      });
      reviewCards.forEach((card) => {
        const match = role === 'all' || card.dataset.role === role;
        card.classList.toggle('hidden', !match);
      });
    });
  });

  // Copy article link with tactile feedback
  document.querySelectorAll('[data-copy-link]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const originalText = btn.textContent;
      try {
        await navigator.clipboard.writeText(window.location.href);
        btn.textContent = 'Link copied!';
        showToast('Article link copied to clipboard.');
        setTimeout(() => {
          btn.textContent = originalText;
        }, 2500);
      } catch {
        showToast('Copy link from your browser address bar.');
      }
    });
  });
}

function initTocScrollspy() {
  const tocLinks = document.querySelectorAll('nav[aria-label="Table of contents"] a');
  if (tocLinks.length === 0) return;
  const headings = Array.from(document.querySelectorAll('.zizo-prose h2[id], .zizo-prose h3[id]'));
  if (headings.length === 0) return;

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          const id = entry.target.id;
          tocLinks.forEach((link) => {
            const match = link.getAttribute('href') === `#${id}`;
            link.classList.toggle('text-[#17645F]', match);
            link.classList.toggle('font-semibold', match);
            link.classList.toggle('border-l-2', match);
            link.classList.toggle('border-[#17645F]', match);
            link.classList.toggle('pl-2', match);
            link.classList.toggle('-ml-2', match);
            link.classList.toggle('text-[#2E3031]', !match);
          });
        }
      });
    },
    { rootMargin: '-10% 0px -70% 0px', threshold: 0 }
  );

  headings.forEach((h) => observer.observe(h));
}

function initForms() {
  // Clear input-error styling as user edits inputs
  document.querySelectorAll('.input-field, .input-field-dark').forEach((inp) => {
    inp.addEventListener('input', () => {
      inp.classList.remove('input-error');
    });
  });

  // Newsletter form
  const nlForm = document.getElementById('footer-newsletter-form');
  if (nlForm) zizoTurnstile.mountForm(nlForm);
  nlForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const status = nlForm.querySelector('[data-form-status]');
    const btn = nlForm.querySelector('button[type="submit"]');
    const origHtml = btn ? btn.innerHTML : '';
    const fd = new FormData(nlForm);
    const tsToken = zizoTurnstile.getToken(nlForm);
    const tsRequired = zizoTurnstile.isRequired(nlForm);
    if (tsRequired && !tsToken) {
      if (status) status.textContent = 'Please complete the security check before signing up.';
      return;
    }
    const payload = {
      form_kind: 'newsletter',
      name: String(fd.get('name') || ''),
      email: String(fd.get('email') || ''),
      consent: fd.get('consent') === 'on',
      website_url: String(fd.get('website_url') || ''),
      cf_turnstile_token: tsToken,
      turnstile_active: tsRequired,
    };
    if (!payload.email || !payload.consent) {
      if (status) status.textContent = 'Please enter a valid email and confirm consent.';
      return;
    }
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<span class="zizo-spinner mr-1.5"></span> Signing up…';
    }
    try {
      const res = await fetch('/api/forms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not subscribe.');
      nlForm.reset();
      zizoTurnstile.resetForm(nlForm);
      if (status) status.textContent = data.message || 'Please check your email to confirm.';
      showToast('Newsletter signup received.');
    } catch (err) {
      zizoTurnstile.resetForm(nlForm);
      if (status) status.textContent = err.message;
      showToast(err.message, 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = origHtml;
      }
    }
  });

  // Contact, Cost Estimate, and Surrogate/Donor Application forms
  document.querySelectorAll('[data-zizo-form]').forEach((form) => {
    zizoTurnstile.mountForm(form);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!form.checkValidity()) {
        const firstInvalid = form.querySelector(':invalid');
        if (firstInvalid) {
          firstInvalid.classList.add('input-error');
          firstInvalid.focus();
        }
        form.reportValidity();
        return;
      }
      const status = form.querySelector('[data-form-status]');
      const tsToken = zizoTurnstile.getToken(form);
      const tsRequired = zizoTurnstile.isRequired(form);
      if (tsRequired && !tsToken) {
        const msg = 'Please complete the security verification check above before submitting.';
        if (status) {
          status.textContent = msg;
          status.classList.add('text-red-700');
        }
        showToast(msg, 'error');
        return;
      }

      const btn = form.querySelector('button[type="submit"]');
      const origHtml = btn ? btn.innerHTML : '';
      const formKind = form.dataset.zizoForm;
      const fd = new FormData(form);
      const body = Object.fromEntries(fd.entries());
      body.form_kind = formKind;
      body.consent = fd.get('consent') === 'on';
      body.cf_turnstile_token = tsToken;
      body.turnstile_active = tsRequired;

      if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span class="zizo-spinner mr-2"></span> Sending securely…';
      }
      if (status) {
        status.textContent = 'Sending securely…';
        status.classList.remove('text-red-700');
      }

      try {
        const res = await fetch('/api/forms', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Submission failed.');
        const ctxKind = formKind === 'application' ? body.kind || 'application' : formKind;
        window.location.href = `/thank-you/?type=${encodeURIComponent(ctxKind)}`;
      } catch (err) {
        zizoTurnstile.resetForm(form);
        if (status) {
          status.textContent = err.message;
          status.classList.add('text-red-700');
        }
        showToast(err.message, 'error');
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = origHtml;
        }
      }
    });
  });

  // Review Submission form (public & verified token)
  const revForm = document.getElementById('review-submit-form');
  if (revForm) zizoTurnstile.mountForm(revForm);
  const revBody = document.getElementById('rev-body');
  const revCount = document.getElementById('rev-body-count');
  const starHint = document.getElementById('star-rating-hint');

  const ratingDescriptions = {
    1: '1 star · Needs significant improvement',
    2: '2 stars · Modest experience',
    3: '3 stars · Good guidance',
    4: '4 stars · Very good care',
    5: '5 stars · Exceptional care',
  };

  if (revBody && revCount) {
    revBody.addEventListener('input', () => {
      const len = revBody.value.length;
      revCount.textContent = `${len} / 1500`;
      revCount.classList.toggle('text-[#17645F]', len >= 50 && len <= 1500);
      revCount.classList.toggle('text-red-700', len < 50 || len > 1500);
    });
  }

  document.querySelectorAll('input[name="rating"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      if (starHint) starHint.textContent = ratingDescriptions[radio.value] || `${radio.value} stars`;
    });
  });

  revForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const status = revForm.querySelector('[data-form-status]');
    const btn = revForm.querySelector('button[type="submit"]');
    const origHtml = btn ? btn.innerHTML : '';
    const fd = new FormData(revForm);
    const urlToken = new URLSearchParams(window.location.search).get('token') || '';
    const token = revForm.dataset.verifiedToken === 'url' ? urlToken : '';

    const tsToken = zizoTurnstile.getToken(revForm);
    const tsRequired = zizoTurnstile.isRequired(revForm);
    if (tsRequired && !tsToken) {
      if (status) {
        status.classList.add('text-red-700');
        status.textContent = 'Please complete the security check before submitting.';
      }
      showToast('Please complete the security check before submitting.', 'error');
      return;
    }

    const payload = {
      token,
      display_name: String(fd.get('display_name') || ''),
      role: String(fd.get('role') || ''),
      rating: Number(fd.get('rating') || 5),
      country: String(fd.get('country') || ''),
      title: String(fd.get('title') || ''),
      body: String(fd.get('body') || ''),
      consent_publish: fd.get('consent_publish') === 'on',
      consent_anonymous: fd.get('consent_anonymous') === 'on',
      website_url: String(fd.get('website_url') || ''),
      cf_turnstile_token: tsToken,
      turnstile_active: tsRequired,
    };

    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<span class="zizo-spinner mr-2"></span> Submitting for moderation…';
    }
    if (status) {
      status.classList.remove('text-red-700');
      status.textContent = 'Submitting for moderation…';
    }

    try {
      const res = await fetch('/api/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not submit review.');
      revForm.reset();
      zizoTurnstile.resetForm(revForm);
      if (revCount) revCount.textContent = '0 / 1500';
      if (status) status.textContent = data.message || 'Thank you. Your review is awaiting moderation.';
      showToast('Review submitted for moderation.');
    } catch (err) {
      zizoTurnstile.resetForm(revForm);
      if (status) {
        status.classList.add('text-red-700');
        status.textContent = err.message;
      }
      showToast(err.message, 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = origHtml;
      }
    }
  });

  // Thank You page context copy
  const tyEl = document.getElementById('thank-you-context');
  if (tyEl) {
    const type = new URLSearchParams(window.location.search).get('type');
    if (type === 'surrogate') {
      tyEl.textContent =
        'Thank you for submitting your initial surrogate interest. A Zizo coordinator will reach out discreetly to arrange a private information call.';
    } else if (type === 'egg_donor') {
      tyEl.textContent =
        'Thank you for submitting your initial egg donor interest. Our team will contact you privately to answer your questions.';
    } else if (type === 'cost_estimate') {
      tyEl.textContent =
        'Thank you. Our team has received your personalised estimate request and will respond with clear programme guidance.';
    }
  }
}

function initCookies() {
  const banner = document.getElementById('cookie-banner');
  const modal = document.getElementById('cookie-modal');
  const toggle = document.getElementById('cookie-analytics-toggle');
  const openBtn = document.getElementById('open-cookie-settings');
  const manageBtn = document.getElementById('cookie-manage-btn');
  const closeBtn = document.getElementById('cookie-modal-close');
  const acceptAllBtn = document.getElementById('cookie-accept-all');
  const essentialBtn = document.getElementById('cookie-essential-only');
  const saveBtn = document.getElementById('cookie-save-prefs');

  const STORAGE_KEY = 'zizo_cookie_consent_v1';
  let lastFocus = null;

  function saveConsent(analytics) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ essential: true, analytics, savedAt: Date.now() }));
    banner?.classList.add('hidden');
    closeModal();
    showToast(analytics ? 'Preferences saved: Analytics enabled.' : 'Preferences saved: Strictly essential only.');
  }

  function openModal() {
    lastFocus = document.activeElement;
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    if (toggle) toggle.checked = Boolean(saved.analytics);
    modal?.classList.remove('hidden');
    closeBtn?.focus();
  }

  function closeModal() {
    modal?.classList.add('hidden');
    if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
  }

  if (!localStorage.getItem(STORAGE_KEY)) {
    banner?.classList.remove('hidden');
  }

  acceptAllBtn?.addEventListener('click', () => saveConsent(true));
  essentialBtn?.addEventListener('click', () => saveConsent(false));
  manageBtn?.addEventListener('click', openModal);
  openBtn?.addEventListener('click', openModal);
  closeBtn?.addEventListener('click', closeModal);
  saveBtn?.addEventListener('click', () => saveConsent(Boolean(toggle?.checked)));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal && !modal.classList.contains('hidden')) {
      closeModal();
    }
  });
}

function initProcessTabs() {
  const tablist = document.querySelector('[role="tablist"][data-process-tablist]');
  if (!tablist) return;

  const tabs = Array.from(tablist.querySelectorAll('[data-stage-tab]'));
  const panels = Array.from(document.querySelectorAll('[data-stage-panel]'));
  if (!tabs.length || !panels.length) return;

  function switchTab(index) {
    tabs.forEach((tab, i) => {
      const isSelected = i === index;
      tab.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      tab.setAttribute('tabindex', isSelected ? '0' : '-1');

      const badge = tab.querySelector('.stage-tab-badge');

      if (isSelected) {
        tab.classList.add('bg-[#FAF9F6]', 'text-[#12504C]', 'font-semibold', 'shadow-sm', 'border-t-2', 'border-t-[#17645F]', 'border-x', 'border-[#E1E0DD]');
        tab.classList.remove('text-[#5D5E5F]', 'hover:text-[#17191A]', 'hover:bg-[#FAF9F6]/50');
        if (badge) {
          badge.classList.add('bg-[#17645F]', 'text-[#FAF9F6]');
          badge.classList.remove('bg-[#8BB2AF]/30', 'text-[#17191A]');
        }
      } else {
        tab.classList.remove('bg-[#FAF9F6]', 'text-[#12504C]', 'font-semibold', 'shadow-sm', 'border-t-2', 'border-t-[#17645F]', 'border-x', 'border-[#E1E0DD]');
        tab.classList.add('text-[#5D5E5F]', 'hover:text-[#17191A]', 'hover:bg-[#FAF9F6]/50');
        if (badge) {
          badge.classList.remove('bg-[#17645F]', 'text-[#FAF9F6]');
          badge.classList.add('bg-[#8BB2AF]/30', 'text-[#17191A]');
        }
      }
    });

    panels.forEach((panel, i) => {
      if (i === index) {
        panel.classList.remove('hidden');
        panel.classList.add('animate-fadeIn');
      } else {
        panel.classList.add('hidden');
        panel.classList.remove('animate-fadeIn');
      }
    });

    refreshIcons();
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => switchTab(index));

    tab.addEventListener('keydown', (e) => {
      let newIndex = null;
      if (e.key === 'ArrowRight') {
        newIndex = (index + 1) % tabs.length;
      } else if (e.key === 'ArrowLeft') {
        newIndex = (index - 1 + tabs.length) % tabs.length;
      } else if (e.key === 'Home') {
        newIndex = 0;
      } else if (e.key === 'End') {
        newIndex = tabs.length - 1;
      }

      if (newIndex !== null) {
        e.preventDefault();
        tabs[newIndex].focus();
        switchTab(newIndex);
      }
    });
  });
}

function initHomeFaqInteractive() {
  const root = document.querySelector('[data-home-faq]');
  if (!root) return;

  const tabButtons = Array.from(root.querySelectorAll('[data-faq-tab]'));
  const items = Array.from(root.querySelectorAll('[data-faq-item]'));

  function setItemOpen(item, isOpen) {
    item.setAttribute('data-open', isOpen ? 'true' : 'false');
    const trigger = item.querySelector('[data-faq-trigger]');
    trigger?.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    const panel = item.querySelector('.faq-panel');
    panel?.setAttribute('aria-hidden', isOpen ? 'false' : 'true');
    const chevron = item.querySelector('.faq-chevron');
    if (chevron) {
      if (isOpen) {
        chevron.classList.add('rotate-180');
      } else {
        chevron.classList.remove('rotate-180');
      }
    }
  }

  function updateFilter(cat) {
    // Update tab styling & aria-selected
    tabButtons.forEach((tab) => {
      const isSel = tab.dataset.faqTab === cat;
      tab.setAttribute('aria-selected', isSel ? 'true' : 'false');
      tab.tabIndex = isSel ? 0 : -1;
      if (isSel) {
        tab.className =
          'faq-cat-tab px-3.5 py-2 rounded-md text-xs font-semibold transition-all duration-200 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#17645F] bg-[#17645F] text-[#FAF9F6] shadow-xs';
      } else {
        tab.className =
          'faq-cat-tab px-3.5 py-2 rounded-md text-xs font-medium transition-all duration-200 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#17645F] bg-[#FAF9F6] border border-[#E1E0DD] text-[#2E3031]/80 hover:border-[#17645F]/50 hover:text-[#17191A]';
      }
    });

    // Filter items
    const visibleItems = [];
    items.forEach((item) => {
      const itemCat = item.dataset.faqCategory;
      const isMatch = cat === 'All' || itemCat === cat;
      if (isMatch) {
        item.classList.remove('hidden');
        visibleItems.push(item);
      } else {
        item.classList.add('hidden');
      }
    });

    // If currently open item is not among visible items, open the first visible item
    const currentOpenItem = items.find(
      (item) => item.getAttribute('data-open') === 'true' && !item.classList.contains('hidden')
    );

    if (!currentOpenItem && visibleItems.length > 0) {
      items.forEach((item) => setItemOpen(item, false));
      setItemOpen(visibleItems[0], true);
    }
  }

  // Bind tab clicks & keyboard navigation
  tabButtons.forEach((tab, index) => {
    tab.addEventListener('click', () => {
      updateFilter(tab.dataset.faqTab || 'All');
    });

    tab.addEventListener('keydown', (e) => {
      let newIndex = null;
      if (e.key === 'ArrowRight') {
        newIndex = (index + 1) % tabButtons.length;
      } else if (e.key === 'ArrowLeft') {
        newIndex = (index - 1 + tabButtons.length) % tabButtons.length;
      } else if (e.key === 'Home') {
        newIndex = 0;
      } else if (e.key === 'End') {
        newIndex = tabButtons.length - 1;
      }

      if (newIndex !== null) {
        e.preventDefault();
        tabButtons[newIndex].focus();
        updateFilter(tabButtons[newIndex].dataset.faqTab || 'All');
      }
    });
  });

  // Bind accordion trigger clicks
  items.forEach((item) => {
    const trigger = item.querySelector('[data-faq-trigger]');
    if (!trigger) return;
    trigger.addEventListener('click', () => {
      const isCurrentlyOpen = item.getAttribute('data-open') === 'true';
      // Close all items
      items.forEach((other) => setItemOpen(other, false));
      // Toggle clicked item
      if (!isCurrentlyOpen) {
        setItemOpen(item, true);
      }
    });
  });
}


function initWriteReviewModal() {
  const modal = document.getElementById('write-review-modal');
  if (!modal) return;

  const openBtns = document.querySelectorAll('[data-open-review-modal]');
  const closeBtns = modal.querySelectorAll('[data-modal-close]');
  let lastFocused = null;

  function openModal() {
    lastFocused = document.activeElement;
    modal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    const form = modal.querySelector('form');
    if (form) zizoTurnstile.mountForm(form);
    const firstInput = modal.querySelector('input:not([type="hidden"]), select, textarea');
    setTimeout(() => firstInput?.focus(), 60);
  }

  function closeModal() {
    modal.classList.add('hidden');
    document.body.style.overflow = '';
    if (lastFocused && typeof lastFocused.focus === 'function') {
      lastFocused.focus();
    }
  }

  openBtns.forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      openModal();
    });
  });

  closeBtns.forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      closeModal();
    });
  });

  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      closeModal();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.classList.contains('hidden')) {
      closeModal();
    }
  });
}

function initCostEstimateModal() {
  const modal = document.getElementById('cost-estimate-modal');
  if (!modal) return;

  const openBtns = document.querySelectorAll('[data-open-estimate-modal]');
  const closeBtns = modal.querySelectorAll('[data-modal-close]');
  const programmeSelect = modal.querySelector('select[name="preferred_region"]');
  let lastFocused = null;

  function openModal(programmeName) {
    lastFocused = document.activeElement;
    modal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    const form = modal.querySelector('form');
    if (form) zizoTurnstile.mountForm(form);
    if (programmeName && programmeSelect) {
      for (const opt of programmeSelect.options) {
        if (
          opt.value.toLowerCase().includes(programmeName.toLowerCase()) ||
          programmeName.toLowerCase().includes(opt.value.toLowerCase())
        ) {
          programmeSelect.value = opt.value;
          break;
        }
      }
    }
    const firstInput = modal.querySelector('input:not([type="hidden"])');
    setTimeout(() => firstInput?.focus(), 60);
  }

  function closeModal() {
    modal.classList.add('hidden');
    document.body.style.overflow = '';
    if (lastFocused && typeof lastFocused.focus === 'function') {
      lastFocused.focus();
    }
  }

  openBtns.forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const prog = btn.dataset.programme || '';
      openModal(prog);
    });
  });

  closeBtns.forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      closeModal();
    });
  });

  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      closeModal();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.classList.contains('hidden')) {
      closeModal();
    }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  refreshIcons();
  initHeaderAndParallax();
  initMenus();
  initRevealObserver();
  initProcessTabs();
  initFaqAccordions();
  initHomeFaqInteractive();
  initReviewsCarousel();
  initFiltersAndSearch();
  initTocScrollspy();
  initForms();
  initCookies();
  initCostEstimateModal();
  initWriteReviewModal();
});
