# 03 – Shopping list

## Goal

Turn the planned meals of the chosen camp days into one shopping list:

- started from the planner, by ticking days
- totals combined across recipes and diet-group variations
- ticked off on a phone while shopping
- printed or downloaded as CSV

## Decisions

- **Starts on the planner.** A "Shopping list" button sits next to the print button; there is no
  entry in the top bar. It turns the planner's day headings into checkboxes, with "Make shopping
  list" and "Cancel". The days don't have to be consecutive. Dishes can't be added or removed while
  picking days.
- **Never saved.** There are no named lists and no way to save one. The chosen days are in the URL,
  and the contents are always computed from the planner (ticket 01), so changes to the plan show up
  straight away. Computed amounts can't be edited.
- **Ticks and extra items stay on the device**, in the browser's storage, per selection of days.
  They survive a reload but aren't shared with the family. An extra item's text passes through the
  server to be translated, but isn't saved there.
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
- **Order**: two, chosen on the page and kept in the URL (`?sort=recipe`). Lines are alphabetical
  within a heading, and the extra items have their own heading at the end.
  - **By supermarket section** (default): the combined lines under 12 fixed sections plus "Other".
    `gemini-decision-1` picks an ingredient's section once, when a list with it is first opened; it
    is saved per family and can be changed on the list. Ingredients it couldn't decide are under
    "Not sorted yet", and the next opening asks again.
  - **By recipe**: a heading per planned meal, with only that meal's amounts. A recipe planned
    twice has two headings.
  - **Ticks are linked**: a combined line is ticked when each of its meals' lines is.
- **Swedish names**: the camp is in Sweden, so each item and section shows its Swedish name next to
  its own, in both orders, in print and in the CSV. The model gives an ingredient's name once and it
  is saved per family; it can't be changed by hand. `≈` marks the closest product when Swedish shops
  don't sell the item. The list waits at most 5 seconds and opens without the missing names.
- **Extra items**: free text with an optional amount (free text, for example "10 loaves"). They can
  be ticked and removed.
- **Output**:
  - **Check off in the app**, on a phone.
  - **Print**: the browser's print dialog, with no app chrome, reusing the print styles from
    ticket 02. Not a server-made PDF: the server doesn't know the extra items.
  - **CSV**: a download with section or meal, item, Swedish name, amount, unit, ticked and recipes, in the
    order on screen, built in the browser for the
    same reason. It must open cleanly in Excel and Google Sheets (UTF-8 BOM, quoting).
- **Pure aggregation module** in `src/lib/shared/camp/`. It takes planned dishes, recipes,
  ingredients and portions, and returns lines with a stable item key each. Ticks are stored
  against that key.

## Data model

`ingredient_sections` (family, ingredient name, section) and `ingredient_translations` (family,
ingredient name, Swedish name). The list itself has no tables: ticks and
extra items are in the browser's `localStorage`.

## Acceptance criteria

- [ ] The planner's "Shopping list" button turns the days into checkboxes; the top bar has no
      shopping link. Picking days works before hydration.
- [ ] The list covers exactly the chosen days, gaps included. Without a chosen day the user is back
      at picking days.
- [ ] A list can't be named or saved; only its ingredients' sections and Swedish
      names are stored on the server.
- [ ] Each ingredient is sent to the model once, and a section picked by hand stays.
- [ ] Totals are correct across several recipes, several days and diet-group variations, and
      they match the portions the recipe pages show.
- [ ] Units are converted and combined per dimension. Mixed dimensions and unknown units stay as
      separate lines.
- [ ] Lines without an amount appear once, with their source recipes.
- [ ] Ticks and extra items survive a reload on the same device, per selection of days.
- [ ] The print view shows only the list, extra items included (no header or controls).
- [ ] The CSV download opens correctly in a spreadsheet, including accented names.
- [ ] Every query is family-scoped.
- [ ] Unit tests for the aggregation: conversion, dimension split, unknown units, no-amount
      lines, item keys, variations.
- [ ] A db spec for the list service.
- [ ] An e2e spec for: plan meals → pick days → check totals → tick an item → add an extra item →
      print view and CSV.
- [ ] New messages in all four locales.

## Out of scope

- Subtracting stock or leftovers, prices, rounding up to pack sizes.
- Fuzzy, manual or AI merging of differently named ingredients.
- Saved or named lists, and ticks shared between devices.
- Editable sections, and separate lists per supplier.
- Anything in the global out-of-scope list in `README.md`.

## Depends on

01 – Week planner (planned dishes, `portionsForDish`).

## Plan-mode prompt

```
Read CLAUDE.md, tickets/README.md, tickets/01-week-planner.md and tickets/03-shopping-list.md.
We are on the `tuur` branch (summer-camp instance of Yumbry); ticket 01 is implemented.

Plan the implementation of ticket 03 (shopping list) only. The "Decisions" sections are settled:
don't re-ask them. Only the ingredients' sections are stored on the server.

Reuse:
- portionsForDish from ticket 01
- the units module (RECOGNIZED_UNITS, toBase, formatMeasurement in src/lib/shared/units/)
- the ingredients table's amount/unit/name/is_scalable columns

Put the aggregation in src/lib/shared/camp/ as pure, unit-tested code.

Follow CLAUDE.md conventions:
- family scoping
- a load and a GET form that work before hydration
- browser-only controls disabled until hydrated
- messages in all four locales

Include the tests listed in the acceptance criteria. Ask me about anything the ticket leaves
open before finishing the plan.
```
