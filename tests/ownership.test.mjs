import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  generateOwnershipCode,
  hashOwnershipCode,
  issueOwnershipCode,
  verifyOwnershipAndClaim,
  verifyOwnershipFromBio,
} from "../src/lib/ownership.ts";
import { TwitterApiError } from "../src/lib/twitterapi.ts";

const NOW = new Date("2026-12-06T00:00:00.000Z");
const CODE = "XV-7K9Q-2M8P-4R6T";

const migration = readFileSync(
  new URL(
    "../supabase/migrations/20261205180706_ownership_verification.sql",
    import.meta.url,
  ),
  "utf8",
);

function challenge(overrides = {}) {
  return {
    verificationSessionId: "session-1",
    telegramUserId: 111,
    xUserId: "999",
    xUsername: "alice",
    codeHash: hashOwnershipCode(CODE),
    expiresAt: new Date(NOW.getTime() + 30 * 60_000),
    usedAt: null,
    ownershipStatus: "pending",
    ...overrides,
  };
}

function repository(overrides = {}) {
  const calls = { issue: [], verify: [], failure: [] };
  return {
    calls,
    async issueOwnershipCode(input) {
      calls.issue.push(input);
      return overrides.issueOutcome ?? "issued";
    },
    async getOwnershipChallenge() {
      return overrides.challenge ?? challenge();
    },
    async verifyOwnershipCode(input) {
      calls.verify.push(input);
      return overrides.verifyOutcome ?? "verified";
    },
    async recordOwnershipFailure(input) {
      calls.failure.push(input);
      return overrides.failureOutcome ?? "attempt_recorded";
    },
  };
}

function profile(overrides = {}) {
  return {
    id: "999",
    username: "alice",
    displayName: "Alice",
    bio: `hello ${CODE} world`,
    createdAtRaw: "2020-01-01T00:00:00.000000Z",
    isProtected: false,
    unavailable: false,
    unavailableReason: null,
    ...overrides,
  };
}

test("code generation is formatted and hashing is SHA-256", () => {
  const code = generateOwnershipCode((size) => Buffer.alloc(size, 1));
  assert.match(code, /^XV-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.match(hashOwnershipCode(code), /^[a-f0-9]{64}$/);
  assert.notEqual(hashOwnershipCode(code), code);
});

test("issuing stores hash only and gives bio instructions with 30-minute expiry", async () => {
  const repo = repository();
  const issued = await issueOwnershipCode(
    {
      verificationSessionId: "session-1",
      telegramUserId: 111,
      xUserId: "999",
      xUsername: "alice",
    },
    repo,
    NOW,
    (size) => Buffer.alloc(size, 2),
  );
  assert.equal(issued.ok, true);
  assert.match(issued.instructions, /temporarily add this exact code/i);
  assert.equal(issued.expiresAt.getTime() - NOW.getTime(), 30 * 60_000);
  assert.equal(repo.calls.issue[0].codeHash, hashOwnershipCode(issued.code));
  assert.equal(JSON.stringify(repo.calls.issue[0]).includes(issued.code), false);
});

test("exact code in latest bio verifies against permanent ID", async () => {
  const repo = repository();
  const result = await verifyOwnershipFromBio(
    { verificationSessionId: "session-1", telegramUserId: 111, code: CODE },
    repo,
    { async getProfileByUsername() { return profile(); } },
    NOW,
  );
  assert.equal(result.verified, true);
  assert.equal(result.status, "ownership_verified");
  assert.equal(repo.calls.verify[0].xUserId, "999");
  assert.equal(repo.calls.verify[0].codeHash, hashOwnershipCode(CODE));
});

test("missing/changed bio and ID mismatch never verify", async () => {
  for (const bioProfile of [
    profile({ bio: "code removed" }),
    profile({ id: "1000" }),
  ]) {
    const repo = repository();
    const result = await verifyOwnershipFromBio(
      { verificationSessionId: "session-1", telegramUserId: 111, code: CODE },
      repo,
      { async getProfileByUsername() { return bioProfile; } },
      NOW,
    );
    assert.equal(result.verified, false);
    assert.equal(repo.calls.verify.length, 0);
    assert.equal(repo.calls.failure.length, 1);
  }
});

test("expired and reused codes are rejected before API call", async () => {
  for (const overrides of [
    { expiresAt: new Date(NOW.getTime() - 1) },
    { usedAt: NOW, ownershipStatus: "verified" },
  ]) {
    let apiCalls = 0;
    const repo = repository({ challenge: challenge(overrides) });
    const result = await verifyOwnershipFromBio(
      { verificationSessionId: "session-1", telegramUserId: 111, code: CODE },
      repo,
      {
        async getProfileByUsername() {
          apiCalls += 1;
          return profile();
        },
      },
      NOW,
    );
    assert.equal(result.verified, false);
    assert.equal(apiCalls, 0);
  }
});

test("API errors are Unable to Verify and do not consume code", async () => {
  const repo = repository();
  const result = await verifyOwnershipFromBio(
    { verificationSessionId: "session-1", telegramUserId: 111, code: CODE },
    repo,
    {
      async getProfileByUsername() {
        throw new TwitterApiError("credits_exhausted", "402");
      },
    },
    NOW,
  );
  assert.equal(result.status, "unable_to_verify");
  assert.equal(repo.calls.verify.length, 0);
  assert.equal(repo.calls.failure.length, 0);
});

test("database functions enforce hash-only, expiry, single-use, identity, service role", () => {
  assert.match(migration, /p_ownership_code_hash !~ '\^\[a-f0-9\]\{64\}\$'/);
  assert.match(migration, /interval '30 minutes'/);
  assert.match(migration, /ownership_code_used_at is not null/);
  assert.match(migration, /ownership_verified_x_user_id = p_x_user_id/);
  assert.match(migration, /status = 'ownership_verified'/);
  assert.match(migration, /from public, anon, authenticated;/);
  assert.match(migration, /to service_role;/);
  assert.doesNotMatch(migration, /p_ownership_code text/);
});

test("claim callback runs only after successful ownership", async () => {
  let claimCalls = 0;
  const claim = async () => {
    claimCalls += 1;
    return "linked";
  };
  const failed = await verifyOwnershipAndClaim(
    { verificationSessionId: "session-1", telegramUserId: 111, code: CODE },
    repository(),
    { async getProfileByUsername() { return profile({ bio: "missing" }); } },
    claim,
    NOW,
  );
  assert.equal(failed.claimResult, null);
  assert.equal(claimCalls, 0);

  const passed = await verifyOwnershipAndClaim(
    { verificationSessionId: "session-1", telegramUserId: 111, code: CODE },
    repository(),
    { async getProfileByUsername() { return profile(); } },
    claim,
    NOW,
  );
  assert.equal(passed.claimResult, "linked");
  assert.equal(claimCalls, 1);
});

test("review fixes: expired session, reissue limit, status gate", () => {
  assert.match(migration, /v_session\.expires_at <= now\(\)/);
  assert.match(migration, /ownership_issue_count/);
  assert.match(migration, /issue_limit_reached/);
  assert.match(migration, /ownership_status not in \('pending', 'failed'\)/);
});
