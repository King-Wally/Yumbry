import { fail, redirect } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';
import { recipeNotFound, requireRecipe } from '#lib/server/auth/guards.ts';
import { getCampSettings, plannedUses } from '#lib/server/camp/camp.ts';
import { disableShare, enableShare, shareUrl } from '#lib/server/recipes/share.ts';
import { deleteRecipe, getRecipe } from '#lib/server/recipes/recipes.ts';
import { formatCampDay } from '#lib/shared/camp/dates.ts';
import { portionsForDish } from '#lib/shared/camp/portions.ts';
import { slotLabel } from '#lib/shared/camp/slots.ts';
import { applyVariation } from '#lib/shared/camp/variations.ts';
import { parseIngredientLine } from '#lib/shared/recipe/ingredient-parser.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { recipeId, familyId } = await requireRecipe(event, event.params.id);
	// Null only if the recipe was deleted since requireRecipe looked.
	const [recipe, camp] = await Promise.all([
		getRecipe(recipeId, familyId),
		getCampSettings(familyId)
	]);
	if (!recipe) recipeNotFound();

	// The camp's servings: the main dish for everyone without a variation, each variation for its
	// group. Null while no headcount is set.
	const portions =
		camp.headcount === null
			? null
			: portionsForDish(
					{ recipeId, variationGroupIds: recipe.variations.map((v) => v.diet_group_id) },
					camp.headcount,
					camp.dietGroups
				);
	const servingsFor = (groupId: number | null) =>
		portions?.find((p) => p.dietGroupId === groupId)?.servings ?? null;
	// The switcher's choices: the main dish, then each group with a variation.
	const choices =
		recipe.variations.length === 0
			? []
			: [
					{ groupId: null, name: null, servings: servingsFor(null) },
					...recipe.variations.map((v) => ({
						groupId: v.diet_group_id,
						name: v.group_name,
						servings: servingsFor(v.diet_group_id)
					}))
				];

	const selected = recipe.variations.find(
		(v) => String(v.diet_group_id) === event.url.searchParams.get('variation')
	);
	if (!selected) {
		return {
			recipe,
			shareUrl: shareLink(recipe.share_token),
			choices,
			initialServings: servingsFor(null),
			variation: null
		};
	}

	// The group's version: its own ingredient lines, parsed like a saved recipe's.
	const applied = applyVariation(
		recipe.ingredients.map((i) => i.raw_text),
		selected.changes
	);
	const ingredients = applied.lines.map((line, index) => {
		const parsed = parseIngredientLine(line.text);
		return {
			...parsed,
			amount: parsed.amount === null ? null : String(parsed.amount),
			id: index,
			recipe_id: recipeId,
			sort_order: index
		};
	});
	return {
		recipe: { ...recipe, ingredients },
		shareUrl: shareLink(recipe.share_token),
		choices,
		initialServings: servingsFor(selected.diet_group_id),
		variation: {
			groupId: selected.diet_group_id,
			name: selected.group_name,
			note: selected.note,
			lines: applied.lines,
			stale: applied.stale
		}
	};

	function shareLink(token: string | null) {
		return token ? shareUrl(event.url.origin, token) : null;
	}
};

export const actions: Actions = {
	delete: async (event) => {
		const { recipeId, familyId } = await requireRecipe(event, event.params.id);
		// A planned recipe stays until the cook takes it out of the planner.
		const uses = await plannedUses(familyId, recipeId);
		if (uses.length > 0) {
			const places = uses
				.map(({ date, slot }) => `${formatCampDay(date, getLocale())} – ${slotLabel(slot)}`)
				.join(', ');
			return fail(409, { deleteError: m.recipes_detail_delete_planned({ places }) });
		}
		if (!(await deleteRecipe(recipeId, familyId))) recipeNotFound();
		redirect(303, '/');
	},
	// Idempotent: an already shared recipe keeps its link. The reloaded page shows it.
	share: async (event) => {
		const { recipeId, familyId } = await requireRecipe(event, event.params.id);
		if ((await enableShare(recipeId, familyId)) === null) recipeNotFound();
	},
	unshare: async (event) => {
		const { recipeId, familyId } = await requireRecipe(event, event.params.id);
		if (!(await disableShare(recipeId, familyId))) recipeNotFound();
	}
};
