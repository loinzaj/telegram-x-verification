import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { SupabaseServerRepository } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

const USDC_AVALANCHE = "0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E" as const;
const REWARD_USDC = 12000n; // 0.012 USDC (6 decimals)

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as { token?: string; address?: string };
    const token = String(body.token ?? "");
    const address = String(body.address ?? "").trim();
    if (!/^0x[0-9a-fA-F]{40}$/.test(address)) {
      return NextResponse.json({ ok: false, message: "Enter a valid AVAX address." });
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
    const meta = (session.metadata ?? {}) as Record<string, unknown>;
    if (meta.rewardClaimed || meta.rewardState === "claimed") {
      return NextResponse.json({ ok: false, message: "Reward already claimed." });
    }
    if (meta.rewardState === "processing" && Date.now() - Number(meta.rewardProcessingAt ?? 0) < 120_000) {
      return NextResponse.json({ ok: false, message: "Payment is processing. Please wait." });
    }
    const privateKey = (process.env.AVAX_PRIVATE_KEY ?? "").trim();
    if (!privateKey) {
      return NextResponse.json({ ok: false, message: "Reward wallet is not configured yet. Please try again later." });
    }
    await repo.updateSession(session.id, {
      metadata: { ...session.metadata, rewardState: "processing", rewardProcessingAt: Date.now(), rewardAddress: address },
    });
    try {
    const { createWalletClient, createPublicClient, http } = await import("viem");
    const { privateKeyToAccount } = await import("viem/accounts");
    const { avalanche } = await import("viem/chains");
    const account = privateKeyToAccount(
      (privateKey.startsWith("0x") ? privateKey : `0x${privateKey}`) as `0x${string}`,
    );
    const client = createWalletClient({ account, chain: avalanche, transport: http() });
    const txid = await client.writeContract({
      address: USDC_AVALANCHE,
      abi: [{
        type: "function", name: "transfer", stateMutability: "nonpayable",
        inputs: [{ name: "to", type: "address" }, { name: "amount", type: "uint256" }],
        outputs: [{ name: "", type: "bool" }],
      }],
      functionName: "transfer",
      args: [address as `0x${string}`, REWARD_USDC],
    });
    const publicClient = createPublicClient({ chain: avalanche, transport: http() });
    const receipt = await publicClient.waitForTransactionReceipt({ hash: txid, timeout: 60_000 });
    if (receipt.status !== "success") throw new Error("Transaction reverted");
    await repo.updateSession(session.id, {
      metadata: { ...session.metadata, rewardState: "claimed", rewardClaimed: true, rewardAddress: address, rewardTxid: txid },
    }).catch(() => undefined);
    return NextResponse.json({
      ok: true,
      message: "Reward send successful ✅",
    });
    } catch (error) {
      await repo.updateSession(session.id, {
        metadata: { ...session.metadata, rewardState: "failed" },
      }).catch(() => undefined);
      throw error;
    }
  } catch (error) {
    console.error("Reward claim failed:", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ ok: false, message: "Payment failed. Please try again later." });
  }
}
