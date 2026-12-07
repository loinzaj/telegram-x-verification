import assert from "node:assert/strict";
import { test } from "node:test";
import { handleTelegramUpdate } from "../src/lib/bot-handler.ts";
import { hashOwnershipCode } from "../src/lib/ownership.ts";
import { SupabaseServerRepository } from "../src/lib/supabase-server.ts";
import { isValidTelegramWebhookSecret } from "../src/lib/telegram.ts";

const NOW = new Date("2026-12-06T00:00:00.000Z");

function update(text, extra = {}) {
  return {
    update_id: 1,
    message: {
      message_id: 1,
      from: { id: 111, first_name: "Alice", username: "alice_tg" },
      chat: { id: 111, type: "private" },
      text,
    },
    ...extra,
  };
}

function setup() {
  const sent = [];
  let session = null;
  let challenge = null;
  const calls = { claim: 0, issue: 0 };
  const repository = {
    async upsertTelegramUser() {},
    async getSettings() {
      return {
        targetXUsername: "mood_67_",
        minAccountAgeDays: 30,
        ageCheckEnabled: true,
        followCheckEnabled: true,
      };
    },
    async getLinkedAccount() { return null; },
    async getLatestSession() { return session; },
    async createSession() {
      session = {
        id: "session-1",
        telegramUserId: 111,
        status: "pending",
        submittedXUsername: null,
        xUserId: null,
        xUsername: null,
        metadata: { state: "awaiting_x_username" },
        expiresAt: new Date(NOW.getTime() + 30 * 60_000),
      };
      return session;
    },
    async updateSession(_id, patch) {
      session = {
        ...session,
        status: patch.status ?? session.status,
        xUserId: patch.x_user_id ?? session.xUserId,
        xUsername: patch.x_username ?? session.xUsername,
        metadata: patch.metadata ?? session.metadata,
      };
    },
    async checkDuplicate() { return "available"; },
    async claimVerifiedXAccount() {
      calls.claim += 1;
      return "linked";
    },
    async issueOwnershipCode(input) {
      calls.issue += 1;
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
    async verifyOwnershipCode() { return "verified"; },
    async recordOwnershipFailure() { return "attempt_recorded"; },
  };
  let issuedCode = "";
  const api = {
    async getProfileByUsername() {
      return {
        id: "999",
        username: "alice",
        displayName: "Alice",
        bio: issuedCode ? `code ${issuedCode}` : "",
        createdAtRaw: "2020-01-01T00:00:00.000000Z",
        isProtected: false,
        unavailable: false,
        unavailableReason: null,
      };
    },
    async checkFollowRelationship() {
      return { following: true, followedBy: false };
    },
  };
  const messenger = {
    async sendMessage(_chatId, text, buttons) {
      sent.push({ text, buttons });
      const match = text.match(/XV-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}/);
      if (match) issuedCode = match[0];
    },
    async answerCallbackQuery() {},
  };
  return {
    sent,
    calls,
    deps: {
      repository,
      api,
      messenger,
      appBaseUrl: "https://example.vercel.app",
      now: () => NOW,
    },
    getChallenge: () => challenge,
    getIssuedCode: () => issuedCode,
  };
}

test("webhook secret check is exact", () => {
  assert.equal(isValidTelegramWebhookSecret("secret", "secret"), true);
  assert.equal(isValidTelegramWebhookSecret("wrong", "secret"), false);
  assert.equal(isValidTelegramWebhookSecret(null, "secret"), false);
});

test("start/help/status commands respond", async () => {
  const { sent, deps } = setup();
  await handleTelegramUpdate(update("/start"), deps);
  await handleTelegramUpdate(update("/help"), deps);
  await handleTelegramUpdate(update("/status"), deps);
  assert.match(sent[0].text, /Welcome/);
  assert.match(sent[1].text, /\/verify/);
  assert.match(sent[2].text, /Not verified/);
});

test("full bot flow: verify by bot, username, check, claim", async () => {
  const ctx = setup();
  await handleTelegramUpdate(update("/start"), ctx.deps);
  assert.equal(ctx.sent.at(-1).buttons[0][0].text, "Verify by Bot");
  assert.equal(ctx.sent.at(-1).buttons[0][1].text, "Verify by Website");

  await handleTelegramUpdate({
    update_id: 2,
    callback_query: { id: "cb0", from: { id: 111, first_name: "Alice" }, message: { message_id: 2, chat: { id: 111, type: "private" } }, data: "verify_by_bot" },
  }, ctx.deps);
  assert.match(ctx.sent.at(-1).text, /send your X username/);

  await handleTelegramUpdate(update("@alice"), ctx.deps);
  assert.match(ctx.sent.at(-1).text, /Your X username: @alice/);
  assert.equal(ctx.sent.at(-1).buttons[0][0].text, "Check");

  await handleTelegramUpdate({
    update_id: 3,
    callback_query: { id: "cb1", from: { id: 111, first_name: "Alice" }, message: { message_id: 3, chat: { id: 111, type: "private" } }, data: "check_follow:session-1" },
  }, ctx.deps);
  assert.equal(ctx.calls.claim, 1);
  assert.match(ctx.sent.at(-1).text, /X verification passed/);
  assert.match(ctx.sent.at(-1).text, /ref_111/);
});

test("Supabase adapter uses service-role headers and duplicate query", async () => {
  let seen;
  const repo = new SupabaseServerRepository({
    url: "https://project.supabase.co",
    serviceRoleKey: "service-role-test",
    fetchFn: async (url, init) => {
      seen = { url: String(url), init };
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });
  assert.equal(await repo.checkDuplicate("999", 111), "available");
  assert.match(seen.url, /\/rest\/v1\/x_accounts\?/);
  assert.equal(seen.init.headers.apikey, "service-role-test");
  assert.equal(seen.init.headers.Authorization, "Bearer service-role-test");
});
