import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { SupabaseServerRepository } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as { token?: string; address?: string };
    const token = String(body.token ?? "");
    const address = String(body.address ?? "").trim();
    if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address)) {
      return NextResponse.json({ ok: false, message: "Enter a valid TRX address." });
    }
    const repo = new SupabaseServerRepository({
      url: process.env.SUPABASE_URL ?? "",
      serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
    });
    const hash = createHash("sha256").update(token).digest("hex");
    const session = await repo.getSessionByWebsiteTokenHash(hash);
    if (!session || session.status !== "fully_verified") {
      return NextResponse.json({ ok: false, message: "Reward is only for verified users. Verify your X account first." });
    }
    if ((session.metadata as Record<string, unknown>)?.rewardClaimed) {
      return NextResponse.json({ ok: false, message: "Reward already claimed." });
    }
    const privateKey = (process.env.TRON_PRIVATE_KEY ?? "").trim();
    if (!privateKey) {
      return NextResponse.json({ ok: false, message: "Reward wallet is not configured yet. Please try again later." });
    }
    // Mark claimed before sending to prevent double payment.
    await repo.updateSession(session.id, {
      metadata: { ...session.metadata, rewardClaimed: true, rewardAddress: address },
    });
    const { TronWeb } = await import("tronweb");
    const tronWeb = new TronWeb({ fullHost: "https://api.trongrid.io", privateKey });
    const tx = await tronWeb.transactionBuilder.sendTrx(address, 50000);
    const signed = await tronWeb.trx.sign(tx);
    const result = await tronWeb.trx.sendRawTransaction(signed);
    if (!result?.result) throw new Error("Tron broadcast failed");
    return NextResponse.json({
      ok: true,
      message: "0.05 TRX sent successfully ✅",
      txid: signed.txID,
    });
  } catch (error) {
    console.error("Reward claim failed:", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ ok: false, message: "Payment failed. Please try again later." });
  }
}
