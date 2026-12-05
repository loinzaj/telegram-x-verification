import { PageHeading } from "@/components/ui";

const SECTIONS = [
  {
    title: "What we store",
    text: "Your Telegram user ID, username and first name; your X permanent User ID, current username, account creation date, and verification status; verification sessions, logs, and API usage records needed to run and audit the system.",
  },
  {
    title: "Why we store it",
    text: "To check that your X account is at least 30 days old, follows the target account, belongs to you, and is not already linked to another Telegram account — and to keep that one-to-one link safe even if your X username changes.",
  },
  {
    title: "What we never ask for",
    text: "We never ask for your X password, Telegram password, API keys, or bot tokens. Ownership is proven with a temporary code in your X bio, not with your password.",
  },
  {
    title: "Third-party services",
    text: "X profile and follow data come from TwitterAPI.io. The website is hosted on Vercel, the database is Supabase PostgreSQL, and messages go through the Telegram Bot API. Only the data needed for verification is sent to these services.",
  },
  {
    title: "Security",
    text: "Secrets stay on the server, website links from the bot are one-time and expire, ownership codes are stored only as hashes, and linked accounts are never released automatically — only an authorized admin can release or transfer a link, with an audit record.",
  },
  {
    title: "Your choices",
    text: "You can stop a verification at any time before it completes; the temporary code and link expire on their own. If you believe your account was linked by mistake, contact the administrator.",
  },
];

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeading
        eyebrow="Privacy Policy"
        title="Your data, explained simply"
        description="This page explains what the verification system stores, why, and what it will never ask you for."
      />
      <div className="grid gap-6">
        {SECTIONS.map((section) => (
          <section key={section.title} className="card">
            <h2 className="text-lg font-bold">{section.title}</h2>
            <p className="mt-2 leading-7 text-neutral-600 dark:text-neutral-400">{section.text}</p>
          </section>
        ))}
      </div>
      <p className="mt-8 text-sm text-neutral-500 dark:text-neutral-400">
        This policy will be reviewed again before public launch in the
        deployment phase.
      </p>
    </div>
  );
}
