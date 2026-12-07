import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_API_COSTS,
  apiCostsFromEnv,
  estimateFullVerificationCredits,
  estimateUsd,
} from "../src/lib/api-costs.ts";
import {
  decideFromBalance,
  isCreditsExhaustedStatus,
  isRetryableStatus,
} from "../src/lib/credit-policy.ts";

test("default costs match documented prices", () => {
  assert.equal(DEFAULT_API_COSTS.profileCredits, 18);
  assert.equal(DEFAULT_API_COSTS.followCheckCredits, 100);
  assert.equal(estimateFullVerificationCredits(DEFAULT_API_COSTS), 136);
  assert.equal(estimateUsd(100_000, DEFAULT_API_COSTS), 1);
});

test("costs are configurable via environment, invalid values fall back", () => {
  const config = apiCostsFromEnv({
    TWITTERAPI_COST_PROFILE_CREDITS: "20",
    TWITTERAPI_COST_FOLLOW_CREDITS: "not-a-number",
    TWITTERAPI_CREDITS_PER_USD: "0",
  });
  assert.equal(config.profileCredits, 20);
  assert.equal(config.followCheckCredits, 100);
  assert.equal(config.creditsPerUsd, 100_000);
});

test("balance decisions: ok, low, exhausted, unknown", () => {
  assert.deepEqual(decideFromBalance(50_000, 5_000), {
    state: "ok",
    verificationAllowed: true,
    notifyAdmin: false,
  });
  assert.equal(decideFromBalance(100, 5_000).state, "low");
  assert.equal(decideFromBalance(100, 5_000).notifyAdmin, true);
  // 0 recharge credits is not proof of exhaustion (bonus credits may exist).
  assert.deepEqual(decideFromBalance(0, 5_000), {
    state: "unknown",
    verificationAllowed: true,
    notifyAdmin: false,
  });
  // Unknown balance must not block on a guess or invent a number.
  assert.equal(decideFromBalance(null, 5_000).state, "unknown");
  assert.equal(decideFromBalance(null, 5_000).verificationAllowed, true);
});

test("402 is exhausted and never retryable; 429/5xx are retryable", () => {
  assert.equal(isCreditsExhaustedStatus(402), true);
  assert.equal(isRetryableStatus(402), false);
  assert.equal(isRetryableStatus(400), false);
  assert.equal(isRetryableStatus(401), false);
  assert.equal(isRetryableStatus(429), true);
  assert.equal(isRetryableStatus(503), true);
});
