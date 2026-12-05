/**
 * Phase 5 — X account eligibility verification.
 *
 * Checks only:
 *   1. the submitted X account exists;
 *   2. it meets the configured minimum age (UTC);
 *   3. it follows the configured target account.
 *
 * Duplicate linking (Phase 6) and ownership proof (Phase 7) are not done
 * here. A passing result therefore means "eligible to continue", never
 * "fully verified" and never "linked".
 */

import { checkAccountAge, parseXCreatedAt } from "./x-date.ts";
import {
  TwitterApiError,
  type FollowRelationship,
  type XProfile,
} from "./twitterapi.ts";
import type { VerificationStatus } from "./verification-status.ts";

export interface EligibilitySettings {
  targetXUsername: string;
  minAccountAgeDays: number;
  ageCheckEnabled: boolean;
  followCheckEnabled: boolean;
  apiVerificationPaused?: boolean;
}

export const DEFAULT_ELIGIBILITY_SETTINGS: EligibilitySettings = {
  targetXUsername: "mood_67_",
  minAccountAgeDays: 30,
  ageCheckEnabled: true,
  followCheckEnabled: true,
};

export type CheckOutcome =
  | "passed"
  | "failed"
  | "unable_to_verify"
  | "not_required"
  | "not_checked";

export interface EligibilityResult {
  /** True only when every enabled Phase 5 check passed. */
  eligible: boolean;
  status: Extract<
    VerificationStatus,
    "profile_verified" | "age_passed" | "follow_passed" | "unable_to_verify" | "failed"
  >;
  submittedUsername: string;
  profile: XProfile | null;
  accountCreatedAt: Date | null;
  accountAgeDays: number | null;
  checks: {
    exists: CheckOutcome;
    age: CheckOutcome;
    follow: CheckOutcome;
  };
  /** Safe user-facing message; contains no provider internals or secrets. */
  message: string;
  /** Machine-readable reason for logs/admin UI. */
  reasonCode: string;
}

export interface EligibilityApi {
  getProfileByUsername(username: string): Promise<XProfile>;
  checkFollowRelationship(
    sourceUsername: string,
    targetUsername: string,
  ): Promise<FollowRelationship>;
}

const USERNAME_PATTERN = /^[A-Za-z0-9_]{1,15}$/;

/**
 * Accept a plain username, @username, or an x.com/twitter.com profile URL.
 * Returns null for anything else so invalid input spends no API credits.
 */
export function normalizeXUsername(input: string): string | null {
  const text = input.trim();
  if (!text) return null;

  const withoutAt = text.replace(/^@/, "");
  if (USERNAME_PATTERN.test(withoutAt)) return withoutAt;

  try {
    const url = new URL(text);
    if (!["x.com", "www.x.com", "twitter.com", "www.twitter.com"].includes(url.hostname)) {
      return null;
    }
    const [firstSegment] = url.pathname.split("/").filter(Boolean);
    return firstSegment && USERNAME_PATTERN.test(firstSegment) ? firstSegment : null;
  } catch {
    return null;
  }
}

function validateSettings(settings: EligibilitySettings): EligibilitySettings {
  const target = normalizeXUsername(settings.targetXUsername);
  if (!target) {
    throw new Error("Configured target X username is invalid.");
  }
  if (
    !Number.isFinite(settings.minAccountAgeDays) ||
    settings.minAccountAgeDays < 0 ||
    settings.minAccountAgeDays > 3650
  ) {
    throw new Error("Configured minimum account age is invalid.");
  }
  return { ...settings, targetXUsername: target };
}

function result(
  partial: Omit<EligibilityResult, "eligible"> & { eligible?: boolean },
): EligibilityResult {
  return { eligible: false, ...partial };
}

function providerFailure(
  submittedUsername: string,
  error: unknown,
  stage: "profile" | "follow",
  profile: XProfile | null,
  accountCreatedAt: Date | null,
  accountAgeDays: number | null,
  ageOutcome: CheckOutcome,
): EligibilityResult {
  const kind = error instanceof TwitterApiError ? error.kind : "provider_error";

  if (stage === "profile" && kind === "user_not_found") {
    return result({
      status: "failed",
      submittedUsername,
      profile: null,
      accountCreatedAt: null,
      accountAgeDays: null,
      checks: { exists: "failed", age: "not_checked", follow: "not_checked" },
      message: "This X account was not found. Please check the username and try again.",
      reasonCode: "x_account_not_found",
    });
  }

  const message =
    kind === "credits_exhausted"
      ? "Verification is temporarily unavailable. Please try again later."
      : "Unable to Verify. Please try again later.";

  return result({
    status: "unable_to_verify",
    submittedUsername,
    profile,
    accountCreatedAt,
    accountAgeDays,
    checks: {
      exists: profile ? "passed" : "unable_to_verify",
      age: ageOutcome,
      follow: stage === "follow" ? "unable_to_verify" : "not_checked",
    },
    message,
    reasonCode:
      kind === "credits_exhausted"
        ? "api_credits_exhausted"
        : `${stage}_check_unable_to_verify`,
  });
}

export async function verifyXAccountEligibility(
  submittedInput: string,
  api: EligibilityApi,
  settingsInput: EligibilitySettings = DEFAULT_ELIGIBILITY_SETTINGS,
  now: Date = new Date(),
): Promise<EligibilityResult> {
  const settings = validateSettings(settingsInput);
  const submittedUsername = normalizeXUsername(submittedInput);

  if (!submittedUsername) {
    return result({
      status: "failed",
      submittedUsername: submittedInput.trim(),
      profile: null,
      accountCreatedAt: null,
      accountAgeDays: null,
      checks: { exists: "failed", age: "not_checked", follow: "not_checked" },
      message: "Please enter a valid X username.",
      reasonCode: "invalid_x_username",
    });
  }

  let profile: XProfile;
  try {
    profile = await api.getProfileByUsername(submittedUsername);
  } catch (error) {
    return providerFailure(
      submittedUsername,
      error,
      "profile",
      null,
      null,
      null,
      "not_checked",
    );
  }

  if (profile.unavailable || !profile.id || !profile.username) {
    return result({
      status: "unable_to_verify",
      submittedUsername,
      profile,
      accountCreatedAt: null,
      accountAgeDays: null,
      checks: { exists: "unable_to_verify", age: "not_checked", follow: "not_checked" },
      message: "Unable to Verify. This X account is unavailable or suspended.",
      reasonCode: "x_account_unavailable",
    });
  }

  const accountCreatedAt = parseXCreatedAt(profile.createdAtRaw);
  let ageOutcome: CheckOutcome = "not_required";
  let accountAgeDays: number | null = null;

  if (settings.ageCheckEnabled) {
    const age = checkAccountAge(
      profile.createdAtRaw,
      settings.minAccountAgeDays,
      now,
    );
    accountAgeDays = age.ageDays;

    if (age.outcome === "unable_to_verify") {
      return result({
        status: "unable_to_verify",
        submittedUsername,
        profile,
        accountCreatedAt,
        accountAgeDays: null,
        checks: { exists: "passed", age: "unable_to_verify", follow: "not_checked" },
        message: "Unable to Verify. Your X account creation date could not be confirmed.",
        reasonCode: "account_age_unable_to_verify",
      });
    }

    if (age.outcome === "failed") {
      return result({
        status: "failed",
        submittedUsername,
        profile,
        accountCreatedAt,
        accountAgeDays,
        checks: { exists: "passed", age: "failed", follow: "not_checked" },
        message: `Your X account must be at least ${settings.minAccountAgeDays} days old.`,
        reasonCode: "account_too_new",
      });
    }

    ageOutcome = "passed";
  }

  if (!settings.followCheckEnabled) {
    return result({
      eligible: true,
      status: settings.ageCheckEnabled ? "age_passed" : "profile_verified",
      submittedUsername,
      profile,
      accountCreatedAt,
      accountAgeDays,
      checks: { exists: "passed", age: ageOutcome, follow: "not_required" },
      message: settings.ageCheckEnabled
        ? "Your X account meets the minimum age requirement."
        : "Your X account was found.",
      reasonCode: "eligibility_passed",
    });
  }

  // A protected account's follow relationship cannot be confirmed safely.
  // Return Unable to Verify without spending the 100-credit follow check.
  if (profile.isProtected) {
    return result({
      status: "unable_to_verify",
      submittedUsername,
      profile,
      accountCreatedAt,
      accountAgeDays,
      checks: { exists: "passed", age: ageOutcome, follow: "unable_to_verify" },
      message:
        "Unable to Verify. Please make your X account public, then try again.",
      reasonCode: "x_account_protected",
    });
  }

  let relationship: FollowRelationship;
  try {
    relationship = await api.checkFollowRelationship(
      profile.username,
      settings.targetXUsername,
    );
  } catch (error) {
    return providerFailure(
      submittedUsername,
      error,
      "follow",
      profile,
      accountCreatedAt,
      accountAgeDays,
      ageOutcome,
    );
  }

  if (!relationship.following) {
    return result({
      status: "failed",
      submittedUsername,
      profile,
      accountCreatedAt,
      accountAgeDays,
      checks: { exists: "passed", age: ageOutcome, follow: "failed" },
      message: "Please follow our official X account and try again.",
      reasonCode: "target_not_followed",
    });
  }

  return result({
    eligible: true,
    status: "follow_passed",
    submittedUsername,
    profile,
    accountCreatedAt,
    accountAgeDays,
    checks: { exists: "passed", age: ageOutcome, follow: "passed" },
    message: "Your X account meets the eligibility requirements.",
    reasonCode: "eligibility_passed",
  });
}
