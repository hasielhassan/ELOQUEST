/**
 * Server-rendered standalone HTML pages for /privacy, /terms, /es/privacy, and /es/terms.
 * Crawler-friendly (zero JS required) for Google OAuth verification, search engines,
 * and direct visitors, built from the shared bilingual content used inside the offline PWA.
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

function resolveCanonicalOrigin(request: Request, env: Env): string {
  const configured = env.APP_ORIGIN?.trim();
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      // Fall back to request origin below
    }
  }
  return new URL(request.url).origin;
}

function renderLegalHtml(
  doc: LegalDocument,
  kind: 'privacy' | 'terms',
  locale: Locale,
  origin: string,
): string {
  const otherLocale: Locale = locale === 'en' ? 'es' : 'en';
  const otherLabel = otherLocale === 'es' ? 'Español' : 'English';
  const enUrl = `${origin}/${kind}`;
  const esUrl = `${origin}/es/${kind}`;
  const canonicalUrl = locale === 'es' ? esUrl : enUrl;
  const ogLocale = locale === 'es' ? 'es_ES' : 'en_US';
  const ogAlternate = locale === 'es' ? 'en_US' : 'es_ES';
  const ogImage = `${origin}/og-card.png`;

  const otherDocKind = kind === 'privacy' ? 'terms' : 'privacy';
  const otherDocPath = locale === 'es' ? `/es/${otherDocKind}` : `/${otherDocKind}`;
  const otherDocLabel =
    kind === 'privacy'
      ? locale === 'es'
        ? 'Términos de servicio'
        : 'Terms of service'
      : locale === 'es'
        ? 'Política de privacidad'
        : 'Privacy policy';
  const switchLangPath = otherLocale === 'es' ? `/es/${kind}` : `/${kind}`;
  const homePath = locale === 'es' ? '/es/' : '/';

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
      ? `<section><h2>${
          locale === 'es'
            ? 'Licencias de código abierto, modelos neuronales y datos públicos CC0'
            : 'Open-source licenses, neural models, and CC0 public datasets'
        }</h2><ul>${OPEN_SOURCE_LICENSES.map(
          (item) => {
            const label =
              item.linkLabel?.[locale] ??
              (locale === 'es' ? `Ver proyecto ${item.name}` : `View ${item.name} project`);
            return `<li><strong>${escapeHtml(item.name)}</strong> (${escapeHtml(item.license)}): ${escapeHtml(item.notes[locale])} <a href="${escapeHtml(item.url)}" rel="noopener noreferrer">${escapeHtml(label)}</a>.</li>`;
          },
        ).join('')}</ul></section>`
      : '';

  return `<!doctype html>
<html lang="${locale}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(doc.title)}</title>
  <meta name="description" content="${escapeHtml(doc.subtitle)}" />
  <link rel="icon" href="/favicon.ico" sizes="any" />
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}" />
  <link rel="alternate" hreflang="en" href="${escapeHtml(enUrl)}" />
  <link rel="alternate" hreflang="es" href="${escapeHtml(esUrl)}" />
  <link rel="alternate" hreflang="x-default" href="${escapeHtml(enUrl)}" />
  <meta property="og:type" content="article" />
  <meta property="og:site_name" content="ELOQUEST" />
  <meta property="og:title" content="${escapeHtml(doc.title)}" />
  <meta property="og:description" content="${escapeHtml(doc.subtitle)}" />
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}" />
  <meta property="og:locale" content="${ogLocale}" />
  <meta property="og:locale:alternate" content="${ogAlternate}" />
  <meta property="og:image" content="${escapeHtml(ogImage)}" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(doc.title)}" />
  <meta name="twitter:description" content="${escapeHtml(doc.subtitle)}" />
  <meta name="twitter:image" content="${escapeHtml(ogImage)}" />
  <style>
    :root {
      color-scheme: light;
      --bg: #f4f7f5;
      --card: #ffffff;
      --forest: #365949;
      --forest-deep: #1f3b2f;
      --coral: #f0927d;
      --text: #1a2c24;
      --muted: #53675e;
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
    .brand span { color: var(--coral); }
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
    .pill:focus-visible, a:focus-visible { outline: 2px solid var(--coral); outline-offset: 2px; }
    h1 { margin: 0 0 8px; font-size: 1.85rem; line-height: 1.2; }
    .meta { font-size: 0.85rem; opacity: 0.88; }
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
    a { color: var(--forest-deep); font-weight: 600; }
  </style>
</head>
<body>
  <header>
    <div class="wrap">
      <div class="topbar">
        <a class="brand" href="${homePath}">ELO<span>QUEST</span></a>
        <nav class="nav" aria-label="${locale === 'es' ? 'Navegación legal' : 'Legal navigation'}">
          <a class="pill" href="${otherDocPath}">${escapeHtml(otherDocLabel)}</a>
          <a class="pill" href="${switchLangPath}">${escapeHtml(otherLabel)}</a>
          <a class="pill" href="${homePath}">${locale === 'es' ? '← Volver a la app' : '← Back to app'}</a>
        </nav>
      </div>
      <h1>${escapeHtml(doc.title)}</h1>
      <div class="meta">${locale === 'es' ? 'Fecha de vigencia' : 'Effective date'}: ${escapeHtml(doc.effectiveDate)}</div>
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

export function handleLegalRoute(
  request: Request,
  env: Env,
  kind: 'privacy' | 'terms',
  explicitLocale?: Locale,
): Response {
  const url = new URL(request.url);
  const langParam = url.searchParams.get('lang');
  const acceptLang = request.headers.get('Accept-Language') ?? '';

  let locale: Locale;
  let negotiatedViaHeader = false;
  if (explicitLocale) {
    locale = explicitLocale;
  } else if (langParam === 'es' || langParam === 'en') {
    locale = langParam;
  } else {
    negotiatedViaHeader = true;
    locale = acceptLang.toLowerCase().startsWith('es') ? 'es' : 'en';
  }

  const contactEmail = env.PRIVACY_CONTACT_EMAIL || 'privacy@hasielhassan.com';
  const origin = resolveCanonicalOrigin(request, env);
  const doc =
    kind === 'privacy'
      ? getPrivacyPolicy(locale, contactEmail)
      : getTermsOfService(locale, contactEmail);

  const headers = new Headers({
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'public, max-age=3600',
  });
  if (negotiatedViaHeader) {
    headers.set('Vary', 'Accept-Language');
  }

  return new Response(
    request.method === 'HEAD' ? null : renderLegalHtml(doc, kind, locale, origin),
    {
      status: 200,
      headers,
    },
  );
}
