# 01 – Week planner with headcount and diet groups

## Goal

Plan every meal of the camp week in one place. Each planned recipe shows how many portions it
must make, based on the camp headcount and the diet groups. This ticket also sets up the camp
data that tickets 02 to 05 build on.

## Decisions

- **Camp settings page** (new, for example `/camp/settings`, linked from the planner). It holds:
  - **Headcount**: the total number of people (for example 80).
  - **Diet groups**: a name and a count each, for example "Vegetarian 6" and "Gluten-free 2".
    Add, rename, change the count, remove and reorder.
  - **Meal slots**: a name each, for example breakfast, lunch, snack and dinner. Add, rename,
    remove and reorder. Every camp day shows every slot, and a slot can be left empty on a day.
- **Planner** (new, for example `/planner`):
  - A grid of camp days (columns) × meal slots (rows) on wide screens, and a day-by-day list on
    phones.
  - A slot on a day holds **several dishes** (soup, main, dessert), in order.
  - Each dish has a **main recipe** and, optionally, a **replacement recipe per diet group**
    (veggie lasagne for the vegetarians).
  - **Portions**:
    - A diet group with a replacement on a dish eats the replacement.
    - A group without one eats the main recipe.
    - Main portions = headcount − the counts of the groups that have a replacement on that
      dish.
    - Example: Lasagne 74, Veggie lasagne (Vegetarian) 6, with 2 gluten-free who eat the
      lasagne.
  - Each dish shows its portions per recipe and links to the recipe page.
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
  `[{ recipeId, servings, dietGroupName | null }]`, in `src/lib/shared/camp/`. Tickets 02 and
  03 reuse it, so all three show the same numbers.

## Data model sketch

A starting point; plan mode may refine it.

- `camp_settings`: `family_id` (PK, FK families, cascade), `headcount` int not null.
- `diet_groups`: `id`, `family_id`, `name`, `count` int, `sort_order`. Unique on
  (`family_id`, `name`).
- `meal_slots`: `id`, `family_id`, `name`, `sort_order`.
- `planned_dishes`: `id`, `family_id`, `date` (date), `slot_id` (FK meal_slots, cascade),
  `recipe_id` (FK recipes), `sort_order`.
- `planned_dish_variants`: `planned_dish_id` (FK, cascade), `diet_group_id` (FK, cascade),
  `recipe_id` (FK recipes). Unique on (`planned_dish_id`, `diet_group_id`).

## Acceptance criteria

- [ ] On the camp settings page, a user can edit the headcount, the diet groups (name, count,
      order) and the meal slots (name, order). The forms work before hydration.
- [ ] Saving refuses diet group counts that add up to more than the headcount, with a
      translated message.
- [ ] The planner shows all 8 camp days × all meal slots, as a grid on desktop and a day list on
      mobile.
- [ ] A user can add, reorder and remove dishes in a slot, and set or clear a replacement
      recipe per diet group.
- [ ] Portions shown per dish follow the rule above and never go below 0.
- [ ] Recipe pages open scaled to the headcount; the stepper still works.
- [ ] Deleting a recipe that is planned is handled deliberately. Plan mode picks either refusing
      with a message that names where it's planned, or removing it from the plan, and says
      which.
- [ ] Every query is family-scoped; another family's slots, groups and dishes are never
      visible or editable.
- [ ] Unit tests for `portionsForDish`, including a group with and without a replacement, and
      several groups.
- [ ] A db spec (`*.db.spec.ts`) for the camp service.
- [ ] An e2e spec for: set up headcount, groups and slots → plan a dish with a replacement →
      check the portions.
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
