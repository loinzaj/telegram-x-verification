# Phase 8 — Telegram Bot Integration

Phase 8 connects the Telegram bot to the Phase 5 eligibility, Phase 6
duplicate-protection, and Phase 7 ownership flows.

Files:

```text
src/lib/telegram.ts
src/lib/bot-handler.ts
src/lib/supabase-server.ts
src/app/api/telegram/webhook/route.ts
tests/telegram-bot.test.mjs
```

No real bot token was used and no live Telegram/Supabase/TwitterAPI.io
request was made. Tests use mocks.

## Bot flow

- `/start` — welcome message with Verify/Status buttons.
- `/verify` — creates a verification session, sends a one-time website
  link (hash stored only, 30-minute expiry), and asks for the X username.
- Username message — runs eligibility and duplicate pre-check. On success,
  issues the ownership bio code with a **Verify Ownership** button.
- Verify Ownership callback — re-fetches the latest X profile, extracts
  the exact code from the bio, verifies permanent ID + hash, then calls
  the Phase 6 atomic claim only after ownership succeeds.
- `/status` — shows linked account or latest session status.
- `/help` — command list.

What verified users unlock is still undecided, so the bot confirms
verification/linking without inventing an unlocked feature.

## Security

- Webhook requires `X-Telegram-Bot-Api-Secret-Token` matching
  `TELEGRAM_WEBHOOK_SECRET`, compared in constant time.
- Telegram identity comes only from the webhook update.
- Bot token, Supabase service-role key, and TwitterAPI.io key are
  server environment variables only.
- Website token and ownership code plaintext are never stored; hashes only.
- API usage events are written to `api_usage_logs` through the Supabase
  server adapter.
- Handler errors after webhook authentication return HTTP 200 to avoid
  endless Telegram retries; only safe error messages are logged.

## Required live setup (Phase 11 deployment)

1. Create the bot with BotFather and put its token in Vercel as
   `TELEGRAM_BOT_TOKEN`. Never paste it into chat or GitHub.
2. Invent a long random `TELEGRAM_WEBHOOK_SECRET` in Vercel.
3. Apply Supabase migrations and set `SUPABASE_URL` +
   `SUPABASE_SERVICE_ROLE_KEY` in Vercel.
4. Set `TWITTERAPI_IO_KEY` and `APP_BASE_URL` in Vercel.
5. After deployment, register the webhook:
   `https://api.telegram.org/bot<TOKEN>/setWebhook` with
   `url=https://YOUR_DOMAIN/api/telegram/webhook` and the same
   `secret_token`. Do this from a secure place, not public code.
6. Test `/start`, `/verify`, username submission, bio code, claim, and
   `/status` with a real Telegram account.

## Still requires live testing

- BotFather token and webhook registration
- Live Supabase sessions/RPCs
- Live TwitterAPI.io eligibility/ownership checks
- Real Telegram callback/button behavior
- Decision on what verified users unlock
