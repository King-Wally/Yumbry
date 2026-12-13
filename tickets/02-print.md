# 02 – Print recipes and planner

## Goal

Paper for the kitchen wall, without wifi: each recipe with what every diet group eats and how
much to make, and the week's menu at a glance.

## Decisions

- **Recipe printout**: `/recipes/[id]/print`, reached from a "Print" link in the recipe page's
  actions (a real link, so it works before hydration). It shows:
  - the recipe title and times; no photo, tags or nutrition
  - the main dish first, then each diet group's variation (ticket 01), headed with title, group
    and portion count, for example "Chili – 74" and "Chili (Vegetarians) – 6"
  - per part, the ingredients scaled to its portions with `scaleIngredients`
    (`src/lib/shared/recipe/scaling.ts`) and rendered with the recipe page's components
    (`src/lib/components/recipe/`); a variation lists its own lines (`applyVariation`), marked
    and flagged (stale) the way the recipe page does, followed by its note
  - the instructions once, after the ingredients
- **Portions** are the ones the recipe page's variation switcher shows (`portionsForDish`,
  ticket 01), so the printout, the recipe page and the shopping list agree. Without a
  headcount, or without variations, it prints the recipe at its own servings.
- **Planner printout**: a "Print" button on `/planner` calls `window.print()` on the planner
  itself; there is no separate route. In print:
  - the grid layout (days as columns, meals as rows) at any paper width, on landscape paper
  - dish titles as plain text; no add/remove controls, settings link or headcount warning
  - whatever tickets 04 and 05 add to the planner (prep reminders, crew) prints with it, with
    their controls hidden
- **PDF**: with `GOTENBERG_URL` set, the button on both pages is a "Download PDF" link
  (`/recipes/[id]/print.pdf`, `/planner/pdf`; see CLAUDE.md, "PDF export"), which also leaves out
  the browser's date and URL header. Without it, the **print button** below applies.
- **Print button** on both pages calls `window.print()` and is disabled until hydrated, per the
  hydration policy. The recipe printout also reads well on screen.
- **Print styles** are the first in the app; keep them small. Use Tailwind `print:` variants,
  plus `@media print` in `src/routes/layout.css` only for what is global:
  - hide the app header and nav
  - black on white, readable font size, no shadows
  - avoid breaking inside a recipe part where possible
  - landscape only for the planner

## Data model sketch

No new tables.

## Acceptance criteria

- [ ] The recipe page's actions have "Print", leading to a printout with the main dish and every
      variation: portion counts matching the recipe page, scaled ingredients, marked variation
      lines and notes, and the instructions once.
- [ ] A recipe without variations, or a camp without a headcount, prints at the recipe's own
      servings.
- [ ] Family-scoped: another family's recipe id is a 404 (`requireRecipe`).
- [ ] The planner has a "Print" button; print preview shows the 8-day grid with dish titles and
      no app chrome or controls.
- [ ] An e2e spec checks the recipe printout's content (titles with portion counts, a scaled
      amount, a variation line, an instruction) and the planner under
      `page.emulateMedia({ media: 'print' })` (header and add/remove controls hidden, titles
      shown).
- [ ] New messages in all four locales.

## Out of scope

- A per-day sheet with the full recipes of that day.
- Printing several recipes at once.
- PDF generation on the server (the browser's "Save as PDF" is enough).
- Offline caching of the printout in the service worker.
- Anything in the global out-of-scope list in `README.md`.

## Depends on

01 – Week planner.

## Plan-mode prompt

```
Read CLAUDE.md, tickets/README.md, tickets/01-week-planner.md and tickets/02-print.md.
We are on the `tuur` branch (summer-camp instance of Yumbry); ticket 01 is implemented.

Plan the implementation of ticket 02 (print recipes and planner) only. The "Decisions" section
is settled: don't re-ask it.

Reuse:
- portionsForDish (ticket 01) and the variation choices the recipe page already computes
- scaleIngredients
- the existing ingredient/instruction rendering from the recipe page components (src/lib/components/recipe/)

These are the first print styles in the app: keep them small and in line with Tailwind 4
(`print:` variants) and src/routes/layout.css.

Follow CLAUDE.md conventions (family scoping, loads, hydration policy, messages in all four
locales). Include the tests listed in the acceptance criteria. Ask me about anything the ticket
leaves open before finishing the plan.
```
