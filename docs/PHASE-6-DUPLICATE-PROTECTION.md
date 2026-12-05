# Phase 6 — Duplicate Protection

Phase 6 enforces the golden rule:

> **ONE permanent X User ID = ONE Telegram account, and ONE Telegram
> account = ONE X account.**

Files:

```text
supabase/migrations/20261205180357_duplicate_protection.sql
src/lib/duplicate-protection.ts
tests/duplicate-protection.test.mjs
```

## How it works

### Safe pre-check

`check_x_account_duplicate(x_user_id, telegram_user_id)` returns one of:

- `available`
- `already_linked_same_user`
- `already_linked_other_user`
- `telegram_already_linked`
- `invalid_input`

It never returns another Telegram user's ID. The TypeScript service maps
outcomes to safe messages, including:

- “This X account is already linked to your Telegram account.”
- “This X account has already been used by another Telegram account.”

### Atomic final claim

`claim_verified_x_account(...)` is the only linking operation. It:

1. locks the verification session row;
2. confirms the session belongs to the same Telegram user;
3. confirms the permanent X User ID matches the ownership-verified ID;
4. requires age and follow checks to be `passed` or `not_required`;
5. requires ownership status `verified` and an unexpired session;
6. performs one insert into `x_accounts`;
7. lets `UNIQUE(x_user_id)` and `UNIQUE(telegram_user_id)` decide races;
8. marks the session fully verified or duplicate-rejected;
9. writes a verification log entry.

If two users claim the same X account at the same moment, exactly one
insert succeeds. The other receives the duplicate outcome. Username
changes cannot bypass protection because the permanent ID is checked.

## Security

- Both database functions use `security definer` with a fixed
  `search_path = public`.
- Execute permission is revoked from `public`, `anon`, and
  `authenticated`, and granted only to `service_role`.
- The TypeScript claim service must call the atomic RPC; application code
  must not do a separate read-then-insert.
- Linked accounts are never released automatically. Admin release or
  transfer remains a Phase 9 action with an audit log.

## Verification status

Local tests cover outcome mapping, exact messages, invalid identity, and
the SQL safety properties. The migration has **not** been applied to a
live Supabase project yet, so a real concurrent-claim race still requires
live database testing during deployment.

## Not implemented in Phase 6

- Ownership bio-code generation/checking (Phase 7; the claim gate is ready)
- Telegram bot/website wiring (Phase 8 and related backend work)
- Admin release/transfer UI and audit actions (Phase 9)
- Live Supabase deployment (Phase 11)
