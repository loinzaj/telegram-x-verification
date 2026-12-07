# Telegram X Account Verification System

Verify an X (Twitter) account through a Telegram bot: account exists,
at least 30 days old, follows the target account, permanent X User ID not
already linked to another Telegram account, and ownership proven with a
temporary bio code. Only then is the next bot feature unlocked.

**Golden rule: ONE permanent X User ID = ONE Telegram account.**

## Status

- ✅ Phase 1: project created, architecture documented, review fixes applied
  (safe date parsing, Unable to Verify status, one-to-one UNIQUE design,
  ownership-code rules), tests + typecheck + build passing. Approved.
- ✅ Phase 2: frontend pages built (Home, Verify, Status, Privacy, Admin
  Login, Admin Dashboard UI), responsive with dark/light mode and the
  approved Liquid Marble background. UI only — no APIs or Telegram connected
  yet. Approved.
- ✅ Phase 3: Supabase/PostgreSQL initial migration written with one-to-one
  UNIQUE constraints, hash-only tokens/codes, settings seed, logs, API usage,
  admin audit, and RLS lockdown. Not applied to a live Supabase project yet.
- ✅ Phase 4: server-only TwitterAPI.io client (profile, follow, batch by
  permanent ID, balance) with pacing, retries, typed errors, and usage
  events. Mock-tested only; no live request or credits spent.
- ✅ Phase 5: X eligibility engine (exists, UTC 30-day age, follows
  @mood_67_) with protected/suspended/unclear responses mapped safely to
  Unable to Verify. Mock-tested only; no linking or ownership yet.
- ✅ Phase 6: duplicate protection with safe pre-check, atomic verified
  claim RPC, race handling by UNIQUE constraints, and exact duplicate
  messages. Migration not applied live yet.
- ✅ Phase 7: ownership bio-code verification (CSPRNG code, hash-only
  storage, 30-minute single-use expiry, permanent-ID binding, attempt
  limit). Mock/static tested; migration not applied live yet.
- ✅ Phase 8: Telegram bot webhook, commands, username flow, ownership
  callback, atomic claim handoff, one-time website link, and Supabase
  server adapter. Mock-tested; live BotFather/webhook setup pending.
- ✅ Phase 9: admin dashboard and usage monitoring implemented locally.
- ✅ Phase 10: full mocked system testing complete; website flow and credit-pause fixes applied.
- ⏳ Phase 11: deployment preparation complete; live deployment pending account setup and credentials entered securely by the owner.

Read [docs/PHASE-1-ARCHITECTURE.md](docs/PHASE-1-ARCHITECTURE.md) for the
simple-language explanation of how everything will connect, and
[docs/PHASE-2-FRONTEND.md](docs/PHASE-2-FRONTEND.md) for the frontend pages,
[docs/PHASE-3-DATABASE.md](docs/PHASE-3-DATABASE.md) for the database, and
[docs/PHASE-4-TWITTERAPI.md](docs/PHASE-4-TWITTERAPI.md) for the API client,
[docs/PHASE-5-ELIGIBILITY.md](docs/PHASE-5-ELIGIBILITY.md) for eligibility,
and [docs/PHASE-6-DUPLICATE-PROTECTION.md](docs/PHASE-6-DUPLICATE-PROTECTION.md)
for duplicate protection, and
[docs/PHASE-7-OWNERSHIP.md](docs/PHASE-7-OWNERSHIP.md) for ownership, and
[docs/PHASE-8-TELEGRAM-BOT.md](docs/PHASE-8-TELEGRAM-BOT.md) for the bot.

## Run locally (Phase 1)

```bash
npm install
npm test          # automated tests
npm run typecheck # TypeScript check
npm run build     # production build check
npm run dev       # run locally
```

Then open http://localhost:3000 — you should see the Phase 2 frontend.

## Secrets

Copy the variable **names** from `.env.example` into Vercel environment
settings (or a local `.env.local`). Never commit real API keys, bot tokens,
or passwords to GitHub, and never paste them into chat.

## Budget and API credit policy

Hosting starts free: Vercel Hobby (personal/non-commercial), Supabase Free,
Telegram Bot API (free). For TwitterAPI.io: the available credit balance
is used (free starter credits expire after 31 days; the provider's
free-vs-purchased consumption order is not documented, so we do not
assume one). The project is **not** restricted to a
permanent $0 API budget — when credits run low or out, the admin is
notified and may **manually** purchase more credits on the provider's
official dashboard. Automatic purchases/top-ups are never enabled, all
spending stays under the admin's manual control, and verification pauses
temporarily (it does not permanently stop) until credits are added, then
resumes. The admin dashboard will show API usage, remaining credits when
available, and estimated costs.

- Phase 9 admin details: `docs/PHASE-9-ADMIN.md`

- Phase 10 test report: `docs/PHASE-10-TEST-REPORT.md`

- Deployment guide: `docs/DEPLOYMENT-GUIDE.md`

<!-- redeploy after env update 2026-12-06 -->

<!-- redeploy after key update 2 -->

<!-- reward wallet configured -->

<!-- avax reward wallet configured -->
