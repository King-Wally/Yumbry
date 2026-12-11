# 03 – Printable daily sheet

## Goal

A printable sheet per camp day that tapes to the kitchen wall. It holds everything the cooks
need for that day: what's on the menu, for how many, the scaled ingredients and the full
instructions. It works without wifi once printed.

## Decisions

- **Range**: print one day, or the whole camp at once, with each day starting on a new page.
- **Content per day**, in slot order. For each dish, the main dish first, then each diet group's
  variation (ticket 01), with:
  - the recipe title, diet group (if any) and portion count, for example "Chili – 74" and
    "Chili (Vegetarians) – 6"
  - the ingredients, scaled to that portion count with `scaleIngredients`
    (`src/lib/shared/recipe/scaling.ts`) and formatted the way the recipe page does; a
    variation lists its own lines (`applyVariation`), marked like the recipe page marks them
  - the full instructions (`instructions` table), in order, once per dish, with each
    variation's note
- **Portions** come from `portionsForDish` (ticket 01), so the sheet, recipe pages and shopping list
  always agree.
- **Placeholders for the optional tickets**:
  - Each slot has a place for the crew (ticket 05).
  - Each day has a "Prep for upcoming meals" place (ticket 04).
  - This ticket builds the layout so those tickets only add data. When the data is missing, the
    sections render nothing (no empty headings).
- **Route**: for example `/planner/print?day=2027-08-14` and `/planner/print` for the whole camp,
  reached from "Print" links on the planner (per day and for the whole camp).
- **Print styles** are the first in the app. Use Tailwind `print:` variants or `@media print`
  in `src/routes/layout.css`:
  - hide the header, nav and buttons
  - black on white, readable font size
  - `break-before: page` per day
  - avoid breaking inside a recipe where possible
  - The page also reads well on screen and has a "Print" button that calls `window.print()`.
    The button is disabled until hydrated, per the hydration policy.

## Data model sketch

No new tables. It reads `planned_dishes`, `recipe_variations`, `diet_groups`, `families`
(headcount), `recipes`, `ingredients` and `instructions`.

## Acceptance criteria

- [ ] The single-day view shows every slot with its dishes, variations, portion counts,
      scaled ingredients and instructions.
- [ ] The whole-camp view shows all 8 days. In print preview each day starts on a new page.
- [ ] Print preview shows no app chrome.
- [ ] Amounts match the recipe pages and the shopping list for the same day.
- [ ] Empty slots and days without dishes are handled gracefully, for example "Nothing
      planned".
- [ ] Family-scoped: a user only sees their family's plan.
- [ ] An e2e spec checks the content of a day's sheet (titles, portion counts, a scaled amount,
      an instruction).
- [ ] New messages in all four locales.

## Out of scope

- PDF generation on the server (the browser's "Save as PDF" is enough).
- Offline caching of the sheet in the service worker.
- Anything in the global out-of-scope list in `README.md`.

## Depends on

01 – Week planner.

## Plan-mode prompt

```
Read CLAUDE.md, tickets/README.md, tickets/01-week-planner.md and tickets/03-daily-sheet.md.
We are on the `tuur` branch (summer-camp instance of Yumbry); ticket 01 is implemented.

Plan the implementation of ticket 03 (printable daily sheet) only. The "Decisions" sections are
settled: don't re-ask them.

Reuse:
- portionsForDish (ticket 01)
- scaleIngredients
- the existing ingredient/instruction rendering from the recipe page components (src/lib/components/recipe/)

These are the first print styles in the app: keep them small and in line with Tailwind 4 and
src/routes/layout.css. Leave clear slots in the layout for prep-ahead reminders (ticket 04) and
crew (ticket 05) that render nothing without data.

Follow CLAUDE.md conventions (family scoping, loads, hydration policy, messages in all four
locales). Include the tests listed in the acceptance criteria. Ask me about anything the ticket
leaves open before finishing the plan.
```
