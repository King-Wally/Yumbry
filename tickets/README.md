# Summer camp tickets (`tuur` branch)

Features for a separate Yumbry instance used to cook for a summer camp of about 80 people
(Friday 13 August to Friday 20 August 2027). Each ticket ends with a prompt to give Claude Code
in plan mode.

| #   | Ticket                                                            | Depends on | Status   |
| --- | ----------------------------------------------------------------- | ---------- | -------- |
| 01  | [Week planner with headcount and diet groups](01-week-planner.md) | –          | required |
| 02  | [Print recipes and planner](02-print.md)                          | 01         | required |
| 03  | [Shopping list](03-shopping-list.md)                              | 01         | required |
| 04  | [Prep-ahead reminders](04-prep-ahead.md)                          | 01 (02)    | optional |
| 05  | [Kitchen crew rota](05-crew-rota.md)                              | 01 (02)    | optional |

Build them in this order. 04 and 05 add to the planner, so they print with it (ticket 02).

## Shared decisions

These hold for every ticket and are settled; don't re-ask them.

- **Camp dates are hardcoded**: 2027-08-13 to 2027-08-20 inclusive (8 days), in one shared
  constant (for example `src/lib/shared/camp/dates.ts`). There is one camp per instance.
- **One headcount for the whole camp.** Nobody arrives late or leaves early, so there's no
  headcount per meal, and children and adults count the same.
- **Diet groups** (vegetarian, gluten-free, …) have a fixed count for the whole camp. They are
  the only way dietary needs are handled.
- **Family scoping**: camp data belongs to the family, like recipes do. Every query filters by
  `familyId`, and every load, action and endpoint calls `requireUser` or `requireRecipe`
  (`src/lib/server/auth/guards.ts`) itself. The kitchen crew share data by joining the family
  through an invite link.
- **App conventions** from `CLAUDE.md`:
  - Data flows through loads and form actions with `use:enhance`, and forms work before
    hydration. A `+server.ts` is only for file downloads.
  - Schema changes: edit `schema.ts`, then run `bun run db:generate`. Never edit a committed
    migration.
  - Every new message goes into all four locales (`messages/{en,nl,fr,es}.json`).
  - Framework-free logic (portions, aggregation, date math) goes in `src/lib/shared/camp/`,
    with unit tests next to it.
- **Out of scope for every ticket**:
  - allergen warnings
  - multiple camps
  - stock, pantry or leftovers
  - cost and budget
  - headcount per meal
  - a portion factor for children
  - AI features, except the shopping list's sections and Swedish names (ticket 03)

## Ticket template

```md
# NN – Title

## Goal

## Decisions

## Data model sketch

## Acceptance criteria

- [ ] …

## Out of scope

## Depends on

## Plan-mode prompt
```
