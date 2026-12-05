import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

const migrationsDir = new URL("../supabase/migrations/", import.meta.url);
const migrationFiles = readdirSync(migrationsDir).filter((name) => name.endsWith(".sql"));
const sql = migrationFiles
  .map((name) => readFileSync(new URL(name, migrationsDir), "utf8"))
  .join("\n");

const TABLES = [
  "telegram_users",
  "x_accounts",
  "verification_sessions",
  "verification_logs",
  "admin_users",
  "system_settings",
  "api_usage_logs",
  "admin_audit_logs",
  "admin_notifications",
];

test("Supabase migrations exist in order", () => {
  assert.deepEqual(migrationFiles.sort(), [
    "20261205174541_initial_schema.sql",
    "20261205180357_duplicate_protection.sql",
    "20261205180706_ownership_verification.sql",
    "20261205181316_admin_controls.sql",
  ]);
});

test("all Phase 3 tables are created", () => {
  for (const table of TABLES) {
    assert.match(sql, new RegExp(`create table if not exists public\\.${table}\\b`));
  }
});

test("one-to-one linking is enforced by UNIQUE constraints on both sides", () => {
  assert.match(sql, /x_user_id text not null unique/);
  assert.match(sql, /telegram_user_id bigint not null unique/);
  assert.match(sql, /references public\.telegram_users \(telegram_user_id\) on delete restrict/);
});

test("ownership and website tokens are hash-only and ownership cannot be disabled", () => {
  assert.match(sql, /website_token_hash text unique/);
  assert.match(sql, /ownership_code_hash text/);
  assert.doesNotMatch(sql, /\bwebsite_token text\b/);
  assert.doesNotMatch(sql, /\bownership_code text\b/);
  assert.match(sql, /ownership_verification_enabled boolean not null default true\s+check \(ownership_verification_enabled = true\)/);
  assert.match(sql, /ownership_verified_x_user_id = x_user_id/);
});

test("settings seed uses approved target and 30-day minimum", () => {
  assert.match(sql, /insert into public\.system_settings/);
  assert.match(sql, /values \(true, 'mood_67_', 30\)/);
});

test("RLS is enabled on every table with no public policies", () => {
  for (const table of TABLES) {
    assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security;`));
  }
  assert.doesNotMatch(sql, /create policy/i);
  assert.match(sql, /from public, anon, authenticated;/);
  assert.match(sql, /grant select, insert, update, delete on table/);
  assert.match(sql, /to service_role;/);
  assert.doesNotMatch(sql, /grant all on table/);
  assert.match(sql, /grant execute on function public\.set_updated_at\(\) to service_role;/);
});

test("unable_to_verify and duplicate outcomes are valid stored statuses", () => {
  assert.match(sql, /'unable_to_verify'/);
  assert.match(sql, /'duplicate_rejected'/);
  assert.match(sql, /'fully_verified'/);
});

test("token/code hashes require expiry and fully_verified requires every check", () => {
  assert.match(sql, /website_token_hash is not null and website_token_expires_at is not null/);
  assert.match(sql, /ownership_code_hash is not null and ownership_code_expires_at is not null/);
  assert.match(sql, /verification_sessions_ownership_code_hash_uidx/);
  assert.match(sql, /age_check_status in \('passed', 'not_required'\)/);
  assert.match(sql, /follow_check_status in \('passed', 'not_required'\)/);
});
