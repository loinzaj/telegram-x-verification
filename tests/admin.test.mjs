import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  adminSessionCookie,
  createAdminSessionToken,
  isAdminRequestAuthorized,
  isValidAdminPassword,
  isValidAdminSessionToken,
} from "../src/lib/admin-auth.ts";
import { checkCreditBalance } from "../src/lib/credit-monitor.ts";

const migration = readFileSync(
  new URL(
    "../supabase/migrations/20261205181316_admin_controls.sql",
    import.meta.url,
  ),
  "utf8",
);

test("admin password and HMAC session are secure", () => {
  assert.equal(isValidAdminPassword("correct", "correct"), true);
  assert.equal(isValidAdminPassword("wrong", "correct"), false);
  const now = new Date("2026-12-06T00:00:00Z");
  const token = createAdminSessionToken("session-secret", now);
  assert.equal(isValidAdminSessionToken(token, "session-secret", now), true);
  assert.equal(isValidAdminSessionToken(`${token}x`, "session-secret", now), false);
  assert.match(adminSessionCookie(token), /HttpOnly; Secure; SameSite=Strict/);
  const request = new Request("https://example.com/admin", {
    headers: { cookie: `x_admin_session=${token}` },
  });
  assert.equal(isAdminRequestAuthorized(request, "session-secret"), true);
});

test("low credits notify once through dedupe and do not pause", async () => {
  const seen = new Set();
  const states = [];
  let notifications = 0;
  const repository = {
    async createAdminNotification(input) {
      if (seen.has(input.dedupeKey)) return false;
      seen.add(input.dedupeKey);
      return true;
    },
    async markAdminNotificationSent() {},
    async recordCreditState(input) { states.push(input); },
  };
  const input = {
    remainingCredits: 100,
    lowBalanceThresholdCredits: 5000,
    adminTelegramUserId: 111,
    repository,
    notifyAdmin: async () => { notifications += 1; },
    now: new Date("2026-12-06T00:00:00Z"),
  };
  await checkCreditBalance(input);
  await checkCreditBalance(input);
  assert.equal(notifications, 1);
  assert.equal(states.at(-1).paused, false);
});

test("exhausted credits pause; manual top-up balance resumes", async () => {
  const states = [];
  const repository = {
    async createAdminNotification() { return true; },
    async markAdminNotificationSent() {},
    async recordCreditState(input) { states.push(input); },
  };
  const exhausted = await checkCreditBalance({
    remainingCredits: 0,
    lowBalanceThresholdCredits: 5000,
    adminTelegramUserId: 111,
    repository,
  });
  assert.equal(exhausted.verificationAllowed, false);
  assert.equal(states.at(-1).paused, true);

  const resumed = await checkCreditBalance({
    remainingCredits: 50000,
    lowBalanceThresholdCredits: 5000,
    adminTelegramUserId: 111,
    repository,
  });
  assert.equal(resumed.verificationAllowed, true);
  assert.equal(states.at(-1).paused, false);
});

test("release/transfer migration is audited and service-role only", () => {
  assert.match(migration, /admin_release_x_account/);
  assert.match(migration, /admin_transfer_x_account/);
  assert.match(migration, /insert into public\.admin_audit_logs/);
  assert.match(migration, /from public, anon, authenticated;/);
  assert.match(migration, /to service_role;/);
});
