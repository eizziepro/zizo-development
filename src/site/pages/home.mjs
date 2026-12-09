import {
  escapeHtml,
  pictureTag,
  renderClosingCta,
  renderFooter,
  renderHead,
  renderHeader,
} from '../partials/layout.mjs';

const founderLicenses = [
  {
    acronym: 'GCRC',
    name: 'Global Clinical Reproduction Council',
    badge: 'Licensed Partner',
    svg: `<svg class="w-6 h-6 text-[#17645F] group-hover:scale-105 transition-transform" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="16" cy="16" r="14" stroke="#8BB2AF" stroke-width="1.2" stroke-dasharray="2 2"/><path d="M16 6v20M12 9c2-1 6-1 8 0s-2 3-8 3 6 2 8 3-2 3-8 3"/><circle cx="16" cy="6" r="1.5" fill="#17645F"/></svg>`,
  },
  {
    acronym: 'IESB',
    name: 'International Ethics & Surrogacy Board',
    badge: 'Certified Fellow',
    svg: `<svg class="w-6 h-6 text-[#17645F] group-hover:scale-105 transition-transform" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M16 4l9 3.5v7.5c0 6.5-4 11.5-9 13-5-1.5-9-6.5-9-13V7.5L16 4z"/><path d="M12 16l3 3 5-5" stroke="#17645F" stroke-width="2"/></svg>`,
  },
  {
    acronym: 'AFCC',
    name: 'Alliance for Fertility Care & Coordination',
    badge: 'Accredited Member',
    svg: `<svg class="w-6 h-6 text-[#17645F] group-hover:scale-105 transition-transform" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="16" r="7"/><circle cx="20" cy="16" r="7"/><path d="M16 11.5c1.2 1.3 1.8 2.8 1.8 4.5s-.6 3.2-1.8 4.5c-1.2-1.3-1.8-2.8-1.8-4.5s.6-3.2 1.8-4.5z" fill="#8BB2AF" fill-opacity="0.35"/></svg>`,
  },
  {
    acronym: 'ESHRP',
    name: 'European Society of Human Reproduction Protocol',
    badge: 'Protocol Certified',
    svg: `<svg class="w-6 h-6 text-[#17645F] group-hover:scale-105 transition-transform" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="16" cy="13" r="9"/><path d="M13.5 13l2 2 3.5-3.5"/><path d="M11 20.5l-2 7.5 7-3 7 3-2-7.5"/></svg>`,
  },
  {
    acronym: 'WBRH',
    name: 'World Board of Reproductive Healthcare',
    badge: 'Board Certified',
    svg: `<svg class="w-6 h-6 text-[#17645F] group-hover:scale-105 transition-transform" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="16" cy="16" r="12"/><ellipse cx="16" cy="16" rx="6" ry="12"/><line x1="4" y1="16" x2="28" y2="16"/><circle cx="16" cy="16" r="3" fill="#FAF9F6" stroke="#17645F" stroke-width="1.5"/></svg>`,
  },
];

function isConfirmedStat(val) {
  if (!val) return false;
  const s = String(val).trim();
  return s.length > 0 && !s.startsWith('{{');
}

export function renderHomePage({ settings = {}, homeFaqs = [], reviews = [], posts = [], services = [], siteUrl = '' }) {
  const googleRatingRaw = String(settings.google_rating || '').trim();
  const googleCountRaw = String(settings.google_review_count || '').trim();
  const googleUrlRaw = String(settings.google_reviews_url || '').trim();
  const hasGoogleReview = isConfirmedStat(googleRatingRaw);

  const stats = [
    { value: settings.stats_experience || '12+ years', label: 'Reproductive and women’s health experience' },
    { value: settings.stats_families_helped, label: 'Families supported across borders' },
    { value: settings.stats_regions || '5 regions', label: 'Nigeria, Europe, Asia, Canada and the United States' },
    {
      value: isConfirmedStat(settings.stats_support_24_7) ? settings.stats_support_24_7 : '100% Private',
      label: 'Anonymous matching & dedicated coordinator care',
    },
  ].filter((s) => isConfirmedStat(s.value));

  const totalTrustCols = stats.length + (hasGoogleReview ? 1 : 0);
  const gridColsClass =
    totalTrustCols >= 4
      ? 'md:grid-cols-4'
      : totalTrustCols === 3
        ? 'md:grid-cols-3'
        : totalTrustCols === 2
          ? 'md:grid-cols-2'
          : 'md:grid-cols-1';

  const whatsappRaw = String(settings.whatsapp_number || '2349024944961');
  const whatsappClean = whatsappRaw.replace(/[^\d]/g, '');
  const whatsappHref = whatsappClean
    ? `https://wa.me/${whatsappClean}?text=${encodeURIComponent('Hello Zizo Donor and Surrogacy, I would like to learn more about starting my journey.')}`
    : '/contact/';

  const approvedCount = reviews.length;
  const avgRating =
    approvedCount >= 5
      ? (reviews.reduce((sum, r) => sum + Number(r.rating || 5), 0) / approvedCount).toFixed(1)
      : null;

  const featuredReviews = reviews.filter((r) => r.featured).length > 0
    ? reviews.filter((r) => r.featured)
    : reviews;

  const orgJsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: 'Zizo Donor and Surrogacy',
      alternateName: 'Zizo Surrogacy',
      url: siteUrl || 'https://zizodonorandsurrogacy.com',
      description:
        'Safe fertility brand that creates families across borders, with expert legal and medical coordination, compassionate, personal care at every step.',
      areaServed: ['Nigeria', 'Europe', 'Asia', 'Canada', 'United States'],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: 'Zizo Donor and Surrogacy',
      url: siteUrl || 'https://zizodonorandsurrogacy.com',
    },
  ];

  const head = renderHead({
    title: 'Zizo Donor and Surrogacy — A safe fertility brand that creates families across borders',
    description:
      'Confidential surrogacy, anonymous ovum donation, personalized matching, and counseling coordination from Lagos across Nigeria, Europe, Asia, Canada, and the United States.',
    canonicalPath: '/',
    preloadHero: true,
    jsonLd: orgJsonLd,
    siteUrl,
  });

  const header = renderHeader({ isHome: true, lightHero: true, services });

  const sectors = [
    { label: 'Nigeria', href: '/intended-parents/international/#nigeria' },
    { label: 'Europe', href: '/intended-parents/international/#europe' },
    { label: 'Asia', href: '/intended-parents/international/#asia' },
    { label: 'Canada', href: '/intended-parents/international/#canada' },
    { label: 'United States', href: '/intended-parents/international/#united-states' },
    { label: 'Cross-border', href: '/intended-parents/international/#cross-border' },
  ];

  const whyRows = [
    {
      num: '01',
      title: 'Global Reach, Local Care',
      desc: 'Grounded in Lagos with coordinated pathways across Nigeria, Europe, Asia, Canada, and the United States, tailored to where your family is growing.',
      href: '/intended-parents/international/',
    },
    {
      num: '02',
      title: 'Expert Legal and Medical Coordination',
      desc: 'Every clinical milestone and independent legal agreement is structured in sequence so intended parents and surrogates move forward with clarity.',
      href: '/intended-parents/how-it-works/',
    },
    {
      num: '03',
      title: 'Personalized Guidance',
      desc: 'One dedicated care coordinator guides your conversations from initial consultation through matching, pregnancy, and homecoming planning.',
      href: '/intended-parents/how-it-works/',
    },
    {
      num: '04',
      title: 'Ethical, Transparent Practices',
      desc: 'Strict anonymity standards, clear compensation structures, and thorough screening protect the dignity of donors, surrogates, and intended parents.',
      href: '/intended-parents/how-it-works/',
    },
    {
      num: '05',
      title: 'Emotional Management',
      desc: 'Confidential counseling support accompanies intended parents, egg donors, and gestational carriers before, during, and after each stage.',
      href: '/services/',
    },
  ];

  const processSteps = [
    {
      step: '1',
      icon: 'message-square',
      title: 'Consultation',
      headline: 'Private discovery and customized family strategy',
      duration: 'Week 1 · 1 to 2 Weeks',
      copy: 'Speak privately with our clinical and legal coordination team about your family goals, medical history, budget, and cross-border options.',
      safeguards: [
        'Confidential 1-on-1 strategy session with a senior case director',
        'Transparent breakdown of clinical timelines and total package costs',
        'Direct preliminary review for cross-border parentage recognition',
      ],
      highlightBadge: 'Initial Strategy',
      highlightMetric: '100% Confidential',
      highlightDetail: 'Private consultation assessing your family building path with no upfront obligation.',
    },
    {
      step: '2',
      icon: 'users',
      title: 'Matching',
      headline: 'Thoroughly screened surrogates & profiled donors',
      duration: 'Month 1–2 · 4 to 8 Weeks',
      copy: 'Review carefully screened, anonymized profiles aligned with your cultural values, medical considerations, and personal preferences.',
      safeguards: [
        'Multi-stage psychological, medical, and background evaluations',
        'Bespoke compatibility matching based on health records and values',
        'Strict anonymous matching protocol protecting mutual dignity and privacy',
      ],
      highlightBadge: 'Screened Profiles',
      highlightMetric: 'Clinical Vetting',
      highlightDetail: 'Only medically cleared candidates with proven health records and psychological readiness.',
    },
    {
      step: '3',
      icon: 'scale',
      title: 'Medical & Legal Coordination',
      headline: 'Dual legal counsel and synchronized clinic protocols',
      duration: 'Month 2–3 · 3 to 6 Weeks',
      copy: 'Complete clinic evaluations and independent legal agreements before cycles begin, protecting both intended parents and surrogates.',
      safeguards: [
        'Independent legal representation for intended parents and surrogates',
        'Secure escrow management for all medical disbursements and living allowances',
        'Direct IVF clinic liaison and laboratory synchronization',
      ],
      highlightBadge: 'Escrow Protected',
      highlightMetric: 'Dual Legal Counsel',
      highlightDetail: 'Binding cross-border contracts executed in full compliance before any embryo transfer.',
    },
    {
      step: '4',
      icon: 'heart-pulse',
      title: 'Pregnancy & Support',
      headline: 'Continuous obstetric care and 24/7 case management',
      duration: 'Month 4–12 · Full Term',
      copy: 'Receive steady case-manager updates, obstetric coordination, milestone ultrasounds, and dedicated counseling care throughout gestation.',
      safeguards: [
        'Dedicated personal case manager providing scheduled milestone updates',
        'Top-tier obstetric appointments, detailed ultrasound reports, and nutrition care',
        'Ongoing emotional, nutritional, and psychological support for the surrogate',
      ],
      highlightBadge: 'Continuous Care',
      highlightMetric: '24/7 Case Oversight',
      highlightDetail: 'Direct access to your coordinator with documented milestone tracking throughout pregnancy.',
    },
    {
      step: '5',
      icon: 'baby',
      title: 'Birth & Parentage',
      headline: 'Hospital delivery and post-birth travel documentation',
      duration: 'Delivery · Hospital Discharge',
      copy: 'Prepare hospital and post-birth documentation smoothly as you welcome your child and prepare for safe departure.',
      safeguards: [
        'Coordinated hospital delivery protocols with private room accommodation',
        'Expedited consular paperwork, legal parentage orders, and birth registration',
        'Seamless departure coordination to return home safely with your newborn',
      ],
      highlightBadge: 'Global Recognition',
      highlightMetric: 'Parentage Secured',
      highlightDetail: 'Comprehensive legal documentation and passport processing coordinated for your child.',
    },
  ];

  return `${head}
${header}
<main id="main-content">
  <!-- SECTION 1: HERO -->
  <section class="relative lg:min-h-[80svh] flex flex-col lg:flex-row lg:items-center overflow-hidden bg-[#E4EEEC] border-b border-[#C5D8D7] pt-20 lg:pt-20">
    <div id="hero-media" class="relative h-[280px] sm:h-[360px] w-full overflow-hidden lg:overflow-visible lg:h-auto lg:w-auto lg:inset-0 lg:absolute will-change-transform">
      ${pictureTag({
        base: 'hero-family',
        alt: 'A classy Nigerian mother and father in ivory and deep teal attire smiling together as they cradle their newborn baby',
        width: 1920,
        height: 1080,
        className: 'hero-blended-img w-full h-full object-cover object-[84%_12%] scale-[1.08] lg:scale-100 lg:object-right-top',
        eager: true,
        sizes: '100vw',
      })}
      <div class="hero-gradient-overlay hero-blended-overlay absolute inset-0 pointer-events-none" aria-hidden="true"></div>
    </div>

    <div class="zizo-container relative z-10 pt-2 pb-12 lg:pt-28 lg:pb-24">
      <div class="max-w-xl xl:max-w-2xl space-y-5 text-[#17191A]">
        <p class="hero-enter hero-delay-1 text-[length:var(--fs-small)] uppercase tracking-[0.14em] text-[#17645F] font-semibold">
          Donor and Surrogacy · Lagos, Nigeria
        </p>
        <h1 class="hero-enter hero-delay-2 display text-[#17191A] max-w-2xl">
          Every family deserves a path to parenthood.
        </h1>
        <p class="hero-enter hero-delay-3 text-[length:var(--fs-body)] text-[#2E3031] max-w-xl leading-relaxed">
          Safe fertility brand that creates families across borders, with expert legal and medical coordination, compassionate, personal care at every step.
        </p>
        <div class="hero-enter hero-delay-4 flex items-center gap-3 flex-wrap sm:flex-nowrap pt-1">
          <a href="/book/" class="btn-primary">Book Consultation</a>
          <a href="/surrogates-donors/become-a-surrogate/" class="btn-secondary">Become Surrogate</a>
        </div>
        <p class="hero-enter hero-delay-4 inline-flex items-center gap-2 text-[length:var(--fs-small)] text-[#5D5E5F] pt-1">
          <i data-lucide="shield-check" class="w-4 h-4 text-[#17645F] shrink-0"></i>
          <span>Confidential. Ethical. Anonymous matching.</span>
        </p>
      </div>
    </div>
  </section>

  <!-- SECTION 2: TRUST STATS & PROGRAMS STRIP -->
  <section class="bg-[#FAF9F6] border-b border-[#E1E0DD]">
    <div class="zizo-container">
      <div class="grid grid-cols-1 ${gridColsClass} divide-y md:divide-y-0 md:divide-x divide-[#E1E0DD]">
        ${stats
          .map(
            (s) => `<div class="py-8 md:px-6 first:md:pl-0 last:md:pr-0 reveal">
          <p class="font-display text-[clamp(1.65rem,2.4vw,2.25rem)] font-medium text-[#17191A] tabular-nums leading-tight mb-1.5 whitespace-nowrap">${escapeHtml(s.value)}</p>
          <p class="text-[length:var(--fs-small)] text-[#5D5E5F]">${escapeHtml(s.label)}</p>
        </div>`
          )
          .join('')}
        ${
          hasGoogleReview
            ? (() => {
                const starsSvg = Array.from({ length: 5 })
                  .map(
                    () =>
                      `<svg class="w-4 h-4 text-[#E5A93B] fill-current shrink-0" viewBox="0 0 24 24" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`
                  )
                  .join('');
                const googleIcon = `<svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"/><path fill="#34A853" d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.22 1.18-3.24 0-5.99-2.19-6.97-5.13H1.03v3.14C3.06 21.2 7.22 24 12 24Z"/><path fill="#FBBC05" d="M5.03 14.04A7.18 7.18 0 0 1 4.65 12c0-.71.13-1.4.38-2.04V6.82H1.03A11.98 11.98 0 0 0 0 12c0 1.94.46 3.77 1.03 5.18l4-3.14Z"/><path fill="#EA4335" d="M12 4.75c1.8 0 3.41.62 4.68 1.84l3.51-3.51C18.07 1.19 15.3 0 12 0 7.22 0 3.06 2.8 1.03 6.82l4 3.14C6.01 7.02 8.76 4.75 12 4.75Z"/></svg>`;
                const countLabel = googleCountRaw || 'Verified Google Reviews';
                const inner = `
                  <div class="flex items-center gap-2.5 mb-1.5">
                    <span class="font-display text-[clamp(1.65rem,2.4vw,2.25rem)] font-medium text-[#17191A] tabular-nums leading-tight">${escapeHtml(googleRatingRaw)}</span>
                    <span class="inline-flex items-center gap-0.5" aria-label="${escapeHtml(googleRatingRaw)} out of 5 stars">${starsSvg}</span>
                    ${googleIcon}
                  </div>
                  <p class="text-[length:var(--fs-small)] text-[#5D5E5F]">
                    <span class="font-medium text-[#17191A]">${escapeHtml(countLabel)}</span>${googleUrlRaw ? ' · <span class="text-[#17645F] underline underline-offset-4 group-hover:text-[#12504C]">View on Google &rarr;</span>' : ''}
                  </p>`;
                return googleUrlRaw
                  ? `<a href="${escapeHtml(googleUrlRaw)}" target="_blank" rel="noopener noreferrer" class="group block py-8 md:px-6 last:md:pr-0 reveal hover:bg-[#F2F4F0]/50 transition-colors">${inner}</a>`
                  : `<div class="py-8 md:px-6 last:md:pr-0 reveal">${inner}</div>`;
              })()
            : ''
        }
      </div>
    </div>
    <div class="border-t border-[#E1E0DD]">
      <div class="zizo-container py-6">
        <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          ${sectors
            .map(
              (sec) => `<a href="${escapeHtml(sec.href)}" class="bg-[#E1E0DD] hover:bg-[#d5d4d0] text-[#454748] text-center text-[length:var(--fs-small)] font-medium py-3 px-3 rounded-[var(--radius)] transition-colors whitespace-nowrap">
            ${escapeHtml(sec.label)}
          </a>`
            )
            .join('')}
        </div>
      </div>
    </div>
  </section>

  <!-- SECTION 3: SERVICES (BENTO GRID) -->
  <section class="zizo-section bg-[#FAF9F6]">
    <div class="zizo-container space-y-[var(--space-md)]">
      <div class="flex flex-col md:flex-row md:items-end md:justify-between gap-4 reveal">
        <div>
          <p class="text-[length:var(--fs-small)] uppercase tracking-[0.14em] text-[#5D5E5F] font-medium mb-2">Services</p>
          <h2 class="display text-3xl sm:text-4xl text-[#17191A]">Thoughtful fertility coordination</h2>
        </div>
        <a href="/services/" class="text-[length:var(--fs-small)] font-semibold text-[#17645F] hover:underline underline-offset-4">Explore all services</a>
      </div>

      ${services && services.length > 0 ? `
      <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 items-stretch">
        ${services.map((svc) => `
        <a href="/services/${escapeHtml(svc.slug)}/" class="group block rounded-2xl border border-[#E1E0DD] bg-[#F4F4F2] p-7 sm:p-8 flex flex-col justify-between shadow-sm hover:border-[#8BB2AF] hover:shadow-md transition-all duration-300 reveal">
          <div class="flex items-start justify-between gap-4">
            <span class="w-10 h-10 rounded-full bg-white border border-[#E1E0DD] text-[#17191A] shadow-sm flex items-center justify-center transition-transform duration-700 group-hover:scale-[1.03]">
              <i data-lucide="shield-check" class="w-5 h-5 text-[#17645F]"></i>
            </span>
            <div class="flex items-center gap-2">
              <span class="w-9 h-9 rounded-full bg-white border border-[#E1E0DD] text-[#17645F] inline-flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-300 shadow-sm" aria-hidden="true">
                <i data-lucide="arrow-up-right" class="w-4 h-4 text-[#17645F]"></i>
              </span>
            </div>
          </div>
          <div class="space-y-2 pt-6">
            <h3 class="display text-xl sm:text-2xl text-[#17191A] font-normal leading-tight group-hover:text-[#17645F] transition-colors">${escapeHtml(svc.title)}</h3>
            <p class="text-[length:var(--fs-body)] text-[#5D5E5F] font-normal leading-relaxed">${escapeHtml(svc.short_description || svc.summary || '')}</p>
            ${svc.show_price ? `
            <div class="pt-3 border-t border-[#E1E0DD] flex items-center justify-between text-xs text-[#5D5E5F]">
              <span>Consultation fee: <strong class="text-[#17645F] font-semibold">${svc.price_amount > 0 ? `${escapeHtml(svc.price_currency || 'NGN')} ${Number(svc.price_amount).toLocaleString()}` : 'Free'}</strong></span>
            </div>` : ''}
          </div>
        </a>
        `).join('')}
      </div>
      ` : `
      <div class="rounded-2xl border border-[#E1E0DD] bg-[#F4F4F2] p-8 sm:p-12 text-center max-w-3xl mx-auto space-y-6 reveal">
        <div class="w-14 h-14 rounded-full bg-[#17645F]/10 text-[#17645F] flex items-center justify-center mx-auto">
          <i data-lucide="shield-check" class="w-7 h-7 text-[#17645F]"></i>
        </div>
        <div class="space-y-3">
          <h3 class="display text-2xl sm:text-3xl text-[#17191A]">Private Consultation &amp; Tailored Care Pathways</h3>
          <p class="text-[length:var(--fs-body)] text-[#5D5E5F] max-w-xl mx-auto leading-relaxed">
            Every family journey is unique. Rather than rigid one-size packages, we coordinate confidential gestational surrogacy, egg donor screening, and clinic partnerships tailored to your clinical requirements, legal considerations, and personal values.
          </p>
        </div>
        <div class="pt-2 flex flex-wrap items-center justify-center gap-3">
          <a href="/book/" class="btn-primary">Book Private Consultation</a>
          <a href="/contact/" class="btn-secondary">Speak with a Coordinator</a>
        </div>
      </div>
      `}
    </div>
  </section>

  <!-- SECTION 4: WHY ZIZO -->
  <section class="zizo-section bg-[#FAF9F6] border-t border-[#E1E0DD]">
    <div class="zizo-container">
      <div class="max-w-2xl mb-[var(--space-lg)] reveal">
        <p class="text-[length:var(--fs-small)] uppercase tracking-[0.12em] text-[#5D5E5F] mb-2">Why Zizo</p>
        <h2 class="display">Built on discretion, clinical rigour, and personal warmth</h2>
      </div>

      <div class="divide-y divide-[#E1E0DD] border-y border-[#E1E0DD]">
        ${whyRows
          .map(
            (row) => `<a href="${escapeHtml(row.href)}" class="group block py-7 rounded-[var(--radius)] hover:bg-[#E1E0DD]/40 transition-colors reveal">
          <div class="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
            <span class="md:col-span-1 text-[length:var(--fs-small)] font-medium tabular-nums text-[#5D5E5F]">${row.num}</span>
            <h3 class="md:col-span-4 display text-[#17191A]">${escapeHtml(row.title)}</h3>
            <p class="md:col-span-6 text-[length:var(--fs-body)] text-[#2E3031]">${escapeHtml(row.desc)}</p>
            <div class="md:col-span-1 flex md:justify-end">
              <i data-lucide="move-up-right" class="w-5 h-5 text-[#17191A] group-hover:text-[#17645F] transition-colors"></i>
            </div>
          </div>
        </a>`
          )
          .join('')}
      </div>
    </div>
  </section>

  <!-- SECTION 5: PROCESS (INTERACTIVE STAGE SPOTLIGHT) -->
  <section class="zizo-section bg-[#E1E0DD] text-[#17191A] relative">
    <div class="zizo-container space-y-[var(--space-md)]">
      <!-- Section Header -->
      <div class="max-w-2xl reveal">
        <p class="text-[length:var(--fs-small)] uppercase tracking-[0.14em] text-[#5D5E5F] font-medium mb-2">How It Works</p>
        <h2 class="display text-[length:var(--fs-h2)]">A clear route to parenthood</h2>
        <p class="mt-2 text-[length:var(--fs-body)] text-[#2E3031]">Five transparent, physician-coordinated phases designed to protect every intended parent, donor, and surrogate.</p>
      </div>

      <!-- Interactive Stage Spotlight Container -->
      <div class="reveal space-y-0">
        <!-- Stage Tabs Header -->
        <div role="tablist" data-process-tablist aria-label="Surrogacy and donor journey stages" class="flex items-center gap-1.5 overflow-x-auto pb-0 border-b border-[#C8C7C3] scrollbar-none">
          ${processSteps
            .map(
              (st, idx) => `<button
            type="button"
            role="tab"
            id="stage-tab-${idx}"
            aria-selected="${idx === 0 ? 'true' : 'false'}"
            aria-controls="stage-panel-${idx}"
            data-stage-tab="${idx}"
            tabindex="${idx === 0 ? '0' : '-1'}"
            class="stage-tab group relative px-4 sm:px-5 py-3.5 rounded-t-xl transition-all duration-200 flex items-center gap-2.5 shrink-0 whitespace-nowrap text-left ${
              idx === 0
                ? 'bg-[#FAF9F6] text-[#12504C] font-semibold shadow-sm border-t-2 border-t-[#17645F] border-x border-[#E1E0DD]'
                : 'text-[#5D5E5F] hover:text-[#17191A] hover:bg-[#FAF9F6]/50'
            }"
          >
            <span class="stage-tab-badge w-6 h-6 rounded-full flex items-center justify-center text-xs tabular-nums font-semibold transition-colors ${
              idx === 0 ? 'bg-[#17645F] text-[#FAF9F6]' : 'bg-[#8BB2AF]/30 text-[#17191A]'
            }">
              0${st.step}
            </span>
            <span class="text-xs sm:text-sm tracking-tight">${escapeHtml(st.title)}</span>
          </button>`
            )
            .join('')}
        </div>

        <!-- Stage Spotlight Panels -->
        <div class="relative bg-[#FAF9F6] border-x border-b border-[#E1E0DD] rounded-b-2xl shadow-sm overflow-hidden">
          ${processSteps
            .map(
              (st, idx) => `<div
            role="tabpanel"
            id="stage-panel-${idx}"
            aria-labelledby="stage-tab-${idx}"
            data-stage-panel="${idx}"
            class="stage-panel p-6 sm:p-8 lg:p-10 ${idx === 0 ? '' : 'hidden'}"
          >
            <div class="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
              <!-- Left: Editorial Guidance & Safeguards -->
              <div class="lg:col-span-7 space-y-5">
                <div class="flex flex-wrap items-center gap-2.5">
                  <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#8BB2AF]/25 text-[#12504C] text-xs font-semibold uppercase tracking-wider tabular-nums">
                    <span class="w-1.5 h-1.5 rounded-full bg-[#17645F]"></span>
                    Phase 0${st.step} of 05
                  </span>
                  <span class="px-3 py-1 rounded-full bg-[#E1E0DD] text-[#5D5E5F] text-xs font-medium">${escapeHtml(st.duration)}</span>
                </div>

                <div class="space-y-2">
                  <h3 class="display text-[length:var(--fs-h2)] leading-tight text-[#17191A]">${escapeHtml(st.headline)}</h3>
                  <p class="text-[length:var(--fs-body)] text-[#2E3031] leading-relaxed max-w-2xl">${escapeHtml(st.copy)}</p>
                </div>

                <div class="pt-2 space-y-2.5">
                  <p class="text-xs font-semibold uppercase tracking-wider text-[#5D5E5F]">Key Safeguards in this Stage:</p>
                  <ul class="space-y-2 text-[length:var(--fs-small)] text-[#2E3031]">
                    ${st.safeguards
                      .map(
                        (item) => `<li class="flex items-start gap-2.5">
                      <i data-lucide="check" class="w-4 h-4 text-[#17645F] mt-0.5 shrink-0"></i>
                      <span>${escapeHtml(item)}</span>
                    </li>`
                      )
                      .join('')}
                  </ul>
                </div>

                <div class="pt-3 flex flex-wrap items-center gap-4 border-t border-[#E1E0DD]">
                  <a href="/book/" class="btn-primary">Book Consultation</a>
                  <a href="/intended-parents/how-it-works/" class="text-[length:var(--fs-small)] font-semibold text-[#17645F] hover:underline underline-offset-4 inline-flex items-center gap-1.5">
                    <span>Full process guide</span>
                    <i data-lucide="arrow-right" class="w-3.5 h-3.5"></i>
                  </a>
                </div>
              </div>

              <!-- Right: Bento Spotlight Card -->
              <div class="lg:col-span-5">
                <div class="bg-[#FAF9F6] border border-[#E1E0DD] rounded-2xl p-6 sm:p-7 space-y-5 shadow-sm relative overflow-hidden bg-gradient-to-br from-[#FAF9F6] to-[#E1E0DD]/40">
                  <div class="flex items-center justify-between">
                    <span class="text-xs uppercase tracking-wider font-semibold text-[#12504C] bg-[#8BB2AF]/25 px-3 py-1 rounded-full">${escapeHtml(st.highlightBadge)}</span>
                    <div class="w-10 h-10 rounded-full bg-[#17645F] text-[#FAF9F6] flex items-center justify-center shadow-sm">
                      <i data-lucide="${st.icon}" class="w-5 h-5"></i>
                    </div>
                  </div>

                  <div class="space-y-1.5">
                    <div class="font-display text-2xl font-medium text-[#17191A]">${escapeHtml(st.highlightMetric)}</div>
                    <p class="text-[length:var(--fs-small)] text-[#5D5E5F] leading-relaxed">${escapeHtml(st.highlightDetail)}</p>
                  </div>

                  <div class="pt-4 border-t border-[#E1E0DD] flex items-center gap-2.5 text-xs text-[#2E3031]">
                    <i data-lucide="shield-check" class="w-4 h-4 text-[#17645F] shrink-0"></i>
                    <span>Physician &amp; attorney coordinated at every milestone.</span>
                  </div>
                </div>
              </div>
            </div>
          </div>`
            )
            .join('')}
        </div>
      </div>
    </div>
  </section>

  <!-- SECTION 6: REVIEWS AND TESTIMONIALS (AURA.BUILD MOVING WALL) -->
  <section class="overflow-hidden bg-[#17191A] border-t border-[#FAF9F6]/10 py-24 md:py-28 relative text-[#FAF9F6] surface-dark" id="reviews-section">
    <!-- Ambient Deep Teal Glow & Grid Background -->
    <div class="absolute inset-0 pointer-events-none" aria-hidden="true">
      <div class="absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(23,100,95,0.22),transparent_42%)]"></div>
      <div class="absolute inset-0 bg-[radial-gradient(circle_at_80%_20%,rgba(139,178,175,0.12),transparent_28%)]"></div>
      <div class="absolute inset-0 opacity-[0.04]" style="background-image:
        linear-gradient(rgba(250,249,246,0.08) 1px, transparent 1px),
        linear-gradient(90deg, rgba(250,249,246,0.08) 1px, transparent 1px);
        background-size: 72px 72px;">
      </div>
      <div class="absolute left-1/2 top-0 -translate-x-1/2 w-[850px] h-[340px] bg-[#17645F]/20 blur-[130px] rounded-full"></div>
    </div>

    <div class="z-10 max-w-[1360px] mx-auto px-6 relative">
      <!-- Section Header -->
      <div class="max-w-3xl mx-auto text-center mb-14 md:mb-16 reveal">
        <div class="inline-flex items-center gap-2 px-3.5 py-1 rounded-full border border-[#FAF9F6]/15 bg-[#FAF9F6]/[0.03] text-[11px] uppercase tracking-[0.22em] text-[#8BB2AF] mb-5">
          <span class="w-1.5 h-1.5 rounded-full bg-[#8BB2AF] shadow-[0_0_10px_rgba(139,178,175,0.9)]"></span>
          Stories &amp; Reflections
        </div>

        <h2 class="display text-3xl md:text-5xl font-normal tracking-tight text-[#FAF9F6] mb-4">
          Words from parents and
          <span class="bg-gradient-to-r from-[#FAF9F6] via-[#8BB2AF] to-[#74A29F] bg-clip-text text-transparent">surrogates</span>
        </h2>

        <p class="text-[#FAF9F6]/75 text-sm md:text-[15px] font-light leading-relaxed max-w-2xl mx-auto">
          Genuine reflections from intended parents and gestational carriers supported through our physician-coordinated cross-border pathways.
        </p>
        ${
          avgRating
            ? `<div class="mt-3 inline-flex items-center gap-2 text-xs text-[#8BB2AF] tracking-wider uppercase font-medium">
                <span class="inline-flex text-[#8BB2AF]"><i data-lucide="star" class="w-3.5 h-3.5 fill-current"></i></span>
                <span>${avgRating} out of 5 · ${approvedCount} approved reviews</span>
              </div>`
            : ''
        }
      </div>

      ${featuredReviews.length === 0 ? `
        <!-- Honest Privacy-Compliant Empty State (Zero Fabricated Reviews) -->
        <div class="py-14 px-6 sm:px-12 rounded-2xl border border-[#FAF9F6]/15 bg-[#17191A]/80 text-center max-w-2xl mx-auto space-y-4 reveal">
          <div class="w-12 h-12 rounded-full bg-[#8BB2AF]/20 border border-[#8BB2AF]/30 text-[#8BB2AF] flex items-center justify-center mx-auto" aria-hidden="true">
            <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"/></svg>
          </div>
          <h3 class="display text-xl text-[#FAF9F6]">Patient Journey Confidentiality &amp; Integrity</h3>
          <p class="text-sm text-[#FAF9F6]/80 leading-relaxed font-light">
            Every family-building journey with Zizo is guided with strict medical confidentiality and NDPA privacy compliance. In accordance with clinical ethics, patient reflections from intended parents, surrogates, and egg donors are published strictly after verified journey completion and explicit consent.
          </p>
          <div class="pt-2">
            <a href="/resources/reviews/#write-a-review" class="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#17645F] text-[#FAF9F6] text-xs font-semibold hover:bg-[#12504C] transition-colors shadow-xs">
              Share Your Journey Experience &rarr;
            </a>
          </div>
        </div>
      ` : `
        <!-- Desktop Floating Testimonial Wall (Alternating Up / Down Columns) -->
        <div
          class="hidden md:block testimonial-wall-stage reveal"
          style="mask-image: linear-gradient(180deg, transparent 0%, black 12%, black 88%, transparent 100%); -webkit-mask-image: linear-gradient(180deg, transparent 0%, black 12%, black 88%, transparent 100%);"
        >
          <div class="grid grid-cols-2 lg:grid-cols-3 gap-6 h-[560px] overflow-hidden items-start">
            ${(() => {
              const renderReviewCard = (rev) => {
                const dName = escapeHtml(rev.display_name || 'Anonymous');
                const rName = escapeHtml(rev.role || 'Client');
                const loc = escapeHtml(rev.country ? `${rev.role} · ${rev.country}` : rev.role);
                const starVal = Number(rev.rating || 5).toFixed(1);
                const bText = escapeHtml(rev.body || '');
                const isVerified = Boolean(rev.verified);

                return `
                <article class="rounded-2xl border border-[#FAF9F6]/15 bg-[#17191A]/90 p-6 flex flex-col justify-between space-y-4 shadow-[0_20px_50px_rgba(0,0,0,0.35)] hover:border-[#8BB2AF]/45 transition-colors" tabindex="0" aria-label="Review by ${dName}">
                  <div class="flex items-center justify-between gap-2">
                    <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FAF9F6]/10 border border-[#FAF9F6]/15 text-[10px] uppercase tracking-wider text-[#8BB2AF] font-medium">
                      <i data-lucide="quote" class="w-3 h-3 text-[#8BB2AF]"></i>
                      <span>${rName}</span>
                    </span>
                    <span class="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-[#FAF9F6]/10 text-[10px] text-[#FAF9F6]/90 font-medium tabular-nums">
                      <i data-lucide="star" class="w-3 h-3 text-[#8BB2AF] fill-current"></i>
                      <span>${starVal}</span>
                    </span>
                  </div>
                  <p class="text-sm text-[#FAF9F6]/90 leading-relaxed italic">“${bText}”</p>
                  <div class="pt-3 border-t border-[#FAF9F6]/15 flex items-center justify-between gap-2">
                    <div>
                      <div class="text-xs font-semibold text-[#FAF9F6]">${dName}</div>
                      <div class="text-[11px] text-[#8BB2AF]">${loc}${isVerified ? ' · Verified' : ''}</div>
                    </div>
                    ${isVerified ? `
                      <div class="w-6 h-6 rounded-full bg-[#8BB2AF]/20 text-[#8BB2AF] flex items-center justify-center shrink-0" title="Verified journey completion">
                        <i data-lucide="check" class="w-3.5 h-3.5 text-[#8BB2AF]"></i>
                      </div>
                    ` : ''}
                  </div>
                </article>`;
              };

              const colCount = 3;
              const buckets = [[], [], []];
              if (featuredReviews.length >= colCount) {
                featuredReviews.forEach((rev, idx) => buckets[idx % colCount].push(rev));
                // Rotate so every column with few items still has rich variety
                buckets.forEach((b, idx) => {
                  let step = 1;
                  while (b.length < 3) {
                    b.push(featuredReviews[(idx + step) % featuredReviews.length]);
                    step++;
                  }
                });
              } else {
                for (let c = 0; c < colCount; c++) {
                  for (let i = 0; i < 3; i++) {
                    buckets[c].push(featuredReviews[(c + i) % featuredReviews.length]);
                  }
                }
              }

              const animClasses = ['wall-up', 'wall-down', 'wall-up-slow'];
              const colVisibility = ['', '', 'hidden lg:block'];

              return buckets
                .map((colReviews, colIdx) => {
                  const halfHtml = `<div class="flex flex-col gap-5 pb-5">${colReviews.map(renderReviewCard).join('')}</div>`;
                  return `
                  <div class="testimonial-wall-column relative h-full overflow-hidden ${colVisibility[colIdx]}">
                    <div class="testimonial-wall-track ${animClasses[colIdx]}">
                      ${halfHtml}
                      ${halfHtml}
                    </div>
                  </div>`;
                })
                .join('');
            })()}
          </div>
        </div>

        <!-- Mobile Wall with Real Approved Reviews Only -->
        <div class="block md:hidden testimonial-wall-mobile-scroll">
          <div class="flex gap-4 overflow-x-auto pb-4 pt-1 snap-x snap-mandatory px-1 scrollbar-none">
            ${featuredReviews.map((rev) => {
              const dName = escapeHtml(rev.display_name || 'Anonymous');
              const rName = escapeHtml(rev.role || 'Client');
              const loc = escapeHtml(rev.country ? `${rev.role} · ${rev.country}` : rev.role);
              const starVal = Number(rev.rating || 5).toFixed(1);
              const bText = escapeHtml(rev.body || '');
              const isVerified = Boolean(rev.verified);

              return `
              <article class="w-[290px] sm:w-[320px] shrink-0 snap-center rounded-2xl border border-[#FAF9F6]/15 bg-[#17191A]/80 p-5 flex flex-col justify-between space-y-3" tabindex="0" aria-label="Review by ${dName}">
                <div class="flex items-center justify-between">
                  <span class="text-[10px] uppercase font-bold text-[#8BB2AF] tracking-wider">${rName}</span>
                  <span class="inline-flex items-center gap-1 text-[11px] text-[#FAF9F6] font-mono">
                    <i data-lucide="star" class="w-3 h-3 text-[#8BB2AF] fill-current"></i>
                    <span>${starVal}</span>
                  </span>
                </div>
                <p class="text-xs text-[#FAF9F6]/90 italic leading-relaxed">“${bText}”</p>
                <div class="pt-2 border-t border-[#FAF9F6]/15 flex items-center justify-between">
                  <div>
                    <p class="text-xs font-semibold text-[#FAF9F6]">${dName}</p>
                    <p class="text-[10px] text-[#8BB2AF]">${loc}${isVerified ? ' · Verified' : ''}</p>
                  </div>
                </div>
              </article>`;
            }).join('')}
          </div>
        </div>
      `}

      <!-- Footer navigation links -->
      <div class="flex flex-wrap items-center justify-between gap-4 pt-10 mt-6 border-t border-[#FAF9F6]/10 reveal">
        <a href="/resources/reviews/" class="text-[length:var(--fs-small)] text-[#8BB2AF] hover:text-[#FAF9F6] underline underline-offset-4 transition-colors">Read all stories and reviews</a>
        <a href="/resources/reviews/#write-a-review" class="text-[length:var(--fs-small)] text-[#8BB2AF] hover:text-[#FAF9F6] underline underline-offset-4 transition-colors">Share your experience</a>
      </div>
    </div>
  </section>

  <!-- SECTION 7: FOUNDER SPOTLIGHT (CHIZARAM ATA) -->
  <section class="zizo-section bg-[#FAF9F6] border-t border-[#E1E0DD]">
    <div class="zizo-container !max-w-[1240px] px-4 sm:px-6 lg:px-8">
      <div class="flex flex-col lg:flex-row items-center justify-between gap-8 lg:gap-10 xl:gap-12">
        <!-- Founder Portrait (513px width on xl desktop) -->
        <div class="w-full lg:w-[460px] xl:w-[513px] lg:shrink-0 group rounded-2xl overflow-hidden aspect-[4/5] bg-[#E1E0DD] border border-[#E1E0DD] shadow-sm relative">
          <div class="w-full h-full transition-transform duration-700 group-hover:scale-[1.02]">
            ${pictureTag({
              base: 'founder-chizaram-ata',
              alt: 'Chizaram Ata, Founder and Lead Partner at Zizo Donor and Surrogacy',
              width: 2429,
              height: 2330,
            })}
          </div>
          <!-- Floating Founder Badge -->
          <div class="absolute bottom-4 inset-x-4 z-10 p-4 rounded-xl bg-[#17191A]/85 backdrop-blur-md border border-[#FAF9F6]/15 flex items-center justify-between text-[#FAF9F6]">
            <div>
              <p class="font-display text-base font-medium">Chizaram Ata</p>
              <p class="text-xs text-[#8BB2AF] tracking-wider uppercase">Founder &amp; Lead Partner</p>
            </div>
            <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#17645F]/70 text-[11px] text-[#FAF9F6] border border-[#8BB2AF]/30 tabular-nums">
              <i data-lucide="award" class="w-3.5 h-3.5 text-[#8BB2AF]"></i>
              <span>12+ Years Exp.</span>
            </span>
          </div>
        </div>

        <!-- Founder Story (627px width on xl desktop) -->
        <div class="w-full lg:flex-1 xl:w-[627px] xl:shrink-0 space-y-6">
          <div class="space-y-2">
            <p class="text-xs font-semibold uppercase tracking-[0.2em] text-[#17645F]">Leadership &amp; Vision</p>
            <h2 class="display text-3xl md:text-4xl text-[#17191A] leading-tight">Chizaram Ata</h2>
          </div>

          <div class="space-y-3.5 text-[length:var(--fs-body)] text-[#2E3031] leading-relaxed">
            <p>
              At the heart of Zizo is <strong>Chizaram Ata</strong>, a visionary leader with over 12 years of specialized experience in reproductive healthcare and women’s health. Her passion for connecting intended parents with vetted gestational surrogates and egg donors is matched only by her dedication to providing guidance, confidentiality, and unwavering support every step of the way.
            </p>
            <p>
              Chizaram brings a calming presence and a firm structure to every case we manage. Her hands-on approach ensures that every intended parent, surrogate, and donor is treated not just with care, but with dignity, respect, privacy, and consistent communication from the initial consultation through postpartum homecoming.
            </p>
          </div>

          <!-- Licenses & Professional Accreditations Grid -->
          <div class="pt-2 space-y-4">
            <div class="space-y-2.5">
              <p class="text-xs font-semibold uppercase tracking-[0.16em] text-[#5D5E5F]">
                Licenses &amp; Professional Accreditations
              </p>
              <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                ${founderLicenses.map((lic) => `
                <div class="group flex flex-col items-center justify-center p-3 rounded-xl bg-white border border-[#E1E0DD] shadow-xs hover:border-[#17645F]/40 hover:shadow-sm transition-all text-center" title="${escapeHtml(lic.name)}">
                  <div class="w-9 h-9 rounded-lg bg-[#FAF9F6] border border-[#E1E0DD] flex items-center justify-center mb-2 group-hover:bg-[#17645F]/10 group-hover:border-[#17645F]/20 transition-colors">
                    ${lic.svg}
                  </div>
                  <span class="font-display font-semibold text-xs text-[#17191A] tracking-wider group-hover:text-[#17645F] transition-colors leading-tight">
                    ${lic.acronym}
                  </span>
                  <span class="text-[10px] text-[#5D5E5F] font-medium tracking-tight mt-0.5 leading-snug">
                    ${lic.badge}
                  </span>
                </div>
                `).join('')}
              </div>
            </div>

            <!-- Read More About Her Button -->
            <div class="pt-1">
              <a href="/about/" class="btn-primary">
                Read More About Her
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>

  <!-- SECTION 8: FROM THE BLOG -->
  <section class="zizo-section bg-[#FAF9F6] border-t border-[#E1E0DD]">
    <div class="zizo-container space-y-[var(--space-md)]">
      <div class="flex flex-col md:flex-row md:items-end md:justify-between gap-4 reveal">
        <div>
          <p class="text-[length:var(--fs-small)] uppercase tracking-[0.12em] text-[#5D5E5F] mb-2">From the Journal</p>
          <h2 class="display">Guidance for your family journey</h2>
        </div>
        <a href="/resources/blog/" class="text-[length:var(--fs-small)] font-semibold text-[#17645F] hover:underline underline-offset-4">Read all articles</a>
      </div>

      ${posts && posts.length > 0 ? `
      <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
        ${posts
          .slice(0, 3)
          .map(
            (post) => `<article class="border border-[#E1E0DD] rounded-[var(--radius)] overflow-hidden bg-[#FAF9F6] flex flex-col justify-between reveal">
          <a href="/resources/blog/${escapeHtml(post.slug)}/" class="block aspect-[16/10] bg-[#E1E0DD] overflow-hidden">
            <img src="${escapeHtml(post.featured_image_url || '/assets/img/blog-default-1920w.webp')}" alt="${escapeHtml(post.featured_image_alt || post.title)}" width="1200" height="750" loading="lazy" decoding="async" class="w-full h-full object-cover" />
          </a>
          <div class="p-6 flex-1 flex flex-col justify-between gap-4">
            <div class="space-y-2.5">
              <div class="flex items-center gap-2 text-xs text-[#5D5E5F]">
                <span>${escapeHtml(post.category_name || 'Guide')}</span>
                <span aria-hidden="true">·</span>
                <span>${Number(post.reading_minutes || 3)} min read</span>
              </div>
              <h3 class="display text-[length:var(--fs-h3)]">
                <a href="/resources/blog/${escapeHtml(post.slug)}/" class="hover:text-[#17645F] transition-colors">${escapeHtml(post.title)}</a>
              </h3>
              <p class="text-[length:var(--fs-small)] text-[#2E3031]">${escapeHtml(post.excerpt)}</p>
            </div>
            <a href="/resources/blog/${escapeHtml(post.slug)}/" class="text-[length:var(--fs-small)] font-semibold text-[#17645F] hover:underline underline-offset-4">Read article</a>
          </div>
        </article>`
          )
          .join('')}
      </div>` : `
      <div class="rounded-2xl border border-[#E1E0DD] bg-[#F4F4F2] p-8 sm:p-10 text-center max-w-2xl mx-auto space-y-4 reveal">
        <div class="w-12 h-12 rounded-full bg-[#17645F]/10 text-[#17645F] flex items-center justify-center mx-auto">
          <i data-lucide="book-open" class="w-6 h-6 text-[#17645F]"></i>
        </div>
        <div class="space-y-2">
          <h3 class="display text-xl sm:text-2xl text-[#17191A]">Clinical Journal &amp; Guides in Preparation</h3>
          <p class="text-[length:var(--fs-small)] text-[#5D5E5F] leading-relaxed">
            Our reproductive and legal coordination team is drafting in-depth educational guides covering screening standards, parental order legalities, and cross-border timelines.
          </p>
        </div>
        <div class="pt-2">
          <a href="/book/" class="btn-primary">Schedule a Consultation</a>
        </div>
      </div>
      `}
    </div>
  </section>

  <!-- SECTION 9: FAQ (ZELLA SALON INSPIRED INTERACTIVE ACCORDION & FILTER) -->
  ${(() => {
    const displayFaqs = homeFaqs && homeFaqs.length > 0 ? homeFaqs.slice(0, 8) : [];
    if (displayFaqs.length === 0) {
      return `
  <section id="faq" aria-labelledby="faq-section-heading" class="zizo-section bg-[#FAF9F6] border-t border-[#E1E0DD] py-20 text-[#202020]">
    <div class="zizo-container max-w-3xl">
      <div class="rounded-2xl border border-[#E1E0DD] bg-[#F4F4F2] p-8 sm:p-12 text-center space-y-6 shadow-xs reveal">
        <div class="w-14 h-14 rounded-full bg-[#17645F]/10 text-[#17645F] flex items-center justify-center mx-auto">
          <i data-lucide="help-circle" class="w-7 h-7 text-[#17645F]"></i>
        </div>
        <div class="space-y-3">
          <p class="text-xs font-semibold uppercase tracking-[0.2em] text-[#17645F]">Questions &amp; Answers</p>
          <h2 id="faq-section-heading" class="display text-2xl sm:text-4xl text-[#17191A]">Frequently Asked Questions</h2>
          <p class="text-sm sm:text-base text-[#5D5E5F] leading-relaxed max-w-xl mx-auto">
            Our care team is compiling verified clinical and intake answers. If you have questions regarding donor screening, surrogate health criteria, legal protections, or timeline estimates, we invite you to speak directly with a coordinator.
          </p>
        </div>
        <div class="flex flex-wrap items-center justify-center gap-3 pt-2">
          <a href="/book/" class="btn-primary">Book Consultation</a>
          <a href="/contact/" class="btn-secondary">Contact Coordination Team</a>
        </div>
      </div>
    </div>
  </section>`;
    }

    const faqCategories = ['All', ...Array.from(new Set(displayFaqs.map((f) => f.audience || 'General')))];

    return `
  <section id="faq" aria-labelledby="faq-section-heading" class="zizo-section bg-[#FAF9F6] border-t border-[#E1E0DD] py-20 md:py-24 text-[#202020]">
    <div class="zizo-container">
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start" data-home-faq>
        <!-- Left Column: Sticky Title, Description, Categories, and CTAs -->
        <div class="lg:col-span-5 lg:sticky lg:top-28 space-y-6">
          <div>
            <p class="text-xs font-semibold uppercase tracking-[0.2em] text-[#17645F] mb-2">Questions &amp; Answers</p>
            <h2 id="faq-section-heading" class="display text-3xl md:text-5xl font-medium text-[#17191A] leading-tight text-balance">Common questions, answered clearly</h2>
            <p class="mt-4 text-sm md:text-base text-[#2E3031]/80 leading-relaxed max-w-md">Information shared here is general guidance and not medical or legal advice.</p>
          </div>

          <!-- Category Filter Tabs -->
          <div role="tablist" aria-label="Filter frequently asked questions" class="flex flex-wrap gap-2 pt-1">
            ${faqCategories
              .map(
                (cat, idx) => `
            <button
              type="button"
              role="tab"
              id="faq-cat-tab-${idx}"
              aria-selected="${idx === 0 ? 'true' : 'false'}"
              tabindex="${idx === 0 ? '0' : '-1'}"
              data-faq-tab="${escapeHtml(cat)}"
              class="faq-cat-tab px-3.5 py-2 rounded-md text-xs font-medium transition-all duration-200 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#17645F] ${
                idx === 0
                  ? 'bg-[#17645F] text-[#FAF9F6] font-semibold shadow-xs'
                  : 'bg-[#FAF9F6] border border-[#E1E0DD] text-[#2E3031]/80 hover:border-[#17645F]/50 hover:text-[#17191A]'
              }"
            >
              ${escapeHtml(cat)}
            </button>`
              )
              .join('')}
          </div>

          <!-- Action Links -->
          <div class="pt-4 border-t border-[#E1E0DD] flex flex-wrap items-center gap-4">
            <a href="/book/" class="btn-primary">Book Consultation</a>
            <a href="/resources/faq/" class="inline-flex items-center gap-1.5 text-xs font-semibold text-[#17191A] hover:text-[#17645F] transition-colors whitespace-nowrap">
              <span>See all FAQs</span>
              <i data-lucide="arrow-right" class="w-3.5 h-3.5"></i>
            </a>
          </div>
        </div>

        <!-- Right Column: Accordion Container -->
        <div class="lg:col-span-7">
          <div class="bg-[#FAF9F6] rounded-2xl border border-[#E1E0DD] divide-y divide-[#E1E0DD] shadow-xs overflow-hidden" data-faq-accordion-container>
            ${displayFaqs
              .map((faq, idx) => {
                const isOpen = idx === 0;
                const panelId = `home-faq-panel-${idx}`;
                const triggerId = `home-faq-btn-${idx}`;
                const category = faq.audience || 'General';

                return `
            <div class="faq-item transition-colors" data-faq-item data-faq-category="${escapeHtml(category)}" data-open="${isOpen ? 'true' : 'false'}">
              <h3>
                <button
                  type="button"
                  id="${triggerId}"
                  class="w-full px-6 py-5 text-left flex items-start justify-between gap-4 hover:bg-[#17191A]/[0.02] transition-colors focus-visible:outline-2 focus-visible:outline-[#17645F]"
                  aria-expanded="${isOpen ? 'true' : 'false'}"
                  aria-controls="${panelId}"
                  data-faq-trigger
                >
                  <div class="space-y-1">
                    <span class="block text-[11px] font-semibold uppercase tracking-[0.14em] text-[#17645F]">
                      ${escapeHtml(category)}
                    </span>
                    <span class="block font-display text-lg md:text-xl font-medium text-[#17191A] leading-snug">
                      ${escapeHtml(faq.question)}
                    </span>
                  </div>
                  <i
                    data-lucide="chevron-down"
                    class="faq-chevron w-5 h-5 text-[#17645F] shrink-0 mt-2 transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${isOpen ? 'rotate-180' : ''}"
                    aria-hidden="true"
                  ></i>
                </button>
              </h3>
              <div
                id="${panelId}"
                class="faq-panel"
                role="region"
                aria-labelledby="${triggerId}"
                aria-hidden="${isOpen ? 'false' : 'true'}"
              >
                <div class="faq-panel-inner">
                  <div class="px-6 pb-6 pt-0 text-sm md:text-[15px] text-[#2E3031]/85 leading-relaxed max-w-2xl">
                    ${escapeHtml(faq.answer)}
                  </div>
                </div>
              </div>
            </div>`;
              })
              .join('')}
          </div>
        </div>
      </div>
    </div>
  </section>`;
  })()}

  <!-- SECTION 10: CONTACT CTA -->
  ${renderClosingCta({ whatsappHref })}
</main>
${renderFooter({ settings, services })}
`;
}
