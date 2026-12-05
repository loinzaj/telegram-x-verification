# Deployment Guide — Telegram X Account Verification System

Never paste real API keys, bot tokens, service-role keys, or passwords into
chat, GitHub, screenshots, or documentation. Enter them only in Vercel
Environment Variables or the provider's own dashboard.

## 1. GitHub

Create/select the repository for this project, then push the project files.
Do not push `.env`, `.env.local`, `node_modules`, or `.next`.

## 2. Supabase

1. Create a Supabase project.
2. Open SQL Editor.
3. Run migrations in this exact order:
   1. `supabase/migrations/20261205174541_initial_schema.sql`
   2. `supabase/migrations/20261205180357_duplicate_protection.sql`
   3. `supabase/migrations/20261205180706_ownership_verification.sql`
   4. `supabase/migrations/20261205181316_admin_controls.sql`
4. Confirm `system_settings` contains target `mood_67_`, minimum age `30`,
   and ownership verification enabled.
5. Copy Project URL and service-role key only into Vercel env vars.

## 3. Telegram bot

1. In Telegram, open `@BotFather`.
2. Create a bot with `/newbot`.
3. Keep the bot token private; enter it only in Vercel as
   `TELEGRAM_BOT_TOKEN`.
4. Invent a long random webhook secret for `TELEGRAM_WEBHOOK_SECRET`.
5. After Vercel deployment, set webhook to:
   `https://YOUR_DOMAIN/api/telegram/webhook`
   with the same secret token. The secret value must not be shared in chat.

## 4. TwitterAPI.io

1. Sign in to the official dashboard.
2. Copy the API key only into Vercel as `TWITTERAPI_IO_KEY`.
3. Check free/remaining credits.
4. Never enable automatic purchases/top-ups. Manual purchase only, if you
   decide later.

## 5. Vercel environment variables

Add these names in Vercel Project Settings → Environment Variables:

- `TWITTERAPI_IO_KEY`
- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_WEBHOOK_SECRET`
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `APP_BASE_URL` = deployed HTTPS domain, no trailing slash
- `TARGET_X_USERNAME=mood_67_`
- `ADMIN_TELEGRAM_ID`
- `ADMIN_PASSWORD`
- `ADMIN_SESSION_SECRET`

Redeploy after changing environment variables.

## 6. Live checks

1. Open `/api/health`; every `configured` value should be `true`.
   It never returns secret values.
2. Open `/`, `/verify`, `/status`, `/privacy`, `/admin/login`, `/admin`.
3. In Telegram: `/start`, `/help`, `/status`, `/verify`.
4. Open the bot website link and submit an X username.
5. Confirm age/follow checks, bio code, ownership, linking, duplicate
   rejection, and `/status`.
6. Login to admin; check totals, search, settings, logs, usage, balance.
7. Test low/exhausted alerts only with controlled balance states; never buy
   credits automatically.
8. Check mobile and desktop layouts.

Verified-user unlock remains pending until its purpose is decided.
