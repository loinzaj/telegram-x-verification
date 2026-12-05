"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { Notice, Spinner } from "@/components/ui";

export function AdminLoginForm() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!password) {
      setError("Enter the admin password.");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const response = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (!response.ok) throw new Error("Invalid admin password.");
      setSubmitted(true);
      setPassword("");
      window.location.href = "/admin";
    } catch {
      setError("Invalid admin password or admin login is not configured.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="card mx-auto max-w-md" noValidate>
      <div className="mb-6 text-center">
        <span aria-hidden="true" className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-black text-white dark:bg-white dark:text-black">
          <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="11" width="18" height="11" rx="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </svg>
        </span>
        <h2 className="mt-4 text-2xl font-bold">Admin Login</h2>
        <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
          Authorized administrator only.
        </p>
      </div>

      <label htmlFor="admin-password" className="label">
        Admin password
      </label>
      <input
        id="admin-password"
        name="admin-password"
        type="password"
        className="input"
        placeholder="Enter admin password"
        autoComplete="current-password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? "admin-password-error" : undefined}
      />
      {error && (
        <p id="admin-password-error" role="alert" className="mt-2 text-sm font-medium text-red-600 dark:text-red-400">
          {error}
        </p>
      )}

      <button type="submit" className="btn-primary mt-6 w-full" disabled={submitting}>
        {submitting ? <Spinner label="Signing in" /> : "Sign in"}
      </button>

      <div className="mt-6 grid gap-4">
        {submitted && (
          <Notice tone="success" title="Signed in">
            Opening the admin dashboard…
          </Notice>
        )}
        <p className="text-center text-sm text-neutral-500 dark:text-neutral-400">
          Open dashboard:{" "}
          <Link href="/admin" className="font-semibold text-ink underline decoration-accent decoration-2 underline-offset-4 hover:decoration-ink dark:text-white dark:hover:decoration-white">
            Admin Dashboard UI
          </Link>
        </p>
      </div>
    </form>
  );
}
