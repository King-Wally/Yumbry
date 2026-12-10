# 04 – Prep-ahead reminders (optional)

## Goal

Some meals need work on an earlier day: soak the chickpeas the night before, or take the meat
out of the freezer two days ahead. This ticket shows that reminder on the day it has to be
done, so it doesn't get forgotten.

## Decisions

- **The reminder belongs to a planned dish, not to the recipe.** It is free text plus "days
  before", a number from 0 to 3 (0 = earlier the same day). It isn't reused when the recipe is
  planned again.
- **One reminder per planned dish** (the text can hold several steps). It is set or cleared on
  the dish in the planner.
- **Where it shows**:
  - In the planner, on the target day (meal date minus days before), in a "Prep for upcoming
    meals" area of that day, with a reference to the meal it's for. Example: "Soak chickpeas –
    for Sunday dinner: Hummus".
  - In the daily sheet (ticket 03), in that day's "Prep for upcoming meals" place.
- **Before the camp starts**: a reminder whose target day falls before the first camp day (for
  example soaking for Friday lunch) shows in a "Before camp" box at the top of the first day,
  in both the planner and the sheet.
- **Date math** (target day, grouping by day, the before-camp case) is a pure function in
  `src/lib/shared/camp/`, with unit tests.

## Data model sketch

Two nullable columns on `planned_dishes`:

- `prep_note` text
- `prep_days_before` smallint

Both are set together or both null; validate in the action.

## Acceptance criteria

- [ ] A user can set, edit and clear a reminder on a planned dish. The form works before
      hydration.
- [ ] Days before is validated (0–3) and the note is required when days before is set.
- [ ] The reminder shows on the correct earlier day in the planner and the daily sheet, with
      the meal it belongs to.
- [ ] Reminders for days before the camp show in a "Before camp" box on the first day.
- [ ] Unit tests for the date math, including the before-camp case and 0 days before.
- [ ] Family-scoped.
- [ ] The planner e2e spec (or a new one) covers setting a reminder and seeing it on the earlier
      day.
- [ ] New messages in all four locales.

## Out of scope

- Prep notes stored on the recipe and reused.
- Notifications or push reminders.
- Ticking off prep tasks.
- Anything in the global out-of-scope list in `README.md`.

## Depends on

01 – Week planner. Fills the prep placeholder in 03 if 03 is built.

## Plan-mode prompt

```
Read CLAUDE.md, tickets/README.md, tickets/01-week-planner.md, tickets/03-daily-sheet.md and
tickets/04-prep-ahead.md. We are on the `tuur` branch (summer-camp instance of Yumbry); tickets
01 and 03 are implemented (if 03 isn't, skip the daily-sheet part).

Plan the implementation of ticket 04 (prep-ahead reminders) only. The "Decisions" sections are
settled: don't re-ask them.

Put the date math in src/lib/shared/camp/ as pure, unit-tested code using the shared camp-date
constant. Follow CLAUDE.md conventions (family scoping, form actions that work before hydration,
migrations via `bun run db:generate`, messages in all four locales). Include the tests listed in
the acceptance criteria. Ask me about anything the ticket leaves open before finishing the plan.
```
