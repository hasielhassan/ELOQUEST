# Security Policy

## Supported Versions

Security fixes are applied to the `main` branch and the active production deployment at `https://eloquest.hasielhassan.com`.

| Version | Supported |
| ------- | --------- |
| 1.0.x   | Yes       |
| < 1.0   | No        |

## Reporting a Vulnerability

Please **do not** disclose security vulnerabilities in public GitHub issues, pull requests, or discussions.

Instead, report potential vulnerabilities privately through either of these channels:

1. **GitHub Security Advisories (Preferred)**: Open a private vulnerability report via the repository's **Security -> Advisories -> Report a vulnerability** page.
2. **Email**: Send details to `privacy@hasielhassan.com` with the subject line `[ELOQUEST Security] <short summary>`.

Please include:
- A clear description of the vulnerability and affected component(s) (client PWA, Cloudflare Worker API, D1 persistence, or `MatchRoom` Durable Object).
- Minimal steps to reproduce or a proof-of-concept.
- Your assessment of potential impact.

## Scope

In scope:
- Authentication & session security (Google GIS ID-token verification, session cookies, session revocation)
- Authorization & access control (Cloudflare Worker API endpoints, `MatchRoom` WebSocket seat/move authority)
- Input validation, injection, XSS, CSRF, CSP, and backup import handling
- Privacy guarantees (zero-PII storage commitment, IP privacy in multiplayer)

Out of scope:
- Denial-of-service / volume flooding against free-tier infrastructure
- Vulnerabilities requiring physical access to an unlocked user device or compromised browser extensions
- Findings already disclosed publicly without a viable exploit path

## Response Expectations

- **Acknowledgement**: Within 3 business days of receiving a report.
- **Triage & Status Update**: Within 7 business days with severity classification and remediation plan.
- **Coordinated Disclosure**: Once a fix is verified and deployed, we will coordinate public disclosure and credit reporters who wish to be acknowledged.
