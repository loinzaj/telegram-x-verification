import type { ReactNode } from "react";

export function PageHeading({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: string;
}) {
  return (
    <div className="mb-8">
      <p className="flex items-center gap-2 text-sm font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-300">
        <span aria-hidden="true" className="h-2 w-2 rounded-full bg-accent" />
        {eyebrow}
      </p>
      <h1 className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">{title}</h1>
      <p className="mt-3 max-w-2xl text-neutral-600 dark:text-neutral-400">{description}</p>
    </div>
  );
}

export function Notice({
  tone = "info",
  title,
  children,
}: {
  tone?: "info" | "success" | "error" | "warning";
  title: string;
  children?: ReactNode;
}) {
  const styles = {
    info: "border-line bg-white/90 text-ink shadow-[0_10px_30px_rgba(0,0,0,0.035)] backdrop-blur-md dark:border-line-dark dark:bg-charcoal/90 dark:text-white",
    success:
      "border-line bg-white/90 text-ink shadow-[0_10px_30px_rgba(0,0,0,0.035)] backdrop-blur-md dark:border-line-dark dark:bg-charcoal/90 dark:text-white",
    error:
      "border-red-300 bg-white/90 text-ink shadow-[0_10px_30px_rgba(0,0,0,0.035)] backdrop-blur-md dark:border-red-900 dark:bg-charcoal/90 dark:text-white",
    warning:
      "border-line bg-neutral-50/90 text-ink shadow-[0_10px_30px_rgba(0,0,0,0.035)] backdrop-blur-md dark:border-line-dark dark:bg-charcoal/90 dark:text-white",
  }[tone];
  const icon = { info: "i", success: "✓", error: "!", warning: "!" }[tone];
  const iconStyles = {
    info: "text-accent",
    success: "text-accent",
    error: "text-red-700 dark:text-red-400",
    warning: "text-amber-700 dark:text-amber-400",
  }[tone];

  return (
    <div role={tone === "error" ? "alert" : "status"} className={`rounded-2xl border p-4 ${styles}`}>
      <p className="font-semibold">
        <span
          aria-hidden="true"
          className={`mr-2 inline-flex h-5 w-5 items-center justify-center rounded-full border border-current align-[-4px] text-xs font-bold ${iconStyles}`}
        >
          {icon}
        </span>
        {title}
      </p>
      {children && <div className="mt-1 text-sm opacity-90">{children}</div>}
    </div>
  );
}

export const VERIFICATION_STEPS = [
  "X account exists",
  "Account is 30+ days old",
  "Follows @mood_67_",
  "Not linked to another Telegram account",
  "Ownership proven with bio code",
] as const;

/** Progress indicator. `activeStep` is 0-based; steps before it are done. */
export function StepProgress({ activeStep = 0 }: { activeStep?: number }) {
  return (
    <ol className="grid gap-3" aria-label="Verification progress">
      {VERIFICATION_STEPS.map((step, index) => {
        const done = index < activeStep;
        const active = index === activeStep;
        return (
          <li key={step} className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                done
                  ? "bg-black text-white dark:bg-white dark:text-black"
                  : active
                    ? "bg-black text-white ring-2 ring-accent ring-offset-2 ring-offset-white dark:bg-white dark:text-black dark:ring-offset-charcoal"
                    : "bg-neutral-200 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400"
              }`}
            >
              {done ? "✓" : index + 1}
            </span>
            <span className={active ? "font-semibold" : "text-neutral-600 dark:text-neutral-400"}>
              {step}
              {active && <span className="sr-only"> (current step)</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-2" role="status">
      <span
        aria-hidden="true"
        className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
      />
      {label}…
    </span>
  );
}
