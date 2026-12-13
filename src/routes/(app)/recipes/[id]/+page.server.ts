import { fail, redirect } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';
import { recipeNotFound, requireRecipe } from '#lib/server/auth/guards.ts';
import { getCampSettings, plannedUses } from '#lib/server/camp/camp.ts';
import { disableShare, enableShare, shareUrl } from '#lib/server/recipes/share.ts';
import { deleteRecipe, getRecipe } from '#lib/server/recipes/recipes.ts';
import { formatCampDay } from '#lib/shared/camp/dates.ts';
import { recipeVariants } from '#lib/shared/camp/parts.ts';
import { slotLabel } from '#lib/shared/camp/slots.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { recipeId, familyId } = await requireRecipe(event, event.params.id);
	// Null only if the recipe was deleted since requireRecipe looked.
	const [recipe, camp] = await Promise.all([
		getRecipe(recipeId, familyId),
		getCampSettings(familyId)
	]);
	if (!recipe) recipeNotFound();

	return {
		recipe,
		shareUrl: shareLink(recipe.share_token),
		// The whole camp: the swaps are listed inline, so one list serves everyone.
		initialServings: camp.headcount,
		// Each diet group's swaps, shown under the main lines they replace.
		variants: recipeVariants(recipe, camp.headcount, camp.dietGroups)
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
