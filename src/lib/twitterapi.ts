/**
 * Server-only TwitterAPI.io client (Phase 4).
 *
 * Endpoints and prices below were confirmed from the official
 * TwitterAPI.io documentation on 2026-12-05. The API key is read from
 * server environment variables only and is never logged or returned.
 * Never import this file from a client component.
 */

import {
  apiCostsFromEnv,
  estimateUsd,
  type ApiCostConfig,
} from "./api-costs.ts";
import { isCreditsExhaustedStatus, isRetryableStatus } from "./credit-policy.ts";

export type TwitterApiErrorKind =
  | "not_configured"
  | "invalid_input"
  | "user_not_found"
  | "credits_exhausted"
  | "unauthorized"
  | "rate_limited"
  | "provider_error"
  | "invalid_response"
  | "network_error";

export class TwitterApiError extends Error {
  readonly kind: TwitterApiErrorKind;
  readonly httpStatus: number | null;
  readonly endpoint: string | null;

  constructor(
    kind: TwitterApiErrorKind,
    message: string,
    options: { httpStatus?: number | null; endpoint?: string | null } = {},
  ) {
    super(message);
    this.name = "TwitterApiError";
    this.kind = kind;
    this.httpStatus = options.httpStatus ?? null;
    this.endpoint = options.endpoint ?? null;
  }
}

export interface XProfile {
  /** Permanent X User ID. This, not the username, is the identity key. */
  id: string;
  username: string;
  displayName: string | null;
  bio: string;
  /** Raw provider creation date; Phase 5 parses it with x-date.ts. */
  createdAtRaw: string | null;
  isProtected: boolean;
  unavailable: boolean;
  unavailableReason: string | null;
}

export interface FollowRelationship {
  following: boolean;
  followedBy: boolean;
}

export interface ApiUsageEvent {
  provider: "twitterapi.io";
  endpoint: string;
  method: "GET";
  success: boolean;
  httpStatus: number | null;
  attempts: number;
  creditsEstimated: number;
  estimatedCostUsd: number;
  /** False for the balance endpoint, whose price is not documented. */
  costKnown: boolean;
  remainingCredits: number | null;
  errorKind: TwitterApiErrorKind | null;
  durationMs: number;
}

export interface TwitterApiClientOptions {
  apiKey: string;
  baseUrl?: string;
  costs?: ApiCostConfig;
  /** Default 5000 ms: the documented limit before any top-up. */
  minRequestIntervalMs?: number;
  timeoutMs?: number;
  maxAttempts?: number;
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
  nowFn?: () => number;
  randomFn?: () => number;
  onUsage?: (event: ApiUsageEvent) => void | Promise<void>;
}

const USERNAME_PATTERN = /^[A-Za-z0-9_]{1,15}$/;
const X_USER_ID_PATTERN = /^[0-9]+$/;

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

function parseProfile(value: unknown, endpoint: string): XProfile {
  if (!isRecord(value)) {
    throw new TwitterApiError("invalid_response", "X profile response was not an object.", {
      endpoint,
    });
  }

  const unavailable = value.unavailable === true;
  const id = typeof value.id === "string" || typeof value.id === "number"
    ? String(value.id)
    : "";
  const username = typeof value.userName === "string" ? value.userName : "";

  // Suspended/unavailable accounts may omit normal profile fields. Return
  // what is known and let Phase 5 map it to Unable to Verify; never invent
  // a permanent ID or username.
  if (!unavailable && (!X_USER_ID_PATTERN.test(id) || !USERNAME_PATTERN.test(username))) {
    throw new TwitterApiError(
      "invalid_response",
      "X profile response did not contain a valid permanent ID and username.",
      { endpoint },
    );
  }

  return {
    id,
    username,
    displayName: stringOrNull(value.name),
    bio: typeof value.description === "string" ? value.description : "",
    createdAtRaw: stringOrNull(value.createdAt),
    isProtected: value.protected === true,
    unavailable,
    unavailableReason: stringOrNull(value.unavailableReason),
  };
}

function validateUsername(username: string, label: string): string {
  const normalized = username.trim().replace(/^@/, "");
  if (!USERNAME_PATTERN.test(normalized)) {
    throw new TwitterApiError("invalid_input", `${label} is not a valid X username.`);
  }
  return normalized;
}

export class TwitterApiClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly costs: ApiCostConfig;
  private readonly minRequestIntervalMs: number;
  private readonly timeoutMs: number;
  private readonly maxAttempts: number;
  private readonly fetchFn: typeof fetch;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly nowFn: () => number;
  private readonly randomFn: () => number;
  private readonly onUsage?: TwitterApiClientOptions["onUsage"];

  private queue: Promise<void> = Promise.resolve();
  private lastRequestStartedAt = 0;

  constructor(options: TwitterApiClientOptions) {
    if (!options.apiKey || options.apiKey.trim() === "") {
      throw new TwitterApiError(
        "not_configured",
        "TWITTERAPI_IO_KEY is not configured on the server.",
      );
    }
    this.apiKey = options.apiKey.trim();
    this.baseUrl = (options.baseUrl ?? "https://api.twitterapi.io").replace(/\/$/, "");
    this.costs = options.costs ?? apiCostsFromEnv();
    this.minRequestIntervalMs = Math.max(0, options.minRequestIntervalMs ?? 5_000);
    this.timeoutMs = Math.max(1_000, options.timeoutMs ?? 15_000);
    this.maxAttempts = Math.min(5, Math.max(1, options.maxAttempts ?? 3));
    this.fetchFn = options.fetchFn ?? fetch;
    this.sleepFn = options.sleepFn ?? defaultSleep;
    this.nowFn = options.nowFn ?? Date.now;
    this.randomFn = options.randomFn ?? Math.random;
    this.onUsage = options.onUsage;
  }

  /** GET /twitter/user/info?userName= — documented cost: 18 credits. */
  async getProfileByUsername(username: string): Promise<XProfile> {
    const normalized = validateUsername(username, "Username");
    const endpoint = "/twitter/user/info";
    const body = await this.request(endpoint, { userName: normalized }, {
      creditsEstimated: this.costs.profileCredits,
      costKnown: true,
    });
    return parseProfile(this.dataField(body, endpoint), endpoint);
  }

  /**
   * GET /twitter/user/check_follow_relationship — documented cost:
   * 100 credits. Missing/non-boolean fields are an invalid response,
   * never a guessed pass or fail.
   */
  async checkFollowRelationship(
    sourceUsername: string,
    targetUsername: string,
  ): Promise<FollowRelationship> {
    const source = validateUsername(sourceUsername, "Source username");
    const target = validateUsername(targetUsername, "Target username");
    const endpoint = "/twitter/user/check_follow_relationship";
    const body = await this.request(
      endpoint,
      { source_user_name: source, target_user_name: target },
      { creditsEstimated: this.costs.followCheckCredits, costKnown: true },
    );
    const data = this.dataField(body, endpoint);
    if (!isRecord(data) || typeof data.following !== "boolean") {
      throw new TwitterApiError(
        "invalid_response",
        "Follow-check response did not contain a clear following value.",
        { endpoint },
      );
    }
    return {
      following: data.following,
      followedBy: data.followed_by === true,
    };
  }

  /**
   * GET /twitter/user/batch_info_by_ids?userIds= — documented cost:
   * 18 credits per returned user when fewer than 100 are requested.
   * Used for rechecks by permanent ID after username changes.
   */
  async getProfilesByIds(xUserIds: string[]): Promise<XProfile[]> {
    const uniqueIds = [...new Set(xUserIds.map((id) => id.trim()))];
    if (
      uniqueIds.length === 0 ||
      uniqueIds.length > 100 ||
      uniqueIds.some((id) => !X_USER_ID_PATTERN.test(id))
    ) {
      throw new TwitterApiError(
        "invalid_input",
        "Provide between 1 and 100 valid permanent X User IDs.",
      );
    }
    const endpoint = "/twitter/user/batch_info_by_ids";
    const body = await this.request(
      endpoint,
      { userIds: uniqueIds.join(",") },
      {
        // Estimate from requested IDs; the provider charges per returned
        // user below 100, so this is an upper-bound estimate for logging.
        creditsEstimated: this.costs.batchProfileCredits * uniqueIds.length,
        costKnown: uniqueIds.length < 100,
      },
    );
    if (!isRecord(body) || !Array.isArray(body.users)) {
      throw new TwitterApiError(
        "invalid_response",
        "Batch profile response did not contain a users list.",
        { endpoint },
      );
    }
    return body.users.map((user) => parseProfile(user, endpoint));
  }

  /**
   * GET /oapi/my/info — returns recharge_credits (remaining balance).
   * The price of this call is not documented, so its estimated cost is
   * recorded as unknown rather than assumed free.
   */
  async getRemainingCredits(): Promise<number> {
    const endpoint = "/oapi/my/info";
    const body = await this.request(endpoint, {}, {
      creditsEstimated: 0,
      costKnown: false,
      remainingCreditsFromBody: true,
    });
    const remaining = this.remainingCreditsFromBody(body);
    if (remaining === null) {
      throw new TwitterApiError(
        "invalid_response",
        "Balance response did not contain recharge_credits.",
        { endpoint },
      );
    }
    return remaining;
  }

  private dataField(body: unknown, endpoint: string): unknown {
    if (!isRecord(body) || !("data" in body)) {
      throw new TwitterApiError("invalid_response", "Provider response had no data field.", {
        endpoint,
      });
    }
    return body.data;
  }

  private remainingCreditsFromBody(body: unknown): number | null {
    if (!isRecord(body)) return null;
    const src = isRecord(body.data) ? body.data : body;
    // Provider balance splits recharge vs bonus credits; total is what matters.
    const parts = [src.recharge_credits, src.bonus_credits, src.free_credits, src.credits]
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0);
    if (!parts.length) return null;
    const value = parts.reduce((a, b) => a + b, 0);
    return value >= 0
      ? value
      : null;
  }

  private async request(
    endpoint: string,
    query: Record<string, string>,
    usage: {
      creditsEstimated: number;
      costKnown: boolean;
      remainingCreditsFromBody?: boolean;
    },
  ): Promise<unknown> {
    const startedAt = this.nowFn();
    let attempts = 0;
    let lastError: TwitterApiError | null = null;
    let lastHttpStatus: number | null = null;

    try {
      const body = await this.enqueue(async () => {
        for (let attempt = 1; attempt <= this.maxAttempts; attempt += 1) {
          attempts = attempt;
          await this.pace();

          let response: Response;
          try {
            response = await this.fetchWithTimeout(endpoint, query);
          } catch {
            lastError = new TwitterApiError(
              "network_error",
              "Could not reach TwitterAPI.io. Try again later.",
              { endpoint },
            );
            if (attempt < this.maxAttempts) {
              await this.backoff(attempt, null);
              continue;
            }
            throw lastError;
          }

          lastHttpStatus = response.status;
          const parsed = await this.parseJson(response);

          if (response.ok && !(isRecord(parsed) && parsed.status === "error")) {
            return parsed;
          }

          lastError = this.errorFromResponse(endpoint, response.status, parsed);
          const retryable =
            response.ok ? false : isRetryableStatus(response.status);
          if (retryable && attempt < this.maxAttempts) {
            await this.backoff(attempt, response.headers.get("retry-after"));
            continue;
          }
          throw lastError;
        }
        throw lastError ?? new TwitterApiError("provider_error", "Provider request failed.", {
          endpoint,
        });
      });

      await this.emitUsage({
        provider: "twitterapi.io",
        endpoint,
        method: "GET",
        success: true,
        httpStatus: lastHttpStatus,
        attempts,
        creditsEstimated: usage.creditsEstimated,
        estimatedCostUsd: estimateUsd(usage.creditsEstimated, this.costs),
        costKnown: usage.costKnown,
        remainingCredits: usage.remainingCreditsFromBody
          ? this.remainingCreditsFromBody(body)
          : null,
        errorKind: null,
        durationMs: Math.max(0, this.nowFn() - startedAt),
      });
      return body;
    } catch (error) {
      const apiError =
        error instanceof TwitterApiError
          ? error
          : new TwitterApiError("provider_error", "Provider request failed.", { endpoint });
      await this.emitUsage({
        provider: "twitterapi.io",
        endpoint,
        method: "GET",
        success: false,
        httpStatus: apiError.httpStatus ?? lastHttpStatus,
        attempts,
        // Failed requests are not counted as spent credits in estimates.
        creditsEstimated: 0,
        estimatedCostUsd: 0,
        costKnown: usage.costKnown,
        remainingCredits: null,
        errorKind: apiError.kind,
        durationMs: Math.max(0, this.nowFn() - startedAt),
      });
      throw apiError;
    }
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async pace(): Promise<void> {
    const now = this.nowFn();
    const waitMs = this.lastRequestStartedAt + this.minRequestIntervalMs - now;
    if (waitMs > 0) await this.sleepFn(waitMs);
    this.lastRequestStartedAt = this.nowFn();
  }

  private async backoff(attempt: number, retryAfter: string | null): Promise<void> {
    const retryAfterSeconds = retryAfter ? Number(retryAfter) : Number.NaN;
    const baseMs = Number.isFinite(retryAfterSeconds) && retryAfterSeconds >= 0
      ? Math.min(60_000, retryAfterSeconds * 1_000)
      : Math.min(30_000, 1_000 * 2 ** (attempt - 1));
    const jitterMs = Math.floor(this.randomFn() * 250);
    await this.sleepFn(baseMs + jitterMs);
  }

  private async fetchWithTimeout(
    endpoint: string,
    query: Record<string, string>,
  ): Promise<Response> {
    const url = new URL(`${this.baseUrl}${endpoint}`);
    for (const [key, value] of Object.entries(query)) {
      url.searchParams.set(key, value);
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchFn(url, {
        method: "GET",
        headers: {
          "X-API-Key": this.apiKey,
          Accept: "application/json",
        },
        signal: controller.signal,
        cache: "no-store",
      });
    } finally {
      clearTimeout(timeout);
    }
  }

  private async parseJson(response: Response): Promise<unknown> {
    try {
      return await response.json();
    } catch {
      return null;
    }
  }

  private errorFromResponse(
    endpoint: string,
    httpStatus: number,
    body: unknown,
  ): TwitterApiError {
    const message = isRecord(body)
      ? stringOrNull(body.msg) ?? stringOrNull(body.message)
      : null;

    if (message?.toLowerCase().includes("user not found")) {
      return new TwitterApiError("user_not_found", "X account was not found.", {
        httpStatus,
        endpoint,
      });
    }
    if (isCreditsExhaustedStatus(httpStatus)) {
      return new TwitterApiError(
        "credits_exhausted",
        "TwitterAPI.io credits are exhausted. Verification is temporarily paused.",
        { httpStatus, endpoint },
      );
    }
    if (httpStatus === 401 || httpStatus === 403) {
      return new TwitterApiError(
        "unauthorized",
        "TwitterAPI.io rejected the server API key.",
        { httpStatus, endpoint },
      );
    }
    if (httpStatus === 429) {
      return new TwitterApiError(
        "rate_limited",
        "TwitterAPI.io rate limit reached. Try again later.",
        { httpStatus, endpoint },
      );
    }
    return new TwitterApiError(
      "provider_error",
      "TwitterAPI.io could not complete the request. Try again later.",
      { httpStatus, endpoint },
    );
  }

  private async emitUsage(event: ApiUsageEvent): Promise<void> {
    if (!this.onUsage) return;
    try {
      await this.onUsage(event);
    } catch {
      // Usage logging must never break verification. Phase 9 persists
      // these events; a logging failure is not a provider failure.
    }
  }
}

function parseEnvNumber(
  value: string | undefined,
  fallback: number,
  minimum: number,
): number {
  if (value === undefined || value.trim() === "") return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= minimum ? parsed : fallback;
}

/** Create the client from server environment variables only. */
export function twitterApiClientFromEnv(
  env: Record<string, string | undefined> = process.env,
  overrides: Omit<TwitterApiClientOptions, "apiKey"> = {},
): TwitterApiClient {
  return new TwitterApiClient({
    apiKey: (env.TWITTERAPI_IO_KEY ?? "").trim(),
    costs: apiCostsFromEnv(env),
    minRequestIntervalMs: parseEnvNumber(
      env.TWITTERAPI_MIN_REQUEST_INTERVAL_MS,
      5_000,
      0,
    ),
    timeoutMs: parseEnvNumber(env.TWITTERAPI_TIMEOUT_MS, 15_000, 1_000),
    maxAttempts: parseEnvNumber(env.TWITTERAPI_MAX_ATTEMPTS, 3, 1),
    ...overrides,
  });
}
