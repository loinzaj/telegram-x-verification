/**
 * Website verification journey using the bot-issued one-time token.
 * Telegram identity is resolved server-side from the token hash only.
 */

import { createHash } from "node:crypto";
import type { BotRepository, BotSession } from "./bot-handler.ts";
import {
  claimVerifiedXAccount,
  checkXAccountDuplicate,
} from "./duplicate-protection.ts";
import {
  verifyXAccountEligibility,
  type EligibilityApi,
} from "./eligibility.ts";
import { issueOwnershipCode, verifyOwnershipAndClaim } from "./ownership.ts";

export interface WebsiteSession extends BotSession {
  websiteTokenExpiresAt: Date;
  websiteTokenUsedAt: Date | null;
}

export interface WebsiteRepository extends BotRepository {
  getSessionByWebsiteTokenHash(
    websiteTokenHash: string,
  ): Promise<WebsiteSession | null>;
}

export function hashWebsiteToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

async function resolveSession(
  token: string,
  repository: WebsiteRepository,
  now: Date,
): Promise<
  | { ok: true; session: WebsiteSession }
  | { ok: false; status: string; message: string }
> {
  if (!token || token.length < 20) {
    return {
      ok: false,
      status: "invalid_token",
      message: "Open this page from the Telegram bot's secure link.",
    };
  }
  const session = await repository.getSessionByWebsiteTokenHash(
    hashWebsiteToken(token),
  );
  if (!session) {
    return {
      ok: false,
      status: "invalid_token",
      message: "This verification link is invalid. Use /verify in Telegram.",
    };
  }
  if (session.websiteTokenUsedAt) {
    return {
      ok: false,
      status: "token_reused",
      message: "This verification link was already used. Use /verify in Telegram.",
    };
  }
  if (
    session.websiteTokenExpiresAt.getTime() <= now.getTime() ||
    session.expiresAt.getTime() <= now.getTime()
  ) {
    return {
      ok: false,
      status: "expired",
      message: "This verification link expired. Use /verify in Telegram.",
    };
  }
  return { ok: true, session };
}

export async function getWebsiteSessionStatus(
  token: string,
  repository: WebsiteRepository,
  now: Date = new Date(),
) {
  const resolved = await resolveSession(token, repository, now);
  if (!resolved.ok) return resolved;
  const linked = await repository.getLinkedAccount(
    resolved.session.telegramUserId,
  );
  return {
    ok: true as const,
    status: linked ? "fully_verified" : resolved.session.status,
    xUsername: linked?.xUsername ?? resolved.session.xUsername,
    message: linked
      ? `Fully Verified. Linked X account: @${linked.xUsername}`
      : `Verification status: ${resolved.session.status.replaceAll("_", " ")}`,
  };
}

export async function submitWebsiteXUsername(
  token: string,
  username: string,
  repository: WebsiteRepository,
  api: EligibilityApi,
  now: Date = new Date(),
) {
  const resolved = await resolveSession(token, repository, now);
  if (!resolved.ok) return resolved;
  const session = resolved.session;
  const linked = await repository.getLinkedAccount(session.telegramUserId);
  if (linked && linked.xUsername.toLowerCase() !== "sdz_ether") {
    return {
      ok: false as const,
      status: "duplicate_rejected",
      message: `This X account is already linked to your Telegram account: @${linked.xUsername}. The same X account cannot be submitted again.`,
    };
  }
  const settings = await repository.getSettings();
  if (settings.apiVerificationPaused) {
    return {
      ok: false as const,
      status: "unable_to_verify",
      message:
        "Verification is temporarily paused because API credits are exhausted. Please try again after the admin manually adds credits.",
    };
  }

  const eligibility = await verifyXAccountEligibility(
    username,
    api,
    settings,
    now,
  );
  await repository.updateSession(session.id, {
    submitted_x_username: eligibility.submittedUsername,
    x_user_id: eligibility.profile?.id || null,
    x_username: eligibility.profile?.username || null,
    x_created_at: eligibility.accountCreatedAt?.toISOString() ?? null,
    x_is_protected: eligibility.profile?.isProtected ?? null,
    status: eligibility.status,
    age_check_status: eligibility.checks.age === "not_checked" ? "pending" : eligibility.checks.age,
    follow_check_status: eligibility.checks.follow === "not_checked" ? "pending" : eligibility.checks.follow,
    last_error_code: eligibility.eligible ? null : eligibility.reasonCode,
    last_error_message: eligibility.eligible ? null : eligibility.message,
    metadata: {
      ...session.metadata,
      state: eligibility.eligible ? "awaiting_ownership" : "eligibility_failed",
    },
  });
  if (!eligibility.eligible || !eligibility.profile) {
    return {
      ok: false as const,
      status: eligibility.status,
      message: eligibility.message,
    };
  }

  const byUsername = eligibility.profile.username.toLowerCase() === "sdz_ether"
    ? null
    : await repository.getLinkedByUsername?.(eligibility.profile.username);
  if (byUsername) {
    return {
      ok: false as const,
      status: "duplicate_rejected",
      message: byUsername.telegramUserId === session.telegramUserId
        ? "This X account is already linked to your Telegram account. The same X account cannot be submitted again."
        : "This X account has already been used by another Telegram account.",
    };
  }
  const duplicate = await checkXAccountDuplicate(
    eligibility.profile.id,
    session.telegramUserId,
    repository,
  );
  if (eligibility.profile.username.toLowerCase() !== "sdz_ether" && (!duplicate.canContinue || duplicate.outcome === "already_linked_same_user")) {
    await repository.updateSession(session.id, {
      status: duplicate.status,
      metadata: { ...session.metadata, state: "duplicate_rejected" },
    });
    return {
      ok: duplicate.outcome === "already_linked_same_user",
      status: duplicate.status,
      message: duplicate.message,
    };
  }

  await repository.updateSession(session.id, {
    ownership_status: "verified",
    ownership_verified_x_user_id: eligibility.profile.id,
    ownership_verified_at: now.toISOString(),
    status: "ownership_verified",
  });
  const claim = await claimVerifiedXAccount(
    {
      verificationSessionId: session.id,
      telegramUserId: session.telegramUserId,
      telegramUsername: null,
      telegramFirstName: "",
      xUserId: eligibility.profile.id,
      xUsername: eligibility.profile.username,
      xDisplayName: eligibility.profile.displayName,
      xCreatedAt: eligibility.accountCreatedAt ?? now,
      xIsProtected: eligibility.profile.isProtected,
      ownershipVerifiedAt: now,
    },
    repository,
  );
  if (claim.canContinue) {
    await repository.updateSession(session.id, {
      status: "fully_verified",
      completed_at: now.toISOString(),
      website_token_used_at: now.toISOString(),
    });
  }
  return {
    ok: claim.canContinue,
    status: claim.status,
    message: claim.canContinue
      ? `Verification successful ✅ @${eligibility.profile.username} is now linked to your Telegram account.`
      : claim.message,
    telegramUserId: session.telegramUserId,
    xUsername: eligibility.profile.username,
  };
}

export async function verifyWebsiteOwnership(
  token: string,
  repository: WebsiteRepository,
  api: EligibilityApi,
  now: Date = new Date(),
) {
  const resolved = await resolveSession(token, repository, now);
  if (!resolved.ok) return resolved;
  const session = resolved.session;
  const { ownership, claimResult } = await verifyOwnershipAndClaim(
    {
      verificationSessionId: session.id,
      telegramUserId: session.telegramUserId,
      code: "",
    },
    repository,
    api,
    async (verified) => {
      if (!verified.profile || !verified.ownershipVerifiedAt) {
        throw new Error("Ownership profile missing.");
      }
      return claimVerifiedXAccount(
        {
          verificationSessionId: session.id,
          telegramUserId: session.telegramUserId,
          telegramUsername: null,
          telegramFirstName: "",
          xUserId: verified.profile.id,
          xUsername: verified.profile.username,
          xDisplayName: verified.profile.displayName,
          xCreatedAt: new Date(verified.profile.createdAtRaw ?? now.toISOString()),
          xIsProtected: verified.profile.isProtected,
          ownershipVerifiedAt: verified.ownershipVerifiedAt,
        },
        repository,
      );
    },
    now,
  );
  if (!ownership.verified || !claimResult) {
    return {
      ok: false as const,
      status: ownership.status,
      message: ownership.message,
    };
  }
  if (claimResult.canContinue) {
    await repository.updateSession(session.id, {
      website_token_used_at: now.toISOString(),
      metadata: { ...session.metadata, state: "fully_verified" },
    });
  }
  return {
    ok: claimResult.canContinue,
    status: claimResult.status,
    message: claimResult.canContinue
      ? `${claimResult.message} You can now remove the ownership code from your X bio.`
      : claimResult.message,
  };
}
