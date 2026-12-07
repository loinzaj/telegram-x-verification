import { isAdminRequestAuthorized } from "@/lib/admin-auth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!isAdminRequestAuthorized(request)) return Response.json({ ok: false }, { status: 401 });
  const token = (process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
  const secret = (process.env.TELEGRAM_WEBHOOK_SECRET ?? "").trim();
  if (!token || !secret) return Response.json({ ok: false, message: "Bot token/secret not configured." });
  const res = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      url: "https://telegram-x-verification.vercel.app/api/telegram/webhook",
      secret_token: secret,
      allowed_updates: ["message", "callback_query"],
    }),
  });
  const body = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
  return Response.json({ ok: Boolean(body.ok), message: body.ok ? "Webhook set ✅" : body.description ?? "Failed" });
}
