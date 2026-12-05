import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

const root = new URL("../", import.meta.url);

function read(path) {
  return readFileSync(new URL(path, root), "utf8");
}

test("all Phase 2 pages exist", () => {
  for (const page of [
    "src/app/page.tsx",
    "src/app/verify/page.tsx",
    "src/app/status/page.tsx",
    "src/app/privacy/page.tsx",
    "src/app/admin/login/page.tsx",
    "src/app/admin/page.tsx",
  ]) {
    assert.equal(existsSync(new URL(page, root)), true, `missing ${page}`);
  }
});

test("pages contain their required headings and target account", () => {
  assert.match(read("src/app/page.tsx"), /Verify your X account/);
  assert.match(read("src/app/verify/page.tsx"), /Verify X Account/);
  assert.match(read("src/app/status/page.tsx"), /Verification Status/);
  assert.match(read("src/app/privacy/page.tsx"), /Privacy Policy/);
  assert.match(read("src/app/admin/login/page.tsx"), /Administrator access/);
  assert.match(read("src/app/admin/page.tsx"), /Admin Dashboard/);
  assert.match(read("src/components/verify-form.tsx"), /mood_67_/);
});

test("frontend does not fake live verification or admin data", () => {
  const verify = read("src/components/verify-form.tsx");
  assert.match(verify, /\/api\/verify\/submit/);
  assert.doesNotMatch(verify, /Fully Verified!/);
  const admin = read("src/components/admin-dashboard.tsx");
  assert.match(admin, /\/api\/admin\/dashboard/);
  assert.match(admin, /Automatic\s+top-ups are never enabled/);
});

test("dark mode and responsive navigation are wired", () => {
  const header = read("src/components/site-header.tsx");
  assert.match(header, /localStorage/);
  assert.match(header, /md:hidden/);
  assert.match(read("tailwind.config.ts"), /darkMode: "class"/);
});

test("premium black and white theme tokens are applied", () => {
  const config = read("tailwind.config.ts");
  for (const token of ["#111111", "#FFFFFF", "#1689C9", "#0A0A0A", "#171717", "#333333"]) {
    assert.match(config, new RegExp(token));
  }
  const globals = read("src/app/globals.css");
  assert.match(globals, /bg-paper text-ink/);
  assert.match(globals, /dark:bg-night dark:text-white/);
  assert.match(globals, /\.btn-primary[\s\S]*bg-black[\s\S]*text-white/);
  assert.match(globals, /\.card[\s\S]*bg-white[\s\S]*dark:bg-charcoal/);
  const home = read("src/app/page.tsx");
  assert.doesNotMatch(home, /bg-gradient|sky-/);
  assert.match(home, /border-line bg-white[^"]*text-ink/);
});

test("liquid marble background is CSS/SVG based and theme aware", () => {
  const globals = read("src/app/globals.css");
  assert.match(globals, /--marble-image:/);
  assert.match(globals, /--marble-hero-image:/);
  assert.match(globals, /body::before/);
  assert.match(globals, /body::after/);
  assert.match(globals, /\.dark body::before/);
  assert.match(globals, /prefers-reduced-motion: reduce/);
  assert.match(read("src/app/page.tsx"), /liquid-marble-hero/);
});
