/**
 * Phase 6 — duplicate protection.
 *
 * Identity is the permanent X User ID, never the username. The database
 * UNIQUE constraints are the final authority; this service maps the
 * database outcomes to safe user messages without revealing another
 * Telegram user's identity.
 */

export type DuplicateOutcome =
  | "available"
  | "linked"
  | "already_linked_same_user"
  | "already_linked_other_user"
  | "telegram_already_linked"
  | "verification_incomplete"
  | "session_not_found"
  | "invalid_input";

export interface DuplicateCheckResult {
  outcome: DuplicateOutcome;
  /** True when this Telegram user may continue with this X account. */
  canContinue: boolean;
  status: "pending" | "fully_verified" | "duplicate_rejected" | "failed";
  message: string;
}

export interface ClaimVerifiedXAccountInput {
  verificationSessionId: string;
  telegramUserId: number;
  telegramUsername: string | null;
  telegramFirstName: string;
  xUserId: string;
  xUsername: string;
  xDisplayName: string | null;
  xCreatedAt: Date;
  xIsProtected: boolean;
  ownershipVerifiedAt: Date;
}

/**
 * Implemented by the Supabase RPC adapter when the backend is wired.
 * The claim implementation must call the atomic database function, not
 * perform a separate read-then-insert in application code.
 */
export interface DuplicateProtectionRepository {
  checkDuplicate(
    xUserId: string,
    telegramUserId: number,
  ): Promise<DuplicateOutcome>;
  claimVerifiedXAccount(
    input: ClaimVerifiedXAccountInput,
  ): Promise<DuplicateOutcome>;
}

const X_USER_ID_PATTERN = /^[0-9]+$/;

function mapOutcome(outcome: DuplicateOutcome): DuplicateCheckResult {
  switch (outcome) {
    case "available":
      return {
        outcome,
        canContinue: true,
        status: "pending",
        message: "This X account is available to verify.",
      };
    case "linked":
      return {
        outcome,
        canContinue: true,
        status: "fully_verified",
        message: "Your X account has been verified and linked.",
      };
    case "already_linked_same_user":
      return {
        outcome,
        canContinue: true,
        status: "fully_verified",
        message: "This X account is already linked to your Telegram account.",
      };
    case "already_linked_other_user":
      return {
        outcome,
        canContinue: false,
        status: "duplicate_rejected",
        message:
          "This X account has already been used by another Telegram account.",
      };
    case "telegram_already_linked":
      return {
        outcome,
        canContinue: false,
        status: "duplicate_rejected",
        message:
          "Your Telegram account is already linked to a different X account.",
      };
    case "verification_incomplete":
      return {
        outcome,
        canContinue: false,
        status: "failed",
        message: "Verification is not complete yet. Please finish all checks first.",
      };
    case "session_not_found":
      return {
        outcome,
        canContinue: false,
        status: "failed",
        message: "This verification session has expired. Please start again.",
      };
    case "invalid_input":
    default:
      return {
        outcome: "invalid_input",
        canContinue: false,
        status: "failed",
        message: "Unable to Verify. Please try again later.",
      };
  }
}

function validIdentity(xUserId: string, telegramUserId: number): boolean {
  return (
    X_USER_ID_PATTERN.test(xUserId) &&
    Number.isSafeInteger(telegramUserId) &&
    telegramUserId > 0
  );
}

export async function checkXAccountDuplicate(
  xUserId: string,
  telegramUserId: number,
  repository: DuplicateProtectionRepository,
): Promise<DuplicateCheckResult> {
  if (!validIdentity(xUserId, telegramUserId)) {
    return mapOutcome("invalid_input");
  }
  return mapOutcome(await repository.checkDuplicate(xUserId, telegramUserId));
}

/**
 * Final claim. Call only after Phase 5 eligibility and Phase 7 ownership
 * have succeeded and been recorded on the session. The database function
 * re-checks that gate and uses the UNIQUE constraints to decide races.
 */
export async function claimVerifiedXAccount(
  input: ClaimVerifiedXAccountInput,
  repository: DuplicateProtectionRepository,
): Promise<DuplicateCheckResult> {
  if (
    !validIdentity(input.xUserId, input.telegramUserId) ||
    !input.verificationSessionId ||
    Number.isNaN(input.xCreatedAt.getTime()) ||
    Number.isNaN(input.ownershipVerifiedAt.getTime())
  ) {
    return mapOutcome("invalid_input");
  }
  return mapOutcome(await repository.claimVerifiedXAccount(input));
}
