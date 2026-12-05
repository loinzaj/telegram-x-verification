# Phase 3 — Supabase Database and Migrations

Phase 3 creates the database design as a real Supabase/PostgreSQL migration.
It does **not** connect TwitterAPI.io, Telegram, or the website backend yet.
Those start in later phases, after approval.

Migration file:

```text
supabase/migrations/20261205174541_initial_schema.sql
```

No Supabase project was created and no credentials were used in this phase.
The migration is ready to apply to Nafis's own Supabase project during the
deployment phase, or earlier if he creates the project and asks for it.

## Tables in simple language

| Table | What it stores |
| --- | --- |
| `telegram_users` | Telegram users seen by the bot: numeric ID, username, name, last seen time. |
| `x_accounts` | Permanently linked X accounts after full verification. This is the golden-rule table. |
| `verification_sessions` | Each verification attempt: submitted username, permanent X ID when known, age/follow/ownership states, expiry, and hashes of the website token and ownership code. |
| `verification_logs` | Event history, including duplicate attempts, failures, and Unable to Verify outcomes. |
| `admin_users` | Telegram IDs allowed to act as admins in the bot. |
| `system_settings` | One settings row: target `@mood_67_`, 30-day minimum age, requirement switches, credit threshold, pause state, and last known balance. |
| `api_usage_logs` | TwitterAPI.io requests, success/failure, HTTP status, estimated credits/cost, and remaining balance when returned. |
| `admin_audit_logs` | Admin actions such as release, transfer, and settings changes, with old/new values. |
| `admin_notifications` | Low/exhausted-credit and system-error alerts, deduplicated so the admin is not spammed. |

## Golden rule enforced by the database

```sql
x_user_id        text   not null unique,
telegram_user_id bigint not null unique
```

- One permanent X User ID can link to only one Telegram account.
- One Telegram account can link to only one X account.
- Username changes cannot bypass this because the permanent ID is the key.
- If two claims race at the same moment, one insert succeeds and the other
  receives a unique-violation, which later phases turn into the duplicate
  message.
- Deleting a Telegram user cannot silently release a linked X account
  (`on delete restrict`). Only an authorized admin release/transfer, with an
  audit log, can change a link.

## Security decisions

- Row Level Security is enabled on every table.
- No public RLS policies are created.
- `public`, `anon`, and `authenticated` table privileges are revoked.
- Only the server-side `service_role` can read/write, with table privileges
  limited to select/insert/update/delete. The service-role key
  must stay in server environment variables and never reach the browser.
- Website one-time tokens and ownership codes are stored only as SHA-256
  hashes (`website_token_hash`, `ownership_code_hash`). Plain values are
  never stored.
- Ownership verification cannot be disabled:
  `ownership_verification_enabled` has a database check requiring `true`.
- A session can be marked `fully_verified` only when age and follow checks
  passed (or were legitimately not required), ownership is verified, and the
  ownership-verified permanent X User ID matches the session's permanent ID.
- Website-token and ownership-code hashes must always have an expiry time,
  and an ownership-code hash cannot be reused across sessions.
- `unable_to_verify` and `duplicate_rejected` are first-class statuses, so
  protected accounts/API failures are never recorded as passes.

## Settings seed

The migration inserts the single settings row if it does not already exist:

- Target X username: `mood_67_`
- Minimum X account age: `30` days
- Age check: enabled
- Follow check: enabled
- Ownership verification: enabled and locked on
- Low-credit warning threshold: `5000` credits
- API verification paused: `false`

No admin user is seeded because Nafis's numeric admin Telegram ID has not
been provided. It will be added through environment/admin setup in a later
phase; never paste bot tokens or service-role keys into chat or code.

## How the migration will be applied later

During deployment, one of these official routes will be used:

1. Supabase CLI migration push to Nafis's project, or
2. Supabase Dashboard → SQL Editor → run the migration SQL once.

After applying it, verification queries will confirm the tables, UNIQUE
constraints, RLS state, and seeded settings row before any backend code is
connected. Free-tier reminder: Supabase Free has about 500 MB database and
free projects may pause after roughly a week of inactivity.

## What is intentionally not done in Phase 3

- No live Supabase project or credentials
- No Supabase client dependency added yet
- No TwitterAPI.io client (Phase 4)
- No age/follow engine (Phase 5)
- No duplicate-claim API logic (Phase 6; database constraints are ready)
- No ownership-code generation/checking flow (Phase 7; hash fields are ready)
- No Telegram bot/webhook (Phase 8)
- No admin dashboard logic or notifications sender (Phase 9)
- No deployment (Phase 11)
