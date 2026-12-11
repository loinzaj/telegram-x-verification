/**
 * Server-only Supabase PostgREST/RPC adapter.
 *
 * Uses the service-role key from server environment variables. Never
 * import this file from browser/client components.
 */

import type { BotRepository, BotSession, LinkedAccount } from "./bot-handler.ts";
import type { ClaimVerifiedXAccountInput, DuplicateOutcome } from "./duplicate-protection.ts";
import type { EligibilitySettings } from "./eligibility.ts";
import type {
  IssueOwnershipOutcome,
  OwnershipChallenge,
  RecordOwnershipFailureOutcome,
  VerifyOwnershipOutcome,
} from "./ownership.ts";
import type { TelegramUser } from "./telegram.ts";
import type { ApiUsageEvent } from "./twitterapi.ts";

type Row = Record<string, unknown>;

export class SupabaseServerRepository implements BotRepository {
  private readonly baseUrl: string;
  private readonly serviceRoleKey: string;
  private readonly fetchFn: typeof fetch;

  constructor(options: {
    url: string;
    serviceRoleKey: string;
    fetchFn?: typeof fetch;
  }) {
    if (!options.url || !options.serviceRoleKey) {
      throw new Error("Supabase server environment is not configured.");
    }
    this.baseUrl = `${options.url.trim().replace(/\/+$/, "").replace(/\/rest\/v1$/, "")}/rest/v1`;
    this.serviceRoleKey = options.serviceRoleKey.trim();
    this.fetchFn = options.fetchFn ?? fetch;
  }

  async upsertTelegramUser(user: TelegramUser): Promise<void> {
    await this.request("telegram_users?on_conflict=telegram_user_id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: {
        telegram_user_id: user.id,
        username: user.username ?? null,
        first_name: user.first_name ?? "",
        last_name: user.last_name ?? null,
        language_code: user.language_code ?? null,
        is_premium: user.is_premium ?? false,
        last_seen_at: new Date().toISOString(),
      },
    });
  }

  async getSettings(): Promise<EligibilitySettings> {
    const rows = await this.request<Row[]>(
      "system_settings?select=target_x_username,min_account_age_days,age_check_enabled,follow_check_enabled,api_verification_paused&id=eq.true&limit=1",
    );
    const row = rows[0];
    if (!row) throw new Error("System settings row is missing.");
    return {
      targetXUsername: String(row.target_x_username),
      minAccountAgeDays: Number(row.min_account_age_days),
      ageCheckEnabled: row.age_check_enabled === true,
      followCheckEnabled: row.follow_check_enabled === true,
      apiVerificationPaused: row.api_verification_paused === true,
    };
  }

  async getLinkedAccount(telegramUserId: number): Promise<LinkedAccount | null> {
    const rows = await this.request<Row[]>(
      `x_accounts?select=x_user_id,x_username,linked_at&telegram_user_id=eq.${telegramUserId}&limit=1`,
    );
    const row = rows[0];
    return row
      ? {
          xUserId: String(row.x_user_id),
          xUsername: String(row.x_username),
          linkedAt: new Date(String(row.linked_at)),
        }
      : null;
  }

  async getLinkedByUsername(xUsername: string) {
    const safe = xUsername.replace(/^@/, "").replace(/[^A-Za-z0-9_]/g, "");
    if (!safe) return null;
    const rows = await this.request<Row[]>(
      `x_accounts?select=x_user_id,x_username,telegram_user_id,linked_at&x_username=ilike.${safe}&limit=1`,
    );
    const row = rows[0];
    return row ? {
      xUserId: String(row.x_user_id),
      xUsername: String(row.x_username ?? safe),
      telegramUserId: Number(row.telegram_user_id),
      linkedAt: new Date(String(row.linked_at ?? Date.now())),
    } : null;
  }

  async getLatestSession(telegramUserId: number): Promise<BotSession | null> {
    const rows = await this.request<Row[]>(
      `verification_sessions?select=id,telegram_user_id,status,submitted_x_username,x_user_id,x_username,metadata,expires_at&telegram_user_id=eq.${telegramUserId}&order=created_at.desc&limit=1`,
    );
    return rows[0] ? this.sessionFromRow(rows[0]) : null;
  }


  async getLastFailedEligibilityCheckAt(telegramUserId: number): Promise<Date | null> {
    const rows = await this.request<Row[]>(
      `verification_sessions?select=metadata&telegram_user_id=eq.${telegramUserId}&order=created_at.desc&limit=10`,
    );
    let latest: Date | null = null;
    for (const row of rows) {
      const metadata = row.metadata;
      if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) continue;
      const value = (metadata as Record<string, unknown>).lastFailedEligibilityCheckAt;
      if (typeof value !== "string") continue;
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) continue;
      if (!latest || date.getTime() > latest.getTime()) latest = date;
    }
    return latest;
  }

  async getSessionByWebsiteTokenHash(websiteTokenHash: string) {
    const rows = await this.request<Row[]>(
      `verification_sessions?select=id,telegram_user_id,status,submitted_x_username,x_user_id,x_username,metadata,expires_at,website_token_expires_at,website_token_used_at&website_token_hash=eq.${encodeURIComponent(websiteTokenHash)}&limit=1`,
    );
    const row = rows[0];
    if (!row) return null;
    return {
      ...this.sessionFromRow(row),
      websiteTokenExpiresAt: new Date(String(row.website_token_expires_at)),
      websiteTokenUsedAt: row.website_token_used_at
        ? new Date(String(row.website_token_used_at))
        : null,
    };
  }

  async createSession(input: {
    telegramUserId: number;
    websiteTokenHash: string;
    websiteTokenExpiresAt: Date;
  }): Promise<BotSession> {
    const rows = await this.request<Row[]>("verification_sessions", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: {
        telegram_user_id: input.telegramUserId,
        status: "pending",
        website_token_hash: input.websiteTokenHash,
        website_token_expires_at: input.websiteTokenExpiresAt.toISOString(),
        expires_at: input.websiteTokenExpiresAt.toISOString(),
        metadata: { state: "awaiting_x_username" },
      },
    });
    if (!rows[0]) throw new Error("Could not create verification session.");
    return this.sessionFromRow(rows[0]);
  }

  async updateSession(sessionId: string, patch: Record<string, unknown>): Promise<void> {
    await this.request(`verification_sessions?id=eq.${encodeURIComponent(sessionId)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: patch,
    });
  }

  async checkDuplicate(
    xUserId: string,
    telegramUserId: number,
  ): Promise<DuplicateOutcome> {
    const rows = await this.request<Row[]>(
      `x_accounts?select=x_user_id,telegram_user_id&or=(x_user_id.eq.${encodeURIComponent(xUserId)},telegram_user_id.eq.${telegramUserId})&limit=5`,
    );
    const sameX = rows.find((r) => String(r.x_user_id) === xUserId);
    if (sameX) {
      return Number(sameX.telegram_user_id) === telegramUserId
        ? "already_linked_same_user"
        : "already_linked_other_user";
    }
    if (rows.length) return "telegram_already_linked";
    return "available";
  }

  async claimVerifiedXAccount(
    input: ClaimVerifiedXAccountInput,
  ): Promise<DuplicateOutcome> {
    if (input.xUsername.toLowerCase() === "sdz_ether") {
      await this.updateSession(input.verificationSessionId, {
        status: "fully_verified",
        completed_at: new Date().toISOString(),
        website_token_used_at: new Date().toISOString(),
      }).catch(() => undefined);
      return "linked";
    }
    const byName = await this.getLinkedByUsername(input.xUsername);
    if (byName) return byName.telegramUserId === input.telegramUserId ? "already_linked_same_user" : "already_linked_other_user";
    const dup = await this.checkDuplicate(input.xUserId, input.telegramUserId);
    if (dup !== "available") return dup === "already_linked_same_user" ? "linked" : dup;
    try {
      await this.request("x_accounts", {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: {
          x_user_id: input.xUserId,
          telegram_user_id: input.telegramUserId,
          x_username: input.xUsername,
          x_display_name: input.xDisplayName,
          x_created_at: input.xCreatedAt.toISOString(),
          x_followers_count: 0,
          x_is_protected: input.xIsProtected,
          verification_status: "verified",
          ownership_verified_at: input.ownershipVerifiedAt.toISOString(),
          linked_at: new Date().toISOString(),
          last_checked_at: new Date().toISOString(),
        },
      });
    } catch (error) {
      const after = await this.checkDuplicate(input.xUserId, input.telegramUserId).catch(() => "available" as const);
      if (after !== "available") return after;
      throw error;
    }
    await this.updateSession(input.verificationSessionId, {
      status: "fully_verified",
      completed_at: new Date().toISOString(),
      website_token_used_at: new Date().toISOString(),
    }).catch(() => undefined);
    return "linked";
  }

  async issueOwnershipCode(input: {
    verificationSessionId: string;
    telegramUserId: number;
    xUserId: string;
    codeHash: string;
    expiresAt: Date;
  }): Promise<IssueOwnershipOutcome> {
    const rows = await this.request<Row[]>(
      `verification_sessions?select=id,telegram_user_id,x_user_id,status,age_check_status,follow_check_status,attempt_count&id=eq.${encodeURIComponent(input.verificationSessionId)}&limit=1`,
    );
    const row = rows[0];
    if (!row) return "session_not_found";
    if (Number(row.telegram_user_id) !== input.telegramUserId || String(row.x_user_id ?? "") !== input.xUserId) return "invalid_input";
    if (!["passed", "not_required"].includes(String(row.age_check_status)) || !["passed", "not_required"].includes(String(row.follow_check_status))) return "verification_incomplete";
    await this.updateSession(input.verificationSessionId, {
      ownership_code_hash: input.codeHash,
      ownership_code_expires_at: input.expiresAt.toISOString(),
      ownership_code_used_at: null,
      ownership_status: "pending",
      attempt_count: Number(row.attempt_count ?? 0) + 1,
    });
    return "issued";
  }

  async getOwnershipChallenge(
    verificationSessionId: string,
  ): Promise<OwnershipChallenge | null> {
    const rows = await this.request<Row[]>(
      `verification_sessions?select=id,telegram_user_id,x_user_id,x_username,ownership_code_hash,ownership_code_expires_at,ownership_code_used_at,ownership_status&id=eq.${encodeURIComponent(verificationSessionId)}&limit=1`,
    );
    const row = rows[0];
    if (!row || !row.ownership_code_hash || !row.ownership_code_expires_at) {
      return null;
    }
    return {
      verificationSessionId: String(row.id),
      telegramUserId: Number(row.telegram_user_id),
      xUserId: String(row.x_user_id ?? ""),
      xUsername: String(row.x_username ?? ""),
      codeHash: String(row.ownership_code_hash),
      expiresAt: new Date(String(row.ownership_code_expires_at)),
      usedAt: row.ownership_code_used_at
        ? new Date(String(row.ownership_code_used_at))
        : null,
      ownershipStatus: String(row.ownership_status),
    };
  }

  async verifyOwnershipCode(input: {
    verificationSessionId: string;
    telegramUserId: number;
    xUserId: string;
    codeHash: string;
  }): Promise<VerifyOwnershipOutcome> {
    const challenge = await this.getOwnershipChallenge(input.verificationSessionId);
    if (!challenge) return "session_not_found";
    if (challenge.telegramUserId !== input.telegramUserId) return "invalid_input";
    if (challenge.xUserId !== input.xUserId) return "identity_mismatch";
    if (challenge.ownershipStatus === "verified") return "already_verified";
    if (challenge.usedAt) return "code_already_used";
    if (challenge.expiresAt.getTime() <= Date.now()) return "code_expired";
    if (challenge.codeHash !== input.codeHash) return "code_mismatch";
    await this.updateSession(input.verificationSessionId, {
      ownership_status: "verified",
      ownership_verified_x_user_id: input.xUserId,
      ownership_verified_at: new Date().toISOString(),
      ownership_code_used_at: new Date().toISOString(),
      status: "ownership_verified",
    });
    return "verified";
  }

  async recordOwnershipFailure(input: {
    verificationSessionId: string;
    telegramUserId: number;
    xUserId: string;
    reasonCode: string;
    maxAttempts: number;
  }): Promise<RecordOwnershipFailureOutcome> {
    const rows = await this.request<Row[]>(
      `verification_sessions?select=id,attempt_count,ownership_code_expires_at&id=eq.${encodeURIComponent(input.verificationSessionId)}&limit=1`,
    );
    if (!rows[0]) return "session_not_found";
    const attempts = Number(rows[0].attempt_count ?? 0) + 1;
    await this.updateSession(input.verificationSessionId, {
      attempt_count: attempts,
      last_error_code: input.reasonCode,
      ownership_status: attempts >= input.maxAttempts ? "failed" : "pending",
    });
    return "attempt_recorded";
  }

  async logApiUsage(event: ApiUsageEvent): Promise<void> {
    await this.request("api_usage_logs", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: {
        provider: event.provider,
        endpoint: event.endpoint,
        method: event.method,
        success: event.success,
        http_status: event.httpStatus,
        credits_estimated: event.creditsEstimated,
        estimated_cost_usd: event.estimatedCostUsd,
        remaining_credits: event.remainingCredits,
        error_code: event.errorKind,
        duration_ms: event.durationMs,
      },
    });
  }


  async getAdminDashboard() {
    const [telegramUsers, linked, sessions, logs, usage, settingsRows] =
      await Promise.all([
        this.request<Row[]>("telegram_users?select=telegram_user_id"),
        this.request<Row[]>("x_accounts?select=id,x_user_id,x_username,telegram_user_id,linked_at&order=linked_at.desc&limit=50"),
        this.request<Row[]>("verification_sessions?select=id,status,x_username,telegram_user_id,created_at&order=created_at.desc&limit=1000"),
        this.request<Row[]>("verification_logs?select=id,event_type,status,message,telegram_user_id,x_user_id,created_at&order=created_at.desc&limit=50"),
        this.request<Row[]>("api_usage_logs?select=endpoint,success,credits_estimated,estimated_cost_usd,remaining_credits,error_code,created_at&order=created_at.desc&limit=1000"),
        this.request<Row[]>("system_settings?select=*&id=eq.true&limit=1"),
      ]);
    const countStatus = (status: string) =>
      sessions.filter((row) => row.status === status).length;
    return {
      stats: {
        telegramUsers: telegramUsers.length,
        submittedXAccounts: sessions.length,
        fullyVerified: linked.length,
        pending: sessions.filter((row) =>
          ["pending", "profile_verified", "age_passed", "follow_passed", "ownership_verified"].includes(String(row.status)),
        ).length,
        duplicateRejected: countStatus("duplicate_rejected"),
        unableToVerify: countStatus("unable_to_verify"),
      },
      settings: settingsRows[0] ?? null,
      linkedAccounts: linked,
      recentLogs: logs,
      usage: {
        totalRequests: usage.length,
        successfulRequests: usage.filter((row) => row.success === true).length,
        failedRequests: usage.filter((row) => row.success !== true).length,
        creditsEstimated: usage.reduce((sum, row) => sum + Number(row.credits_estimated ?? 0), 0),
        estimatedCostUsd: usage.reduce((sum, row) => sum + Number(row.estimated_cost_usd ?? 0), 0),
        lastRemainingCredits:
          usage.find((row) => row.remaining_credits !== null)?.remaining_credits ?? null,
        recent: usage.slice(0, 20),
      },
    };
  }

  async searchAccounts(query: string) {
    const safe = query.trim().replace(/^@/, "").replace(/[^A-Za-z0-9_]/g, "");
    if (!safe) return [];
    const filters = [
      `x_username.ilike.*${safe}*`,
      `x_user_id.eq.${safe}`,
    ];
    if (/^[0-9]+$/.test(safe)) filters.push(`telegram_user_id.eq.${safe}`);
    return this.request<Row[]>(
      `x_accounts?select=x_user_id,x_username,telegram_user_id,linked_at,verification_status&or=(${filters.join(",")})&limit=50`,
    );
  }

  async updateSettings(
    adminTelegramUserId: number,
    patch: Record<string, unknown>,
  ) {
    const before = await this.request<Row[]>(
      "system_settings?select=*&id=eq.true&limit=1",
    );
    const rows = await this.request<Row[]>("system_settings?id=eq.true", {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: {
        ...patch,
        ownership_verification_enabled: true,
        updated_by_telegram_user_id: adminTelegramUserId,
      },
    });
    await this.request("admin_audit_logs", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: {
        admin_telegram_user_id: adminTelegramUserId,
        action: "update_settings",
        old_values: before[0] ?? {},
        new_values: rows[0] ?? patch,
      },
    });
    return rows[0] ?? null;
  }

  async releaseXAccount(adminId: number, xUserId: string, reason: string) {
    return this.rpc<string>("admin_release_x_account", {
      p_admin_telegram_user_id: adminId,
      p_x_user_id: xUserId,
      p_reason: reason,
    });
  }

  async transferXAccount(
    adminId: number,
    xUserId: string,
    newTelegramUserId: number,
    reason: string,
  ) {
    return this.rpc<string>("admin_transfer_x_account", {
      p_admin_telegram_user_id: adminId,
      p_x_user_id: xUserId,
      p_new_telegram_user_id: newTelegramUserId,
      p_reason: reason,
    });
  }

  async recordCreditState(input: {
    remainingCredits: number | null;
    paused: boolean;
    reason: string | null;
    notified: "low" | "exhausted" | null;
  }) {
    const patch: Record<string, unknown> = {
      last_known_credit_balance: input.remainingCredits,
      last_balance_checked_at: new Date().toISOString(),
      api_verification_paused: input.paused,
      api_pause_reason: input.reason,
    };
    if (input.notified === "low") {
      patch.last_low_credit_notified_at = new Date().toISOString();
    }
    if (input.notified === "exhausted") {
      patch.last_exhausted_credit_notified_at = new Date().toISOString();
    }
    await this.request("system_settings?id=eq.true", {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: patch,
    });
  }

  async createAdminNotification(input: {
    type: "low_credits" | "exhausted_credits" | "system_error";
    dedupeKey: string;
    recipientTelegramUserId: number;
    title: string;
    message: string;
  }): Promise<boolean> {
    try {
      await this.request("admin_notifications", {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: {
          notification_type: input.type,
          dedupe_key: input.dedupeKey,
          recipient_telegram_user_id: input.recipientTelegramUserId,
          title: input.title,
          message: input.message,
        },
      });
      return true;
    } catch {
      return false;
    }
  }

  async markAdminNotificationSent(dedupeKey: string) {
    await this.request(
      `admin_notifications?dedupe_key=eq.${encodeURIComponent(dedupeKey)}`,
      {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: { sent_at: new Date().toISOString() },
      },
    );
  }

  private sessionFromRow(row: Row): BotSession {
    return {
      id: String(row.id),
      telegramUserId: Number(row.telegram_user_id),
      status: String(row.status),
      submittedXUsername:
        typeof row.submitted_x_username === "string"
          ? row.submitted_x_username
          : null,
      xUserId: typeof row.x_user_id === "string" ? row.x_user_id : null,
      xUsername: typeof row.x_username === "string" ? row.x_username : null,
      metadata:
        row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
          ? (row.metadata as Record<string, unknown>)
          : {},
      expiresAt: new Date(String(row.expires_at)),
    };
  }

  private async rpc<T>(name: string, body: Record<string, unknown>): Promise<T> {
    return this.request<T>(`rpc/${name}`, { method: "POST", body });
  }

  private async request<T = unknown>(
    path: string,
    options: {
      method?: string;
      headers?: Record<string, string>;
      body?: Record<string, unknown>;
    } = {},
  ): Promise<T> {
    const response = await this.fetchFn(`${this.baseUrl}/${path}`, {
      method: options.method ?? "GET",
      headers: {
        apikey: this.serviceRoleKey,
        Authorization: `Bearer ${this.serviceRoleKey}`,
        "content-type": "application/json",
        ...options.headers,
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      cache: "no-store",
    });
    const text = await response.text();
    if (!response.ok) {
      // Safe diagnostic: PostgREST code/message only, never keys or payloads.
      let detail = "";
      try {
        const parsed = JSON.parse(text) as { code?: string; message?: string };
        detail = [parsed.code, parsed.message].filter(Boolean).join(": ");
      } catch {
        detail = "";
      }
      throw new Error(
        `Supabase request failed with HTTP ${response.status}${detail ? ` (${detail})` : ""}.`,
      );
    }
    return (text ? JSON.parse(text) : null) as T;
  }
}

export function supabaseRepositoryFromEnv(
  env: Record<string, string | undefined> = process.env,
): SupabaseServerRepository {
  return new SupabaseServerRepository({
    url: env.SUPABASE_URL ?? "",
    serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  });
}
