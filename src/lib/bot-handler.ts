/**
 * Phase 8 — Telegram bot conversation flow.
 *
 * Identity always comes from the authenticated Telegram webhook update.
 * The handler never trusts a Telegram ID typed by a user or browser.
 */

import { createHash, randomBytes } from "node:crypto";
import {
  claimVerifiedXAccount,
  checkXAccountDuplicate,
  type ClaimVerifiedXAccountInput,
  type DuplicateProtectionRepository,
} from "./duplicate-protection.ts";
import {
  verifyXAccountEligibility,
  type EligibilityApi,
  type EligibilitySettings,
} from "./eligibility.ts";
import {
  issueOwnershipCode,
  verifyOwnershipAndClaim,
  type OwnershipRepository,
} from "./ownership.ts";
import type {
  InlineKeyboardButton,
  TelegramUpdate,
  TelegramUser,
} from "./telegram.ts";

export interface BotSession {
  id: string;
  telegramUserId: number;
  status: string;
  submittedXUsername: string | null;
  xUserId: string | null;
  xUsername: string | null;
  metadata: Record<string, unknown>;
  expiresAt: Date;
}

export interface LinkedAccount {
  xUserId: string;
  xUsername: string;
  linkedAt: Date;
}

export interface BotRepository
  extends OwnershipRepository,
    DuplicateProtectionRepository {
  upsertTelegramUser(user: TelegramUser): Promise<void>;
  getSettings(): Promise<EligibilitySettings>;
  getLinkedAccount(telegramUserId: number): Promise<LinkedAccount | null>;
  getLatestSession(telegramUserId: number): Promise<BotSession | null>;
  createSession(input: {
    telegramUserId: number;
    websiteTokenHash: string;
    websiteTokenExpiresAt: Date;
  }): Promise<BotSession>;
  updateSession(
    sessionId: string,
    patch: Record<string, unknown>,
  ): Promise<void>;
}

export interface BotMessenger {
  sendMessage(
    chatId: number,
    text: string,
    buttons?: InlineKeyboardButton[][],
  ): Promise<void>;
  answerCallbackQuery(id: string, text?: string): Promise<void>;
}

export interface BotHandlerDeps {
  repository: BotRepository;
  api: EligibilityApi;
  messenger: BotMessenger;
  appBaseUrl?: string;
  now?: () => Date;
}

const HELP_TEXT =
  "Commands:\n/start — start\n/verify — verify your X account\n/status — check verification status\n/help — show this help";

function commandOf(text: string): string | null {
  const match = text.trim().match(/^\/(start|verify|status|help)(?:@\w+)?(?:\s|$)/i);
  return match ? match[1].toLowerCase() : null;
}

export async function handleTelegramUpdate(
  update: TelegramUpdate,
  deps: BotHandlerDeps,
): Promise<void> {
  const now = deps.now ?? (() => new Date());
  const callback = update.callback_query;
  const message = callback?.message ?? update.message;
  const user = callback?.from ?? message?.from;
  if (!message || !user || user.is_bot) return;

  const chatId = message.chat.id;
  await deps.repository.upsertTelegramUser(user);

  if (callback) {
    await deps.messenger.answerCallbackQuery(callback.id);
    if (callback.data?.startsWith("verify_ownership:")) {
      const sessionId = callback.data.slice("verify_ownership:".length);
      await handleOwnershipCheck(sessionId, user, chatId, deps, now());
      return;
    }
    if (callback.data === "start_verify") {
      await startVerification(user, chatId, deps, now());
      return;
    }
    if (callback.data === "status") {
      await sendStatus(user, chatId, deps);
      return;
    }
    return;
  }

  const text = message.text?.trim() ?? "";
  const command = commandOf(text);

  if (command === "start") {
    await deps.messenger.sendMessage(
      chatId,
      "Welcome to SixtySaven.🔥\n\n<u>⚠️Verification required:</u>\nPlease linked your X (Twitter) account with @SixtySavenbot. Your X account must be at least 30 days old, follow our official X account, and prove ownership with a temporary bio code. One X account can link to only one Telegram account.",
      [[
        { text: "Verify X Account", callback_data: "start_verify" },
        { text: "Check Status", callback_data: "status" },
      ]],
    );
    return;
  }
  if (command === "help") {
    await deps.messenger.sendMessage(chatId, HELP_TEXT);
    return;
  }
  if (command === "status") {
    await sendStatus(user, chatId, deps);
    return;
  }
  if (command === "verify") {
    await startVerification(user, chatId, deps, now());
    return;
  }

  const session = await deps.repository.getLatestSession(user.id);
  if (
    session &&
    session.metadata.state === "awaiting_x_username" &&
    session.expiresAt.getTime() > now().getTime() &&
    text
  ) {
    await handleUsername(session, text, user, chatId, deps, now());
    return;
  }

  await deps.messenger.sendMessage(chatId, HELP_TEXT);
}

async function startVerification(
  user: TelegramUser,
  chatId: number,
  deps: BotHandlerDeps,
  now: Date,
): Promise<void> {
  const linked = await deps.repository.getLinkedAccount(user.id);
  if (linked) {
    await deps.messenger.sendMessage(
      chatId,
      `This X account is already linked to your Telegram account: @${linked.xUsername}`,
    );
    return;
  }

  const websiteToken = randomBytes(32).toString("base64url");
  const websiteTokenHash = createHash("sha256").update(websiteToken).digest("hex");
  const session = await deps.repository.createSession({
    telegramUserId: user.id,
    websiteTokenHash,
    websiteTokenExpiresAt: new Date(now.getTime() + 30 * 60_000),
  });

  const buttons: InlineKeyboardButton[][] = [
    [{ text: "Follow @mood_67_ on X", url: "https://x.com/mood_67_" }],
  ];
  if (deps.appBaseUrl) {
    buttons.push([{
      text: "Open verification website",
      url: `${deps.appBaseUrl.replace(/\/$/, "")}/verify?token=${websiteToken}`,
    }]);
  }
  await deps.messenger.sendMessage(
    chatId,
    "Send your X username, for example @yourname.\n\nThe website link is one-time and expires in 30 minutes. You can also continue here in Telegram.",
    buttons.length ? buttons : undefined,
  );
  void session;
}

async function handleUsername(
  session: BotSession,
  submitted: string,
  user: TelegramUser,
  chatId: number,
  deps: BotHandlerDeps,
  now: Date,
): Promise<void> {
  const settings = await deps.repository.getSettings();
  if (settings.apiVerificationPaused) {
    await deps.messenger.sendMessage(
      chatId,
      "Verification is temporarily paused because API credits are exhausted. Please try again after the admin manually adds credits.",
    );
    return;
  }
  const eligibility = await verifyXAccountEligibility(
    submitted,
    deps.api,
    settings,
    now,
  );

  await deps.repository.updateSession(session.id, {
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
    await deps.messenger.sendMessage(chatId, eligibility.message);
    return;
  }

  const duplicate = await checkXAccountDuplicate(
    eligibility.profile.id,
    user.id,
    deps.repository,
  );
  if (!duplicate.canContinue) {
    await deps.repository.updateSession(session.id, {
      status: duplicate.status,
      metadata: { ...session.metadata, state: "duplicate_rejected" },
    });
    await deps.messenger.sendMessage(chatId, duplicate.message);
    return;
  }
  if (duplicate.outcome === "already_linked_same_user") {
    await deps.messenger.sendMessage(chatId, duplicate.message);
    return;
  }

  await deps.repository.updateSession(session.id, {
    ownership_status: "verified",
    ownership_verified_x_user_id: eligibility.profile.id,
    ownership_verified_at: now.toISOString(),
    status: "ownership_verified",
  });
  const claim = await claimVerifiedXAccount(
    {
      verificationSessionId: session.id,
      telegramUserId: user.id,
      telegramUsername: user.username ?? null,
      telegramFirstName: user.first_name ?? "",
      xUserId: eligibility.profile.id,
      xUsername: eligibility.profile.username,
      xDisplayName: eligibility.profile.displayName,
      xCreatedAt: eligibility.accountCreatedAt ?? now,
      xIsProtected: eligibility.profile.isProtected,
      ownershipVerifiedAt: now,
    },
    deps.repository,
  );
  await deps.messenger.sendMessage(
    chatId,
    claim.canContinue
      ? `Verification successful ✅\n@${eligibility.profile.username} is now linked to your Telegram account.`
      : claim.message,
  );
}

async function handleOwnershipCheck(
  sessionId: string,
  user: TelegramUser,
  chatId: number,
  deps: BotHandlerDeps,
  now: Date,
): Promise<void> {
  const session = await deps.repository.getLatestSession(user.id);
  if (!session || session.id !== sessionId || !session.xUserId || !session.xUsername) {
    await deps.messenger.sendMessage(
      chatId,
      "This verification session has expired. Please use /verify to start again.",
    );
    return;
  }

  const { ownership, claimResult } = await verifyOwnershipAndClaim(
    { verificationSessionId: session.id, telegramUserId: user.id, code: "" },
    deps.repository,
    deps.api,
    async (verified) => {
      const profile = verified.profile;
      if (!profile || !verified.ownershipVerifiedAt) {
        throw new Error("Ownership profile missing.");
      }
      const input: ClaimVerifiedXAccountInput = {
        verificationSessionId: session.id,
        telegramUserId: user.id,
        telegramUsername: user.username ?? null,
        telegramFirstName: user.first_name ?? "",
        xUserId: profile.id,
        xUsername: profile.username,
        xDisplayName: profile.displayName,
        xCreatedAt: new Date(profile.createdAtRaw ?? now.toISOString()),
        xIsProtected: profile.isProtected,
        ownershipVerifiedAt: verified.ownershipVerifiedAt,
      };
      return claimVerifiedXAccount(input, deps.repository);
    },
    now,
  );

  if (!ownership.verified || !claimResult) {
    await deps.messenger.sendMessage(chatId, ownership.message);
    return;
  }

  await deps.messenger.sendMessage(
    chatId,
    claimResult.canContinue
      ? `${claimResult.message}\n\nYou can now remove the ownership code from your X bio.`
      : claimResult.message,
  );
}

async function sendStatus(
  user: TelegramUser,
  chatId: number,
  deps: BotHandlerDeps,
): Promise<void> {
  const linked = await deps.repository.getLinkedAccount(user.id);
  if (linked) {
    await deps.messenger.sendMessage(
      chatId,
      `Fully Verified ✅\nLinked X account: @${linked.xUsername}`,
    );
    return;
  }
  const session = await deps.repository.getLatestSession(user.id);
  if (!session) {
    await deps.messenger.sendMessage(
      chatId,
      "Not verified yet. Use /verify to start.",
    );
    return;
  }
  await deps.messenger.sendMessage(
    chatId,
    `Verification status: ${session.status.replaceAll("_", " ")}` +
      (session.xUsername ? `\nX account: @${session.xUsername}` : ""),
  );
}
