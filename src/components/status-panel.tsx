"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Notice, Spinner, StepProgress } from "@/components/ui";
import {
  VERIFICATION_STATUSES,
  VERIFICATION_STATUS_LABELS,
} from "@/lib/verification-status";

export function StatusPanel() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const hasToken = Boolean(token);
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  async function onRecheck() {
    setChecking(true);
    setChecked(false);
    try {
      const response = await fetch(`/api/status?token=${encodeURIComponent(token)}`, { cache: "no-store" });
      const body = await response.json();
      setStatusMessage(body.message ?? "Unable to Verify right now.");
    } catch {
      setStatusMessage("Unable to Verify right now. Please try again.");
    } finally {
      setChecking(false);
      setChecked(true);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <section className="card lg:col-span-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-bold">Your verification status</h2>
          <span className="rounded-full bg-neutral-200/80 px-3 py-1 text-xs font-bold text-neutral-700 dark:bg-neutral-800/80 dark:text-neutral-300">
            Secure status
          </span>
        </div>

        <div className="mt-6 grid gap-4">
          {hasToken ? (
            <Notice tone="success" title="Secure bot link detected">
              This page shows the status for the Telegram account that opened
              the secure bot link.
            </Notice>
          ) : (
            <Notice tone="warning" title="Open this page from the Telegram bot">
              Your status is tied to your Telegram account. The bot&apos;s
              secure one-time link proves which account is yours — no password
              needed.
            </Notice>
          )}

          {checked && (
            <Notice tone="info" title="Verification status">
              {statusMessage}
            </Notice>
          )}
        </div>

        <div className="mt-6 flex flex-wrap gap-3">
          <button type="button" className="btn-primary" onClick={onRecheck} disabled={checking}>
            {checking ? <Spinner label="Rechecking" /> : "Recheck status"}
          </button>
          <Link href="/verify" className="btn-secondary">
            Verify X Account
          </Link>
        </div>

        <h3 className="mb-3 mt-8 font-bold">Possible statuses</h3>
        <ul className="flex flex-wrap gap-2">
          {VERIFICATION_STATUSES.map((status) => (
            <li
              key={status}
              className="rounded-full border border-neutral-300 px-3 py-1 text-xs font-semibold text-neutral-700 dark:border-line-dark dark:text-neutral-300"
            >
              {VERIFICATION_STATUS_LABELS[status]}
            </li>
          ))}
        </ul>
      </section>

      <aside className="card lg:col-span-2">
        <h2 className="mb-5 text-xl font-bold">Verification progress</h2>
        <StepProgress activeStep={0} />
        <p className="mt-5 text-sm text-neutral-500 dark:text-neutral-400">
          Rechecks always match your account by permanent X User ID, so a
          username change never creates a second link.
        </p>
      </aside>
    </div>
  );
}
