/**
 * Phase 9 credit balance monitoring.
 * Purchases are manual only; this code can warn and pause, never buy.
 */

import { decideFromBalance } from "./credit-policy.ts";

export interface CreditMonitorRepository {
  recordCreditState(input: {
    remainingCredits: number | null;
    paused: boolean;
    reason: string | null;
    notified: "low" | "exhausted" | null;
  }): Promise<void>;
  createAdminNotification(input: {
    type: "low_credits" | "exhausted_credits" | "system_error";
    dedupeKey: string;
    recipientTelegramUserId: number;
    title: string;
    message: string;
  }): Promise<boolean>;
  markAdminNotificationSent(dedupeKey: string): Promise<void>;
}

export async function checkCreditBalance(input: {
  remainingCredits: number | null;
  lowBalanceThresholdCredits: number;
  adminTelegramUserId: number;
  repository: CreditMonitorRepository;
  notifyAdmin?: (message: string) => Promise<void>;
  now?: Date;
}) {
  const decision = decideFromBalance(
    input.remainingCredits,
    input.lowBalanceThresholdCredits,
  );
  const now = input.now ?? new Date();
  let notified: "low" | "exhausted" | null = null;

  if (
    decision.notifyAdmin &&
    (decision.state === "low" || decision.state === "exhausted") &&
    input.adminTelegramUserId > 0
  ) {
    const day = now.toISOString().slice(0, 10);
    const dedupeKey = `${decision.state}_credits:${day}:${input.remainingCredits}`;
    const message =
      decision.state === "exhausted"
        ? "TwitterAPI.io credits are exhausted. Verification is paused until you manually add credits on the provider dashboard."
        : `TwitterAPI.io credits are low: ${input.remainingCredits} remaining. Please review the provider dashboard.`;
    const created = await input.repository.createAdminNotification({
      type: decision.state === "exhausted" ? "exhausted_credits" : "low_credits",
      dedupeKey,
      recipientTelegramUserId: input.adminTelegramUserId,
      title:
        decision.state === "exhausted"
          ? "API credits exhausted"
          : "API credits low",
      message,
    });
    if (created) {
      notified = decision.state;
      if (input.notifyAdmin) {
        await input.notifyAdmin(message);
        await input.repository.markAdminNotificationSent(dedupeKey);
      }
    }
  }

  await input.repository.recordCreditState({
    remainingCredits: input.remainingCredits,
    paused: decision.state === "exhausted",
    reason:
      decision.state === "exhausted"
        ? "TwitterAPI.io credits exhausted; manual top-up required."
        : null,
    notified,
  });

  return { ...decision, remainingCredits: input.remainingCredits, notified };
}
