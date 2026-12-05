# Phase 2 — Frontend (UI only)

Phase 2 builds the website design only. **No APIs, no Supabase, and no
Telegram integration yet** — those start in Phase 3, after approval.
Nothing typed into these pages is sent or saved, and no page shows fake
verification results or fake admin data.

## Pages

| Route | Page | What it shows |
| --- | --- | --- |
| `/` | Home | Hero, how verification works (5 steps), feature cards, honest Phase 2 notice |
| `/verify` | Verify X Account | Username form with validation, progress steps, secure bot-link notice, ownership-code preview |
| `/status` | Verification Status | Status panel, recheck button with loading state, all possible statuses incl. Unable to Verify |
| `/privacy` | Privacy Policy | What is stored, why, third parties, security, user choices |
| `/admin/login` | Admin Login | Password form design; authentication connects in Phase 9 |
| `/admin` | Admin Dashboard UI | Stat cards (empty states), account search, settings form (target `@mood_67_`, minimum age, requirement toggles with ownership locked on), API usage/credits panel, logs empty state, disabled release/transfer buttons |

## Design

- Mobile-first responsive layout (Android, iPhone, tablet, desktop),
  sticky header with mobile menu.
- Liquid Marble background (Design Concept #2, approved by Nafis): CSS/SVG monochrome ink
  ribbons, fine veins, soft diagonal planes, and subtle grain across every
  page, with a stronger treatment in the Home hero. Cards stay mostly
  white/charcoal and translucent enough for the texture to sit around them
  without reducing readability. Motion is a very slow background drift and
  is disabled for `prefers-reduced-motion`. It uses inline CSS/SVG only
  (no image downloads or dependencies), transform-only animation, and
  reduced backdrop blur for mobile performance.
- Premium black-and-white minimalist theme: white `#FFFFFF` background,
  near-black `#111111` text, black primary buttons, white cards with light
  gray borders, and blue `#1689C9` only for small accents, focus rings,
  icons, and active indicators.
- Dark mode uses deep black `#0A0A0A`, charcoal `#171717` cards, white
  text, and dark gray `#333333` borders. The toggle is remembered in the
  browser and respects the device preference on first visit.
- Loading spinners, success/error/warning notices, clear validation
  messages, verification progress indicator.
- Accessible labels, focus rings, `aria-invalid`/`role="alert"` on form
  errors, sufficient tap-target sizes.
- No new dependencies were added in Phase 2.

## Files

```text
src/app/layout.tsx            Header, footer, page frame
src/app/page.tsx              Home
src/app/verify/page.tsx       Verify page
src/app/status/page.tsx       Status page
src/app/privacy/page.tsx      Privacy Policy
src/app/admin/login/page.tsx  Admin Login page
src/app/admin/page.tsx        Admin Dashboard page
src/app/globals.css           Theme, inputs, buttons, cards
src/components/site-header.tsx  Navigation + dark/light toggle
src/components/ui.tsx           Headings, notices, progress, spinner
src/components/verify-form.tsx  Verify form + username validation
src/components/status-panel.tsx Status + recheck UI
src/components/admin-login-form.tsx  Admin login form
src/components/admin-dashboard.tsx   Dashboard UI sections
tests/frontend.test.mjs       Page existence / honesty / theme tests
```

## How to view it

```bash
npm run dev
```

Open http://localhost:3000 and use the top navigation. Try the dark/light
toggle and a narrow (phone-size) window to see the mobile menu.

## Honest limits

- Verification, status, admin login, search, and settings saving do not
  work live yet — by design. Each control says so instead of faking success.
- Screenshots in the Phase 2 report were taken from the real running build.
