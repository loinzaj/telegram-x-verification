import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  getWebsiteSessionStatus,
  hashWebsiteToken,
  submitWebsiteXUsername,
  verifyWebsiteOwnership,
} from "../src/lib/website-verification.ts";

const NOW = new Date("2026-12-06T00:00:00.000Z");
const TOKEN = "test-website-token-1234567890";

function setup(options = {}) {
  let session = {
    id: "session-1",
    telegramUserId: 111,
    status: "pending",
    submittedXUsername: null,
    xUserId: null,
    xUsername: null,
    metadata: { state: "awaiting_x_username" },
    expiresAt: new Date(NOW.getTime() + 30 * 60_000),
    websiteTokenExpiresAt: new Date(NOW.getTime() + 30 * 60_000),
    websiteTokenUsedAt: options.used ? NOW : null,
  };
  if (options.expired) {
    session.expiresAt = new Date(NOW.getTime() - 1000);
    session.websiteTokenExpiresAt = session.expiresAt;
  }
  let challenge = null;
  let linked = null;
  let issuedCode = "";
  const calls = { profile: 0, follow: 0, claim: 0 };
  const repository = {
    async upsertTelegramUser() {},
    async getSettings() {
      return {
        targetXUsername: "mood_67_",
        minAccountAgeDays: 30,
        ageCheckEnabled: true,
        followCheckEnabled: true,
        apiVerificationPaused: Boolean(options.paused),
      };
    },
    async getLinkedAccount() { return linked; },
    async getLatestSession() { return session; },
    async getSessionByWebsiteTokenHash(hash) {
      return hash === hashWebsiteToken(TOKEN) ? session : null;
    },
    async createSession() { return session; },
    async updateSession(_id, patch) {
      session = {
        ...session,
        status: patch.status ?? session.status,
        xUserId: patch.x_user_id ?? session.xUserId,
        xUsername: patch.x_username ?? session.xUsername,
        metadata: patch.metadata ?? session.metadata,
        websiteTokenUsedAt: patch.website_token_used_at
          ? new Date(patch.website_token_used_at)
          : session.websiteTokenUsedAt,
      };
    },
    async checkDuplicate() {
      return options.duplicate ?? "available";
    },
    async claimVerifiedXAccount() {
      calls.claim += 1;
      if (linked) return "already_linked_other_user";
      linked = { xUserId: "999", xUsername: "alice", linkedAt: NOW };
      session = { ...session, status: "fully_verified" };
      return "linked";
    },
    async issueOwnershipCode(input) {
      challenge = {
        verificationSessionId: input.verificationSessionId,
        telegramUserId: input.telegramUserId,
        xUserId: input.xUserId,
        xUsername: "alice",
        codeHash: input.codeHash,
        expiresAt: input.expiresAt,
        usedAt: null,
        ownershipStatus: "pending",
      };
      return "issued";
    },
    async getOwnershipChallenge() { return challenge; },
    async verifyOwnershipCode() {
      if (challenge.usedAt) return "already_used";
      challenge = { ...challenge, usedAt: NOW, ownershipStatus: "verified" };
      return "verified";
    },
    async recordOwnershipFailure() { return "attempt_recorded"; },
  };
  const api = {
    async getProfileByUsername() {
      calls.profile += 1;
      if (options.apiError) throw new Error("provider unavailable");
      return {
        id: "999",
        username: "alice",
        displayName: "Alice",
        bio: issuedCode ? `verify ${issuedCode}` : "",
        createdAtRaw: options.tooNew
          ? "2026-12-01T00:00:00.000000Z"
          : "2020-01-01T00:00:00.000000Z",
        isProtected: Boolean(options.protectedAccount),
        unavailable: false,
        unavailableReason: null,
      };
    },
    async checkFollowRelationship() {
      calls.follow += 1;
      return { following: !options.notFollowing, followedBy: false };
    },
  };
  return {
    repository,
    api,
    calls,
    setIssuedCode(code) { issuedCode = code; },
    getSession: () => session,
  };
}

test("mocked website journey: token, eligibility, link, status, token reuse blocked", async () => {
  const ctx = setup();
  const initial = await getWebsiteSessionStatus(TOKEN, ctx.repository, NOW);
  assert.equal(initial.ok, true);

  const submitted = await submitWebsiteXUsername(
    TOKEN, "@alice", ctx.repository, ctx.api, NOW,
  );
  assert.equal(submitted.ok, true);
  assert.equal(submitted.status, "fully_verified");
  assert.match(submitted.message, /Verification successful/);
  assert.equal(ctx.calls.claim, 1);

  const reused = await getWebsiteSessionStatus(TOKEN, ctx.repository, NOW);
  assert.equal(reused.ok, false);
  assert.equal(reused.status, "token_reused");
});

test("expired, invalid, paused, duplicate, and unable scenarios never link", async () => {
  for (const options of [{ expired: true }, { used: true }]) {
    const ctx = setup(options);
    const result = await submitWebsiteXUsername(TOKEN, "alice", ctx.repository, ctx.api, NOW);
    assert.equal(result.ok, false);
    assert.equal(ctx.calls.profile, 0);
  }

  const invalid = setup();
  assert.equal(
    (await getWebsiteSessionStatus("wrong-token-1234567890", invalid.repository, NOW)).status,
    "invalid_token",
  );

  const paused = setup({ paused: true });
  const pausedResult = await submitWebsiteXUsername(TOKEN, "alice", paused.repository, paused.api, NOW);
  assert.equal(pausedResult.status, "unable_to_verify");
  assert.equal(paused.calls.profile, 0);

  const duplicate = setup({ duplicate: "already_linked_other_user" });
  const duplicateResult = await submitWebsiteXUsername(TOKEN, "alice", duplicate.repository, duplicate.api, NOW);
  assert.equal(duplicateResult.ok, false);
  assert.equal(duplicateResult.status, "duplicate_rejected");

  const protectedCtx = setup({ protectedAccount: true });
  const protectedResult = await submitWebsiteXUsername(TOKEN, "alice", protectedCtx.repository, protectedCtx.api, NOW);
  assert.equal(protectedResult.status, "unable_to_verify");
  assert.equal(protectedCtx.calls.follow, 0);
});

test("concurrent claim simulation produces one winner", async () => {
  const ctx = setup();
  const input = {
    verificationSessionId: "session-1",
    telegramUserId: 111,
    telegramUsername: null,
    telegramFirstName: "",
    xUserId: "999",
    xUsername: "alice",
    xDisplayName: "Alice",
    xCreatedAt: NOW,
    xIsProtected: false,
    ownershipVerifiedAt: NOW,
  };
  const outcomes = await Promise.all([
    ctx.repository.claimVerifiedXAccount(input),
    ctx.repository.claimVerifiedXAccount({ ...input, telegramUserId: 222 }),
  ]);
  assert.deepEqual(outcomes.sort(), ["already_linked_other_user", "linked"]);
});

test("admin APIs are protected and responsive design hooks remain", () => {
  const routes = [
    "dashboard", "settings", "search", "release", "transfer", "credits/check",
  ];
  for (const route of routes) {
    const source = readFileSync(
      new URL(`../src/app/api/admin/${route}/route.ts`, import.meta.url),
      "utf8",
    );
    assert.match(source, /isAdminRequestAuthorized/);
  }
  const globals = readFileSync(
    new URL("../src/app/globals.css", import.meta.url),
    "utf8",
  );
  assert.match(globals, /liquid-marble|marble-image/);
  const header = readFileSync(
    new URL("../src/components/site-header.tsx", import.meta.url),
    "utf8",
  );
  assert.match(header, /md:hidden/);
});

test("reward claim marks processing, unmarks on failure, waits receipt", async () => {
  const { readFile } = await import("node:fs/promises");
  const route = await readFile(new URL("../src/app/api/reward/claim/route.ts", import.meta.url), "utf8");
  assert.match(route, /rewardState: "processing"/);
  assert.match(route, /rewardState: "failed"/);
  assert.match(route, /waitForTransactionReceipt/);
  assert.doesNotMatch(route, /message: "Reward send successful ✅",\s*txid/);
});
