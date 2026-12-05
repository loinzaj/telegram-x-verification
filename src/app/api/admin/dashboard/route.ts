import { isAdminRequestAuthorized } from "@/lib/admin-auth";
import { supabaseRepositoryFromEnv } from "@/lib/supabase-server";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  if (!isAdminRequestAuthorized(request)) {
    return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  try {
    const data = await supabaseRepositoryFromEnv().getAdminDashboard();
    return Response.json({ ok: true, data });
  } catch {
    return Response.json({ ok: false, error: "Dashboard data unavailable. Check Supabase setup." }, { status: 503 });
  }
}
