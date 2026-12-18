// The shopping list for some camp days, computed from the family's plan on every read. Nothing about
// it is stored here but the ingredients' sections (#lib/server/camp/sections.ts): ticks and extra
// items live in the browser (#lib/client/shopping-marks.ts).
import { getCampSettings, getPlan, type PlannedDish } from '#lib/server/camp/camp.ts';
import { sectionsFor } from '#lib/server/camp/sections.ts';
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
	if (headcount === null) return { hasHeadcount: false, hasDishes, groups: [] };

	const recipes = await loadRecipes(familyId, dishes);
	const linesOf = (some: PlannedDish[]) =>
		buildShoppingList(some, recipes, headcount, dietGroups, context);
	const lines = linesOf(dishes);
	// In either order, so the sections are known by the time someone switches to them.
	const sections = await sectionsFor(
		familyId,
		userId,
		lines.map((line) => line.name)
	);
	const groups =
		sort === 'section'
			? groupBySection(lines, sections)
			: dishes
					.map((dish) => ({ dish, lines: linesOf([dish]) }))
					.filter((group) => group.lines.length > 0);
	return { hasHeadcount: true, hasDishes, groups };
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
