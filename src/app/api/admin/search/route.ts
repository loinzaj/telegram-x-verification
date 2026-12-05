import { isAdminRequestAuthorized } from "@/lib/admin-auth";
import { supabaseRepositoryFromEnv } from "@/lib/supabase-server";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  if (!isAdminRequestAuthorized(request)) {
    return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const query = new URL(request.url).searchParams.get("q") ?? "";
  const results = await supabaseRepositoryFromEnv().searchAccounts(query);
  return Response.json({ ok: true, results });
}
