# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Yumbry is a self-hosted, multi-user recipe manager: manual/JSON-LD/URL/photo recipe import,
tag/category filtering, serving-size scaling, version history, photo attachments, and an AI
assistant for drafting/improving recipes, backed by a single server-wide OpenRouter API key
(`OPENROUTER_API_KEY`) — there is no per-user AI configuration. Data (recipes, tags, categories,
versions) is siloed per **family**: every user starts in a personal family of one and can join
another through an invite link. The only way out of a family's silo is a public share link.

One SvelteKit 3 app (Svelte 5 runes), built with `@sveltejs/adapter-node` and run on **Bun**, with
Drizzle on Postgres and better-auth. Playwright specs live next to the routes (`*.e2e.ts`).

## Commands

From the repo root:

```sh
bun install             # also runs `prepare`: svelte-kit sync + Paraglide compile
bun run dev             # bun --bun vite dev (http://localhost:5173)
bun run build           # bun --bun vite build → build/
bun run start           # bun scripts/serve.ts (the production server; needs ORIGIN)
bun run check           # svelte-check, plus tsc over src/service-worker
bun run lint            # prettier --check . && eslint .
bun run format          # prettier --write .
bun run test            # every vitest project, once
bun run test:unit       # bun --bun vitest (watch mode)
```

Unit tests run under `bun --bun vitest` in three projects (`vite.config.ts`):

- `client`: `*.svelte.spec.ts`, rendered in Playwright Chromium (browser mode). Install it once
  with `bunx playwright install chromium`.
- `server`: every other `*.spec.ts`, on Bun.
- `server-db`: `*.db.spec.ts`, service tests against a real Postgres at `TEST_DATABASE_URL`, skipped
  when it is unset. They drop every table (`#lib/server/db/testing.ts`), so never point it at a real
  database, and they share one database, hence `fileParallelism: false`. A spec swaps the app's
  client for the test one with `vi.mock('#lib/server/db/index.ts', …)` (see that helper's header).

```sh
TEST_DATABASE_URL=postgres://yumbry:changeme@localhost:5432/yumbry_test bun run test
bun --bun vitest run src/lib/server/uploads/storage.spec.ts   # one file
```

Database (Drizzle):

| Script                | What it does                                                                                                                                                   |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bun run db:migrate`  | `scripts/migrate.ts`: bring `DATABASE_URL` up to date with `drizzle/`. Idempotent; the Docker image runs it on every start.                                    |
| `bun run db:generate` | `drizzle-kit generate`: a new migration from `schema.ts` changes. Reports "No schema changes" while `schema.ts` is untouched.                                  |
| `bun run db:studio`   | `drizzle-kit studio`.                                                                                                                                          |
| `bun run db:revert`   | `scripts/revert.ts`: undo the newest applied migration with its hand-written `drizzle/down/<tag>.sql`. Dev only; `--force` if the applied one was regenerated. |

Local dev needs a `.env` with `DATABASE_URL` pointing at `localhost` (start just Postgres with
`docker compose up -d db`) and `ORIGIN=http://localhost:5173`. `BETTER_AUTH_SECRET` falls back to a
fixed placeholder outside production. Photos go to `./uploads` (`UPLOADS_DIR`).

End-to-end: `bun run e2e:build && bun run e2e` (see "End-to-end tests" below and `src/e2e/README.md`).

Releases: `scripts/release.sh [patch|minor|major|<version>] [--dry-run]` bumps the root
`package.json` with `bun pm version`, commits `Release: vX.Y.Z`, tags and pushes. `--dry-run`
prints the version and restores `package.json`.

Before committing: `bun run check`, `bun run lint`, `bun run test` and, for behaviour changes,
`bun run e2e`. CI (`.github/workflows/ci.yml`) runs all of them, then builds the Docker image and
smoke-tests it against an empty database.

## Architecture

### Source layout

`src/lib` is split by where code may run, then grouped by feature. Folder names carry the
feature, so file names don't repeat it (`server/ai/budget.ts`, not `server/ai/ai-budget.ts`).
Specs sit next to their module.

```
src/lib/
├── client/        browser-only: hydrated, toast, server-status, locale, install-platform, …
├── components/
│   ├── ui/            generic building blocks (Card, Dialog, PopoverMenu, Chip, …)
│   ├── app/           mounted once by the root layout (Toaster, ServerUnavailable)
│   ├── recipe/        showing a recipe (RecipeDetailView and its parts)
│   ├── recipe-form/   editing a recipe (RecipeForm, TagEditor, CategoryPicker, PhotoUpload)
│   ├── recipe-list/   the home page (RecipeCard, SearchBar, FilterChips)
│   ├── versions/      VersionPane, DiffText
│   └── ai/            AiChat, AiErrorBanner, RecipePreview
├── shared/        framework-free, used by both sides
│   ├── ai/  i18n/  recipe/  units/
├── server/        server-only
│   ├── ai/            provider, budget, errors, chat and nutrition actions
│   ├── auth/          better-auth config, guards, login/register forms, return-to, reset email
│   ├── db/            Drizzle client, schemas, test-database helper
│   ├── family/        family service, account deletion, errors
│   ├── http/          request plumbing: security headers, rate limits, flash, kinded errors, locale
│   ├── preferences/   parse and update user preferences
│   ├── recipes/       recipe, tag, version and share services, form action, JSON-LD, draft hand-off
│   ├── uploads/       photo storage and image preparation
│   └── url-import/    scrape service, safe-fetch, headless-fetch, SSRF proxy, import log
└── paraglide/     generated, git-ignored
```

### Server platform

**Environment.** `src/env.ts` declares every variable with Kit's `defineEnvVars`; code imports them
from `$app/env/private` (and `$app/env` for `dev`/`building`). Validators run at build time with an
empty environment and again at start-up, so `bun run build` needs no secrets and a missing required
variable fails when the server starts. Required: `DATABASE_URL`, `ORIGIN`, and `BETTER_AUTH_SECRET`
in production. Everything else is optional, and unset and empty mean the same thing (the e2e harness
passes `''` to switch features off). Numeric budget variables reject garbage at start-up.

**`ORIGIN`** is the one base-URL setting: better-auth's `baseURL`, the origin SvelteKit's CSRF check
and `event.url` see, and links in emails and invite/share URLs. adapter-node 6 dropped its own
`ORIGIN` support, so `scripts/serve.ts` wraps `build/index.js`: it points adapter-node's
`PROTOCOL_HEADER`/`HOST_HEADER` at private headers and fills them from `ORIGIN` on every request,
overwriting whatever a client sent. It also adds `cache-control: no-cache` to
`/service-worker.js` and `/manifest.webmanifest`, and fills a missing `X-Forwarded-For` with the
peer address (adapter-node throws without its `ADDRESS_HEADER`). Always start the server through
`serve.ts`, never `bun build/index.js`.

**Hooks** (`src/hooks.server.ts`):

- `init` sweeps orphaned families once at start-up, without blocking the first request.
- `handle` is `sequence(handleSecurityHeaders, handleClientAddress, handleBetterAuth, handleParaglide)`.
  Security headers come from `#lib/server/http/security-headers.ts`, with
  `Referrer-Policy: same-origin`: under `no-referrer`, Chrome sends `Origin: null` on a
  native form POST and Kit's CSRF check refuses every form submitted before hydration. The CSP is
  Kit's own (`csp` in `vite.config.ts`, `mode: 'auto'` for nonces), with `img-src https:` because
  imported recipes keep remote image URLs.
- `handleClientAddress` copies `event.getClientAddress()` into a private header better-auth's rate
  limiter reads, always overwritten so a client can't pick its bucket.
- `handleBetterAuth` puts `session`/`user` on `locals` (from the database, every request) before
  better-auth's `svelteKitHandler` answers `/api/auth/*`.
- `handleError` logs unexpected errors and returns a generic "Internal server error".

**Rate limits.** better-auth limits `/api/auth/*` itself (`#lib/server/auth/better-auth.ts`). Server-side `auth.api.*` calls
skip that, so `#lib/server/http/rate-limit.ts` carries the same rules over to the form actions
(`signInLimiter`, `signUpLimiter`, `changePasswordLimiter`, `deleteAccountLimiter`,
`passwordResetRequestLimiter`, `passwordResetLimiter`) and adds the app's own (`urlImportLimiter`,
`photoImportLimiter`, `familyJoinLimiter`). In-memory fixed windows keyed by client address;
`DISABLE_RATE_LIMITS=1` turns all of them off. There is deliberately no blanket limiter.

**Domain errors.** `AiProviderError`/`AiQuotaExceededError`, `UrlImportError`, `JsonLdImportError`
and `FamilyError` carry a `.kind`; `#lib/server/http/kinded-errors.ts` is the one place that maps a
kind to a status and to the translated message the user reads (the error's own message is English,
for the logs). Actions return `failKinded(err)` (`fail(status, KindedErrorData)`, the shape in
`#lib/shared/kinded-error.ts`). Anything unrecognized is rethrown and becomes a 500 through
`handleError`. Never map to 502 or 504: behind Cloudflare those are replaced by Cloudflare's own
error page. Rate-limit messages are translated per request too.

### Routes, loads and actions

Routes live in `src/routes/` (file-based). Protected pages sit in the `(app)` group: `/`, `/recipes/new`,
`/recipes/[id]` with `edit`, `versions`, `ai-improve` and `export`, `/import` with `url` and `photo`,
`/create-with-ai`, `/settings`, `/onboarding`, `/planner` with `pick` and `prep`, `/camp/settings`,
`/shopping`. Public pages stay outside it: `/login`, `/register`,
`/logout` (action only), `/forgot-password`, `/reset-password`, `/join-family/[token]`,
`/share/[token]`. Invite, share and reset links in emails and messages point at these pages.

- **Data flows through `+page.server.ts` loads and form actions** with `use:enhance`. `+server.ts`
  is only for things that aren't pages: `/api/health`, `/uploads/[...path]`,
  `/recipes/[id]/export`, `/share/[token]/photo`, the PDF downloads, and the legacy `/sw.js` and `/registerSW.js`
  (below).
  There is no JSON API and no client-side data cache: every navigation re-runs loads, which read
  `familyId` fresh, so leaving a family takes effect on the next navigation with nothing to
  invalidate.
- Validation is Zod inside the action; a failure is `fail(400, { values, errors })` (recipe form,
  via `parseRecipeForm` in `#lib/server/recipes/form-action.ts`) or `fail(status, { message })`.
- **Kit 3's `enhance` navigates** to the action's page on success when the action belongs to
  another route (posting to `/settings?/preferences` from onboarding or the AI chat), as a native
  submit would. Pass `update({ navigate: false })` there.
- **Cookies the app sets:** `yumbry-return-to` (where to go after logging in;
  `#lib/server/auth/return-to.ts`, same-origin paths only; `/login?redirectTo=` and
  `/register?redirectTo=` can request it), `yumbry-flash` (one-shot toast keys:
  `family_joined`, `recipe_imported`, `recipe_reverted`; `#lib/server/http/flash.ts`), `yumbry-draft`
  (draft hand-off id, below) and `yumbry-locale`. Protected redirects go to a bare `/login`.
- **Draft hand-off** (`#lib/server/recipes/draft-handoff.ts`): URL import, photo import and AI chat hand a
  draft to `/recipes/new` (or, with a numeric target, to that recipe's edit form) through
  `stashDraft`/`takeDraft`. The cookie carries only a random id; the draft waits in memory for 10
  minutes, bound to the user and taken once.
- **Full-screen pages** (onboarding) return `fullScreen: true` from their load and get no header.

**Hydration policy.** Forms and links must work **before hydration**: form actions, GET forms (the
list's filter chips) and real links. Supporting browsers with JS turned off is not a goal, and there
is no `<noscript>`. Controls that only do something in the browser (dialogs, copy-link, servings
stepper, list editors, tag/category pickers, AI chat input) are disabled until `hydrated.current`
(`#lib/client/hydrated.svelte.ts`, set by the root layout's `onMount`); Playwright waits for them to be
enabled. Patterns that keep early input:

- `bind:value` text/number inputs that render before hydration also carry a `defaultValue`
  attribute; otherwise hydration wipes or collapses what was typed.
- A control whose change handler does the work (language select, version select, file pickers)
  gets a catch-up attachment that acts on the value the DOM already holds. One that submits waits a
  `tick()` so `use:enhance` is attached first.
- Menus are native popovers (`PopoverMenu.svelte`), which open before hydration.

### Guards and family scoping

`#lib/server/auth/guards.ts`:

- `getUser(event)` → `{ user, familyId }` or null; `requireUser(event)` → the same, or remembers the
  page and redirects 303 to `/login`.
- `requireRecipe(event, params.id)` → adds a `recipeId` the family owns, or `error(404, 'Recipe not found.')`.
  A malformed id, a missing recipe and another family's recipe are the same 404.

The `(app)` layout's `requireUser` only covers navigation: page loads run in parallel with it and
actions never run it. **Every load, action and endpoint calls `requireUser` or `requireRecipe`
itself.** Every query that touches `recipes`, `tags`, `categories` or `recipe_versions` filters by
the signed-in user's `familyId` (an integer; user ids are better-auth strings). The one deliberate
exception is `getRecipeByShareToken` (`#lib/server/recipes/recipes.ts`), for public share links.

### Auth

[better-auth](https://better-auth.com) owns identity and sessions. Config lives in
`src/lib/server/auth/better-auth.ts` and is mounted at `/api/auth/*` by `svelteKitHandler` in the hooks; every
endpoint under that prefix is better-auth's, and the e2e suite calls them directly. The pages are
our own: `/login`, `/register`, `/logout`, `/forgot-password`, `/reset-password` and the settings
actions call `auth.api.*` server-side with the request headers, and the `sveltekitCookies` plugin
(which must stay last in `plugins`) sets the cookies. There is no better-auth client in the browser.
Errors shown are better-auth's own text, through `authRefusal` (`#lib/server/auth/forms.ts`).

Settings worth knowing:

- **Cookie names.** `cookiePrefix: 'yumbry'` gives `yumbry.session_token` (`HttpOnly`,
  `SameSite=Lax`, 30 days), with the `__Secure-` prefix when `COOKIE_SECURE=true`. Pinned by
  `src/lib/server/auth/better-auth.spec.ts`. Set `COOKIE_SECURE` only behind HTTPS, or the browser never sends
  the cookie back.
- **`BETTER_AUTH_SECRET`** signs the sessions. Changing it logs everyone out.
- **`baseURL` is `ORIGIN`.** A wrong origin breaks better-auth's path matching and Kit's CSRF check.
- **`session.cookieCache` is deliberately off.** It would let `getSession` answer from the cookie,
  serving a stale `familyId` to someone who just left a family. Session revocation is real row
  deletion (`revokeSessionsOnPasswordReset`, `revokeOtherSessions` on password change).

The app bolts five columns onto better-auth's user table as `additionalFields`: `familyId` plus the
four preferences (`locale`, `unitSystem`, `smallVolumes`, `jsonImportExportEnabled`). All are
`input: false`, so neither signup nor better-auth's `updateUser` can write them; preferences go
through `/settings?/preferences` (`parsePreferences` + `updatePreferences`). `familyId` must be
declared `required: false` despite its NOT NULL column: better-auth validates required fields
against the request payload _before_ `databaseHooks` runs. The `user.create.before` hook creates the
personal family and supplies the id; `deleteUser.afterDelete` (`cleanUpFamilyAfterDelete`) tidies
the family after an account is deleted.

### i18n (Paraglide)

Messages live in `messages/{en,nl,fr,es}.json` (inlang format, `project.inlang/`); the compiled
runtime is generated into `src/lib/paraglide/` (git-ignored) by the Vite plugin and by `prepare`
(`scripts/paraglide-compile.ts`). Both read `paraglide.config.ts`, since the CLI can't set
`cookieName`. Use messages as `m.recipe_form_title()` from `#lib/paraglide/messages.js`. Keys are
snake_case, plurals are one message with plural variants (`m.recipe_versions_differences({ count })`),
and lists are numbered messages. `src/lib/shared/i18n/messages.spec.ts` checks all four locales have the
same keys, so add every new message in all four. English wording is what e2e specs select on.

No locale in URLs. The strategy is `custom-session` → `cookie` (`yumbry-locale`) →
`preferredLanguage` → `baseLocale` (`en`):

- On the server, `custom-session` is the signed-in user's `users.locale`, handed from
  `handleBetterAuth` to Paraglide through a `WeakMap` keyed by the request (`#lib/server/http/locale.ts`).
  Hence better-auth runs before Paraglide in the sequence. `<html lang>` is set in the SSR output,
  and a signed-in user's cookie is kept in step with their saved language.
- On the client, `custom-session` reads `<html lang>`, so hydration always agrees with SSR.
- Every language switch goes through `saveLocaleChoice(event, locale)` (cookie, plus `users.locale`
  when signed in). A client-only `setLocale()` would be overruled on the next request. An enhanced
  form calls `applyLocale` (`#lib/client/locale.ts`) before `update()`, and the root layout wraps the
  shell in `{#key data.locale}` so it re-renders without a reload.

### Database (Drizzle)

`src/lib/server/db/`: `index.ts` (postgres-js client, `db`, and `DbExecutor` for "the client or a
transaction"; it ends the pool on adapter-node's `sveltekit:shutdown` so the container stops
promptly), `schema.ts` (app tables) and `auth.schema.ts` (better-auth's `users`, `sessions`,
`accounts`, `verifications`).

Tables are plural with snake_case columns; the JS keys are camelCase. Constraint and index names
are Drizzle's defaults.

`scripts/migrate.ts` (`bun run db:migrate`) runs on every container start and needs no drizzle-kit:

- It aborts if the recorded history holds a hash `drizzle/` doesn't, which means an edited or
  regenerated migration.
- Pending migrations run in one transaction, under an advisory lock that serialises concurrent
  starts.

Conventions: change `schema.ts`, run `bun run db:generate`, review and commit the generated SQL and
`drizzle/meta/`. **Never hand-edit or regenerate a committed migration**; fix forward with a new
one. `servings` and `ingredients.amount` are unconstrained `numeric` (exact, no rounding); the
nutrition columns are `numeric(8,2)`. Numeric columns are read through `decimalString`
(`#lib/shared/recipe/numeric.ts`) so they print as `"14.5"`, not `"14.50"`, and Drizzle returns
`sum()` over numeric as a string.

Services live in the feature folders under `src/lib/server/` (see "Source layout"). Write paths that span tables run in `db.transaction`, and helpers that
can join a caller's transaction take a `DbExecutor`. `updateRecipe` writes the `recipe_versions`
snapshot of the replaced state in the same transaction, which is what makes reverts undoable.

### Uploads

Photos are stored under `UPLOADS_DIR` (image: `/app/uploads`, the `uploads_data` volume; dev:
`./uploads`) as `recipes/<id>/<uuid>.webp`, and `recipes.image_path` holds `/uploads/recipes/<id>/<uuid>.webp`.
`#lib/server/uploads/storage.ts` owns the layout: `checkPhotoFile` (JPEG/PNG/WebP/GIF only, no SVG, 25 MB),
`saveRecipePhoto` (after sharp re-encodes to WebP in `#lib/server/uploads/image-prep.ts`), path resolution
that only accepts `recipes/<id>/<plain file name>.webp`, copy and delete helpers.
`/uploads/[...path]` answers 401 signed out and 404 for anything that isn't the family's file, with
`Cache-Control: private` and `nosniff`. `BODY_SIZE_LIMIT=30M` (image and e2e config) leaves room
for a 25 MB photo plus the rest of the form.

### Camp planner

This branch cooks for one summer camp (2027-08-13 to 2027-08-20, `#lib/shared/camp/dates.ts`).
`/camp/settings` holds the family's headcount (`families.headcount`, null until saved) and its
diet groups (`diet_groups`: name, count, and an icon key from `#lib/shared/camp/icons.ts`). `/planner` shows the camp days × the five fixed meal
slots (`#lib/shared/camp/slots.ts`; no table) and its dishes (`planned_dishes`) as links, in the
order they were added, with no portions; `/planner/pick` adds one through the recipe list's search. Everyone eats the same dish: a recipe carries at most
one **variation** per diet group (`recipe_variations`: ingredient changes as jsonb),
edited in a card of the recipe edit form (`/recipes/[id]/edit`, one row per change, saved with the recipe by `updateRecipe`), and a group without one eats the main dish. A change points
at a main line by its text (`applyVariation`, `#lib/shared/camp/variations.ts`); once that line
is edited the change is stale, flagged in the UI, and its replacement line is still counted.
Saving the form writes a recipe version (snapshots keep the group's id and name; a revert matches the id, then the name), a revert restores
them, and share links, export and share-import leave them out. Removing a group deletes its
variations. A group with a variation makes its own `count` of portions; each main line is made
for everyone but the groups that swap or leave it out. The recipe page opens at the headcount and lists each group's
swaps under the main line they replace, with the group's icon (`VariantIngredients.svelte`), scaled
with the same servings stepper: a swap to its group's share, the main line it swaps or leaves out
to everyone else (`mainLineShares`, `#lib/shared/camp/parts.ts`).

**Shopping list** (`/shopping?day=…&day=…`): never saved, on purpose. The planner's "Shopping list"
link (`/planner?shopping`) turns the day headings into checkboxes of a GET form; no valid day
redirects back there. The contents are computed on every read by `getShoppingContents`
(`#lib/server/camp/shopping.ts`) and `buildShoppingList` (`#lib/shared/camp/shopping.ts`) from the
plan of those days, with the recipe page's counts (`recipeVariants` + `mainLineShares`). Lines
combine by name (`nameKey`) and, for units `RECOGNIZED_UNITS` maps to a code, per dimension;
culinary or unknown unit words only with the same word. It has two orders: by supermarket section
(default, dishes added up) and `?sort=recipe` (a heading per planned dish with its own amounts).
Ticks and extra items live in `localStorage` (`#lib/client/shopping-marks.ts`), per family and
selection of days. Ticks are stored per planned dish and item key (`tickKeys`: `12/name|mass`,
`12/name|u:cloves`, `12/name|count`, `12/name|none`), which links the two orders. The server never
sees them, so the page prints through the browser's dialog and builds its CSV itself (`toCsv`).

Sections are fixed (`#lib/shared/camp/sections.ts`) and saved per family and `nameKey` in
`ingredient_sections`. Opening the list, in either order, asks the model for the names without one
(`sectionsFor`, `#lib/server/camp/sections.ts`); the list waits at most 5 seconds and opens without
them when it fails ("Not sorted yet"). The page's `?/move` action saves a section picked by hand.

The camp is in Sweden, so every item shows its Swedish name too (`≈` marks the closest product),
printed and in the CSV. `swedishFor` (`#lib/server/camp/translations.ts`) asks the model once per
family and `nameKey`, in batches next to the sections and under the same 5 seconds, and keeps the
answers in `ingredient_translations`. After a failure it leaves that family's names alone for a minute,
since every move to another section loads the list again. Extra items go through the page's `?/translate` action, which
saves nothing: the browser keeps their Swedish names, and asks with `backgroundFetch` so a bad signal
in the shop never brings up the outage screen. The sections' Swedish names are fixed
(`SWEDISH_SECTIONS`).

**Prep reminders**: a planned dish can carry one reminder (`planned_dishes.prep_note` and
`prep_days_before`, 0–3, both set or both null), set or cleared on `/planner/prep?dish=…` and checked
by `parsePrep`. `groupPrep` (`#lib/shared/camp/prep.ts`) puts each on the day it's due, in a row above
the planner's meals; one due before `CAMP_START` goes in the first day's "Before camp" box. They
print with the planner.

Deleting a planned recipe is refused by
the recipe page's action (`plannedUses`); the foreign keys cascade only so that a family's delete
goes through. The service is `#lib/server/camp/camp.ts`; variation rows are read by
`variantRowsFromFormData` (`#lib/shared/camp/variations.ts`).

### Public share links

The one deliberate hole in family scoping (`#lib/server/recipes/share.ts`). `recipes.share_token`
(nullable, unique, 32 random bytes hex) is minted by the recipe page's `?/share` action
(idempotent and race-safe) and nulled by `?/unshare`, which kills the link; sharing again makes a new
token. Neither bumps `updated_at`. `/share/[token]` is public: its load uses `getUser` (never
redirects) and returns the recipe without `id`, `share_token` or `category_id`, plus
`own_recipe_id` when the viewer's family owns it. A malformed, unknown or stopped token is the same
404, shown as the dead-link page (`share/[token]/+error.svelte`). `/share/[token]/photo` serves the
local photo, since `/uploads` is family-gated. `?/import` (requires login; signed-out visitors are
sent to log in and come back) copies the recipe into the caller's family through `createRecipe`,
recreating tags and category by name and copying the photo file (best-effort). The recipe body is
shared with the owner's page through `RecipeDetailView.svelte`.

### URL import

`/import/url` is one rate-limited action. `scrapeRecipeFromUrl` (`#lib/server/url-import/scrape.ts`)
fetches the page, logs the attempt (`logImportAttempt`), and hands the recipe to `/recipes/new` as a
draft; nothing is saved until the cook presses Save. JSON-LD is extracted with Bun's built-in
`HTMLRewriter` and parsed by `parseRecipeFromJsonLd` (`#lib/server/recipes/jsonld-import.ts`).

The network stack (`#lib/server/url-import/`) is written for Bun, and its security properties are not
negotiable:

- **`safe-fetch.ts`**: `assertSafeTarget` resolves the host and rejects anything that isn't
  ipaddr.js `unicast`. `pinnedFetch` then calls Bun's `fetch` with the **checked IP** in the URL,
  the hostname only in `Host` and, for https, `tls.serverName` (so the certificate is still
  verified). Every redirect hop is parsed, checked and dialled again; cookies carry over in a
  tough-cookie jar; desktop-Chrome headers. Don't use undici: on Bun its `Agent` is a stub that
  ignores `connect.lookup` and resolves the hostname itself, a silent SSRF hole
  (`runtime.spec.ts` has a canary).
- **`headless-fetch.ts`**: if the plain fetch fails with `bot_challenge`, `no_jsonld`, or a
  401/402/403/429/503, and `BROWSER_CDP_URL` is set, it retries over CDP
  (`chromium.connectOverCDP`, stock `playwright-core`) against the `browser` compose sidecar: the
  official `cloakhq/cloakbrowser` image running `cloakserve`. CloakBrowser's stealth patches live in
  the binary. The browser's identity (headful under Xvfb, `BROWSER_TIMEZONE`, `BROWSER_LOCALE`) is
  set by the sidecar's flags, never from the app: context-level UA, viewport, locale or timezone
  overrides are CDP emulation, which is detectable. One context per fetch, closed afterwards;
  `browser.close()` only disconnects. If the browser is unreachable, the original error is reported.
  A page with JSON-LD counts as the real page even if it matches challenge markers.
- **`ssrf-proxy.ts`**: every browser request goes through a per-fetch, authenticated forward proxy
  in the app (`node:http`) that runs `assertSafeTarget` on each CONNECT and plain-HTTP hop and dials
  the checked IP directly (no `lookup` callbacks: Bun calls them with `all: true`). `route()` alone
  would miss redirect targets. The browser reaches it at `BROWSER_PROXY_HOST` (compose: `app`); the
  compose `browser` network is `internal`, so that proxy is the sidecar's only way out.
- `E2E_SAFE_FETCH_ALLOW` is a test-only exact `host:port` allowlist for private addresses.

### AI provider

`#lib/server/ai/provider.ts`: `chatWithAi(messages, { userId, tier, jsonSchema?, sampling? })` talks to
OpenRouter through the `openai` SDK (OpenAI-compatible chat completions). Keys and models are read
at call time, so the app boots without them; a missing key throws `AiProviderError` `not_configured`
(503), and SDK failures normalise to `unreachable` | `bad_status` | `malformed_response`
(`#lib/server/ai/errors.ts`). It writes the usage ledger row itself.

Four tiers, each reading only `AI_MODEL_<TIER>` (defaults in `DEFAULT_MODELS`): `big` only for the
first turn of a recipe written from scratch (create mode, turn 1, `chatTier`), `medium` for every
other chat turn, `small` for nutrition and the shopping list's Swedish names, `image` (vision-capable) for photo import. No fallback model
and no `provider` field are sent; OpenRouter's default routing applies. When an endpoint rejects the
request shape (400/422), `requestCompletion` retries with less asked of it: `json_schema` →
`json_object` → `json_object` without sampling.
The `small` tier bypasses OpenRouter and calls Gemini's OpenAI-compatible endpoint with
`GEMINI_API_KEY` (`TIER_BACKEND`); its model id has no `google/` prefix. `OPENROUTER_BASE_URL` and
`GEMINI_BASE_URL` are test-only overrides for the e2e fakes.

`classifyIngredients` (`#lib/server/ai/sections.ts`) doesn't use `chatWithAi`: `gemini-decision-1`
answers closed questions on an endpoint of its own (`/v1beta/decisions`), one per ingredient in a
single request. It shares `GEMINI_API_KEY`, the Gemini quota and the ledger (tier `decision`).

Budget (`#lib/server/ai/budget.ts`): every call is recorded in the `ai_usage` ledger (OpenRouter's
`usage.cost`; attempt counts, failed ones included, for Gemini). The OpenRouter pool is
`AI_MONTHLY_BUDGET_USD × dayOfMonth / daysInMonth − spentThisMonth` (UTC, resets on the 1st), plus a
per-user UTC-day cap (`AI_USER_DAILY_BUDGET_USD`, `0` turns it off). Gemini is capped at
`GEMINI_DAILY_REQUEST_LIMIT` requests per Pacific-time day. Guards `assertOpenRouterBudget(userId)`
and `assertGeminiQuota()` throw `AiQuotaExceededError` (`quota_exceeded`, 429, with `scope` and
`retryAt`). An AI action calls its guard first, **before `request.formData()`** (the chat turn reads
its small body first so a refusal can echo the transcript back), and returns `failKinded(err)`,
which `AiErrorBanner.svelte` renders.

Where it is used:

- **Chat** (`/create-with-ai`, `/recipes/[id]/ai-improve`): one `AiChat.svelte` page posting
  `?/chat` and `?/review` (`#lib/server/ai/chat-action.ts`). `chatWithAi` answers in one piece, so
  a turn is a form action: the page posts the transcript and current draft as hidden JSON each turn
  (validated by `#lib/server/ai/chat-schema.ts`) and gets the whole next state back. The mode comes from the
  route, never from the client. Prompt building and envelope parsing live in
  `#lib/shared/ai/recipe-draft.ts`. Saving goes through the recipe form via the draft hand-off.
- **Photo import** (`/import/photo`): rate limit, budget, `checkPhotoFile`, `prepareImageForModel`,
  `image` tier, draft hand-off.
- **Nutrition** (`?/estimateNutrition` on the new and edit pages, `#lib/server/ai/nutrition-action.ts`):
  the "Estimate with AI" button posts the form's data with `fetch` + `deserialize` and merges the
  result locally.
- **Shopping list sections and Swedish names** (`#lib/server/ai/swedish.ts`, `small` tier): see "Camp planner".
- The root layout returns `aiConfigured` (`OPENROUTER_API_KEY`) and `nutritionConfigured`
  (`GEMINI_API_KEY`), which hide the AI menu entries, "Improve with AI" and the Estimate button.
  Settings shows the remaining allowance (`#lib/shared/ai/budget-display.ts`).

### PDF export

The recipe page's "Print" menu entry (`PrintButton.svelte`) links straight to `/recipes/[id]/print.pdf` (the recipe page itself
minus header, menu, photo and servings stepper, through its `print:` styles, rendered at `scale` 0.65 so
the two-column layout applies), and the planner offers a "Download PDF" link (`PrintButton.svelte`) to
`/planner/pdf` (landscape). Both are
`+server.ts` downloads through `pdfDownload` (`#lib/server/pdf/response.ts`: `pdfLimiter`, then
the render, errors shown as the app's error page). `renderPagePdf` (`#lib/server/pdf/render.ts`)
fetches the app's own page with `event.fetch` (the caller's cookies, so the page's guards apply),
`makeSelfContained` (`inline.ts`) inlines its stylesheets and drops scripts and links, and the HTML
is posted to Gotenberg (`GOTENBERG_URL`, the compose `pdf` sidecar: Chromium with JavaScript off on
an `internal` network) with `emulatedMediaType=print`, backgrounds on and no header or footer. The
page's `print:` styles are the PDF's styles; the sidecar never sees the app or a session. Unset
`GOTENBERG_URL` (root layout `pdfConfigured`) and the button falls back to `window.print()`. `vite
dev` inlines CSS through JS, so dev PDFs come out unstyled; use a production build to check them.
A `PdfError` maps through `kinded-errors.ts` (503 unreachable/not configured, 500 render failed).

### Email

`#lib/server/auth/email.ts`: password-reset emails through the `resend` SDK, configured only when both
`RESEND_API_KEY` and `EMAIL_FROM` are set (`isEmailConfigured()`; the login page hides "Forgot your
password?" otherwise, and `sendResetPassword` is a silent no-op). The link is
`${ORIGIN}/reset-password?token=…`. `RESEND_BASE_URL` (test-only) is passed as the client's `baseUrl`.

### PWA and service worker

- **`src/service-worker/index.ts`** (Kit 3's directory form, with its own `tsconfig.json`, so the
  root tsconfig excludes it and `bun run check` runs `tsc -p src/service-worker`): precaches
  `$app/manifest`'s immutable files and static assets, serves `/uploads/*` stale-while-revalidate
  from an `uploads` cache (200s only, at most 300 entries), and leaves navigations, `__data.json`,
  `/api` and form posts to the network. Pages are rendered per user, so there is no shell to cache:
  a PWA opened offline shows the browser's offline page. `skipWaiting` + `clients.claim`; old
  caches are deleted on activate. `version.pollInterval` (1 h, `vite.config.ts`) makes a long-open
  PWA pick up a deploy on its next navigation.
- **Manifest:** `static/manifest.webmanifest`, linked from `src/app.html`.
- **Outage screen:** `#lib/client/server-status.svelte.ts` (`up`/`checking`/`down`). `hooks.client.ts`
  observes every same-origin `window.fetch` (which Kit calls at request time precisely so it can be
  wrapped) and probes `/api/health` on start; any suspicion is confirmed by a health ping before
  `ServerUnavailable.svelte` covers the page ("Temporarily offline", "Try again" →
  `invalidateAll()`). `#lib/client/server-availability.ts` classifies responses.
- **Legacy worker retirement (permanent).** Installs of an earlier release run a Workbox worker
  registered at `/sw.js` that serves a cached app shell for every navigation, so the current app
  never loads while it is in charge. Its only way out is the update check it makes against `/sw.js`
  on each navigation. `src/routes/sw.js/+server.ts` answers with a worker that deletes every cache,
  unregisters itself and reloads its pages; `src/routes/registerSW.js/+server.ts` is a no-op script.
  Both send `no-cache`. **Never remove these routes:** a 404 leaves the old worker in charge on any
  device that hasn't connected since the switch (`src/routes/sw.js/sw.e2e.ts`).
- `deploy/offline-worker/` is a Cloudflare Worker that serves an offline page when the origin is
  unreachable. It skips 503, which the app uses for AI errors.

### Frontend conventions

- Svelte 5 runes only (forced for the project in `vite.config.ts`). Use the Svelte MCP/skills and
  the `svelte:svelte-file-editor` agent for `.svelte` files.
- Components live in `src/lib/components/<group>/`, one file each (groups under "Source
  layout"). bits-ui is used only for `Dialog`
  (`Dialog.svelte`, `ConfirmDialog.svelte`, which can post a form action itself). Menus are
  `PopoverMenu.svelte` (native `popover` with CSS anchor positioning). List reordering (pointer
  and keyboard, with translated announcements via `setAriaStrings`) is svelte-dnd-action's
  `dragHandleZone` in `ReorderableListEditor.svelte`; its handles must not be `<button>`s, whose
  keys the library ignores. Icons from `@lucide/svelte`.
  Toasts: `showToast({ title, description })` from `#lib/client/toast.svelte.ts`, rendered by
  `Toaster.svelte`.
- Tailwind 4 with the design tokens in `src/routes/layout.css`.
- Accessible names matter: the e2e specs select by role and English text.
- Imports use the `#lib/*` alias (`package.json` `imports`) with explicit `.ts` extensions
  (`#lib/server/auth/guards.ts`), plus Kit's `$app/*`.

### Framework-free logic

`src/lib/shared/` holds logic with no SvelteKit or Svelte dependency, with `*.spec.ts` files next to
the modules that hold logic: `recipe/` (scaling, the recipe-form rules, ingredient parsing, ISO durations,
numeric columns, diffing, snapshots, the recipe DTOs), `units/` (measurement parsing, conversion
and formatting), `ai/` (prompt building and parsing for chat, photo import and nutrition, draft
rendering, budget types and display) and `i18n/` (`SUPPORTED_LOCALES`). Keep new logic of that
kind there, with unit tests, rather than in components or actions. Browser-only logic goes in
`src/lib/client/`; server-only code goes in `src/lib/server/`, which Kit refuses to import from
the client.

Bun quirk: in a module that unit tests load, write `import * as z from 'zod'`; `import { z }` comes
back undefined under `bun --bun vitest`.

### Docker

The `Dockerfile` is multi-stage on `oven/bun:slim` (Debian, glibc, so sharp's prebuilds
load; amd64 and arm64, production is arm64). The runtime stage holds production dependencies
(`--omit peer`), `build/`, `drizzle/`, `scripts/migrate.ts` and `scripts/serve.ts`, runs as the
`bun` user, and starts
with `bun scripts/migrate.ts && exec bun scripts/serve.ts`. Only `/app/uploads` is writable. Image
defaults: `NODE_ENV=production`, `PORT=3000`, `BODY_SIZE_LIMIT=30M`, `UPLOADS_DIR=/app/uploads`,
`ADDRESS_HEADER=x-forwarded-for` and `XFF_DEPTH=1` (the client IP behind the Cloudflare Tunnel).
`HEALTHCHECK` fetches `/api/health` with bun.

`docker-compose.yml` runs `app`, `db` (Postgres 18), `browser` (CloakBrowser) and `pdf` (Gotenberg), with the
`db_data` and `uploads_data` volumes. `db_data` mounts at `/var/lib/postgresql`, not `.../data`:
Postgres 18+'s image keeps its data in a per-major-version subdirectory there. The app's `DATABASE_URL` is built from `POSTGRES_USER`/`POSTGRES_PASSWORD`/`POSTGRES_DB`,
so the password must be URL-safe; `.env`'s own `DATABASE_URL` is for `vite dev` on the host. Compose
refuses to start without `ORIGIN`.

## End-to-end tests

Specs are `*.e2e.ts` files next to the route they cover (`src/routes/login/login.e2e.ts`); flows
spanning routes sit in the nearest common folder and cross-cutting specs in `src/e2e/`, which also
holds the helpers (`support/`), the fakes and the scripts. `bun run e2e:build && bun run e2e` (all on
Bun) builds the app, drops and recreates `E2E_DATABASE_URL` (default `.../yumbry_e2e`), migrates it
with `bun run db:migrate`, then starts a fakes server (OpenRouter, Gemini, Resend, recipe sites, a
JS-challenge site), a local CloakBrowser over CDP (`src/e2e/scripts/cdp-browser.ts`; the binary is
downloaded into `~/.cloakbrowser`), and two app servers via `scripts/serve.ts`: full, and minimal
with no AI, email or browser (`*.minimal.e2e.ts` runs only there), plus a third with the rate limits
on (`*.ratelimit.e2e.ts`). Playwright's config is the root
`playwright.config.ts`; runtime output goes to the git-ignored `.e2e/`.

- Seed through `src/e2e/support/db.ts`.
- Act and assert through the UI with accessible selectors (no `data-testid`).
- Stack settings are env vars in `src/e2e/support/env.ts`; the app config each server gets is
  `appEnv` in `playwright.config.ts`. The test-only variables the app honours are
  `OPENROUTER_BASE_URL`, `GEMINI_BASE_URL`, `RESEND_BASE_URL`, `E2E_SAFE_FETCH_ALLOW` and
  `DISABLE_RATE_LIMITS`.
- A failing spec usually means the app is wrong; change a spec only when the behaviour changed on
  purpose.

See `src/e2e/README.md` for how to run single specs.

## Notes for changes

- New queries and mutations on recipes, tags, categories or versions filter by the signed-in
  `familyId`; every load, action and endpoint calls `requireUser`/`requireRecipe` itself.
- Prefer a load or a form action over a `+server.ts`; make forms work before hydration, and disable
  JS-only controls until `hydrated.current`.
- Map new domain errors through `#lib/server/http/kinded-errors.ts`, not ad hoc statuses.
- Add every new message to all four locale files.
- Schema changes: edit `schema.ts`, `bun run db:generate`, commit the migration. Never touch a
  committed migration.
