"use client";

import { useSearchParams } from "next/navigation";
import { FormEvent, useState } from "react";
import { Notice, Spinner, StepProgress } from "@/components/ui";

export function normalizeXUsername(input: string): string {
  return input
    .trim()
    .replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i, "")
    .replace(/^@/, "")
    .split(/[/?#]/)[0];
}

export function isValidXUsername(username: string): boolean {
  return /^[A-Za-z0-9_]{1,15}$/.test(username);
}

const CONFETTI_COLORS = ["#22c55e", "#f59e0b", "#3b82f6", "#ec4899", "#a855f7"];

function SuccessAnimation({ message, onClose }: { message: string; onClose: () => void }) {
  const confetti = Array.from({ length: 30 }, (_, i) => ({
    left: `${(i * 37) % 100}%`,
    background: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
    animationDelay: `${0.5 + (i % 10) * 0.07}s`,
  }));
  return (
    <div className="success-stage" role="status" aria-label={message}>
      <button type="button" className="success-close" onClick={onClose} aria-label="Close">✕</button>
      {confetti.map((style, i) => (
        <span key={i} className="success-confetti" style={style} aria-hidden="true" />
      ))}
      <div className="success-badge">
        <svg className="success-svg" viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="42" />
          <path d="M32 52 L45 65 L70 38" />
        </svg>
      </div>
      <div className="success-letters" aria-hidden="true">
        {"SUCCESS".split("").map((letter, i) => (
          <i key={i} style={{ animationDelay: `${0.9 + i * 0.09}s` }}>{letter}</i>
        ))}
      </div>
      <p className="mt-2 text-sm text-neutral-300">{message}</p>
    </div>
  );
}

export function VerifyForm() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const hasToken = Boolean(token);
  const [username, setUsername] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [submitted, setSubmitted] = useState<string | null>(null);
  const [result, setResult] = useState<{ ok: boolean; message: string; ownershipCode?: string; instructions?: string } | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const normalized = normalizeXUsername(username);
    if (!isValidXUsername(normalized)) {
      setError("Enter a valid X username: 1–15 letters, numbers, or underscores. Example: mood_67_");
      setSubmitted(null);
      return;
    }
    if (!token) {
      setError("Open this page from the Telegram bot's secure one-time link.");
      return;
    }
    setError(null);
    setChecking(true);
    try {
      const response = await fetch("/api/verify/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, username: normalized }),
      });
      const body = await response.json();
      setResult(body);
      setSubmitted(normalized);
    } catch {
      setResult({ ok: false, message: "Unable to Verify right now. Please try again." });
    } finally {
      setChecking(false);
    }
  }

  async function onVerifyOwnership() {
    setChecking(true);
    try {
      const response = await fetch("/api/verify/ownership", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token }),
      });
      setResult(await response.json());
    } catch {
      setResult({ ok: false, message: "Unable to Verify ownership right now." });
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <form onSubmit={onSubmit} className="card lg:col-span-3" noValidate>
        <h2 className="text-xl font-bold">Verify X Account</h2>
        <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
          Enter the X username you want to link to your Telegram account. It
          must follow <a className="font-semibold underline" href="https://x.com/mood_67_" target="_blank" rel="noreferrer">@mood_67_</a> and be at least 30 days old.
        </p>

        <div className="mt-6">
          <p className="label">Step 1 — Follow this account</p>
          <a className="btn-secondary inline-flex w-full justify-center" href="https://x.com/mood_67_" target="_blank" rel="noreferrer">Follow @mood_67_ on X</a>
        </div>

        <div className="mt-6">
          <p className="label">Step 2 — Submit your username</p>
          <label htmlFor="x-username" className="label">
            X username
          </label>
          <div className="relative">
            <span aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-neutral-500">
              @
            </span>
            <input
              id="x-username"
              name="x-username"
              className="input !pl-9"
              placeholder="your_x_username"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? "x-username-error" : undefined}
            />
          </div>
          {error && (
            <p id="x-username-error" role="alert" className="mt-2 text-sm font-medium text-red-600 dark:text-red-400">
              {error}
            </p>
          )}
        </div>

        <button type="submit" className="btn-primary mt-6 w-full sm:w-auto" disabled={checking}>
          {checking ? <Spinner label="Checking" /> : "Start verification"}
        </button>

        <div className="mt-6 grid gap-4">
          {hasToken ? (
            <Notice tone="success" title="Secure bot link detected">
              This page was opened with a one-time link from the Telegram bot.
              Your Telegram identity will be confirmed by the server — you
              never type your Telegram ID here.
            </Notice>
          ) : (
            <Notice tone="warning" title="Start from the Telegram bot">
              For live verification, open this page from the bot&apos;s secure
              one-time link. That is how the server knows which Telegram
              account is verifying.
            </Notice>
          )}

          {result?.ok && <SuccessAnimation message={result.message} onClose={() => setResult(null)} />}

          {result && !result.ok && (
            <Notice tone="warning" title={submitted ? `@${submitted}` : "Verification"}>
              {result.message}
              {result.ownershipCode && (
                <>
                  {" "}Put this code in your X bio: <code>{result.ownershipCode}</code>
                  <button type="button" className="btn-primary mt-4" onClick={onVerifyOwnership} disabled={checking}>
                    Verify Ownership
                  </button>
                </>
              )}
            </Notice>
          )}
        </div>
      </form>

      <aside className="card lg:col-span-2">
        <h2 className="mb-5 text-xl font-bold">Verification progress</h2>
        <StepProgress activeStep={0} />
      </aside>
    </div>
  );
}
