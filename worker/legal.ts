/**
 * Server-rendered standalone HTML pages for /privacy and /terms.
 * Crawler-friendly (zero JS required) for Google OAuth verification and direct visitors,
 * built from the exact same shared bilingual content used inside the offline PWA.
 */

import {
  getPrivacyPolicy,
  getTermsOfService,
  OPEN_SOURCE_LICENSES,
  type LegalDocument,
} from '../src/core/legal/legalContent';
import type { Locale } from '../src/core/storage/types';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderLegalHtml(
  doc: LegalDocument,
  kind: 'privacy' | 'terms',
  locale: Locale,
): string {
  const otherLocale: Locale = locale === 'en' ? 'es' : 'en';
  const otherLabel = otherLocale === 'es' ? 'Español' : 'English';
  const otherDocPath = kind === 'privacy' ? '/terms' : '/privacy';
  const otherDocLabel =
    kind === 'privacy'
      ? locale === 'es'
        ? 'Términos de Servicio'
        : 'Terms of Service'
      : locale === 'es'
        ? 'Política de Privacidad'
        : 'Privacy Policy';

  const sectionsHtml = doc.sections
    .map((sec) => {
      const paras = sec.paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('');
      const bullets = sec.bullets
        ? `<ul>${sec.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul>`
        : '';
      return `<section><h2>${escapeHtml(sec.heading)}</h2>${paras}${bullets}</section>`;
    })
    .join('');

  const ossHtml =
    kind === 'terms'
      ? `<section><h2>${locale === 'es' ? 'Licencias de Código Abierto' : 'Open-Source Licenses'}</h2><ul>${OPEN_SOURCE_LICENSES.map(
          (item) =>
            `<li><strong>${escapeHtml(item.name)}</strong> (${escapeHtml(item.license)}) — ${escapeHtml(item.notes[locale])} <a href="${escapeHtml(item.url)}" rel="noopener noreferrer">${escapeHtml(item.url)}</a></li>`,
        ).join('')}</ul></section>`
      : '';

  return `<!doctype html>
<html lang="${locale}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(doc.title)}</title>
  <style>
    :root {
      color-scheme: light;
      --bg: #f8faf8;
      --card: #ffffff;
      --forest: #365949;
      --forest-deep: #1f3b2f;
      --coral: #dc745e;
      --text: #1a2c24;
      --muted: #52685e;
      --border: #dbe4df;
    }
    body {
      margin: 0;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.65;
    }
    header {
      background: linear-gradient(155deg, var(--forest) 0%, var(--forest-deep) 100%);
      color: #f7faf8;
      padding: 28px 20px;
    }
    .wrap { max-width: 820px; margin: 0 auto; }
    .topbar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 12px;
      margin-bottom: 18px;
    }
    .brand { font-weight: 800; font-size: 1.25rem; letter-spacing: -0.02em; color: #fff; text-decoration: none; }
    .brand span { color: #f0927d; }
    .nav { display: flex; gap: 10px; flex-wrap: wrap; }
    .pill {
      display: inline-block;
      padding: 6px 14px;
      border-radius: 999px;
      border: 1px solid rgba(255,255,255,0.35);
      color: #fff;
      text-decoration: none;
      font-size: 0.85rem;
      font-weight: 600;
    }
    .pill:hover { background: rgba(255,255,255,0.14); }
    h1 { margin: 0 0 8px; font-size: 1.85rem; line-height: 1.2; }
    .meta { font-size: 0.85rem; opacity: 0.85; }
    main { padding: 28px 20px 56px; }
    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 22px;
      padding: 28px;
      box-shadow: 0 8px 24px rgba(22,41,33,0.06);
    }
    .subtitle { color: var(--muted); font-size: 1rem; margin-top: 0; padding-bottom: 16px; border-bottom: 1px solid var(--border); }
    section { margin-top: 22px; }
    h2 { font-size: 1.15rem; color: var(--forest-deep); margin: 0 0 8px; }
    p, li { color: #2b3f36; font-size: 0.96rem; }
    ul { padding-left: 20px; }
    li { margin-bottom: 6px; }
    a { color: var(--forest); }
  </style>
</head>
<body>
  <header>
    <div class="wrap">
      <div class="topbar">
        <a class="brand" href="/">ELO<span>QUEST</span></a>
        <div class="nav">
          <a class="pill" href="${otherDocPath}?lang=${locale}">${escapeHtml(otherDocLabel)}</a>
          <a class="pill" href="/${kind}?lang=${otherLocale}">${escapeHtml(otherLabel)}</a>
          <a class="pill" href="/">${locale === 'es' ? '← Volver a la App' : '← Back to App'}</a>
        </div>
      </div>
      <h1>${escapeHtml(doc.title)}</h1>
      <div class="meta">${locale === 'es' ? 'Fecha de vigencia' : 'Effective Date'}: ${escapeHtml(doc.effectiveDate)}</div>
    </div>
  </header>
  <main>
    <div class="wrap">
      <article class="card">
        <p class="subtitle">${escapeHtml(doc.subtitle)}</p>
        ${sectionsHtml}
        ${ossHtml}
      </article>
    </div>
  </main>
</body>
</html>`;
}

export function handleLegalRoute(request: Request, env: Env, kind: 'privacy' | 'terms'): Response {
  const url = new URL(request.url);
  const langParam = url.searchParams.get('lang');
  const acceptLang = request.headers.get('Accept-Language') ?? '';
  const locale: Locale =
    langParam === 'es' || (!langParam && acceptLang.toLowerCase().startsWith('es'))
      ? 'es'
      : 'en';
  const contactEmail = env.PRIVACY_CONTACT_EMAIL || 'privacy@hasielhassan.com';
  const doc =
    kind === 'privacy'
      ? getPrivacyPolicy(locale, contactEmail)
      : getTermsOfService(locale, contactEmail);

  return new Response(renderLegalHtml(doc, kind, locale), {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
