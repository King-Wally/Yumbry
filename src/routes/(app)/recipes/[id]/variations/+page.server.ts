import { recipeNotFound, requireRecipe } from '#lib/server/auth/guards.ts';
import { getCampSettings } from '#lib/server/camp/camp.ts';
import { getRecipe, saveVariations } from '#lib/server/recipes/recipes.ts';
import {
	applyVariation,
	parseVariations,
	variationsFromFormData
} from '#lib/shared/camp/variations.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { recipeId, familyId } = await requireRecipe(event, event.params.id);
	const [recipe, camp] = await Promise.all([
		getRecipe(recipeId, familyId),
		getCampSettings(familyId)
	]);
	// Null only if the recipe was deleted since requireRecipe looked.
	if (!recipe) recipeNotFound();
	const lines = recipe.ingredients.map((i) => i.raw_text);
	return {
		recipeId,
		title: recipe.title,
		servings: recipe.servings,
		lines,
		groups: camp.dietGroups.map((group) => {
			const variation = recipe.variations.find((v) => v.diet_group_id === group.id);
			const changes = variation?.changes ?? [];
			return {
				id: group.id,
				name: group.name,
				count: group.count,
				note: variation?.note ?? '',
				changes,
				stale: applyVariation(lines, changes).stale
			};
		})
	};
};

export const actions: Actions = {
	save: async (event) => {
		const { recipeId, familyId } = await requireRecipe(event, event.params.id);
		const input = parseVariations(variationsFromFormData(await event.request.formData()));
		if (!(await saveVariations(recipeId, familyId, input))) recipeNotFound();
		return { saved: true };
	}
};
