// The shopping list for some camp days, computed from the family's plan on every read. Nothing about
// it is stored here: ticks and extra items live in the browser (#lib/client/shopping-marks.ts).
import { getCampSettings, getPlan } from '#lib/server/camp/camp.ts';
import { getRecipe } from '#lib/server/recipes/recipes.ts';
import {
	buildShoppingList,
	type ShoppingLine,
	type ShoppingRecipe
} from '#lib/shared/camp/shopping.ts';
import type { RenderContext } from '#lib/shared/units/format.ts';

export interface ShoppingContents {
	/** False until the camp has a headcount; the lines are then left out. */
	hasHeadcount: boolean;
	/** Whether any dish is planned on the days. */
	hasDishes: boolean;
	lines: ShoppingLine[];
}

export async function getShoppingContents(
	familyId: number,
	days: readonly string[],
	context: RenderContext
): Promise<ShoppingContents> {
	const [camp, plan] = await Promise.all([getCampSettings(familyId), getPlan(familyId)]);
	const dishes = plan.filter((dish) => days.includes(dish.date));
	const lines =
		camp.headcount === null
			? []
			: buildShoppingList(
					dishes,
					await loadRecipes(familyId, dishes),
					camp.headcount,
					camp.dietGroups,
					context
				);
	return { hasHeadcount: camp.headcount !== null, hasDishes: dishes.length > 0, lines };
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
