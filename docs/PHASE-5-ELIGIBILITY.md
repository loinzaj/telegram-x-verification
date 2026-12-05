# Phase 5 — X Account Eligibility Verification

Phase 5 implements the eligibility engine in:

```text
src/lib/eligibility.ts
```

It uses the Phase 4 TwitterAPI.io client interface and the existing safe
UTC date parser. No live API request was made and no credits were spent;
tests use mocked API responses.

## Checks performed

1. **Account exists**
   - Accepts `username`, `@username`, or an `x.com`/`twitter.com` profile URL.
   - Invalid input fails before any provider call.
   - Provider `user not found` returns `failed`.
2. **Minimum account age**
   - Default: **30 days**.
   - Creation dates are parsed only in the two documented formats and age
     is calculated in UTC.
   - Exactly 30 days passes; below 30 days fails with:
     “Your X account must be at least 30 days old.”
   - Missing, unparseable, or future creation dates return
     **Unable to Verify**.
3. **Follows configured target**
   - Default target: **@mood_67_**.
   - Not following fails with:
     “Please follow our official X account and try again.”
   - Protected accounts return **Unable to Verify** without spending the
     100-credit follow check, because the relationship cannot be confirmed
     safely.

## Safe outcome rules

- Suspended/unavailable accounts: **Unable to Verify**.
- Credits exhausted, rate limit after retries, network/provider errors,
  and unclear follow responses: **Unable to Verify**.
- An unclear response is never treated as success.
- Age failure stops before the follow check, saving credits.
- Passing Phase 5 means only `follow_passed` / eligible to continue.
  It does **not** mean fully verified or linked.

## Configurable settings

The engine receives settings from the existing settings architecture:

```ts
{
  targetXUsername: "mood_67_",
  minAccountAgeDays: 30,
  ageCheckEnabled: true,
  followCheckEnabled: true
}
```

Phase 9 will load/save these values through the admin dashboard and
`system_settings` table. Ownership verification is not part of these
settings and remains mandatory in Phase 7.

## Still requires live API testing

- A real profile lookup with Nafis's TwitterAPI.io key
- A real follow relationship result for `@mood_67_`
- Provider behavior for a real protected/suspended account
- Live rate-limit behavior for his account tier

## Not implemented in Phase 5

- Duplicate protection/account linking (Phase 6)
- Ownership bio-code verification (Phase 7)
- Telegram bot or website API wiring (Phase 8 and related backend work)
- Admin settings persistence (Phase 9)
- Deployment (Phase 11)
