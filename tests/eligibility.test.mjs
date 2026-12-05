import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_ELIGIBILITY_SETTINGS,
  normalizeXUsername,
  verifyXAccountEligibility,
} from "../src/lib/eligibility.ts";
import { TwitterApiError } from "../src/lib/twitterapi.ts";

const NOW = new Date("2026-12-05T12:00:00.000Z");

function profile(overrides = {}) {
  return {
    id: "123456789",
    username: "alice",
    displayName: "Alice",
    bio: "",
    // Exactly 30 days before NOW.
    createdAtRaw: "2026-11-05T12:00:00.000000Z",
    isProtected: false,
    unavailable: false,
    unavailableReason: null,
    ...overrides,
  };
}

function api({ profileResult = profile(), followResult = { following: true, followedBy: false } } = {}) {
  const calls = { profile: 0, follow: 0, followArgs: null };
  return {
    calls,
    async getProfileByUsername() {
      calls.profile += 1;
      if (profileResult instanceof Error) throw profileResult;
      return profileResult;
    },
    async checkFollowRelationship(source, target) {
      calls.follow += 1;
      calls.followArgs = [source, target];
      if (followResult instanceof Error) throw followResult;
      return followResult;
    },
  };
}

test("username normalization accepts handle and profile URL only", () => {
  assert.equal(normalizeXUsername("@alice_1"), "alice_1");
  assert.equal(normalizeXUsername("https://x.com/alice_1"), "alice_1");
  assert.equal(normalizeXUsername("https://example.com/alice_1"), null);
  assert.equal(normalizeXUsername("bad name!"), null);
});

test("passing account at exactly 30 days follows configured target", async () => {
  const fake = api();
  const result = await verifyXAccountEligibility(
    "https://x.com/alice",
    fake,
    DEFAULT_ELIGIBILITY_SETTINGS,
    NOW,
  );
  assert.equal(result.eligible, true);
  assert.equal(result.status, "follow_passed");
  assert.equal(result.accountAgeDays, 30);
  assert.deepEqual(result.checks, { exists: "passed", age: "passed", follow: "passed" });
  assert.deepEqual(fake.calls.followArgs, ["alice", "mood_67_"]);
});

test("too-new account fails age and does not spend follow check", async () => {
  const fake = api({
    profileResult: profile({ createdAtRaw: "2026-11-06T12:00:01.000000Z" }),
  });
  const result = await verifyXAccountEligibility("alice", fake, DEFAULT_ELIGIBILITY_SETTINGS, NOW);
  assert.equal(result.eligible, false);
  assert.equal(result.status, "failed");
  assert.equal(result.message, "Your X account must be at least 30 days old.");
  assert.equal(fake.calls.follow, 0);
});

test("not following target fails with required message", async () => {
  const fake = api({ followResult: { following: false, followedBy: true } });
  const result = await verifyXAccountEligibility("alice", fake, DEFAULT_ELIGIBILITY_SETTINGS, NOW);
  assert.equal(result.status, "failed");
  assert.equal(result.checks.follow, "failed");
  assert.equal(result.message, "Please follow our official X account and try again.");
});

test("missing account fails; provider uncertainty is Unable to Verify", async () => {
  const missing = api({
    profileResult: new TwitterApiError("user_not_found", "not found"),
  });
  const missingResult = await verifyXAccountEligibility("alice", missing, DEFAULT_ELIGIBILITY_SETTINGS, NOW);
  assert.equal(missingResult.status, "failed");
  assert.equal(missingResult.reasonCode, "x_account_not_found");

  const exhausted = api({
    profileResult: new TwitterApiError("credits_exhausted", "402"),
  });
  const exhaustedResult = await verifyXAccountEligibility("alice", exhausted, DEFAULT_ELIGIBILITY_SETTINGS, NOW);
  assert.equal(exhaustedResult.status, "unable_to_verify");
  assert.equal(exhaustedResult.eligible, false);
});

test("protected and suspended accounts are Unable to Verify, never passed", async () => {
  const protectedFake = api({ profileResult: profile({ isProtected: true }) });
  const protectedResult = await verifyXAccountEligibility(
    "alice",
    protectedFake,
    DEFAULT_ELIGIBILITY_SETTINGS,
    NOW,
  );
  assert.equal(protectedResult.status, "unable_to_verify");
  assert.equal(protectedResult.checks.follow, "unable_to_verify");
  assert.equal(protectedFake.calls.follow, 0);

  const suspendedFake = api({
    profileResult: profile({
      id: "",
      username: "",
      unavailable: true,
      unavailableReason: "suspended",
    }),
  });
  const suspendedResult = await verifyXAccountEligibility(
    "alice",
    suspendedFake,
    DEFAULT_ELIGIBILITY_SETTINGS,
    NOW,
  );
  assert.equal(suspendedResult.status, "unable_to_verify");
  assert.equal(suspendedFake.calls.follow, 0);
});

test("unparseable/future creation date and unclear follow response are uncertain", async () => {
  for (const createdAtRaw of ["not-a-date", "2027-01-01T00:00:00.000000Z", null]) {
    const fake = api({ profileResult: profile({ createdAtRaw }) });
    const result = await verifyXAccountEligibility("alice", fake, DEFAULT_ELIGIBILITY_SETTINGS, NOW);
    assert.equal(result.status, "unable_to_verify");
    assert.equal(result.checks.age, "unable_to_verify");
    assert.equal(fake.calls.follow, 0);
  }

  const unclearFollow = api({
    followResult: new TwitterApiError("invalid_response", "unclear"),
  });
  const result = await verifyXAccountEligibility(
    "alice",
    unclearFollow,
    DEFAULT_ELIGIBILITY_SETTINGS,
    NOW,
  );
  assert.equal(result.status, "unable_to_verify");
  assert.equal(result.checks.follow, "unable_to_verify");
});

test("settings are configurable and disabled checks are explicit", async () => {
  const fake = api({
    profileResult: profile({ createdAtRaw: "2026-12-01T12:00:00.000000Z" }),
  });
  const result = await verifyXAccountEligibility(
    "alice",
    fake,
    {
      targetXUsername: "@other_target",
      minAccountAgeDays: 3,
      ageCheckEnabled: true,
      followCheckEnabled: true,
    },
    NOW,
  );
  assert.equal(result.eligible, true);
  assert.deepEqual(fake.calls.followArgs, ["alice", "other_target"]);

  const disabledFake = api({ profileResult: profile({ isProtected: true }) });
  const disabled = await verifyXAccountEligibility(
    "alice",
    disabledFake,
    { ...DEFAULT_ELIGIBILITY_SETTINGS, ageCheckEnabled: false, followCheckEnabled: false },
    NOW,
  );
  assert.equal(disabled.eligible, true);
  assert.equal(disabled.status, "profile_verified");
  assert.deepEqual(disabled.checks, {
    exists: "passed",
    age: "not_required",
    follow: "not_required",
  });
  assert.equal(disabledFake.calls.follow, 0);
});
