# Phase 7 — X Account Ownership Verification

Phase 7 proves the user controls the submitted X account. Submitting a
username alone is never enough.

Files:

```text
src/lib/ownership.ts
supabase/migrations/20261205180706_ownership_verification.sql
tests/ownership.test.mjs
```

## User flow

1. After Phase 5 eligibility passes, the server generates a unique
   cryptographically secure code, for example `XV-7K9Q-2M8P-4R6T`.
2. The user is instructed to temporarily place the exact code in their
   X profile bio and then tap **Verify Ownership**.
3. The server fetches the latest profile through the Phase 4
   TwitterAPI.io client.
4. Ownership succeeds only if:
   - the exact code exists in the latest bio;
   - the returned permanent X User ID matches the session's permanent ID;
   - the code is unexpired and unused;
   - the session belongs to the same Telegram user.
5. The user may remove the code after success.
6. Only then may the Phase 6 atomic claim/link flow proceed.

## Security rules

- Codes use Node's CSPRNG (`crypto.randomBytes`) with rejection sampling.
- Only the SHA-256 hash is stored in the database; plaintext never enters
  the database, logs, or repository calls after display.
- Codes expire after **30 minutes** and are **single-use**.
- Reissuing a code replaces and invalidates the previous code.
- The unique hash index prevents the same code hash being active across
  sessions; collisions trigger a fresh code.
- Five failed bio/code attempts expire the code, and a session may be
  issued at most five codes, preventing attempt-limit bypass by reissue.
- Expired sessions cannot be resurrected by issuing a new code.
- Hash comparison in the service uses `timingSafeEqual`.
- `verifyOwnershipAndClaim` invokes the Phase 6 claim callback only after
  successful ownership; the database claim independently re-checks the
  eligibility and ownership gate.
- API errors and unavailable/suspended profiles return
  **Unable to Verify** and do not consume the code.
- Missing/changed bio, wrong code, expired/reused code, and permanent-ID
  mismatch never mark ownership verified.
- Ownership remains mandatory: the Phase 3 settings constraint locks
  `ownership_verification_enabled = true`, and Phase 6 claim requires
  recorded ownership verification.
- Database RPCs are service-role only, with fixed `search_path`.

## Database functions

- `issue_ownership_code(...)` — stores hash/expiry for an eligible session.
- `verify_ownership_code(...)` — atomically marks ownership verified,
  consumes the code, binds it to the permanent X User ID, and logs it.
- `record_ownership_failure(...)` — counts attempts and expires the code
  at the limit.

## Still requires live testing

- Applying the migration to a live Supabase project
- Real bio update + TwitterAPI.io profile re-fetch
- Provider bio propagation delay
- Real concurrent verify/reuse attempts against live PostgreSQL

## Not implemented in Phase 7

- Telegram bot/website wiring for showing the code (Phase 8/backend wiring)
- Admin dashboard logic (Phase 9)
- Deployment (Phase 11)
