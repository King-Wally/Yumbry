// A recipe as the camp cooks it: each diet group's variation with the portions it must make, and
// how much of each main line the groups that change it leave for everyone else.
import { DEFAULT_DIET_ICON, type DietIconKey } from '#lib/shared/camp/icons.ts';
import { portionsForDish, type DietGroup } from '#lib/shared/camp/portions.ts';
import {
	applyVariation,
	type VariationChange,
	type VariationLine
} from '#lib/shared/camp/variations.ts';
import type { Ingredient, RecipeDetail } from '#lib/shared/recipe/dto.ts';
import { parseIngredientLine } from '#lib/shared/recipe/ingredient-parser.ts';

/** A diet group's variation of the recipe. */
export interface RecipeVariant {
	groupId: number;
	name: string;
	icon: DietIconKey;
	/** The group's portions; null while no headcount is set. */
	servings: number | null;
	/** The group's own ingredient lines; index for index the same as `lines`. */
	ingredients: Ingredient[];
	lines: VariationLine[];
	/** Indexes of the main lines this variation leaves out. */
	removed: number[];
	stale: VariationChange[];
}

/** Each variation in the groups' order. */
export function recipeVariants(
	recipe: Pick<RecipeDetail, 'id' | 'ingredients' | 'variations'>,
	headcount: number | null,
	dietGroups: readonly DietGroup[]
): RecipeVariant[] {
	const portions =
		headcount === null
			? null
			: portionsForDish(
					{ recipeId: recipe.id, variationGroupIds: recipe.variations.map((v) => v.diet_group_id) },
					headcount,
					dietGroups
				);

	return recipe.variations.map((variation) => {
		const applied = applyVariation(
			recipe.ingredients.map((i) => i.raw_text),
			variation.changes
		);
		// The group's own ingredient lines, parsed like a saved recipe's.
		const ingredients = applied.lines.map((line, index) => {
			const parsed = parseIngredientLine(line.text);
			return {
				...parsed,
				amount: parsed.amount === null ? null : String(parsed.amount),
				id: index,
				recipe_id: recipe.id,
				sort_order: index
			};
		});
		return {
			groupId: variation.diet_group_id,
			name: variation.group_name,
			icon:
				dietGroups.find((group) => group.id === variation.diet_group_id)?.icon ?? DEFAULT_DIET_ICON,
			servings: portions?.find((p) => p.dietGroupId === variation.diet_group_id)?.servings ?? null,
			ingredients,
			lines: applied.lines,
			removed: applied.removed,
			stale: applied.stale
		};
	});
}

/** The variant's part of the camp; 1 without a headcount, so it scales like the main lines. */
export function variantShare(
	variant: Pick<RecipeVariant, 'servings'>,
	campServings: number | null
): number {
	return variant.servings !== null && campServings ? variant.servings / campServings : 1;
}

/** Per main line, the part of the camp that still eats it: everyone but the groups that swap or
 * leave it out. All 1 without a headcount, since the groups' sizes are then unknown. */
export function mainLineShares(
	mainCount: number,
	variants: readonly Pick<RecipeVariant, 'servings' | 'lines' | 'removed'>[],
	campServings: number | null
): number[] {
	return Array.from({ length: mainCount }, (_, index) => {
		if (!campServings) return 1;
		const changed = variants.filter(
			(v) => v.removed.includes(index) || v.lines.some((line) => line.mainIndex === index)
		);
		const share = changed.reduce((sum, v) => sum + (v.servings ?? 0) / campServings, 0);
		return Math.max(0, 1 - share);
	});
}
