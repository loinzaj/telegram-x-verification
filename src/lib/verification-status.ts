/**
 * Verification statuses shared by the bot, website, admin dashboard,
 * and (from Phase 3) the database.
 *
 * "unable_to_verify" is a real, separate outcome. It is used when a check
 * cannot be decided — for example a protected X account, a follow
 * relationship the provider cannot confirm, an API error, or an
 * unparseable account creation date. It must never be shown or stored
 * as "failed" (the user did nothing wrong) or "passed" (nothing was proven).
 */
export const VERIFICATION_STATUSES = [
  "pending",
  "profile_verified",
  "age_passed",
  "follow_passed",
  "ownership_verified",
  "duplicate_rejected",
  "unable_to_verify",
  "failed",
  "fully_verified",
] as const;

export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const VERIFICATION_STATUS_LABELS: Record<VerificationStatus, string> = {
  pending: "Pending",
  profile_verified: "Profile Verified",
  age_passed: "Age Passed",
  follow_passed: "Follow Passed",
  ownership_verified: "Ownership Verified",
  duplicate_rejected: "Duplicate Rejected",
  unable_to_verify: "Unable to Verify",
  failed: "Failed",
  fully_verified: "Fully Verified",
};

/** Ownership bio-code rules (implemented in Phase 7, fixed here in Phase 1). */
export const OWNERSHIP_CODE_RULES = {
  /** The code expires 30 minutes after it is generated. */
  expiresAfterMinutes: 30,
  /** The code works exactly once; after success or expiry it is dead. */
  singleUse: true,
  /**
   * The code is only accepted when the re-fetched profile's permanent
   * X User ID is identical to the ID from the original submission.
   * A code found in a different account's bio proves nothing.
   */
  mustMatchPermanentXUserId: true,
} as const;
