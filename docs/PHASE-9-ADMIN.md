# Phase 9 — Admin Dashboard and Usage Monitoring

## Implemented

- Secure admin login:
  - timing-safe `ADMIN_PASSWORD` comparison
  - HMAC-signed 8-hour session
  - `HttpOnly`, `Secure`, `SameSite=Strict` cookie
  - server authorization on every admin API
- Protected admin APIs:
  - login/logout
  - dashboard totals/settings/logs/usage
  - account search by Telegram ID, X username, or permanent X User ID
  - settings update with audit log; ownership always forced/locked on
  - release and transfer linked accounts
  - credit balance check/resume
- Dashboard UI connected to the protected APIs while preserving the approved Liquid Marble design.
- API usage monitoring:
  - successful/failed requests
  - estimated credits and USD cost
  - last remaining credits
  - recent usage records in dashboard data
- Credit monitoring:
  - low balance creates one deduplicated admin notification and Telegram alert
  - exhausted balance pauses API-dependent verification
  - a later successful balance check after manual top-up resumes verification
  - no automatic purchase/top-up code exists
- Release/transfer migration:
  - row locking
  - required reason
  - one-to-one checks for transfer
  - admin audit log for every successful action
  - service-role execute only
- Verified-user unlock remains pending/configurable; no unlock feature was invented.

## Local verification

- `npm test` — 64/64 passed
- `npm run typecheck` — passed
- `npm run build` — passed, including all admin API routes

## Live testing still required

- Apply all migrations to a real Supabase project.
- Configure `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET`, and `ADMIN_TELEGRAM_ID` in server environment variables.
- Test real admin login, dashboard totals, search, settings save, release/transfer, and audit logs.
- Test real TwitterAPI.io balance check and low/exhausted Telegram alerts.
- Test manual top-up followed by balance check/resume.
