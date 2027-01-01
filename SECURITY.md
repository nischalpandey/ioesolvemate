# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in **IOE SolveMate**, please report it responsibly rather than opening a public issue:

1. Avoid sharing exploit details, API keys, or sensitive data in public issues or pull requests.
2. Open a private security advisory on GitHub (via the repository **Security → Advisories → Report a vulnerability** tab) or contact the repository maintainer directly.
3. Include steps to reproduce, affected files/endpoints, and any suggested mitigation.

## Security Practices in This Repository

- **Server-Side API Keys**: `GEMINI_API_KEY` is read exclusively by the Express backend (`server.ts`) via `process.env.GEMINI_API_KEY` and must never be exposed in client bundles (`VITE_*`) or committed to `.env.example`.
- **Payload & Input Handling**: API routes enforce JSON error responses and payload limits (`30mb`), and external Google Drive imports restrict fetching to valid public links.
