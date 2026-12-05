import { isAdminRequestAuthorized } from "@/lib/admin-auth";
import { supabaseRepositoryFromEnv } from "@/lib/supabase-server";
export const runtime = "nodejs";
export async function POST(request: Request) {
  if (!isAdminRequestAuthorized(request)) return Response.json({ ok: false }, { status: 401 });
  const adminId = Number(process.env.ADMIN_TELEGRAM_ID);
  const body = await request.json().catch(() => ({}));
  const outcome = await supabaseRepositoryFromEnv().releaseXAccount(
    adminId, String(body.xUserId ?? ""), String(body.reason ?? ""),
  );
  return Response.json({ ok: outcome === "released", outcome });
}
