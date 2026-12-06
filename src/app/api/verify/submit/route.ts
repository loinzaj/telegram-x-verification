import { supabaseRepositoryFromEnv } from "@/lib/supabase-server";
import { twitterApiClientFromEnv } from "@/lib/twitterapi";
import { submitWebsiteXUsername } from "@/lib/website-verification";
export const runtime = "nodejs";
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  try {
    const repository = supabaseRepositoryFromEnv();
    const api = twitterApiClientFromEnv(process.env, {
      onUsage: (event) => repository.logApiUsage(event),
    });
    return Response.json(
      await submitWebsiteXUsername(String(body.token ?? ""), String(body.username ?? ""), repository, api),
    );
  } catch (error) {
    console.error("Verify route failed:", error instanceof Error ? error.message : "unknown error");
    return Response.json({ ok: false, status: "unable_to_verify", message: "Verification service is not configured yet." }, { status: 503 });
  }
}
