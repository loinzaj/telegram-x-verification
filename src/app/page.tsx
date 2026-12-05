import Link from "next/link";
import { Notice, StepProgress } from "@/components/ui";

const FEATURES = [
  {
    title: "Permanent ID protection",
    text: "Your X account is identified by its permanent User ID, not its username. Changing your username cannot bypass duplicate protection.",
  },
  {
    title: "One-to-one linking",
    text: "One X account links to one Telegram account, and one Telegram account links to one X account. Enforced by the database.",
  },
  {
    title: "Ownership proof",
    text: "Submitting a username is not enough. You prove ownership with a temporary code in your X bio that expires in 30 minutes and works once.",
  },
  {
    title: "Honest results",
    text: "Protected accounts or unavailable checks return Unable to Verify — never a fake pass and never an unfair fail.",
  },
];

export default function HomePage() {
  return (
    <div>
      <section className="liquid-marble-hero relative overflow-hidden rounded-3xl border border-line bg-white/80 px-6 py-12 text-ink shadow-[0_18px_50px_rgba(0,0,0,0.06)] dark:border-line-dark dark:bg-charcoal/80 dark:text-white dark:shadow-[0_18px_50px_rgba(0,0,0,0.28)] sm:px-10 sm:py-16">
        <p className="flex items-center gap-2 text-sm font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-300">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-accent" />
          Telegram × X Verification
        </p>
        <h1 className="mt-3 max-w-2xl text-4xl font-extrabold tracking-tight sm:text-5xl">
          Verify your X account, unlock the bot.
        </h1>
        <p className="mt-4 max-w-2xl text-lg text-neutral-600 dark:text-neutral-300">
          Your X account must be at least 30 days old, follow{" "}
          <strong>@mood_67_</strong>, and prove ownership. One X account can
          only ever link to one Telegram account.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/verify" className="btn-primary">
            Verify X Account
          </Link>
          <Link href="/status" className="btn-secondary">
            Check Status
          </Link>
        </div>
      </section>

      <section className="mt-10 grid gap-6 lg:grid-cols-5">
        <div className="card lg:col-span-2">
          <h2 className="mb-5 text-xl font-bold">How verification works</h2>
          <StepProgress activeStep={0} />
          <p className="mt-5 text-sm text-neutral-500 dark:text-neutral-400">
            Start from the Telegram bot. It gives you a secure one-time link —
            the website never asks for your Telegram password or X password.
          </p>
        </div>

        <div className="grid gap-6 sm:grid-cols-2 lg:col-span-3">
          {FEATURES.map((feature) => (
            <article key={feature.title} className="card">
              <h2 className="font-bold">{feature.title}</h2>
              <p className="mt-2 text-sm leading-6 text-neutral-600 dark:text-neutral-400">
                {feature.text}
              </p>
            </article>
          ))}
        </div>
      </section>

      <div className="mt-10">
        <Notice tone="warning" title="Phase 2 frontend preview">
          These pages are the finished design. Live verification switches on in
          later phases when the database, X data provider, and Telegram bot are
          connected. Nothing you type here is sent or saved yet.
        </Notice>
      </div>
    </div>
  );
}
