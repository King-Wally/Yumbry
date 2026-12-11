# 05 – Kitchen crew rota (optional)

## Goal

Know who cooks which meal. Crew names are assigned to each meal slot of each camp day, and they
show on the planner and the printed daily sheet.

## Decisions

- **Crew are plain names, not app users.** No account is needed; the list lives on the camp
  settings page (ticket 01). A user can add, rename, remove and reorder names.
- **Assignment is per meal slot per day** (for example "Saturday dinner: Anna, Ben"), not per
  dish and not per whole day. One or more people can be assigned to each slot.
- **Where it shows**:
  - In the planner, in each day × slot cell, with a way to assign and unassign people.
  - In the daily sheet (ticket 03), in each slot's crew place.
- **Removing a crew member** removes their assignments.

## Data model sketch

- `crew_members`: `id`, `family_id`, `name`, `sort_order`. Unique on (`family_id`, `name`).
- `meal_crew`: `family_id`, `date`, `slot` (text, one of the fixed `MEAL_SLOTS` in
  `src/lib/shared/camp/slots.ts`, as on `planned_dishes`), `crew_member_id` (FK crew_members,
  cascade). Unique on (`family_id`, `date`, `slot`, `crew_member_id`).

## Acceptance criteria

- [ ] On the camp settings page a user can add, rename, remove and reorder crew names. The
      forms work before hydration.
- [ ] In the planner a user can assign and unassign one or more crew members per slot per day.
- [ ] Assigned names show in the planner cell and in the daily sheet's crew place.
- [ ] Removing a crew member removes their assignments.
- [ ] Family-scoped: another family's crew is never visible or assignable. The action checks
      that the crew member belongs to the family, that the date is a camp day (`isCampDay`) and
      that the slot is a meal slot (`isMealSlot`).
- [ ] A db spec for the crew service.
- [ ] An e2e spec: add crew → assign to a slot → see the names on the planner and on the daily
      sheet.
- [ ] New messages in all four locales.

## Out of scope

- Crew as app users or linked to accounts.
- A per-person shift overview, fairness counts, notifications.
- Assigning crew to tasks other than meals (dishes, shopping).
- Anything in the global out-of-scope list in `README.md`.

## Depends on

01 – Week planner (the fixed meal slots, camp settings page). Fills the crew placeholder in 03 if 03 is
built.

## Plan-mode prompt

```
Read CLAUDE.md, tickets/README.md, tickets/01-week-planner.md, tickets/03-daily-sheet.md and
tickets/05-crew-rota.md. We are on the `tuur` branch (summer-camp instance of Yumbry); tickets
01 and 03 are implemented (if 03 isn't, skip the daily-sheet part).

Plan the implementation of ticket 05 (kitchen crew rota) only. The "Decisions" sections are
settled: don't re-ask them. Treat the data model sketch as a starting point.

Follow CLAUDE.md conventions:
- family scoping, including checking that submitted crew and slot ids belong to the family
- form actions that work before hydration
- migrations via `bun run db:generate`
- messages in all four locales

Include the tests listed in the acceptance criteria. Ask me about anything the ticket leaves open
before finishing the plan.
```
