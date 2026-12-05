/**
 * Phase 7 — X account ownership verification.
 *
 * A cryptographically secure temporary code is shown to the user once.
 * Only its SHA-256 hash is stored. Verification re-fetches the latest X
 * profile, requires the exact code in the bio, and requires the returned
 * permanent X User ID to match the session's permanent ID.
 */

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { TwitterApiError, type XProfile } from "./twitterapi.ts";
import { OWNERSHIP_CODE_RULES } from "./verification-status.ts";

export const OWNERSHIP_CODE_TTL_MINUTES = OWNERSHIP_CODE_RULES.expiresAfterMinutes;
export const OWNERSHIP_MAX_ATTEMPTS = 5;

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const X_USER_ID_PATTERN = /^[0-9]+$/;
const USERNAME_PATTERN = /^[A-Za-z0-9_]{1,15}$/;

export interface OwnershipChallenge {
  verificationSessionId: string;
  telegramUserId: number;
  xUserId: string;
  xUsername: string;
  codeHash: string;
  expiresAt: Date;
  usedAt: Date | null;
  ownershipStatus: string;
}

export type IssueOwnershipOutcome =
  | "issued"
  | "session_not_found"
  | "verification_incomplete"
  | "code_collision"
  | "issue_limit_reached"
  | "invalid_input";

export type VerifyOwnershipOutcome =
  | "verified"
  | "already_verified"
  | "code_already_used"
  | "code_expired"
  | "code_mismatch"
  | "identity_mismatch"
  | "session_not_found"
  | "invalid_input";

export type RecordOwnershipFailureOutcome =
  | "attempt_recorded"
  | "code_expired"
  | "identity_mismatch"
  | "session_not_found"
  | "invalid_input";

/**
 * Implemented by the Supabase RPC adapter when backend wiring is added.
 * Implementations must call the Phase 7 database functions so expiry,
 * single-use, and identity binding are enforced atomically.
 */
export interface OwnershipRepository {
  issueOwnershipCode(input: {
    verificationSessionId: string;
    telegramUserId: number;
    xUserId: string;
    codeHash: string;
    expiresAt: Date;
  }): Promise<IssueOwnershipOutcome>;
  getOwnershipChallenge(
    verificationSessionId: string,
  ): Promise<OwnershipChallenge | null>;
  verifyOwnershipCode(input: {
    verificationSessionId: string;
    telegramUserId: number;
    xUserId: string;
    codeHash: string;
  }): Promise<VerifyOwnershipOutcome>;
  recordOwnershipFailure(input: {
    verificationSessionId: string;
    telegramUserId: number;
    xUserId: string;
    reasonCode: string;
    maxAttempts: number;
  }): Promise<RecordOwnershipFailureOutcome>;
}

export interface OwnershipApi {
  getProfileByUsername(username: string): Promise<XProfile>;
}

export interface IssuedOwnershipCode {
  ok: boolean;
  /** Plain code is returned once for display; never store or log it. */
  code: string | null;
  expiresAt: Date | null;
  instructions: string;
  message: string;
  reasonCode: string;
}

export interface OwnershipVerificationResult {
  verified: boolean;
  status: "ownership_verified" | "unable_to_verify" | "failed";
  profile: XProfile | null;
  ownershipVerifiedAt: Date | null;
  message: string;
  reasonCode: string;
}

/**
 * Generate a 96-bit code from Node's CSPRNG. Rejection sampling avoids
 * modulo bias. Format example: XV-7K9Q-2M8P-4R6T.
 */
export function generateOwnershipCode(
  randomBytesFn: (size: number) => Buffer = randomBytes,
): string {
  const chars: string[] = [];
  while (chars.length < 12) {
    for (const byte of randomBytesFn(24)) {
      // 224 is the largest multiple of 32 below 256.
      if (byte >= 224) continue;
      chars.push(CODE_ALPHABET[byte % CODE_ALPHABET.length]);
      if (chars.length === 12) break;
    }
  }
  return `XV-${chars.slice(0, 4).join("")}-${chars.slice(4, 8).join("")}-${chars
    .slice(8, 12)
    .join("")}`;
}

export function hashOwnershipCode(code: string): string {
  return createHash("sha256").update(code.trim(), "utf8").digest("hex");
}

/** Extract a Phase 7 code from a bio without storing plaintext. */
export function extractOwnershipCodeFromBio(bio: string): string | null {
  return bio.match(/XV-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}/)?.[0] ?? null;
}

function hashMatches(code: string, expectedHash: string): boolean {
  const actual = Buffer.from(hashOwnershipCode(code), "hex");
  const expected = Buffer.from(expectedHash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function validIdentity(xUserId: string, telegramUserId: number): boolean {
  return (
    X_USER_ID_PATTERN.test(xUserId) &&
    Number.isSafeInteger(telegramUserId) &&
    telegramUserId > 0
  );
}

export async function issueOwnershipCode(
  input: {
    verificationSessionId: string;
    telegramUserId: number;
    xUserId: string;
    xUsername: string;
  },
  repository: OwnershipRepository,
  now: Date = new Date(),
  randomBytesFn: (size: number) => Buffer = randomBytes,
): Promise<IssuedOwnershipCode> {
  if (
    !input.verificationSessionId ||
    !validIdentity(input.xUserId, input.telegramUserId) ||
    !USERNAME_PATTERN.test(input.xUsername)
  ) {
    return {
      ok: false,
      code: null,
      expiresAt: null,
      instructions: "",
      message: "Invalid verification session. Please start again.",
      reasonCode: "invalid_input",
    };
  }

  // Retry only on a database hash collision; each attempt uses a fresh code.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const code = generateOwnershipCode(randomBytesFn);
    const expiresAt = new Date(
      now.getTime() + OWNERSHIP_CODE_TTL_MINUTES * 60_000,
    );
    const outcome = await repository.issueOwnershipCode({
      verificationSessionId: input.verificationSessionId,
      telegramUserId: input.telegramUserId,
      xUserId: input.xUserId,
      codeHash: hashOwnershipCode(code),
      expiresAt,
    });

    if (outcome === "issued") {
      return {
        ok: true,
        code,
        expiresAt,
        instructions:
          `Temporarily add this exact code to your X profile bio: ${code}\n` +
          `Then return here and tap Verify Ownership. The code expires in ` +
          `${OWNERSHIP_CODE_TTL_MINUTES} minutes and works only once. ` +
          `You may remove it after verification succeeds.`,
        message: "Ownership code issued.",
        reasonCode: "ownership_code_issued",
      };
    }
    if (outcome !== "code_collision") {
      return {
        ok: false,
        code: null,
        expiresAt: null,
        instructions: "",
        message:
          outcome === "session_not_found"
            ? "This verification session has expired. Please start again."
            : "Finish the eligibility checks before ownership verification.",
        reasonCode: outcome,
      };
    }
  }

  return {
    ok: false,
    code: null,
    expiresAt: null,
    instructions: "",
    message: "Unable to Verify. Please try again later.",
    reasonCode: "code_collision",
  };
}

function failure(
  status: OwnershipVerificationResult["status"],
  message: string,
  reasonCode: string,
  profile: XProfile | null = null,
): OwnershipVerificationResult {
  return {
    verified: false,
    status,
    profile,
    ownershipVerifiedAt: null,
    message,
    reasonCode,
  };
}

export async function verifyOwnershipFromBio(
  input: {
    verificationSessionId: string;
    telegramUserId: number;
    /**
     * Plain code shown to the user, or empty to extract it from the bio.
     * Either way it is hashed before repository verification.
     */
    code: string;
  },
  repository: OwnershipRepository,
  api: OwnershipApi,
  now: Date = new Date(),
): Promise<OwnershipVerificationResult> {
  const challenge = await repository.getOwnershipChallenge(
    input.verificationSessionId,
  );
  if (!challenge) {
    return failure(
      "failed",
      "This verification session has expired. Please start again.",
      "session_not_found",
    );
  }
  if (
    challenge.telegramUserId !== input.telegramUserId ||
    !validIdentity(challenge.xUserId, challenge.telegramUserId) ||
    !USERNAME_PATTERN.test(challenge.xUsername)
  ) {
    return failure("failed", "Invalid verification session. Please start again.", "identity_mismatch");
  }
  if (challenge.usedAt || challenge.ownershipStatus === "verified") {
    return failure(
      "failed",
      "This ownership code has already been used. Please start again.",
      "code_already_used",
    );
  }
  if (challenge.expiresAt.getTime() <= now.getTime()) {
    return failure(
      "failed",
      "This ownership code has expired. Please request a new code.",
      "code_expired",
    );
  }

  let code = input.code.trim();
  if (code && !hashMatches(code, challenge.codeHash)) {
    const outcome = await repository.recordOwnershipFailure({
      verificationSessionId: input.verificationSessionId,
      telegramUserId: input.telegramUserId,
      xUserId: challenge.xUserId,
      reasonCode: "ownership_code_mismatch",
      maxAttempts: OWNERSHIP_MAX_ATTEMPTS,
    });
    return failure(
      "failed",
      outcome === "code_expired"
        ? "This ownership code has expired. Please request a new code."
        : "The ownership code does not match this session.",
      outcome === "code_expired" ? "code_expired" : "code_mismatch",
    );
  }

  let profile: XProfile;
  try {
    profile = await api.getProfileByUsername(challenge.xUsername);
  } catch (error) {
    const kind = error instanceof TwitterApiError ? error.kind : "provider_error";
    // API uncertainty never consumes the code and never verifies ownership.
    return failure(
      "unable_to_verify",
      kind === "credits_exhausted"
        ? "Verification is temporarily unavailable. Please try again later."
        : "Unable to Verify. Please try again later.",
      kind === "credits_exhausted"
        ? "api_credits_exhausted"
        : "ownership_profile_unable_to_verify",
    );
  }

  if (profile.unavailable || !profile.id || !profile.username) {
    return failure(
      "unable_to_verify",
      "Unable to Verify. This X account is unavailable or suspended.",
      "x_account_unavailable",
      profile,
    );
  }

  if (profile.id !== challenge.xUserId) {
    await repository.recordOwnershipFailure({
      verificationSessionId: input.verificationSessionId,
      telegramUserId: input.telegramUserId,
      xUserId: challenge.xUserId,
      reasonCode: "ownership_identity_mismatch",
      maxAttempts: OWNERSHIP_MAX_ATTEMPTS,
    });
    return failure(
      "failed",
      "Ownership could not be verified for this X account.",
      "identity_mismatch",
      profile,
    );
  }

  if (!code) {
    code = extractOwnershipCodeFromBio(profile.bio) ?? "";
    if (!code || !hashMatches(code, challenge.codeHash)) {
      const outcome = await repository.recordOwnershipFailure({
        verificationSessionId: input.verificationSessionId,
        telegramUserId: input.telegramUserId,
        xUserId: challenge.xUserId,
        reasonCode: "ownership_code_not_in_bio",
        maxAttempts: OWNERSHIP_MAX_ATTEMPTS,
      });
      return failure(
        "failed",
        outcome === "code_expired"
          ? "This ownership code has expired. Please request a new code."
          : "We could not find the exact ownership code in your X bio. Please add it and try again.",
        outcome === "code_expired" ? "code_expired" : "code_not_in_bio",
        profile,
      );
    }
  }

  if (!profile.bio.includes(code)) {
    const outcome = await repository.recordOwnershipFailure({
      verificationSessionId: input.verificationSessionId,
      telegramUserId: input.telegramUserId,
      xUserId: challenge.xUserId,
      reasonCode: "ownership_code_not_in_bio",
      maxAttempts: OWNERSHIP_MAX_ATTEMPTS,
    });
    return failure(
      "failed",
      outcome === "code_expired"
        ? "This ownership code has expired. Please request a new code."
        : "We could not find the exact ownership code in your X bio. Please add it and try again.",
      outcome === "code_expired" ? "code_expired" : "code_not_in_bio",
      profile,
    );
  }

  const outcome = await repository.verifyOwnershipCode({
    verificationSessionId: input.verificationSessionId,
    telegramUserId: input.telegramUserId,
    xUserId: challenge.xUserId,
    codeHash: challenge.codeHash,
  });

  if (outcome === "verified" || outcome === "already_verified") {
    return {
      verified: true,
      status: "ownership_verified",
      profile,
      ownershipVerifiedAt: now,
      message: "Ownership verified. Your X account can now be linked.",
      reasonCode: "ownership_verified",
    };
  }

  return failure(
    outcome === "code_expired" || outcome === "code_already_used"
      ? "failed"
      : "unable_to_verify",
    outcome === "code_expired"
      ? "This ownership code has expired. Please request a new code."
      : outcome === "code_already_used"
        ? "This ownership code has already been used. Please start again."
        : "Unable to Verify. Please try again later.",
    outcome,
    profile,
  );
}

/**
 * Phase 7 -> Phase 6 handoff. The atomic claim callback is invoked only
 * after ownership verification succeeds; failed/uncertain ownership can
 * never reach account linking through this flow.
 */
export async function verifyOwnershipAndClaim<TClaimResult>(
  input: {
    verificationSessionId: string;
    telegramUserId: number;
    code: string;
  },
  repository: OwnershipRepository,
  api: OwnershipApi,
  claim: (ownership: OwnershipVerificationResult) => Promise<TClaimResult>,
  now: Date = new Date(),
): Promise<{
  ownership: OwnershipVerificationResult;
  claimResult: TClaimResult | null;
}> {
  const ownership = await verifyOwnershipFromBio(
    input,
    repository,
    api,
    now,
  );
  if (!ownership.verified) {
    return { ownership, claimResult: null };
  }
  return { ownership, claimResult: await claim(ownership) };
}
