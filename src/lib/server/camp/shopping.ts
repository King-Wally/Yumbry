// The shopping list for some camp days, computed from the family's plan on every read. Nothing about
// it is stored here but the ingredients' sections (#lib/server/camp/sections.ts) and Swedish names
// (#lib/server/camp/translations.ts): ticks and extra items live in the browser
// (#lib/client/shopping-marks.ts).
import { getCampSettings, getPlan, type PlannedDish } from '#lib/server/camp/camp.ts';
import { sectionsFor } from '#lib/server/camp/sections.ts';
import { swedishFor } from '#lib/server/camp/translations.ts';
import { getRecipe } from '#lib/server/recipes/recipes.ts';
import type { ShoppingSection } from '#lib/shared/camp/sections.ts';
import {
	buildShoppingList,
	groupBySection,
	type ShoppingLine,
	type ShoppingRecipe
} from '#lib/shared/camp/shopping.ts';
import type { RenderContext } from '#lib/shared/units/format.ts';

/** By supermarket section with the dishes added up, or per planned dish with only its own amounts. */
export type ShoppingSort = 'section' | 'recipe';

/** One heading of the list. A null section holds the lines that have none yet. */
export type ShoppingGroup = { lines: ShoppingLine[] } & (
	{ section: ShoppingSection | null; dish?: undefined } | { dish: PlannedDish; section?: undefined }
);

export interface ShoppingContents {
	/** False until the camp has a headcount; the groups are then left out. */
	hasHeadcount: boolean;
	/** Whether any dish is planned on the days. */
	hasDishes: boolean;
	groups: ShoppingGroup[];
	/** What the lines are called in a Swedish shop, by `nameKey`; names without an answer are left out. */
	swedish: Map<string, string>;
}

export async function getShoppingContents(
	{ familyId, userId }: { familyId: number; userId: string },
	days: readonly string[],
	sort: ShoppingSort,
	context: RenderContext
): Promise<ShoppingContents> {
	const [{ headcount, dietGroups }, plan] = await Promise.all([
		getCampSettings(familyId),
		getPlan(familyId)
	]);
	const dishes = plan.filter((dish) => days.includes(dish.date));
	const hasDishes = dishes.length > 0;
	if (headcount === null) {
		return { hasHeadcount: false, hasDishes, groups: [], swedish: new Map() };
	}

	const recipes = await loadRecipes(familyId, dishes);
	const linesOf = (some: PlannedDish[]) =>
		buildShoppingList(some, recipes, headcount, dietGroups, context);
	const lines = linesOf(dishes);
	const names = lines.map((line) => line.name);
	const [sections, swedish] = await Promise.all([
		// In either order, so the sections are known by the time someone switches to them.
		sectionsFor(familyId, userId, names),
		swedishFor(familyId, userId, names)
	]);
	const groups =
		sort === 'section'
			? groupBySection(lines, sections)
			: dishes
					.map((dish) => ({ dish, lines: linesOf([dish]) }))
					.filter((group) => group.lines.length > 0);
	return { hasHeadcount: true, hasDishes, groups, swedish };
}

async function loadRecipes(
	familyId: number,
	dishes: readonly { recipeId: number }[]
): Promise<Map<number, ShoppingRecipe>> {
	// shortcut: one query per distinct recipe; a camp plans a few dozen, batch them if that grows.
	const ids = [...new Set(dishes.map((d) => d.recipeId))];
	const recipes = await Promise.all(ids.map((id) => getRecipe(id, familyId)));
	return new Map(recipes.flatMap((r) => (r ? [[r.id, r]] : [])));
}
