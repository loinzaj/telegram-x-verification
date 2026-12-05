/**
 * Configurable TwitterAPI.io cost estimates.
 *
 * Defaults are the prices confirmed in the official documentation on
 * 2026-12-05. They are estimates for the admin dashboard only — the
 * provider's own balance (GET /oapi/my/info) is the source of truth.
 * If the provider changes prices, update the environment variables or
 * admin settings; do not edit verification logic.
 */

export interface ApiCostConfig {
  /** Credits per profile lookup (GET /twitter/user/info). */
  profileCredits: number;
  /** Credits per follow check (GET /twitter/user/check_follow_relationship). */
  followCheckCredits: number;
  /** Credits per user in batch lookup below 100 users. */
  batchProfileCredits: number;
  /** Credits that equal 1 USD. */
  creditsPerUsd: number;
  /** Warn the admin when remaining balance falls below this. */
  lowBalanceThresholdCredits: number;
}

export const DEFAULT_API_COSTS: ApiCostConfig = {
  profileCredits: 18,
  followCheckCredits: 100,
  batchProfileCredits: 18,
  creditsPerUsd: 100_000,
  lowBalanceThresholdCredits: 5_000,
};

function parseNonNegative(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function parsePositive(value: string | undefined, fallback: number): number {
  const parsed = parseNonNegative(value, fallback);
  return parsed > 0 ? parsed : fallback;
}

/** Read cost overrides from environment variables, safely. */
export function apiCostsFromEnv(
  env: Record<string, string | undefined> = process.env,
): ApiCostConfig {
  return {
    profileCredits: parseNonNegative(
      env.TWITTERAPI_COST_PROFILE_CREDITS,
      DEFAULT_API_COSTS.profileCredits,
    ),
    followCheckCredits: parseNonNegative(
      env.TWITTERAPI_COST_FOLLOW_CREDITS,
      DEFAULT_API_COSTS.followCheckCredits,
    ),
    batchProfileCredits: parseNonNegative(
      env.TWITTERAPI_COST_BATCH_PROFILE_CREDITS,
      DEFAULT_API_COSTS.batchProfileCredits,
    ),
    creditsPerUsd: parsePositive(
      env.TWITTERAPI_CREDITS_PER_USD,
      DEFAULT_API_COSTS.creditsPerUsd,
    ),
    lowBalanceThresholdCredits: parseNonNegative(
      env.TWITTERAPI_LOW_BALANCE_THRESHOLD_CREDITS,
      DEFAULT_API_COSTS.lowBalanceThresholdCredits,
    ),
  };
}

/** Estimated USD cost of a number of credits. Estimate only. */
export function estimateUsd(credits: number, config: ApiCostConfig): number {
  if (!Number.isFinite(credits) || credits <= 0) return 0;
  return credits / config.creditsPerUsd;
}

/**
 * Estimated credits for one full verification:
 * profile lookup + follow check + ownership re-fetch of the profile.
 */
export function estimateFullVerificationCredits(config: ApiCostConfig): number {
  return config.profileCredits * 2 + config.followCheckCredits;
}
