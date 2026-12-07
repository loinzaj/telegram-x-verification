"use client";

import { FormEvent, useEffect, useState } from "react";
import { Notice } from "@/components/ui";

type DashboardData = {
  stats: Record<string, number>;
  settings: Record<string, unknown> | null;
  linkedAccounts: Record<string, unknown>[];
  recentLogs: Record<string, unknown>[];
  usage: {
    totalRequests: number;
    successfulRequests: number;
    failedRequests: number;
    creditsEstimated: number;
    estimatedCostUsd: number;
    lastRemainingCredits: number | null;
  };
};

export function AdminDashboard() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [target, setTarget] = useState("mood_67_");
  const [minAge, setMinAge] = useState(30);
  const [ageEnabled, setAgeEnabled] = useState(true);
  const [followEnabled, setFollowEnabled] = useState(true);
  const [saved, setSaved] = useState(false);
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<Record<string, unknown>[] | null>(null);
  const [xUserId, setXUserId] = useState("");
  const [newTelegramId, setNewTelegramId] = useState("");
  const [reason, setReason] = useState("");
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  async function load() {
    try {
      const response = await fetch("/api/admin/dashboard", { cache: "no-store" });
      if (response.status === 401) {
        window.location.href = "/admin/login";
        return;
      }
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Dashboard unavailable.");
      setData(body.data);
      if (body.data.settings) {
        setTarget(String(body.data.settings.target_x_username ?? "mood_67_"));
        setMinAge(Number(body.data.settings.min_account_age_days ?? 30));
        setAgeEnabled(body.data.settings.age_check_enabled !== false);
        setFollowEnabled(body.data.settings.follow_check_enabled !== false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Dashboard unavailable.");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function onSaveSettings(event: FormEvent) {
    event.preventDefault();
    const response = await fetch("/api/admin/settings", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        targetXUsername: target,
        minAccountAgeDays: minAge,
        ageCheckEnabled: ageEnabled,
        followCheckEnabled: followEnabled,
      }),
    });
    setSaved(response.ok);
    if (!response.ok) setError("Settings could not be saved.");
    else void load();
  }

  async function onSearch(event: FormEvent) {
    event.preventDefault();
    const response = await fetch(
      `/api/admin/search?q=${encodeURIComponent(search)}`,
      { cache: "no-store" },
    );
    const body = await response.json().catch(() => ({}));
    setResults(response.ok ? body.results : []);
  }

  async function adminAction(path: string, payload: Record<string, unknown>) {
    const response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = await response.json().catch(() => ({}));
    setActionMessage(
      response.ok && body.ok
        ? "Admin action completed and audit-logged."
        : `Admin action result: ${body.outcome ?? body.error ?? "failed"}`,
    );
    void load();
  }

  const stats = [
    ["Telegram users", data?.stats.telegramUsers],
    ["Submitted X accounts", data?.stats.submittedXAccounts],
    ["Fully verified", data?.stats.fullyVerified],
    ["Pending", data?.stats.pending],
    ["Rejected / duplicate", data?.stats.duplicateRejected],
    ["Unable to Verify", data?.stats.unableToVerify],
  ] as const;

  return (
    <div className="grid gap-6">
      {error ? (
        <Notice tone="warning" title="Admin data unavailable">
          {error} Live data requires Supabase and admin environment setup.
        </Notice>
      ) : (
        <Notice tone="info" title="Admin Dashboard">
          Live totals, logs, settings, API usage, and credit monitoring.
          Verified-user unlock remains pending until its purpose is decided.
        </Notice>
      )}

      <section aria-label="Overview statistics" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {stats.map(([label, value]) => (
          <article key={label} className="card">
            <p className="text-sm font-semibold text-neutral-500 dark:text-neutral-400">{label}</p>
            <p className="mt-2 text-4xl font-extrabold">{value ?? "—"}</p>
          </article>
        ))}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card">
          <h2 className="text-xl font-bold">Search accounts</h2>
          <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
            By Telegram User ID, X username, or permanent X User ID.
          </p>
          <form onSubmit={onSearch} className="mt-5 flex flex-col gap-3 sm:flex-row">
            <input className="input" placeholder="Telegram ID, @username, or X User ID" value={search} onChange={(e) => setSearch(e.target.value)} />
            <button type="submit" className="btn-primary shrink-0">Search</button>
          </form>
          {results && (
            <div className="mt-4 grid gap-2 text-sm" role="status">
              {results.length === 0 ? <p>No linked account found.</p> : results.map((row, i) => (
                <p key={i} className="rounded-xl bg-neutral-100/80 p-3 dark:bg-neutral-800/80">
                  @{String(row.x_username)} · X ID {String(row.x_user_id)} · Telegram {String(row.telegram_user_id)}
                </p>
              ))}
            </div>
          )}
          <h3 className="mb-3 mt-8 font-bold">Recent verification logs</h3>
          <div className="grid gap-2 text-sm">
            {data?.recentLogs.length ? data.recentLogs.slice(0, 10).map((log, i) => (
              <p key={i} className="rounded-xl bg-neutral-100/80 p-3 dark:bg-neutral-800/80">
                {String(log.event_type)} · {String(log.status ?? "")} · {String(log.message ?? "")}
              </p>
            )) : <p>No logs available yet.</p>}
          </div>
        </section>

        <section className="card">
          <h2 className="text-xl font-bold">Verification settings</h2>
          <form onSubmit={onSaveSettings} className="mt-5 grid gap-5">
            <div>
              <label className="label" htmlFor="target-username">Target X username</label>
              <input id="target-username" className="input" value={target} onChange={(e) => setTarget(e.target.value.replace(/^@/, ""))} />
            </div>
            <div>
              <label className="label" htmlFor="min-age">Minimum X account age (days)</label>
              <input id="min-age" type="number" min={0} max={3650} className="input" value={minAge} onChange={(e) => setMinAge(Number(e.target.value))} />
            </div>
            <label className="flex items-center gap-3 text-sm font-medium">
              <input type="checkbox" checked={ageEnabled} onChange={(e) => setAgeEnabled(e.target.checked)} className="h-5 w-5 accent-accent" />
              Account age check
            </label>
            <label className="flex items-center gap-3 text-sm font-medium">
              <input type="checkbox" checked={followEnabled} onChange={(e) => setFollowEnabled(e.target.checked)} className="h-5 w-5 accent-accent" />
              Follow check
            </label>
            <label className="flex items-center gap-3 text-sm font-medium">
              <input type="checkbox" checked disabled className="h-5 w-5 accent-accent" />
              Ownership verification (always required)
            </label>
            <button type="submit" className="btn-primary">Save settings</button>
            {saved && <Notice tone="success" title="Settings saved">Audit log updated.</Notice>}
          </form>
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card">
          <h2 className="text-xl font-bold">API usage &amp; credits</h2>
          <dl className="mt-5 grid gap-3 text-sm">
            {[
              ["Remaining credits", data?.usage.lastRemainingCredits ?? data?.settings?.last_known_credit_balance ?? "Unavailable"],
              ["Requests (success / failed)", data ? `${data.usage.successfulRequests} / ${data.usage.failedRequests}` : "— / —"],
              ["Estimated credits used", data?.usage.creditsEstimated ?? "—"],
              ["Estimated cost", data ? `$${data.usage.estimatedCostUsd.toFixed(6)}` : "—"],
              ["Verification paused", data?.settings?.api_verification_paused ? "Yes" : "No"],
            ].map(([term, value]) => (
              <div key={String(term)} className="flex flex-wrap justify-between gap-2 border-b border-neutral-100 pb-3 last:border-0 dark:border-line-dark">
                <dt className="font-semibold text-neutral-600 dark:text-neutral-400">{String(term)}</dt>
                <dd className="font-medium">{String(value)}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-sm text-neutral-500 dark:text-neutral-400">
            Purchases are always manual. Automatic top-ups are never enabled.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <button type="button" className="btn-primary" onClick={() => void adminAction("/api/admin/webhook", {})}>
              Set Telegram Webhook
            </button>
            <button type="button" className="btn-primary" onClick={() => void adminAction("/api/admin/credits/check", {})}>
              Check balance / Resume
            </button>
            <a href="https://twitterapi.io/dashboard" target="_blank" rel="noreferrer" className="btn-secondary">
              Open TwitterAPI.io dashboard ↗
            </a>
          </div>
        </section>

        <section className="card">
          <h2 className="text-xl font-bold">Release / transfer linked account</h2>
          <p className="mt-2 text-sm leading-6 text-neutral-600 dark:text-neutral-400">
            Only an authorized admin can release or transfer a link. Every action requires a reason and is audit-logged.
          </p>
          <div className="mt-5 grid gap-3">
            <input className="input" placeholder="Permanent X User ID" value={xUserId} onChange={(e) => setXUserId(e.target.value)} />
            <input className="input" placeholder="New Telegram User ID (transfer only)" value={newTelegramId} onChange={(e) => setNewTelegramId(e.target.value)} />
            <input className="input" placeholder="Reason (required)" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <div className="mt-5 flex flex-wrap gap-3">
            <button type="button" className="btn-secondary" onClick={() => void adminAction("/api/admin/release", { xUserId, reason })}>
              Release account
            </button>
            <button type="button" className="btn-secondary" onClick={() => void adminAction("/api/admin/transfer", { xUserId, newTelegramUserId: Number(newTelegramId), reason })}>
              Transfer account
            </button>
          </div>
          {actionMessage && <p className="mt-3 text-sm" role="status">{actionMessage}</p>}
        </section>
      </div>
    </div>
  );
}
