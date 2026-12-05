"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const NAV = [
  { href: "/", label: "Home" },
  { href: "/verify", label: "Verify" },
  { href: "/status", label: "Status" },
  { href: "/privacy", label: "Privacy" },
  { href: "/admin/login", label: "Admin" },
];

export function SiteHeader() {
  const pathname = usePathname();
  const [dark, setDark] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const saved = window.localStorage.getItem("theme");
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const useDark = saved ? saved === "dark" : prefersDark;
    setDark(useDark);
    document.documentElement.classList.toggle("dark", useDark);
  }, []);

  function toggleTheme() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    window.localStorage.setItem("theme", next ? "dark" : "light");
  }

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-white/75 backdrop-blur-md dark:border-line-dark dark:bg-night/80">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-3 font-bold">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-black text-lg text-white dark:bg-white dark:text-black" aria-hidden="true">
            ✓
          </span>
          <span className="leading-tight">
            X Verification
            <span className="hidden text-xs font-medium text-neutral-500 dark:text-neutral-400 min-[420px]:block">
              Telegram × X account
            </span>
          </span>
        </Link>

        <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`rounded-lg px-3 py-2 text-sm font-medium transition hover:bg-neutral-100 dark:hover:bg-neutral-800 ${
                pathname === item.href ? "font-semibold text-ink shadow-[inset_0_-2px_0_#1689C9] dark:text-white" : "text-neutral-600 dark:text-neutral-300"
              }`}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleTheme}
            className="btn-secondary !px-3 !py-2"
            aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
          >
            {dark ? (
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
              </svg>
            ) : (
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            )}
            <span className="hidden min-[420px]:inline">{dark ? "Light" : "Dark"}</span>
          </button>
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            className="btn-secondary !px-3 !py-2 md:hidden"
            aria-expanded={open}
            aria-label="Open navigation menu"
          >
            Menu
          </button>
        </div>
      </div>

      {open && (
        <nav className="border-t border-line px-4 py-3 dark:border-line-dark md:hidden" aria-label="Mobile">
          <div className="grid gap-1">
            {NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                className={`rounded-lg px-3 py-2.5 font-medium hover:bg-neutral-100 dark:hover:bg-neutral-800 ${
                  pathname === item.href ? "font-semibold text-ink shadow-[inset_0_-2px_0_#1689C9] dark:text-white" : "text-neutral-600 dark:text-neutral-300"
                }`}
              >
                {item.label}
              </Link>
            ))}
          </div>
        </nav>
      )}
    </header>
  );
}
