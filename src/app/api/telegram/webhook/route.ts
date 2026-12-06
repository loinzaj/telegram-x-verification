import { handleTelegramUpdate } from "@/lib/bot-handler";
import { supabaseRepositoryFromEnv } from "@/lib/supabase-server";
import {
  isValidTelegramWebhookSecret,
  TelegramBotClient,
  type TelegramUpdate,
} from "@/lib/telegram";
import { twitterApiClientFromEnv } from "@/lib/twitterapi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const providedSecret = request.headers.get("x-telegram-bot-api-secret-token");
  if (
    !isValidTelegramWebhookSecret(
      providedSecret,
      process.env.TELEGRAM_WEBHOOK_SECRET,
    )
  ) {
    return Response.json({ ok: false }, { status: 401 });
  }

  let update: TelegramUpdate;
  try {
    update = (await request.json()) as TelegramUpdate;
  } catch {
    return Response.json({ ok: false }, { status: 400 });
  }

  try {
    const repository = supabaseRepositoryFromEnv();
    // Lazy: /start, /help and /status must reply even before the X API key
    // is configured. The client is only constructed on first X API use,
    // where a missing key surfaces as Unable to Verify.
    let client: ReturnType<typeof twitterApiClientFromEnv> | null = null;
    const getClient = () =>
      (client ??= twitterApiClientFromEnv(process.env, {
        onUsage: (event) => repository.logApiUsage(event),
      }));
    const api = {
      getProfileByUsername: (username: string) =>
        getClient().getProfileByUsername(username),
      checkFollowRelationship: (source: string, target: string) =>
        getClient().checkFollowRelationship(source, target),
    };
    const messenger = new TelegramBotClient(
      process.env.TELEGRAM_BOT_TOKEN ?? "",
    );
    await handleTelegramUpdate(update, {
      repository,
      api,
      messenger,
      appBaseUrl: process.env.WEBSITE_BASE_URL ?? "https://sixtysaven-verify.netlify.app",
    });
  } catch (error) {
    // Return 200 after authentication so Telegram does not retry the same
    // update forever. Log only a safe message, never secrets or payloads.
    console.error(
      "Telegram webhook handling failed:",
      error instanceof Error ? error.message : "unknown error",
    );
  }

  return Response.json({ ok: true });
}
