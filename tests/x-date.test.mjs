import assert from "node:assert/strict";
import { test } from "node:test";
import { checkAccountAge, parseXCreatedAt } from "../src/lib/x-date.ts";

test("parses ISO 8601 from /twitter/user/info", () => {
  const date = parseXCreatedAt("2007-12-19T20:20:32.000000Z");
  assert.equal(date?.toISOString(), "2007-12-19T20:20:32.000Z");
});

test("parses ISO 8601 with a timezone offset", () => {
  const date = parseXCreatedAt("2024-01-15T12:00:00+06:00");
  assert.equal(date?.toISOString(), "2024-01-15T06:00:00.000Z");
});

test("parses the classic X date format", () => {
  const date = parseXCreatedAt("Wed Dec 19 20:20:32 +0000 2007");
  assert.equal(date?.toISOString(), "2007-12-19T20:20:32.000Z");
});

test("both documented formats give the same moment", () => {
  assert.equal(
    parseXCreatedAt("2007-12-19T20:20:32.000000Z")?.getTime(),
    parseXCreatedAt("Wed Dec 19 20:20:32 +0000 2007")?.getTime(),
  );
});

test("rejects unknown or unsafe values instead of guessing", () => {
  for (const bad of [
    "",
    "   ",
    null,
    undefined,
    1234567890,
    "19/12/2007",
    "2007-12-19",
    "2007-12-19 20:20:32",
    "not a date",
    "2024-02-30T00:00:00Z", // impossible calendar date
    "Wed Foo 19 20:20:32 +0000 2007",
    "Mon Dec 19 20:20:32 +0000 2007", // weekday does not match the date
  ]) {
    assert.equal(parseXCreatedAt(bad), null, `expected null for ${String(bad)}`);
  }
});

test("age check passes at exactly 30 days", () => {
  const now = new Date("2026-12-05T00:00:00Z");
  assert.deepEqual(checkAccountAge("2026-11-05T00:00:00Z", 30, now), {
    outcome: "passed",
    ageDays: 30,
  });
});

test("age check fails below 30 days", () => {
  const now = new Date("2026-12-05T00:00:00Z");
  assert.deepEqual(checkAccountAge("Wed Nov 25 00:00:00 +0000 2026", 30, now), {
    outcome: "failed",
    ageDays: 10,
  });
});

test("unparseable or future dates are unable_to_verify, never pass/fail", () => {
  const now = new Date("2026-12-05T00:00:00Z");
  assert.equal(checkAccountAge("garbage", 30, now).outcome, "unable_to_verify");
  assert.equal(
    checkAccountAge("2027-01-01T00:00:00Z", 30, now).outcome,
    "unable_to_verify",
  );
});
