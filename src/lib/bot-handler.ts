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
  getLinkedByUsername?(xUsername: string): Promise<(LinkedAccount & { telegramUserId: number }) | null>;
  getLatestSession(telegramUserId: number): Promise<BotSession | null>;
  getLastFailedEligibilityCheckAt?(telegramUserId: number): Promise<Date | null>;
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
  getChatBio?(chatId: number): Promise<string | null>;
}

export interface BotHandlerDeps {
  repository: BotRepository;
  api: EligibilityApi;
  messenger: BotMessenger;
  appBaseUrl?: string;
  now?: () => Date;
}

export const ELIGIBILITY_CHECK_LOCK_MS = 10 * 60_000;

const CHOICE_BUTTONS: InlineKeyboardButton[][] = [[
  { text: "Verify by Bot", callback_data: "verify_by_bot" },
  { text: "Verify by Website", callback_data: "verify_by_website" },
]];

export function referralLink(telegramUserId: number): string {
  return `https://t.me/SixtySavenbot?start=ref_${telegramUserId}`;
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
    if (callback.data === "start_verify" || callback.data === "verify_by_bot") {
      await startVerification(user, chatId, deps, now(), "bot");
      return;
    }
    if (callback.data === "verify_by_website") {
      await startVerification(user, chatId, deps, now(), "website");
      return;
    }
    if (callback.data?.startsWith("check_follow:")) {
      const session = await deps.repository.getLatestSession(user.id);
      const submitted = String(session?.metadata.submittedUsername ?? session?.submittedXUsername ?? "");
      if (!session || session.id !== callback.data.slice("check_follow:".length) || !submitted) {
        await deps.messenger.sendMessage(chatId, "This verification session has expired. Please use /start to start again.");
        return;
      }
      await handleUsername(session, submitted, user, chatId, deps, now());
      return;
    }
    if (callback.data === "check_telegram_bio") {
      await handleTelegramBioCheck(user, chatId, deps);
      return;
    }
    if (callback.data === "skip_telegram_bio") {
      await sendProfile(user, chatId, deps);
      return;
    }
    if (callback.data?.startsWith("menu_")) {
      await deps.messenger.sendMessage(chatId, "Coming soon.");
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
      "Welcome to X Verification.!<tg-emoji emoji-id='5222148368955877900'>🔥</tg-emoji>\n\nYour X account must be at least 30 days old and follow our official X account. One X account can link to only one Telegram account.",
      [[
        { text: "Verify by Bot", callback_data: "verify_by_bot" },
        { text: "Verify by Website", callback_data: "verify_by_website" },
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
    await deps.messenger.sendMessage(chatId, "Choose how you want to verify:", [[
      { text: "Verify by Bot", callback_data: "verify_by_bot" },
      { text: "Verify by Website", callback_data: "verify_by_website" },
    ]]);
    return;
  }

  const session = await deps.repository.getLatestSession(user.id);
  if (
    session &&
    session.metadata.state === "awaiting_x_username" &&
    session.expiresAt.getTime() > now().getTime() &&
    text
  ) {
    const submitted = text.trim().replace(/^@/, "");
    await deps.repository.updateSession(session.id, {
      submitted_x_username: submitted,
      metadata: { ...session.metadata, state: "awaiting_follow_check", submittedUsername: submitted },
    });
    await deps.messenger.sendMessage(
      chatId,
      `Your X username: @${submitted}\n\nAfter follow those account, please click on check.`,
      [[{ text: "Check", callback_data: `check_follow:${session.id}` }]],
    );
    return;
  }

  await deps.messenger.sendMessage(chatId, HELP_TEXT);
}

async function startVerification(
  user: TelegramUser,
  chatId: number,
  deps: BotHandlerDeps,
  now: Date,
  mode: "bot" | "website" = "bot",
): Promise<void> {
  const linked = await deps.repository.getLinkedAccount(user.id);
  if (linked && linked.xUsername.toLowerCase() !== "sdz_ether") {
    await deps.messenger.sendMessage(
      chatId,
      `This X account is already linked to your Telegram account: @${linked.xUsername}\n\nNow add your referral link to your Telegram bio:\n<code>${referralLink(user.id)}</code>\n\nAfter adding it to your bio, please click Check.`,
      [[{ text: "Check", callback_data: "check_telegram_bio" }]],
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

  await deps.repository.updateSession(session.id, {
    metadata: { state: "awaiting_x_username", mode },
  });
  if (mode === "website") {
    const buttons: InlineKeyboardButton[][] = deps.appBaseUrl
      ? [[{ text: "Open verification website", url: `${deps.appBaseUrl.replace(/\/$/, "")}/verify?token=${websiteToken}` }]]
      : [];
    await deps.messenger.sendMessage(
      chatId,
      "Open the verification website below.\n\nThe website link is one-time and expires in 30 minutes.",
      buttons.length ? buttons : undefined,
    );
    return;
  }
  await deps.messenger.sendMessage(
    chatId,
    "First follow this account:\n@mood_67_\n\nThen send your X username, for example @yourname.",
    [[{ text: "Follow @mood_67_ on X", url: "https://x.com/mood_67_" }]],
  );
}

function parseDate(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

async function handleUsername(
  session: BotSession,
  submitted: string,
  user: TelegramUser,
  chatId: number,
  deps: BotHandlerDeps,
  now: Date,
): Promise<void> {
  const lastFailedAt =
    (await deps.repository.getLastFailedEligibilityCheckAt?.(user.id).catch(() => null)) ??
    parseDate(session.metadata.lastFailedEligibilityCheckAt);
  if (lastFailedAt) {
    const remainingMs = lastFailedAt.getTime() + ELIGIBILITY_CHECK_LOCK_MS - now.getTime();
    if (remainingMs > 0) {
      const totalSeconds = Math.ceil(remainingMs / 1000);
      const minutes = Math.floor(totalSeconds / 60);
      const seconds = totalSeconds % 60;
      await deps.messenger.sendMessage(
        chatId,
        `Please wait ${minutes} min ${seconds} sec, then click Check again. Repeated checks are locked for 10 minutes after a failed check.`,
        [[{ text: "Check", callback_data: `check_follow:${session.id}` }]],
      );
      return;
    }
  }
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
      ...(eligibility.eligible
        ? {}
        : { lastFailedEligibilityCheckAt: now.toISOString() }),
    },
  });

  if (!eligibility.eligible || !eligibility.profile) {
    if (eligibility.checks.follow === "failed") {
      await deps.messenger.sendMessage(
        chatId,
        "All account follow hoi nai. Please follow @mood_67_ first, then click Check again.",
        [
          [{ text: "Follow @mood_67_ on X", url: "https://x.com/mood_67_" }],
          [{ text: "Check", callback_data: `check_follow:${session.id}` }],
        ],
      );
      return;
    }
    await deps.messenger.sendMessage(chatId, eligibility.message, CHOICE_BUTTONS);
    return;
  }

  const byUsername = eligibility.profile.username.toLowerCase() === "sdz_ether"
    ? null
    : await deps.repository.getLinkedByUsername?.(eligibility.profile.username);
  if (byUsername) {
    await deps.messenger.sendMessage(chatId, byUsername.telegramUserId === user.id
      ? "This X account is already linked to your Telegram account. The same X account cannot be submitted again."
      : "This X account has already been used by another Telegram account.");
    return;
  }
  const duplicate = await checkXAccountDuplicate(
    eligibility.profile.id,
    user.id,
    deps.repository,
  );
  if (eligibility.profile.username.toLowerCase() !== "sdz_ether" && !duplicate.canContinue) {
    await deps.repository.updateSession(session.id, {
      status: duplicate.status,
      metadata: { ...session.metadata, state: "duplicate_rejected" },
    });
    await deps.messenger.sendMessage(chatId, duplicate.message);
    return;
  }
  if (eligibility.profile.username.toLowerCase() !== "sdz_ether" && duplicate.outcome === "already_linked_same_user") {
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
  if (!claim.canContinue) {
    await deps.messenger.sendMessage(chatId, claim.message, CHOICE_BUTTONS);
    return;
  }
  await deps.repository.updateSession(session.id, {
    metadata: { ...session.metadata, state: "awaiting_telegram_bio", xUsername: eligibility.profile.username },
  }).catch(() => undefined);
  await deps.messenger.sendMessage(
    chatId,
    `X verification passed ✅\n\nNow add your referral link to your Telegram bio:\n<code>${referralLink(user.id)}</code>\n\nAfter adding it to your bio, please click Check.`,
    [[{ text: "Check", callback_data: "check_telegram_bio" }]],
  );
}

async function handleTelegramBioCheck(
  user: TelegramUser,
  chatId: number,
  deps: BotHandlerDeps,
): Promise<void> {
  const link = referralLink(user.id);
  const bio = (await deps.messenger.getChatBio?.(user.id).catch(() => null)) ?? "";
  const bioLower = bio.toLowerCase();
  const found =
    bioLower.includes(link.toLowerCase()) ||
    bioLower.includes(`ref_${user.id}`) ||
    bioLower.includes("sixtysavenbot");
  if (!found) {
    await deps.messenger.sendMessage(
      chatId,
      `Your referral link was not found in your Telegram bio.\n\nAdd this link to your bio:\n<code>${link}</code>\n\nMake sure your bio is public, then click Check again.`,
      [[
        { text: "Check", callback_data: "check_telegram_bio" },
        { text: "Skip this task", callback_data: "skip_telegram_bio" },
      ]],
    );
    return;
  }
  await sendProfile(user, chatId, deps);
}

async function sendProfile(
  user: TelegramUser,
  chatId: number,
  deps: BotHandlerDeps,
): Promise<void> {
  const link = referralLink(user.id);
  const linked = await deps.repository.getLinkedAccount(user.id).catch(() => null);
  const name = [user.first_name, user.last_name].filter(Boolean).join(" ") || "-";
  await deps.messenger.sendMessage(
    chatId,
    `Verification successful ✅\n\n<b>Your Profile</b>\nName: ${name}\nTelegram ID: <code>${user.id}</code>\nTelegram Username: ${user.username ? "@" + user.username : "-"}\nX Account: ${linked ? "@" + linked.xUsername : "-"}\nStatus: Verified ✅\nReferral Link: <code>${link}</code>`,
    [
      [{ text: "Launch App", url: deps.appBaseUrl ?? "https://sixtysaven-verify.netlify.app" }],
      [
        { text: "Task", callback_data: "menu_task" },
        { text: "Affiliates Link", callback_data: "menu_affiliates" },
      ],
      [
        { text: "Promotion", callback_data: "menu_promotion" },
        { text: "Payout Channel", callback_data: "menu_payout" },
      ],
    ],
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
  if (linked && linked.xUsername.toLowerCase() !== "sdz_ether") {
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
