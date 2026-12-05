import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import {
  TwitterApiClient,
  TwitterApiError,
  twitterApiClientFromEnv,
} from "../src/lib/twitterapi.ts";

function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function client(fetchFn, extra = {}) {
  return new TwitterApiClient({
    apiKey: "test-key-not-real",
    fetchFn,
    minRequestIntervalMs: 0,
    sleepFn: async () => {},
    randomFn: () => 0,
    ...extra,
  });
}

test("profile lookup uses documented endpoint, header, and permanent ID", async () => {
  const usage = [];
  let seenUrl;
  let seenHeaders;
  const api = client(
    async (url, init) => {
      seenUrl = String(url);
      seenHeaders = init.headers;
      return jsonResponse({
        status: "success",
        data: {
          id: "123456789",
          userName: "mood_67_",
          name: "Mood",
          description: "hello",
          createdAt: "2020-01-01T00:00:00.000000Z",
          protected: false,
        },
      });
    },
    { onUsage: (event) => usage.push(event) },
  );

  const profile = await api.getProfileByUsername("@mood_67_");
  assert.equal(profile.id, "123456789");
  assert.equal(profile.username, "mood_67_");
  assert.equal(profile.bio, "hello");
  assert.match(seenUrl, /\/twitter\/user\/info\?userName=mood_67_$/);
  assert.equal(seenHeaders["X-API-Key"], "test-key-not-real");
  assert.equal(usage[0].creditsEstimated, 18);
  assert.equal(usage[0].success, true);
});

test("user not found and suspended accounts are not guessed as success", async () => {
  const notFound = client(async () =>
    jsonResponse({ status: "error", msg: "user not found" }),
  );
  await assert.rejects(
    () => notFound.getProfileByUsername("missing_user"),
    (error) => error instanceof TwitterApiError && error.kind === "user_not_found",
  );

  const suspended = client(async () =>
    jsonResponse({
      status: "success",
      data: { unavailable: true, unavailableReason: "suspended" },
    }),
  );
  const profile = await suspended.getProfileByUsername("some_user");
  assert.equal(profile.unavailable, true);
  assert.equal(profile.id, "");
});

test("follow check requires a clear boolean", async () => {
  const ok = client(async () =>
    jsonResponse({ status: "success", data: { following: true, followed_by: false } }),
  );
  assert.deepEqual(await ok.checkFollowRelationship("alice", "mood_67_"), {
    following: true,
    followedBy: false,
  });

  const unclear = client(async () =>
    jsonResponse({ status: "success", data: { following: "yes" } }),
  );
  await assert.rejects(
    () => unclear.checkFollowRelationship("alice", "mood_67_"),
    (error) => error.kind === "invalid_response",
  );
});

test("batch lookup and balance use documented endpoints", async () => {
  const urls = [];
  const api = client(async (url) => {
    urls.push(String(url));
    if (String(url).includes("batch_info_by_ids")) {
      return jsonResponse({
        users: [
          {
            id: "42",
            userName: "renamed_user",
            description: "",
            createdAt: "Wed Dec 19 20:20:32 +0000 2007",
            protected: true,
          },
        ],
      });
    }
    return jsonResponse({ recharge_credits: 98765 });
  });

  const profiles = await api.getProfilesByIds(["42", "42"]);
  assert.equal(profiles[0].username, "renamed_user");
  assert.equal(profiles[0].isProtected, true);
  assert.equal(await api.getRemainingCredits(), 98765);
  assert.match(urls[0], /userIds=42$/);
  assert.match(urls[1], /\/oapi\/my\/info$/);
});

test("402 is never retried; 429 and network errors retry with backoff", async () => {
  let exhaustedCalls = 0;
  const exhausted = client(async () => {
    exhaustedCalls += 1;
    return jsonResponse({ msg: "no credits" }, 402);
  });
  await assert.rejects(
    () => exhausted.getProfileByUsername("alice"),
    (error) => error.kind === "credits_exhausted",
  );
  assert.equal(exhaustedCalls, 1);

  let rateCalls = 0;
  const sleeps = [];
  const rateLimited = client(
    async () => {
      rateCalls += 1;
      return rateCalls === 1
        ? jsonResponse({ msg: "slow down" }, 429)
        : jsonResponse({
            data: { id: "7", userName: "alice", description: "", protected: false },
          });
    },
    { sleepFn: async (ms) => sleeps.push(ms) },
  );
  assert.equal((await rateLimited.getProfileByUsername("alice")).id, "7");
  assert.equal(rateCalls, 2);
  assert.ok(sleeps.some((ms) => ms >= 1000));

  let networkCalls = 0;
  const network = client(async () => {
    networkCalls += 1;
    if (networkCalls === 1) throw new Error("socket reset");
    return jsonResponse({
      data: { id: "8", userName: "alice", description: "", protected: false },
    });
  });
  assert.equal((await network.getProfileByUsername("alice")).id, "8");
  assert.equal(networkCalls, 2);
});

test("requests are paced for the never-topped-up rate limit by default", async () => {
  let now = 100_000;
  const sleeps = [];
  const api = new TwitterApiClient({
    apiKey: "test-key-not-real",
    fetchFn: async () =>
      jsonResponse({
        data: { id: "9", userName: "alice", description: "", protected: false },
      }),
    sleepFn: async (ms) => {
      sleeps.push(ms);
      now += ms;
    },
    nowFn: () => now,
    randomFn: () => 0,
  });
  await api.getProfileByUsername("alice");
  await api.getProfileByUsername("alice");
  assert.deepEqual(sleeps, [5000]);
});

test("missing key and invalid input fail before any provider call", async () => {
  assert.throws(
    () => twitterApiClientFromEnv({}),
    (error) => error.kind === "not_configured",
  );
  let calls = 0;
  const api = client(async () => {
    calls += 1;
    return jsonResponse({});
  });
  await assert.rejects(
    () => api.getProfileByUsername("bad name!"),
    (error) => error.kind === "invalid_input",
  );
  assert.equal(calls, 0);
});

test("client is never imported by browser components", () => {
  const componentsDir = new URL("../src/components/", import.meta.url);
  for (const name of readdirSync(componentsDir)) {
    const source = readFileSync(new URL(name, componentsDir), "utf8");
    assert.doesNotMatch(source, /lib\/twitterapi|TWITTERAPI_IO_KEY/);
  }
});
