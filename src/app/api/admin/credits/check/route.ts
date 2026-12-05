import { isAdminRequestAuthorized } from "@/lib/admin-auth";
import { apiCostsFromEnv } from "@/lib/api-costs";
import { checkCreditBalance } from "@/lib/credit-monitor";
import { supabaseRepositoryFromEnv } from "@/lib/supabase-server";
import { TelegramBotClient } from "@/lib/telegram";
import { twitterApiClientFromEnv } from "@/lib/twitterapi";
export const runtime = "nodejs";
export async function POST(request: Request) {
  if (!isAdminRequestAuthorized(request)) return Response.json({ ok: false }, { status: 401 });
  const repository = supabaseRepositoryFromEnv();
  const api = twitterApiClientFromEnv(process.env, {
    onUsage: (event) => repository.logApiUsage(event),
  });
  let remaining: number | null = null;
  try {
    remaining = await api.getRemainingCredits();
  } catch {
    remaining = null;
  }
  const adminId = Number(process.env.ADMIN_TELEGRAM_ID);
  const bot = process.env.TELEGRAM_BOT_TOKEN
    ? new TelegramBotClient(process.env.TELEGRAM_BOT_TOKEN)
    : null;
  const result = await checkCreditBalance({
    remainingCredits: remaining,
    lowBalanceThresholdCredits: apiCostsFromEnv().lowBalanceThresholdCredits,
    adminTelegramUserId: adminId,
    repository,
    notifyAdmin: bot && adminId > 0
      ? async (message) => bot.sendMessage(adminId, message)
      : undefined,
  });
  return Response.json({ ok: true, result });
}
