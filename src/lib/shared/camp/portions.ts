// How many portions each part of a planned dish must make. The recipe page, the shopping list and
// the recipe printout all count through here, so they agree.

import type { DietIconKey } from '#lib/shared/camp/icons.ts';

export interface DietGroup {
	id: number;
	name: string;
	count: number;
	icon: DietIconKey;
}

export interface PlannedDishRecipe {
	recipeId: number;
	/** The diet groups the recipe has a variation for. */
	variationGroupIds: readonly number[];
}

export interface Portion {
	recipeId: number;
	servings: number;
	/** The diet group eating its variation; null for the main dish. */
	dietGroupId: number | null;
	dietGroupName: string | null;
}

/**
 * The main dish first, for everyone not in a group with a variation on this recipe, then each
 * variation for its group, in the groups' order. Never below 0.
 */
export function portionsForDish(
	dish: PlannedDishRecipe,
	headcount: number,
	dietGroups: readonly DietGroup[]
): Portion[] {
	const variations: Portion[] = dietGroups
		.filter((group) => dish.variationGroupIds.includes(group.id))
		.map((group) => ({
			recipeId: dish.recipeId,
			servings: group.count,
			dietGroupId: group.id,
			dietGroupName: group.name
		}));
	const varied = variations.reduce((sum, portion) => sum + portion.servings, 0);
	return [
		{
			recipeId: dish.recipeId,
			servings: Math.max(0, headcount - varied),
			dietGroupId: null,
			dietGroupName: null
		},
		...variations
	];
}
