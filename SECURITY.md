# Security policy

This policy explains supported ELOQUEST versions, how you can report vulnerabilities privately, and what falls within our security scope.

## Supported versions

We apply security fixes to the `main` branch and the active deployment on the [ELOQUEST production site](https://eloquest.hasielhassan.com).

| Version | Supported |
| --- | --- |
| 1.0.x | Yes |
| < 1.0 | No |

## Reporting a vulnerability

Do not disclose security vulnerabilities in public GitHub issues, pull requests, or discussions. Report potential vulnerabilities privately through one of these channels:

1. **GitHub Private Vulnerability Reporting (preferred)**: Submit a report on the [ELOQUEST Security Advisories page](https://github.com/hasielhassan/ELOQUEST/security/advisories/new) (or navigate to **Security → Advisories → Report a vulnerability**).
2. **Email**: Send details to `privacy@hasielhassan.com` with the subject line `[ELOQUEST Security] short_summary`.

Include the following details in your report:

- A clear description of the vulnerability and affected components: client Progressive Web App (PWA), Cloudflare Worker API, D1 persistence, or `MatchRoom` Durable Object.
- Minimal reproduction steps or a proof of concept.
- Your assessment of the potential impact.

## Scope

The security boundary covers ELOQUEST client storage, authentication, edge authorization, and multiplayer session integrity.

### In scope

- Authentication and session security: Google Identity Services (GIS) ID-token verification, session cookies, and session revocation.
- Authorization and access control: Cloudflare Worker API endpoints and `MatchRoom` WebSocket seat or move authority.
- Input validation and web hardening: injection, cross-site scripting (XSS), cross-site request forgery (CSRF), Content Security Policy (CSP), and JSON backup import handling.
- Privacy guarantees: zero personally identifiable information (PII) storage commitments and Internet Protocol (IP) privacy in multiplayer rooms.

### Out of scope

- Denial-of-service or volume flooding against free-tier infrastructure.
- Vulnerabilities requiring physical access to an unlocked device or compromised browser extensions.
- Publicly disclosed findings without a viable exploit path.

## Response expectations

We follow a predictable timeline for every private security report.

- **Acknowledgement**: We confirm receipt within 3 business days.
- **Triage and status update**: We share severity classification and a remediation plan within 7 business days.
- **Coordinated disclosure**: After we verify and deploy a fix, we coordinate public disclosure and credit reporters who opt in.
