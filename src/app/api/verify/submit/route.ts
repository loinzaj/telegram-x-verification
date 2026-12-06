import { supabaseRepositoryFromEnv } from "@/lib/supabase-server";
import { twitterApiClientFromEnv } from "@/lib/twitterapi";
import { submitWebsiteXUsername } from "@/lib/website-verification";
import { TelegramBotClient } from "@/lib/telegram";
export const runtime = "nodejs";
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  try {
    const repository = supabaseRepositoryFromEnv();
    const api = twitterApiClientFromEnv(process.env, {
      onUsage: (event) => repository.logApiUsage(event),
    });
    const result = await submitWebsiteXUsername(String(body.token ?? ""), String(body.username ?? ""), repository, api);
    if (result.ok && "telegramUserId" in result && result.telegramUserId && process.env.TELEGRAM_BOT_TOKEN) {
      await new TelegramBotClient(process.env.TELEGRAM_BOT_TOKEN)
        .sendMessage(result.telegramUserId, `Verification successful ✅\n@${result.xUsername} is now linked to your Telegram account.`)
        .catch(() => undefined);
    }
    return Response.json(result);
  } catch (error) {
    console.error("Verify route failed:", error instanceof Error ? error.message : "unknown error");
    return Response.json({ ok: false, status: "unable_to_verify", message: "Verification service is not configured yet." }, { status: 503 });
  }
}
