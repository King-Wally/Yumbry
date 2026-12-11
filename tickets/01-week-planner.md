# 01 – Week planner with headcount and diet groups

## Goal

Plan every meal of the camp week in one place. Each recipe page shows how many portions it must
make, based on the camp headcount and the diet groups. This ticket also sets up the camp
data that tickets 02 to 05 build on.

## Decisions

> **Changed in planning** (these override the points below):
>
> - **Meal slots are fixed**: breakfast, lunch, snack, dinner and dessert, in that order. There
>   is no slot editor on camp settings and no `meal_slots` table.
>
> **Changed later: variations instead of replacement recipes.** Everyone eats the same dish, with
> small changes for some groups (chili con carne, chili sin carne for the vegetarians):
>
> - **A recipe carries variations**, at most one per diet group, edited on
>   `/recipes/[id]/variations`. A variation is a list of ingredient changes (swap a main line,
>   leave one out, add one) plus an optional note for the steps. Amounts are written for the
>   recipe's own servings and scale with the rest. Diet groups have no tag.
> - **Planning a recipe** gives each group its variation automatically; a group without one eats
>   the main dish. There are no replacement recipes and no `planned_dish_variants` table. A slot still holds several dishes.
> - **Portions**: main = headcount − the counts of the groups with a variation on that recipe;
>   each variation makes its group's count.
> - **Recipe page**: opens at the main portions (the recipe's own servings while no headcount is
>   set). Chips switch to a group's version (`?variation=<groupId>`): its ingredient lines with the
>   changes marked, at the group's count, and its note above the steps.
> - **A change points at a main line by its text.** When that line is edited, the change is stale:
>   flagged "Needs fixing" on the recipe page and the variations page, and its
>   replacement line still counts, so a vegetarian never gets the meat counted for them.
> - **Variations are versioned**: saving them writes a recipe version, the history shows them and
>   a revert restores them (matched by group, or by name for a group removed and added again). Share links, JSON export and share-import
>   leave them out.
> - **Deleting a planned recipe is refused**, with a message naming every day and slot it is
>   planned in.
> - **Removing a diet group removes its variations** from every recipe.
> - The headcount is a column on `families`, not a `camp_settings` table.
>
> **Changed later: a lean planner.** Each dish in a slot is a link to its recipe, in the order it
> was added, with a remove button. The planner shows no portions, no variations, no "Needs
> fixing" flag, and dishes can't be reordered. The recipe page shows the portions per group (its
> chips).

- **Camp settings page** (new, for example `/camp/settings`, linked from the planner). It holds:
  - **Headcount**: the total number of people (for example 80).
  - **Diet groups**: a name and a count each, for example "Vegetarian 6" and "Gluten-free 2".
    Add, rename, change the count, remove and reorder.
  - **Meal slots**: a name each, for example breakfast, lunch, snack and dinner. Add, rename,
    remove and reorder. Every camp day shows every slot, and a slot can be left empty on a day.
- **Planner** (new, for example `/planner`):
  - A grid of camp days (columns) × meal slots (rows) on wide screens, and a day-by-day list on
    phones.
  - A slot on a day holds **several dishes** (soup, main, dessert), in the order they were added.
  - Each dish is one recipe; diet groups eat its **variation** where it has one (see above).
  - **Portions**:
    - A diet group with a variation on the recipe eats the variation.
    - A group without one eats the main dish.
    - Main portions = headcount − the counts of the groups with a variation.
    - Example: Chili 74, its Vegetarians variation 6, with 2 gluten-free who eat the chili.
  - Each dish links to the recipe page, which shows its portions.
  - Adding a dish means picking one of the family's recipes by title search. Reuse what the
    recipe list's search does.
- **Recipes keep their own base servings.** Nothing changes in how recipes are entered; the app
  scales them with `scaleIngredients` (`src/lib/shared/recipe/scaling.ts`).
- **Recipe page opens scaled to the camp headcount.** `RecipeDetailView` starts the servings
  stepper at the headcount instead of the recipe's own servings. The stepper stays.
  - Plan mode decides what happens before a headcount is set: probably fall back to the
    recipe's servings.
  - The public share page is not changed.
- **Navigation**: a "Planner" link in the header (`src/routes/+layout.svelte`). It is the first
  top-level link in the header.
- **Shared logic**: one pure function, for example
  `portionsForDish(dish, headcount, dietGroups)` →
  `[{ recipeId, servings, dietGroupId | null, dietGroupName | null }]`, in `src/lib/shared/camp/`. Tickets 02 and
  03 reuse it, so all three show the same numbers.

## Data model sketch

A starting point; plan mode may refine it.

- `camp_settings`: `family_id` (PK, FK families, cascade), `headcount` int not null.
- `diet_groups`: `id`, `family_id`, `name`, `count` int, `sort_order`. Unique on
  (`family_id`, `name`).
- `meal_slots`: `id`, `family_id`, `name`, `sort_order`.
- `planned_dishes`: `id`, `family_id`, `date` (date), `slot_id` (FK meal_slots, cascade),
  `recipe_id` (FK recipes), `sort_order`.
- ~~`planned_dish_variants`~~ replaced by `recipe_variations`: `id`, `recipe_id` (FK, cascade),
  `diet_group_id` (FK, cascade), `note` text, `changes` jsonb (`{ from, to }[]`). Unique on
  (`recipe_id`, `diet_group_id`).

## Acceptance criteria

- [ ] On the camp settings page, a user can edit the headcount, the diet groups (name, count,
      order) and the meal slots (name, order). The forms work before hydration.
- [ ] Saving refuses diet group counts that add up to more than the headcount, with a
      translated message.
- [ ] The planner shows all 8 camp days × all meal slots, as a grid on desktop and a day list on
      mobile.
- [ ] A user can add and remove dishes in a slot.
- [ ] A user can give a recipe a variation per diet group (swap, leave out or add lines, plus a
      note) and see it on the recipe page at the group's count.
- [ ] A change whose main line was edited is flagged "Needs fixing" and still counts its
      replacement line.
- [ ] Saving variations writes a recipe version; reverting restores them.
- [ ] Portions on the recipe page follow the rule above and never go below 0.
- [ ] Recipe pages open at the main portions; the stepper still works.
- [ ] Deleting a recipe that is planned is handled deliberately. Plan mode picks either refusing
      with a message that names where it's planned, or removing it from the plan, and says
      which.
- [ ] Every query is family-scoped; another family's slots, groups and dishes are never
      visible or editable.
- [ ] Unit tests for `portionsForDish` (a group with and without a variation, several groups)
      and `applyVariation` (swap, removal, addition, stale changes).
- [ ] A db spec (`*.db.spec.ts`) for the camp service.
- [ ] An e2e spec for: set up headcount, groups and slots → give a recipe a variation → plan it →
      check the portions on the recipe page.
- [ ] New messages in all four locales.

## Out of scope

- Headcount per meal or per day, a portion factor for children, allergens.
- Copying or repeating a day's plan, drag-and-drop between cells.
- Anything in the global out-of-scope list in `README.md`.

## Depends on

Nothing.

## Plan-mode prompt

```
Read CLAUDE.md, tickets/README.md and tickets/01-week-planner.md. We are on the `tuur` branch,
a separate instance of Yumbry for cooking at a summer camp.

Plan the implementation of ticket 01 (week planner with headcount and diet groups) only. The
"Decisions" sections of the ticket and the README are settled: don't re-ask them. Treat the
data model sketch as a starting point.

Follow CLAUDE.md conventions:
- family scoping, and requireUser/requireRecipe in every load and action
- loads and form actions with use:enhance, forms that work before hydration
- migrations via `bun run db:generate`
- messages in all four locales
- pure logic in src/lib/shared/camp/ with unit tests

Reuse scaleIngredients, ServingsStepper/RecipeDetailView and the recipe-list search rather than
building new ones. Include the tests listed in the acceptance criteria. Ask me about anything the
ticket leaves open (including what happens when a planned recipe is deleted) before finishing
the plan.
```
