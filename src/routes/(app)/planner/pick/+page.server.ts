import { error, redirect } from '@sveltejs/kit';
import { requireUser } from '#lib/server/auth/guards.ts';
import { formString } from '#lib/server/http/form.ts';
import { addDish } from '#lib/server/camp/camp.ts';
import { listRecipes } from '#lib/server/recipes/recipes.ts';
import { isCampDay } from '#lib/shared/camp/dates.ts';
import { parseId } from '#lib/shared/id.ts';
import { isMealSlot } from '#lib/shared/camp/slots.ts';
import type { Actions, PageServerLoad } from './$types';

// Picks a recipe for a new dish in a slot (?date=&slot=). The target travels in the query, and in
// hidden fields of the search and pick forms.

function resolveTarget(get: (key: string) => string | null) {
	const date = get('date');
	const slot = get('slot');
	if (isCampDay(date) && isMealSlot(slot)) return { date, slot };
	error(404, 'Not found.');
}

export const load: PageServerLoad = async (event) => {
	const { familyId } = requireUser(event);
	const params = event.url.searchParams;
	const search = params.get('search') ?? '';
	const target = resolveTarget((key) => params.get(key));
	const recipes = await listRecipes(familyId, { search });
	return { target, search, recipes: recipes.map(({ id, title }) => ({ id, title })) };
};

export const actions: Actions = {
	pick: async (event) => {
		const { familyId } = requireUser(event);
		const data = await event.request.formData();
		const target = resolveTarget((key) => formString(data, key) || null);
		const recipeId = parseId(formString(data, 'recipe'));
		if (recipeId === null || !(await addDish(familyId, target.date, target.slot, recipeId)))
			error(404, 'Not found.');
		redirect(303, `/planner#${target.date}`);
	}
};
