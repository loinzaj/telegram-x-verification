/**
 * Credit state decisions (pure logic, implemented against the real
 * provider in Phases 4 and 9).
 *
 * Policy fixed by the admin on 2026-12-05:
 * - Use the available credit balance. Whether the provider spends free
 *   credits before purchased credits is NOT documented, so we never
 *   assume an order; we only track the total remaining balance.
 * - Purchases are manual only. Nothing here can buy credits.
 * - Exhausted credits pause only API-dependent verification.
 * - Verification resumes after a successful balance check shows credits.
 */

export type CreditState =
  | "ok"
  | "low"
  | "exhausted"
  | "unknown";

export interface CreditDecision {
  state: CreditState;
  /** Whether API-dependent verification may run right now. */
  verificationAllowed: boolean;
  /** Whether the admin should be notified about this state. */
  notifyAdmin: boolean;
}

/**
 * Decide from a remaining-balance reading.
 * `null` means the balance could not be fetched: state is "unknown",
 * verification is not blocked on a guess, and the admin dashboard must
 * show "balance unavailable" instead of inventing a number.
 */
export function decideFromBalance(
  remainingCredits: number | null,
  lowBalanceThresholdCredits: number,
): CreditDecision {
  if (remainingCredits === null || !Number.isFinite(remainingCredits)) {
    return { state: "unknown", verificationAllowed: true, notifyAdmin: false };
  }
  if (remainingCredits <= 0) {
    // Balance API reports recharge credits; bonus credits may still exist,
    // so 0 here is not proof of exhaustion. Real exhaustion surfaces as
    // HTTP 402 during verification.
    return { state: "unknown", verificationAllowed: true, notifyAdmin: false };
  }
  if (remainingCredits < lowBalanceThresholdCredits) {
    return { state: "low", verificationAllowed: true, notifyAdmin: true };
  }
  return { state: "ok", verificationAllowed: true, notifyAdmin: false };
}

/**
 * HTTP 402 means out of credits. Official guidance: stop retrying.
 * The caller must pause verification, notify the admin once, and only
 * resume after a balance check confirms credits were added manually.
 */
export function isCreditsExhaustedStatus(httpStatus: number): boolean {
  return httpStatus === 402;
}

/**
 * Retry policy from the official error documentation:
 * retry 429 / 500 / 502 / 503 / network timeouts with backoff;
 * never retry 400 / 401 / 402 / 403 / 404 unchanged.
 */
export function isRetryableStatus(httpStatus: number): boolean {
  return httpStatus === 429 || httpStatus === 500 || httpStatus === 502 || httpStatus === 503;
}
