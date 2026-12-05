import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  checkXAccountDuplicate,
  claimVerifiedXAccount,
} from "../src/lib/duplicate-protection.ts";

const migration = readFileSync(
  new URL(
    "../supabase/migrations/20261205180357_duplicate_protection.sql",
    import.meta.url,
  ),
  "utf8",
);

function repository(checkOutcome, claimOutcome = checkOutcome) {
  return {
    async checkDuplicate() {
      return checkOutcome;
    },
    async claimVerifiedXAccount() {
      return claimOutcome;
    },
  };
}

const claimInput = {
  verificationSessionId: "00000000-0000-4000-8000-000000000001",
  telegramUserId: 111,
  telegramUsername: "alice_tg",
  telegramFirstName: "Alice",
  xUserId: "999",
  xUsername: "alice",
  xDisplayName: "Alice",
  xCreatedAt: new Date("2020-01-01T00:00:00Z"),
  xIsProtected: false,
  ownershipVerifiedAt: new Date("2026-12-05T12:00:00Z"),
};

test("available and same-user outcomes can continue", async () => {
  const available = await checkXAccountDuplicate("999", 111, repository("available"));
  assert.equal(available.canContinue, true);
  assert.equal(available.status, "pending");

  const same = await checkXAccountDuplicate(
    "999",
    111,
    repository("already_linked_same_user"),
  );
  assert.equal(same.canContinue, true);
  assert.equal(
    same.message,
    "This X account is already linked to your Telegram account.",
  );
});

test("other-user and Telegram-linked duplicates are rejected safely", async () => {
  const other = await checkXAccountDuplicate(
    "999",
    222,
    repository("already_linked_other_user"),
  );
  assert.equal(other.canContinue, false);
  assert.equal(other.status, "duplicate_rejected");
  assert.equal(
    other.message,
    "This X account has already been used by another Telegram account.",
  );
  assert.doesNotMatch(other.message, /111/);

  const telegramLinked = await claimVerifiedXAccount(
    claimInput,
    repository("available", "telegram_already_linked"),
  );
  assert.equal(telegramLinked.canContinue, false);
  assert.match(telegramLinked.message, /already linked to a different X account/);
});

test("claim maps linked and incomplete verification correctly", async () => {
  const linked = await claimVerifiedXAccount(
    claimInput,
    repository("available", "linked"),
  );
  assert.equal(linked.status, "fully_verified");
  assert.equal(linked.canContinue, true);

  const incomplete = await claimVerifiedXAccount(
    claimInput,
    repository("available", "verification_incomplete"),
  );
  assert.equal(incomplete.canContinue, false);
  assert.equal(incomplete.status, "failed");
});

test("invalid identity never reaches repository", async () => {
  let calls = 0;
  const repo = {
    async checkDuplicate() {
      calls += 1;
      return "available";
    },
    async claimVerifiedXAccount() {
      calls += 1;
      return "linked";
    },
  };
  const result = await checkXAccountDuplicate("username-not-id", 111, repo);
  assert.equal(result.outcome, "invalid_input");
  assert.equal(calls, 0);
});

test("database claim is atomic, gated, and service-role only", () => {
  assert.match(migration, /create or replace function public\.check_x_account_duplicate/);
  assert.match(migration, /create or replace function public\.claim_verified_x_account/);
  assert.match(migration, /on conflict do nothing/);
  assert.match(migration, /ownership_status <> 'verified'/);
  assert.match(migration, /age_check_status not in \('passed', 'not_required'\)/);
  assert.match(migration, /follow_check_status not in \('passed', 'not_required'\)/);
  assert.match(migration, /security definer/);
  assert.match(migration, /set search_path = public/);
  assert.match(migration, /from public, anon, authenticated;/);
  assert.match(migration, /to service_role;/);
  assert.doesNotMatch(migration, /grant execute[\s\S]*to (anon|authenticated)/);
});
