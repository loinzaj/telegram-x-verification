# Phase 1 — Project Creation and Architecture

This document explains, in simple language, what we are building and how the
parts will connect. No feature is claimed as working yet. Each later phase is
built and tested separately, and the next phase starts only after approval.

## What the system will do

1. A user opens the Telegram bot and taps **Verify X Account**.
2. The bot asks for the user's X (Twitter) username.
3. The server checks the X account:
   - the account exists;
   - it is at least 30 days old;
   - it follows the configured target X account (**@mood_67_**, confirmed
     by Nafis; changeable later from the admin dashboard);
   - its **permanent X User ID** is not already linked to another Telegram
     account;
   - the user proves ownership by putting a temporary code in the X bio.
4. Only if every check passes is the account linked and the next bot
   feature unlocked.

**Golden rule: ONE permanent X User ID = ONE Telegram account, and
ONE Telegram account = ONE X account (one-to-one linking).**
X usernames can change; the permanent ID cannot. That is why the database
will store the permanent ID with a UNIQUE constraint (Phase 3), so changing a
username can never bypass duplicate protection. The Telegram side gets a
UNIQUE constraint too (see "Phase 1 review fixes" below).

## The parts (and why each one exists)

| Part | Tool | Simple explanation |
| --- | --- | --- |
| Website | Next.js + TypeScript + Tailwind CSS | The pages users and the admin see. Mobile-first, dark/light mode. |
| Backend | Next.js API Routes | Server code inside the same project. Secrets live here, never in the browser. |
| Database | Supabase (PostgreSQL) | Stores Telegram users, linked X accounts, sessions, logs. |
| Bot | Telegram Bot API (webhook) | Telegram sends each message to our server; the server replies. |
| X data | TwitterAPI.io | Tells us the X profile, account age, bio, and follow status. |
| Hosting | Vercel | Runs the website + backend. Free Hobby plan = personal, non-commercial use only. |
| Code home | GitHub | Stores the code history. No secrets are ever committed. |

## How a verification will flow

```text
Telegram user
   │  /verify + X username
   ▼
Telegram bot webhook  ──►  Next.js backend (server)
                              │  1. GET profile from TwitterAPI.io
                              │     (permanent ID, created date, bio)
                              │  2. Age check (30+ days?)
                              │  3. Duplicate check (permanent ID in Supabase?)
                              │  4. Follow check (TwitterAPI.io)
                              │  5. Ownership: temporary code in X bio,
                              │     re-fetch profile, ID + code must match
                              ▼
                           Supabase database
                              │  save link (x_user_id is UNIQUE)
                              ▼
                        Bot unlocks next feature
```

The website works the same way, except the bot gives the user a secure
one-time link. The website never trusts a Telegram ID typed in the browser,
because that could be faked.

## Verified TwitterAPI.io facts (official docs, checked 2026-12-05)

These were read from the official documentation, not invented:

- Base address: `https://api.twitterapi.io`
- Authentication: `X-API-Key` header (server-side only).
- Get profile: `GET /twitter/user/info?userName=<username>`
  returns `data.id` (permanent ID), `data.userName`, `data.description`
  (bio), `data.createdAt` (ISO 8601 date). Cost: **18 credits**.
  A missing handle returns `status: "error"`, `msg: "user not found"`.
  A suspended account returns `data.unavailable: true`.
- Check follow: `GET /twitter/user/check_follow_relationship`
  with `source_user_name` and `target_user_name`, returns
  `data.following` (true/false). Cost: **100 credits**.
- Get profile by permanent ID (for username-change rechecks):
  `GET /twitter/user/batch_info_by_ids?userIds=<id>`. Cost: **18 credits**
  per user when fewer than 100 are requested.
- Pricing: **100,000 credits = $1**. One full verification costs about
  18 + 100 + 18 = **136 credits ≈ $0.00136**.
- Free starter credits exist for new accounts that pass a bot check; the
  amount is shown on the TwitterAPI.io dashboard and the credits **expire
  after 31 days**. The system uses the available balance; whether the
  provider spends free credits before purchased credits is not documented,
  so we do not assume an order. When credits run out
  (HTTP 402), verification pauses temporarily and the admin is notified —
  the admin may then **manually** buy more credits (see the API credit and
  payment policy below). The system never buys anything by itself.
- Remaining balance: `GET /oapi/my/info` returns `recharge_credits`
  (remaining credits) for the account behind the API key. The admin
  dashboard will use this, when available, to show the remaining balance.

## Ownership verification decision

Submitting a username does **not** prove ownership. We will use the
**bio-code method**: the server generates a unique, single-use code that
expires in 30 minutes; the user puts it in their X bio; the server re-fetches
the profile and requires both the exact code **and** the same permanent ID.
Official X OAuth is not assumed, because free access/permissions are not
guaranteed. Ownership checking will not be disableable in the admin panel.

## API credit and payment policy (updated 2026-12-05)

The project is **no longer restricted to a permanent $0 API budget**.
Nafis is willing to purchase additional TwitterAPI.io credits manually
when needed. All payments remain manual and under his control:

1. **Use the available balance.** Free starter credits are available
   where the provider supports them. Whether the provider consumes free
   credits before purchased credits is **not documented**, so the system
   never assumes an order — it tracks only the total remaining balance.
2. **Notify the admin.** When the balance is low (admin-set threshold) or
   exhausted (HTTP 402 from the provider), the system notifies the
   administrator — a Telegram message to `ADMIN_TELEGRAM_ID` and a warning
   banner in the admin dashboard. It does not spam: one notification per
   low/exhausted event, not per failed request.
3. **Manual purchase only.** The admin buys credits himself through the
   provider's official dashboard (https://twitterapi.io/dashboard).
   The admin dashboard will link there; it will never collect card details.
4. **Never automatic.** Automatic purchases and automatic top-ups are
   never enabled — not in this code, and the admin must not enable them
   on the provider side either. No code path in this system can spend money.
5. **Admin visibility.** The admin dashboard (Phase 9) displays:
   API request counts (successful/failed, by endpoint), estimated credits
   used and estimated cost in USD (100,000 credits = $1), and the
   remaining credit balance from `GET /oapi/my/info`
   (`recharge_credits`) when the provider returns it. If the balance
   cannot be fetched, the dashboard says so instead of guessing.
6. **Manual control.** Every purchase requires Nafis's own action and
   approval on the provider's dashboard. Nothing in this system, and no
   assistant working on it, may purchase credits or enable billing.
7. **Pause, don't die.** Exhausted credits pause only the API-dependent
   verification checks, with a clear "temporarily unavailable, try again
   later" / Unable to Verify outcome for users. The website, bot, status
   pages, and admin dashboard keep working. The system does **not**
   permanently stop: after the admin manually adds credits, verification
   resumes — via an admin "Check balance / Resume" action, and the server
   also re-checks the balance (at most once every 15 minutes, no retry
   loops on HTTP 402) when a new verification is attempted while paused.
   Users whose sessions expired during the pause simply start again.

## Free-tier honesty (hosting/database)

- **Vercel Hobby (free):** personal, non-commercial use only. If this becomes
  a commercial product, a paid plan or a different host is required.
- **Supabase Free:** about 500 MB database; free projects pause after roughly
  a week of inactivity and must be restored from the dashboard.
- **TwitterAPI.io:** free starter credits expire after 31 days; after that
  the manual-purchase policy above applies.
- **Telegram Bot API:** free.

## Folder map (created in Phase 1)

```text
telegram-x-verification/
├── package.json          Lists the tools/libraries and run commands.
├── tsconfig.json         TypeScript rules.
├── next.config.ts        Next.js settings.
├── tailwind.config.ts    Design (Tailwind) settings, dark mode enabled.
├── postcss.config.mjs    Connects Tailwind to the build.
├── .env.example          Names of secret settings (NO real values).
├── .gitignore            Files Git must never upload (secrets, build output).
├── docs/                 Beginner explanations (this file).
├── public/               Static files like images (later phases).
├── supabase/migrations/  Database creation scripts (Phase 3).
└── src/
    ├── app/              Website pages + API routes.
    │   ├── layout.tsx    Shared page frame (title, body).
    │   ├── page.tsx      Home page (Phase 1 placeholder text only).
    │   └── globals.css   Tailwind styles entry point.
    ├── components/       Reusable UI pieces (Phase 2).
    └── lib/              Server logic. Already contains x-date.ts (safe
                          date parsing), verification-status.ts (statuses
                          incl. unable_to_verify, ownership rules),
                          api-costs.ts (configurable cost estimates) and
                          credit-policy.ts (balance/402/retry decisions).
tests/                    Automated tests (x-date.test.mjs,
                          api-costs.test.mjs).
```

## Phase 1 review fixes (2026-12-05)

These five points were reviewed and fixed in the architecture before
Phase 1 is marked complete. Phase 2 has not started.

### 1. Date parsing — do not assume one format

The official docs say `createdAt` format depends on the endpoint:
`/twitter/user/info` returns ISO 8601 (e.g. `2007-12-19T20:20:32.000000Z`),
while user objects inside tweets use the classic X format
(e.g. `Wed Dec 19 20:20:32 +0000 2007`). So the project already contains a
tested parser, `src/lib/x-date.ts`, that:

- accepts exactly those two documented formats (with timezone offsets);
- rejects impossible calendar dates (e.g. 30 February), missing timezones,
  empty values, and unknown formats — it never guesses;
- returns `null` for anything unsafe, and the age check then reports
  **Unable to Verify**, never passed and never failed;
- calculates age in UTC; exactly 30 days old passes, 29 days fails.

Proof: `tests/x-date.test.mjs` (run with `npm test`) covers both formats,
offsets, impossible dates, garbage input, the exact-30-day boundary, and
future dates.

### 2. Protected accounts — "Unable to Verify"

If the X account is protected (`protected: true` in the profile), or the
follow-relationship endpoint errors or returns no clear true/false, the
result is the separate status **`unable_to_verify`** ("Unable to Verify"),
defined in `src/lib/verification-status.ts`. It is never stored or shown as
failed (the user did nothing wrong) or passed (nothing was proven). The
user is told to make the account public / try again later, and no account
link is created. The same outcome applies to API errors, exhausted
credits, and unparseable creation dates.

### 3. One-to-one linking — UNIQUE on both sides

There is no technical reason against it, so Phase 3's `x_accounts` table
will have **both** constraints:

```sql
x_user_id        text   not null unique,  -- one X account, one Telegram user
telegram_user_id bigint not null unique   -- one Telegram user, one X account
```

Because the database itself enforces this, two people claiming the same X
account at the same moment cannot both succeed — one insert wins, the
other gets a unique-violation and the duplicate message. The same applies
if one Telegram user tries to link a second X account. Only an admin can
release or transfer a link, with an audit-log entry.

### 4. Ownership code — same ID, 30 minutes, single use

Confirmed rules (fixed in `src/lib/verification-status.ts`, implemented in
Phase 7):

- the code is generated for one specific permanent X User ID;
- it **expires after 30 minutes**;
- it can be **used only once** — after success, failure of the session, or
  expiry, it is dead and a new code must be generated;
- when checking, the profile is re-fetched and the code is accepted only
  if the bio contains the exact code **and** the returned permanent ID is
  identical to the original submission's ID. A code in someone else's bio
  proves nothing;
- only the code's hash is stored, never the plain code.

### 5. Architecture document vs. actual project

These are different things, and both exist:

- **Architecture document** = this file. It is the plan. It proves nothing
  runs.
- **Actual project** = the real files listed in the folder map above, plus
  `src/lib/x-date.ts`, `src/lib/verification-status.ts`, and
  `tests/x-date.test.mjs`. These are proven by running the checks:
  `npm test`, `npm run typecheck`, and `npm run build`. Phase 1 is marked
  complete only when all three pass, and the results are reported to Nafis
  with the real file list. Anything not yet built (pages, database, bot)
  is listed as not done.

## Final Phase 1 review (2026-12-05) — confirmed facts vs. assumptions

### Confirmed from official TwitterAPI.io documentation

| Item | Confirmed fact |
| --- | --- |
| Auth | `X-API-Key` header on every request, server-side only. |
| Profile | `GET /twitter/user/info?userName=` → `data.id`, `data.userName`, `data.description`, `data.createdAt`, `data.protected`; missing handle = HTTP 200 with `status:"error"`, `msg:"user not found"`; suspended = `data.unavailable:true`. 18 credits. |
| Follow check | `GET /twitter/user/check_follow_relationship?source_user_name=&target_user_name=` → `data.following`, `data.followed_by`. 100 credits. |
| Profile by ID | `GET /twitter/user/batch_info_by_ids?userIds=` → `users[]`. 18 credits/user under 100 users. |
| Balance | `GET /oapi/my/info` → `recharge_credits` (remaining credits). Price of this call is not stated in the docs — not assumed. |
| Pricing | 100,000 credits = $1; minimum 15 credits per successful request; free starter credits expire after 31 days, amount shown on dashboard. |
| Errors | 400/401/402/403/404: do not retry unchanged. 402 = out of credits, stop and top up manually. 429/500/502/503 and timeouts: retry with exponential backoff, limited attempts. HTTP 200 can still contain `status:"error"`. |
| Rate limits | Per API key: a new account that has never topped up = 1 request every 5 seconds; topped-up accounts = 20/second. Design must pace requests and handle 429 with backoff. |

### Assumptions we explicitly do NOT make

- That free credits are consumed before purchased credits (undocumented).
- That `createdAt` is always ISO 8601 (both documented formats supported).
- That a protected account's follow status can be confirmed (→ Unable to Verify).
- That the balance endpoint is free, or that prices never change
  (costs are configurable in `src/lib/api-costs.ts` / environment variables).
- That X OAuth is available for free (bio-code ownership is used instead).
- That Vercel Hobby allows commercial use (it does not).

### Security design (implemented across later phases, fixed now)

- Secrets (`TWITTERAPI_IO_KEY`, `TELEGRAM_BOT_TOKEN`,
  `SUPABASE_SERVICE_ROLE_KEY`, admin password/session secret) live only in
  server environment variables; `.env.example` contains names/placeholders
  only; `.gitignore` blocks real env files; nothing secret reaches the browser.
- Telegram identity comes only from webhook updates validated with the
  `X-Telegram-Bot-Api-Secret-Token` header against `TELEGRAM_WEBHOOK_SECRET`.
  Browser-submitted Telegram IDs are never trusted.
- Website access uses a bot-issued one-time link: a random token whose
  SHA-256 hash (never the token) is stored, expiring in 30 minutes, revoked
  when the session completes or expires; the server resolves the Telegram
  user from the token.
- Admin website access: password from environment (timing-safe compare) +
  HMAC-signed httpOnly, Secure, SameSite cookie; every admin API checks
  authorization on the server. Bot admin commands check `ADMIN_TELEGRAM_ID`
  / `admin_users`.
- Database: Row Level Security on, no public policies; only the server
  (service role) reads/writes. `x_accounts` has UNIQUE constraints on both
  `x_user_id` and `telegram_user_id`; linking is a single insert so race
  conditions end in a unique-violation for the loser, never two links.
- No automatic release: disconnects/expiry never free an X User ID. Only an
  authorized admin release/transfer, always with an audit-log entry.
- API errors are never success: every provider failure maps to Failed only
  when the check truly failed, otherwise Unable to Verify.
- Input validation (X username format), rate limiting per user/IP, safe
  error messages without secrets or stack traces, security headers in
  `next.config.ts`.

### Intentionally deferred (not Phase 1, not claimed done)

Frontend pages (Phase 2), Supabase schema/migrations (Phase 3),
TwitterAPI.io client (Phase 4), age/follow engine (Phase 5), duplicate
protection enforcement (Phase 6), ownership flow (Phase 7), Telegram bot
(Phase 8), admin dashboard + usage monitor + low-balance notifications
(Phase 9), full scenario tests (Phase 10), GitHub/Vercel deployment and
webhook setup (Phase 11). Phase 1 delivers only the project foundation,
this architecture, safe date parsing, status/ownership rules, configurable
cost estimates, credit-state logic, and their tests.

## Phase plan

1. **Phase 1 (this phase):** project creation + architecture. ✅ after tests pass
2. Phase 2: frontend pages (Home, Verify, Status, Privacy, Admin Login/Dashboard UI)
3. Phase 3: Supabase database + migrations (UNIQUE permanent X User ID)
4. Phase 4: TwitterAPI.io integration
5. Phase 5: age + follow verification
6. Phase 6: duplicate protection
7. Phase 7: ownership verification (bio code)
8. Phase 8: Telegram bot
9. Phase 9: admin dashboard logic + API usage monitor
10. Phase 10: test all 10 scenarios
11. Phase 11: deployment (GitHub → Supabase → Vercel → webhook)

**The next phase starts only after Nafis approves.**
