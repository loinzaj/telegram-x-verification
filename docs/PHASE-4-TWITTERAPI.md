# Phase 4 — TwitterAPI.io Integration

Phase 4 adds the server-side TwitterAPI.io client. It does not yet decide
whether a user passes verification; that logic starts in Phase 5.

Main file:

```text
src/lib/twitterapi.ts
```

No real API key was used and no live provider request was made in this
phase. Tests use mocked responses, so no credits were spent.

## What the client can do

| Method | Official endpoint | Documented cost |
| --- | --- | --- |
| `getProfileByUsername(username)` | `GET /twitter/user/info?userName=` | 18 credits |
| `checkFollowRelationship(source, target)` | `GET /twitter/user/check_follow_relationship` | 100 credits |
| `getProfilesByIds(ids)` | `GET /twitter/user/batch_info_by_ids?userIds=` | 18 credits/user under 100 |
| `getRemainingCredits()` | `GET /oapi/my/info` → `recharge_credits` | Price not documented |

Profile results expose the permanent X User ID, current username, display
name, bio, raw creation date, protected flag, and unavailable/suspended
state. Phase 5 will parse the raw date with the existing safe parser.

## Safety and reliability rules

- The API key comes only from the server environment variable
  `TWITTERAPI_IO_KEY`. It is sent in the `X-API-Key` header and never
  logged, returned, or imported by browser components.
- Usernames and permanent IDs are validated before any provider call, so
  invalid input spends no credits.
- Requests are serialized and paced. The default minimum interval is
  **5 seconds**, matching the documented limit for an account that has
  never topped up. After Nafis confirms a topped-up account, it can be
  lowered with `TWITTERAPI_MIN_REQUEST_INTERVAL_MS`.
- Each request times out after 15 seconds by default.
- Retry policy follows the official error guidance:
  - retry 429, 500, 502, 503, and network/timeout failures with backoff;
  - never retry 400, 401, 402, 403, or 404 unchanged;
  - HTTP 402 becomes a typed `credits_exhausted` error immediately.
- HTTP 200 with `status: "error"` and `msg: "user not found"` becomes a
  typed `user_not_found` error.
- Suspended/unavailable profiles are returned as unavailable without
  inventing an ID or username; Phase 5 maps them to Unable to Verify.
- Follow results must contain a real boolean. Anything unclear is an
  `invalid_response`, never a guessed pass or fail.
- Every request can emit a usage event (endpoint, success, HTTP status,
  attempts, estimated credits/USD, remaining balance when known, error
  kind, duration). Phase 9 will persist these events in `api_usage_logs`.
  The balance endpoint's cost is marked unknown, not assumed free.
- Nothing in this client can purchase credits or enable billing.

## Environment variables

```text
TWITTERAPI_IO_KEY=                         # server only, never NEXT_PUBLIC_
TWITTERAPI_MIN_REQUEST_INTERVAL_MS=5000     # optional
TWITTERAPI_TIMEOUT_MS=15000                 # optional
TWITTERAPI_MAX_ATTEMPTS=3                   # optional
```

Real values belong only in Vercel environment variables or a local
`.env.local`. Never paste the key into chat, GitHub, or browser code.

## What is intentionally not done in Phase 4

- No live TwitterAPI.io request or credit spending
- No age/follow pass-fail engine (Phase 5)
- No duplicate linking logic (Phase 6)
- No ownership bio-code flow (Phase 7)
- No Telegram bot (Phase 8)
- No usage-log database writes or low-balance notifications yet (Phase 9;
  the client already emits the events those features will consume)
- No deployment (Phase 11)
