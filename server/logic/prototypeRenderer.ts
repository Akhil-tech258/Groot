import {
  getColorPreset,
  getTemplateMeta,
  type ColorPresetId,
  type PrototypeMenuItem,
  type PrototypeTemplateId,
} from './prototypeTemplates.ts';

// Strict allowlist of public business fields only. Never add Groot notes, stage, messages, or owner info here.
export interface PrototypePublicLead {
  name: string;
  category: string;
  area: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
}

export interface PrototypeBuildSpec {
  templateId: PrototypeTemplateId;
  colorPreset: ColorPresetId;
  tagline: string;
  aboutText: string;
  items: PrototypeMenuItem[];
  openingHours: string;
}

export interface PrototypeFileBundle {
  indexHtml: string;
  stylesCss: string;
  scriptJs: string;
  robotsTxt: string;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function safeTelHref(rawPhone: string | null | undefined): string | null {
  if (!rawPhone) return null;
  const trimmed = rawPhone.trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  return `tel:${hasPlus ? '+' : ''}${digits}`;
}

export function safeMailtoHref(rawEmail: string | null | undefined): string | null {
  if (!rawEmail) return null;
  const trimmed = rawEmail.trim();
  if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(trimmed)) return null;
  return `mailto:${trimmed}`;
}

function buildHeroSvg(variant: string): string {
  switch (variant) {
    case 'dining':
      return `<svg viewBox="0 0 480 340" class="art-svg" role="img" aria-label="Placeholder frame for main dining photo">
        <rect x="1" y="1" width="478" height="338" rx="12" fill="var(--surface)" stroke="var(--border)" stroke-width="2"/>
        <circle cx="240" cy="162" r="88" fill="none" stroke="var(--primary)" stroke-width="2"/>
        <circle cx="240" cy="162" r="60" fill="none" stroke="var(--primary)" stroke-width="1.5" stroke-opacity="0.45"/>
        <path d="M126 112v100M118 112v42M134 112v42M354 112v100M354 112c14 14 14 42 0 56" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round"/>
        <text x="240" y="302" text-anchor="middle" fill="var(--muted)" font-size="13" font-family="system-ui, sans-serif">Photo placeholder: Dining table &amp; signature dish</text>
      </svg>`;
    case 'stay':
      return `<svg viewBox="0 0 480 340" class="art-svg" role="img" aria-label="Placeholder frame for guest room photo">
        <rect x="1" y="1" width="478" height="338" rx="12" fill="var(--surface)" stroke="var(--border)" stroke-width="2"/>
        <path d="M120 248V154c0-52 54-92 120-92s120 40 120 92v94" fill="none" stroke="var(--primary)" stroke-width="2"/>
        <rect x="164" y="176" width="152" height="72" rx="6" fill="none" stroke="var(--accent)" stroke-width="2"/>
        <path d="M180 176v-20h120v20M96 248h288" fill="none" stroke="var(--primary)" stroke-width="1.8" stroke-linecap="round"/>
        <text x="240" y="302" text-anchor="middle" fill="var(--muted)" font-size="13" font-family="system-ui, sans-serif">Photo placeholder: Property exterior or guest room</text>
      </svg>`;
    case 'roastery':
      return `<svg viewBox="0 0 480 340" class="art-svg" role="img" aria-label="Placeholder frame for cafe bar photo">
        <rect x="1" y="1" width="478" height="338" rx="12" fill="var(--surface)" stroke="var(--border)" stroke-width="2"/>
        <rect x="166" y="138" width="128" height="96" rx="10" fill="none" stroke="var(--primary)" stroke-width="2"/>
        <path d="M294 156h24c18 0 18 44 0 44h-24M132 248h216" fill="none" stroke="var(--primary)" stroke-width="2" stroke-linecap="round"/>
        <path d="M204 114c0-18 14-18 14-36M238 114c0-18 14-18 14-36" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round"/>
        <text x="240" y="302" text-anchor="middle" fill="var(--muted)" font-size="13" font-family="system-ui, sans-serif">Photo placeholder: Coffee bar &amp; morning light</text>
      </svg>`;
    case 'studio':
      return `<svg viewBox="0 0 480 340" class="art-svg" role="img" aria-label="Placeholder frame for studio photo">
        <rect x="1" y="1" width="478" height="338" rx="12" fill="var(--surface)" stroke="var(--border)" stroke-width="2"/>
        <rect x="174" y="64" width="132" height="184" rx="66" fill="none" stroke="var(--primary)" stroke-width="2"/>
        <rect x="192" y="82" width="96" height="148" rx="48" fill="none" stroke="var(--accent)" stroke-width="1.5" stroke-opacity="0.7"/>
        <path d="M132 248h216" fill="none" stroke="var(--primary)" stroke-width="1.8" stroke-linecap="round"/>
        <text x="240" y="302" text-anchor="middle" fill="var(--muted)" font-size="13" font-family="system-ui, sans-serif">Photo placeholder: Studio interior &amp; styling work</text>
      </svg>`;
    case 'care':
      return `<svg viewBox="0 0 480 340" class="art-svg" role="img" aria-label="Placeholder frame for clinic photo">
        <rect x="1" y="1" width="478" height="338" rx="12" fill="var(--surface)" stroke="var(--border)" stroke-width="2"/>
        <rect x="150" y="76" width="180" height="172" rx="16" fill="none" stroke="var(--primary)" stroke-width="2"/>
        <path d="M240 118v88M196 162h88" fill="none" stroke="var(--accent)" stroke-width="6" stroke-linecap="round"/>
        <text x="240" y="302" text-anchor="middle" fill="var(--muted)" font-size="13" font-family="system-ui, sans-serif">Photo placeholder: Clinic reception &amp; care space</text>
      </svg>`;
    default:
      return `<svg viewBox="0 0 480 340" class="art-svg" role="img" aria-label="Placeholder frame for business photo">
        <rect x="1" y="1" width="478" height="338" rx="12" fill="var(--surface)" stroke="var(--border)" stroke-width="2"/>
        <rect x="92" y="86" width="196" height="148" rx="8" fill="none" stroke="var(--primary)" stroke-width="2"/>
        <rect x="242" y="114" width="146" height="134" rx="8" fill="var(--bg)" stroke="var(--accent)" stroke-width="2"/>
        <path d="M126 130h86M126 158h64" fill="none" stroke="var(--primary)" stroke-width="1.8" stroke-linecap="round"/>
        <text x="240" y="302" text-anchor="middle" fill="var(--muted)" font-size="13" font-family="system-ui, sans-serif">Photo placeholder: Storefront or featured work</text>
      </svg>`;
  }
}

function buildGallerySlotSvg(label: string, index: number): string {
  const safeLabel = escapeHtml(label);
  const shape =
    index === 0
      ? '<rect x="108" y="64" width="144" height="96" rx="8" fill="none" stroke="var(--primary)" stroke-width="1.6" stroke-opacity="0.55"/>'
      : index === 1
        ? '<circle cx="180" cy="112" r="52" fill="none" stroke="var(--accent)" stroke-width="1.6" stroke-opacity="0.65"/>'
        : '<path d="M118 152l56-68 42 48 24-28 42 48z" fill="none" stroke="var(--primary)" stroke-width="1.6" stroke-opacity="0.55" stroke-linejoin="round"/>';

  return `<figure class="gallery-slot">
    <svg viewBox="0 0 360 220" role="img" aria-label="Photo placeholder: ${safeLabel}">
      <rect x="1" y="1" width="358" height="218" rx="10" fill="var(--surface)" stroke="var(--border)" stroke-width="1.5"/>
      ${shape}
    </svg>
    <figcaption>Photo will go here: ${safeLabel}</figcaption>
  </figure>`;
}

export function buildPrototypeStyles(presetId: ColorPresetId): string {
  const p = getColorPreset(presetId);
  return `:root {
  --bg: ${p.bg};
  --surface: ${p.surface};
  --ink: ${p.ink};
  --muted: ${p.muted};
  --primary: ${p.primary};
  --on-primary: ${p.onPrimary};
  --accent: ${p.accent};
  --border: ${p.border};
  --font-serif: Georgia, 'Times New Roman', serif;
  --font-sans: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
}

*, *::before, *::after { box-sizing: border-box; }
html { scroll-behavior: smooth; }
body {
  margin: 0;
  background-color: var(--bg);
  color: var(--ink);
  font-family: var(--font-sans);
  line-height: 1.6;
  padding-top: 40px;
}

/* Fixed preview notice banner */
.preview-banner {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 100;
  min-height: 40px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 6px 20px;
  background-color: var(--primary);
  color: var(--on-primary);
  font-size: 12.5px;
}
.preview-banner strong { font-weight: 600; }
.preview-banner-dismiss {
  background: transparent;
  color: var(--on-primary);
  border: 1px solid rgba(255,255,255,0.4);
  border-radius: 999px;
  padding: 2px 10px;
  font: inherit;
  font-size: 11.5px;
  cursor: pointer;
}
.preview-banner.is-hidden { display: none; }

.container {
  width: min(1080px, 100% - 40px);
  margin: 0 auto;
}

/* Header */
.site-header {
  border-bottom: 1px solid var(--border);
  background-color: var(--bg);
}
.header-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  min-height: 74px;
}
.brand {
  font-family: var(--font-serif);
  font-size: 21px;
  font-weight: 700;
  color: var(--ink);
  text-decoration: none;
  letter-spacing: -0.02em;
}
.site-nav {
  display: flex;
  align-items: center;
  gap: 22px;
}
.site-nav a {
  color: var(--muted);
  text-decoration: none;
  font-size: 14px;
  font-weight: 500;
}
.site-nav a:hover,
.site-nav a:focus-visible { color: var(--primary); }
.menu-toggle {
  display: none;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--ink);
  padding: 6px 12px;
  border-radius: 8px;
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}

/* Hero */
.hero {
  padding: 64px 0 56px;
}
.hero-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.08fr) minmax(0, 0.92fr);
  gap: 44px;
  align-items: center;
}
.hero-centered {
  max-width: 760px;
  margin: 0 auto;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 22px;
}
.eyebrow {
  margin: 0 0 12px;
  font-size: 12.5px;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--accent);
}
.hero h1 {
  margin: 0 0 16px;
  font-family: var(--font-serif);
  font-size: clamp(34px, 5vw, 52px);
  line-height: 1.08;
  letter-spacing: -0.025em;
}
.tagline {
  margin: 0 0 26px;
  font-size: 18px;
  line-height: 1.5;
  color: var(--muted);
  max-width: 46ch;
}
.hero-actions {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}
.btn-primary, .btn-secondary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 0 22px;
  border-radius: 999px;
  font-size: 14px;
  font-weight: 600;
  text-decoration: none;
}
.btn-primary {
  background-color: var(--primary);
  color: var(--on-primary);
}
.btn-secondary {
  background-color: var(--surface);
  color: var(--ink);
  border: 1px solid var(--border);
}
.art-svg {
  width: 100%;
  height: auto;
  display: block;
}

/* Sections */
.band {
  padding: 58px 0;
  border-top: 1px solid var(--border);
}
.band--alt {
  background-color: var(--surface);
}
.section-kicker {
  margin: 0 0 8px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--muted);
}
.section-title {
  margin: 0 0 18px;
  font-family: var(--font-serif);
  font-size: clamp(26px, 3.2vw, 34px);
  line-height: 1.2;
  letter-spacing: -0.02em;
}
.about-copy {
  margin: 0;
  font-size: 16.5px;
  line-height: 1.7;
  color: var(--ink);
  max-width: 66ch;
}

/* Services / Menu rows */
.items-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 42px;
  margin-top: 12px;
}
.item-row {
  padding: 18px 0;
  border-bottom: 1px solid var(--border);
}
.item-top {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 12px;
  margin-bottom: 4px;
}
.item-title {
  margin: 0;
  font-size: 16.5px;
  font-weight: 600;
}
.item-note {
  font-size: 12.5px;
  color: var(--accent);
  font-weight: 600;
  white-space: nowrap;
}
.item-detail {
  margin: 0;
  font-size: 14.5px;
  color: var(--muted);
}

/* Gallery placeholders */
.gallery-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 20px;
  margin-top: 16px;
}
.gallery-slot {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.gallery-slot svg {
  width: 100%;
  height: auto;
  display: block;
}
.gallery-slot figcaption {
  font-size: 12.5px;
  color: var(--muted);
}

/* Contact block */
.contact-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 28px;
  margin-top: 12px;
}
.contact-list {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.contact-item dt {
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--muted);
  margin-bottom: 2px;
}
.contact-item dd {
  margin: 0;
  font-size: 15.5px;
  color: var(--ink);
  word-break: break-word;
}
.contact-item a {
  color: var(--primary);
  text-decoration: underline;
  text-underline-offset: 3px;
}
.hours-card {
  padding: 22px 24px;
  border-radius: 12px;
  background-color: var(--bg);
  border: 1px solid var(--border);
}
.band:not(.band--alt) .hours-card {
  background-color: var(--surface);
}
.hours-card h3 {
  margin: 0 0 8px;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink);
}
.hours-card p {
  margin: 0;
  font-size: 15px;
  color: var(--muted);
  white-space: pre-wrap;
}

/* Footer */
.site-footer {
  border-top: 1px solid var(--border);
  padding: 26px 0 34px;
  font-size: 13px;
  color: var(--muted);
}
.footer-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}

a:focus-visible, button:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}

@media (max-width: 820px) {
  .hero-grid,
  .contact-grid,
  .items-list { grid-template-columns: 1fr; }
  .gallery-grid { grid-template-columns: 1fr; }
  .menu-toggle { display: inline-flex; }
  .site-nav {
    display: none;
    position: absolute;
    left: 0;
    right: 0;
    top: 114px;
    background-color: var(--bg);
    border-bottom: 1px solid var(--border);
    flex-direction: column;
    align-items: flex-start;
    padding: 16px 20px;
    gap: 14px;
  }
  .site-nav.is-open { display: flex; }
}
`;
}

export function buildPrototypeScript(): string {
  return `(function () {
  var toggle = document.querySelector('[data-menu-toggle]');
  var nav = document.querySelector('[data-site-nav]');
  if (toggle && nav) {
    toggle.addEventListener('click', function () {
      var open = nav.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    nav.querySelectorAll('a').forEach(function (link) {
      link.addEventListener('click', function () {
        nav.classList.remove('is-open');
        toggle.setAttribute('aria-expanded', 'false');
      });
    });
  }
  var banner = document.querySelector('[data-preview-banner]');
  var dismiss = document.querySelector('[data-preview-dismiss]');
  if (banner && dismiss) {
    dismiss.addEventListener('click', function () {
      banner.classList.add('is-hidden');
      document.body.style.paddingTop = '0px';
    });
  }
})();
`;
}

export const ROBOTS_TXT = 'User-agent: *\nDisallow: /\n';

function buildHtmlDocument(
  lead: PrototypePublicLead,
  spec: PrototypeBuildSpec,
  inlined: boolean,
): string {
  const tpl = getTemplateMeta(spec.templateId);
  const safeName = escapeHtml(lead.name.trim() || 'Local Business');
  const safeCategory = escapeHtml(lead.category.trim() || tpl.label);
  const safeArea = lead.area ? escapeHtml(lead.area.trim()) : '';
  const safeAddress = lead.address ? escapeHtml(lead.address.trim()) : '';
  const safeTagline = escapeHtml(spec.tagline.trim());
  const safeAbout = escapeHtml(spec.aboutText.trim());
  const safeHours = escapeHtml(spec.openingHours.trim());
  const safePhone = lead.phone ? escapeHtml(lead.phone.trim()) : '';
  const telHref = safeTelHref(lead.phone);
  const safeEmail = lead.email ? escapeHtml(lead.email.trim()) : '';
  const mailHref = safeMailtoHref(lead.email);

  const itemsHtml = spec.items
    .filter((item) => item.title.trim().length > 0)
    .map(
      (item) => `<article class="item-row">
        <div class="item-top">
          <h3 class="item-title">${escapeHtml(item.title.trim())}</h3>
          ${item.note.trim() ? `<span class="item-note">${escapeHtml(item.note.trim())}</span>` : ''}
        </div>
        ${item.detail.trim() ? `<p class="item-detail">${escapeHtml(item.detail.trim())}</p>` : ''}
      </article>`,
    )
    .join('\n');

  const galleryHtml = tpl.gallerySlots
    .map((slot, index) => buildGallerySlotSvg(slot, index))
    .join('\n');

  const eyebrow = safeArea ? `${safeCategory} in ${safeArea}` : safeCategory;
  const heroArt = buildHeroSvg(tpl.layoutVariant);
  const centeredHero = tpl.layoutVariant === 'studio';

  const heroInner = centeredHero
    ? `<div class="hero-centered">
        <div>
          <p class="eyebrow">${eyebrow}</p>
          <h1>${safeName}</h1>
          <p class="tagline">${safeTagline}</p>
        </div>
        <div class="hero-actions">
          <a class="btn-primary" href="#offerings">${escapeHtml(tpl.ctaLabel)}</a>
          <a class="btn-secondary" href="#contact">Contact details</a>
        </div>
        <div style="width: min(460px, 100%); margin-top: 8px;">${heroArt}</div>
      </div>`
    : `<div class="hero-grid">
        <div>
          <p class="eyebrow">${eyebrow}</p>
          <h1>${safeName}</h1>
          <p class="tagline">${safeTagline}</p>
          <div class="hero-actions">
            <a class="btn-primary" href="#offerings">${escapeHtml(tpl.ctaLabel)}</a>
            <a class="btn-secondary" href="#contact">Contact details</a>
          </div>
        </div>
        <div>${heroArt}</div>
      </div>`;

  const stylesTag = inlined
    ? `<style>${buildPrototypeStyles(spec.colorPreset)}</style>`
    : '<link rel="stylesheet" href="styles.css" />';
  const scriptTag = inlined
    ? `<script>${buildPrototypeScript()}</script>`
    : '<script src="script.js" defer></script>';

  const currentYear = new Date().getFullYear();

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="robots" content="noindex, nofollow, noarchive" />
  <meta name="googlebot" content="noindex, nofollow" />
  <title>${safeName} | Preview</title>
  ${stylesTag}
</head>
<body>
  <div class="preview-banner" data-preview-banner role="region" aria-label="Preview notice">
    <span><strong>Preview</strong>: Draft layout for ${safeName}. Placeholder shapes mark where real photos go.</span>
    <button type="button" class="preview-banner-dismiss" data-preview-dismiss>Hide</button>
  </div>

  <header class="site-header">
    <div class="container header-inner">
      <a class="brand" href="#top">${safeName}</a>
      <button type="button" class="menu-toggle" data-menu-toggle aria-expanded="false" aria-controls="main-nav">Menu</button>
      <nav id="main-nav" class="site-nav" data-site-nav aria-label="Main navigation">
        <a href="#about">About</a>
        <a href="#offerings">${escapeHtml(tpl.itemsHeading)}</a>
        <a href="#gallery">Photos</a>
        <a href="#contact">Contact</a>
      </nav>
    </div>
  </header>

  <main id="top">
    <section class="hero">
      <div class="container">
        ${heroInner}
      </div>
    </section>

    <section id="about" class="band band--alt">
      <div class="container">
        <p class="section-kicker">About</p>
        <h2 class="section-title">Welcome to ${safeName}</h2>
        <p class="about-copy">${safeAbout}</p>
      </div>
    </section>

    <section id="offerings" class="band">
      <div class="container">
        <p class="section-kicker">${safeCategory}</p>
        <h2 class="section-title">${escapeHtml(tpl.itemsHeading)}</h2>
        <div class="items-list">
          ${itemsHtml || '<p class="item-detail">Details will be added with your final list.</p>'}
        </div>
      </div>
    </section>

    <section id="gallery" class="band band--alt">
      <div class="container">
        <p class="section-kicker">Gallery</p>
        <h2 class="section-title">Photos coming soon</h2>
        <div class="gallery-grid">
          ${galleryHtml}
        </div>
      </div>
    </section>

    <section id="contact" class="band">
      <div class="container">
        <p class="section-kicker">Contact</p>
        <h2 class="section-title">Visit or get in touch</h2>
        <div class="contact-grid">
          <dl class="contact-list">
            <div class="contact-item">
              <dt>Address</dt>
              <dd>${safeAddress || safeArea || 'Address to be confirmed'}</dd>
            </div>
            ${safeArea && safeAddress ? `<div class="contact-item"><dt>Area</dt><dd>${safeArea}</dd></div>` : ''}
            <div class="contact-item">
              <dt>Phone</dt>
              <dd>${safePhone && telHref ? `<a href="${escapeHtml(telHref)}">${safePhone}</a>` : 'Phone number to be added'}</dd>
            </div>
            <div class="contact-item">
              <dt>Email</dt>
              <dd>${safeEmail && mailHref ? `<a href="${escapeHtml(mailHref)}">${safeEmail}</a>` : 'Email address to be added'}</dd>
            </div>
          </dl>
          <div class="hours-card">
            <h3>Opening hours</h3>
            <p>${safeHours || 'Hours to be confirmed'}</p>
          </div>
        </div>
      </div>
    </section>
  </main>

  <footer class="site-footer">
    <div class="container footer-inner">
      <span>${safeName}${safeArea ? `, ${safeArea}` : ''}</span>
      <span>${currentYear} | Preview site</span>
    </div>
  </footer>

  ${scriptTag}
</body>
</html>
`;
}

export function renderPrototypeBundle(
  lead: PrototypePublicLead,
  spec: PrototypeBuildSpec,
): PrototypeFileBundle {
  return {
    indexHtml: buildHtmlDocument(lead, spec, false),
    stylesCss: buildPrototypeStyles(spec.colorPreset),
    scriptJs: buildPrototypeScript(),
    robotsTxt: ROBOTS_TXT,
  };
}

export function renderInlinePreviewHtml(
  lead: PrototypePublicLead,
  spec: PrototypeBuildSpec,
): string {
  return buildHtmlDocument(lead, spec, true);
}
