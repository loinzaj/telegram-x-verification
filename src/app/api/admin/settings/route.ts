import { isAdminRequestAuthorized } from "@/lib/admin-auth";
import { supabaseRepositoryFromEnv } from "@/lib/supabase-server";
export const runtime = "nodejs";
export async function PATCH(request: Request) {
  if (!isAdminRequestAuthorized(request)) {
    return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const adminId = Number(process.env.ADMIN_TELEGRAM_ID);
  if (!Number.isSafeInteger(adminId) || adminId <= 0) {
    return Response.json({ ok: false, error: "ADMIN_TELEGRAM_ID is not configured." }, { status: 503 });
  }
  const body = await request.json().catch(() => ({}));
  const target = String(body.targetXUsername ?? "").replace(/^@/, "");
  const minAge = Number(body.minAccountAgeDays);
  if (!/^[A-Za-z0-9_]{1,15}$/.test(target) || !Number.isInteger(minAge) || minAge < 0 || minAge > 3650) {
    return Response.json({ ok: false, error: "Invalid settings." }, { status: 400 });
  }
  const settings = await supabaseRepositoryFromEnv().updateSettings(adminId, {
    target_x_username: target,
    min_account_age_days: minAge,
    age_check_enabled: body.ageCheckEnabled !== false,
    follow_check_enabled: body.followCheckEnabled !== false,
    low_credit_threshold_credits: Math.max(0, Number(body.lowCreditThresholdCredits ?? 5000) || 0),
  });
  return Response.json({ ok: true, settings });
}
