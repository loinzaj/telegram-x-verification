import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SiteHeader } from "@/components/site-header";
import "./globals.css";

export const metadata: Metadata = {
  title: "Telegram X Account Verification",
  description:
   "Verify your X account through Telegram: 30+ days old, follows the target account, one-to-one linking, ownership proven.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <SiteHeader />
        <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-12">{children}</main>
        <footer className="border-t border-line bg-white/55 py-8 backdrop-blur-md dark:border-line-dark dark:bg-night/55">
          <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 text-sm text-neutral-500 dark:text-neutral-400 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <p>One permanent X User ID = one Telegram account.</p>
            <p>Never share your password, API keys, or bot token with anyone.</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
