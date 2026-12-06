import { supabaseRepositoryFromEnv } from "@/lib/supabase-server";
import { getWebsiteSessionStatus } from "@/lib/website-verification";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  try {
    return Response.json(await getWebsiteSessionStatus(token, supabaseRepositoryFromEnv()));
  } catch (error) {
    console.error("Verify route failed:", error instanceof Error ? error.message : "unknown error");
    return Response.json({ ok: false, status: "unable_to_verify", message: "Verification service is not configured yet." }, { status: 503 });
  }
}
