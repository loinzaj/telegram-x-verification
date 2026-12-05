import {
  adminSessionCookie,
  createAdminSessionToken,
  isValidAdminPassword,
} from "@/lib/admin-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  if (!isValidAdminPassword(String(body.password ?? ""), process.env.ADMIN_PASSWORD)) {
    return Response.json({ ok: false, error: "Invalid admin password." }, { status: 401 });
  }
  const token = createAdminSessionToken(process.env.ADMIN_SESSION_SECRET ?? "");
  return Response.json(
    { ok: true },
    { headers: { "Set-Cookie": adminSessionCookie(token) } },
  );
}
