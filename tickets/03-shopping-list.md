# 03 – Shopping list

## Goal

Turn the planned meals of a date range into one shopping list:

- totals combined across recipes and diet-group variations
- grouped by shop section
- ticked off on a phone while shopping
- printed or downloaded as CSV

## Decisions

- **Named lists with a date range.** A user saves lists like "Big shop 1: Fri–Mon" or
  "Fresh: Wed", each with a from and to date inside the camp.
- **Contents are live.** A list is always computed from the planner (ticket 01) for its range,
  so changes to the plan show up straight away. There's no snapshot and no hand-editing of
  computed amounts.
- **Each list stores its own** ticks and manual items. Ticking "butter" in one list doesn't
  tick it in another.
- **Amounts** come from each planned recipe scaled to its portions (`portionsForDish` from
  ticket 01): `amount × portions / recipe.servings`. The main lines are scaled to the main
  portions; each diet group's variation contributes its own lines (`applyVariation`, swaps and
  additions included, removals left out) scaled to the group's count.
- **Combining lines**:
  - Lines with the same ingredient name (case-insensitive, trimmed) are combined.
  - Units that `RECOGNIZED_UNITS` (`src/lib/shared/units/labels.ts`) knows are converted with
    `toBase` (`unit-model.ts`) and added up per dimension (mass, volume, length). Totals are
    printed in a readable unit with `formatMeasurement` (`format.ts`), in the reader's unit
    system.
  - The same name in different dimensions stays as separate lines, for example "butter 450 g"
    and "butter 2 tbsp". No density conversion.
  - Unknown or culinary unit words ("clove", "snuifje") only combine when the unit word matches
    too.
  - No fuzzy or AI name matching: "onion" and "onions" stay separate lines.
- **Lines without an amount**: lines that aren't scalable or have no amount ("salt and pepper",
  "a pinch of nutmeg") are listed once, without an amount, under their name.
- **Sources**: every line can show which recipes it comes from, at least for lines without an
  amount, so the cook knows why it's on the list.
- **Shop sections** are a fixed preset, in this store-walk order:
  1. vegetables & fruit
  2. bread & bakery
  3. dairy & eggs
  4. meat & fish
  5. dry goods
  6. canned & jars
  7. frozen
  8. drinks
  9. spices & condiments
  10. non-food
  11. other

  Labels are translated.
  - A user picks the section per ingredient name on the list, and it's remembered per family
    for every list.
  - Unassigned names go to "other".

- **Manual items**: free text with an optional amount (free text, for example "10 loaves") and
  a section. They belong to one list and can be ticked and removed.
- **Output**:
  - **Check off in the app**: a form action per tick, shared with everyone in the family. It
    works on a phone before hydration.
  - **Print**: a print view of the list grouped by section, with no app chrome,
    reusing the print styles from ticket 02.
  - **CSV**: a download with section, item, amount, unit, ticked and sources, as a
    `+server.ts` like `src/routes/(app)/recipes/[id]/export/+server.ts`. It must open cleanly
    in Excel and Google Sheets (UTF-8 BOM, quoting).
- **Pure aggregation module** in `src/lib/shared/camp/`. It takes planned dishes, recipes,
  ingredients and portions, and returns lines grouped by section with a stable item key per
  line. Ticks are stored against that key.

## Data model sketch

- `shopping_lists`: `id`, `family_id`, `name`, `from_date`, `to_date`, `created_at`.
- `shopping_list_ticks`: `list_id` (FK, cascade), `item_key` text. Unique on (`list_id`,
  `item_key`).
- `shopping_list_extras`: `id`, `list_id` (FK, cascade), `text`, `amount_text` (nullable),
  `section`, `ticked` boolean, `sort_order`.
- `ingredient_sections`: `family_id`, `name_key` (normalised ingredient name), `section`.
  Unique on (`family_id`, `name_key`).

## Acceptance criteria

- [ ] A user can create, rename, change the range of, and delete a named list. The range must
      lie within the camp dates.
- [ ] Totals are correct across several recipes, several days and diet-group variations, and
      they match the portions the recipe pages show.
- [ ] Units are converted and combined per dimension. Mixed dimensions and unknown units stay as
      separate lines.
- [ ] Lines without an amount appear once, with their source recipes.
- [ ] Items are grouped by section in preset order. A section chosen for a name sticks for the
      family across lists.
- [ ] Ticks and manual items are per list, survive a reload, and work before hydration.
- [ ] The print view shows only the list (no header or controls).
- [ ] The CSV download opens correctly in a spreadsheet, including accented names.
- [ ] Every query is family-scoped.
- [ ] Unit tests for the aggregation: conversion, dimension split, unknown units, no-amount
      lines, item keys, variations.
- [ ] A db spec for the list service.
- [ ] An e2e spec for: plan meals → create list → check totals → tick an item → add a manual
      item → print view and CSV.
- [ ] New messages in all four locales.

## Out of scope

- Subtracting stock or leftovers, prices, rounding up to pack sizes.
- Fuzzy, manual or AI merging of differently named ingredients.
- Separate lists per supplier.
- Anything in the global out-of-scope list in `README.md`.

## Depends on

01 – Week planner (planned dishes, `portionsForDish`).

## Plan-mode prompt

```
Read CLAUDE.md, tickets/README.md, tickets/01-week-planner.md and tickets/03-shopping-list.md.
We are on the `tuur` branch (summer-camp instance of Yumbry); ticket 01 is implemented.

Plan the implementation of ticket 03 (shopping list) only. The "Decisions" sections are settled:
don't re-ask them. Treat the data model sketch as a starting point.

Reuse:
- portionsForDish from ticket 01
- the units module (RECOGNIZED_UNITS, toBase, formatMeasurement in src/lib/shared/units/)
- the ingredients table's amount/unit/name/is_scalable columns

Put the aggregation in src/lib/shared/camp/ as pure, unit-tested code.

Follow CLAUDE.md conventions:
- family scoping
- loads and form actions that work before hydration
- a +server.ts only for the CSV
- migrations via `bun run db:generate`
- messages in all four locales

Include the tests listed in the acceptance criteria. Ask me about anything the ticket leaves
open before finishing the plan.
```
