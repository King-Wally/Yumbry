import { error } from '@sveltejs/kit';
import { requireUser } from '#lib/server/auth/guards.ts';
import { formString } from '#lib/server/http/form.ts';
import { getCampSettings, getPlan, removeDish } from '#lib/server/camp/camp.ts';
import { parseId } from '#lib/shared/id.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { familyId } = requireUser(event);
	const [settings, dishes] = await Promise.all([getCampSettings(familyId), getPlan(familyId)]);
	return { settings, dishes };
};

export const actions: Actions = {
	remove: async (event) => {
		const { familyId } = requireUser(event);
		// A malformed id and another family's dish are the same 404.
		const dishId = parseId(formString(await event.request.formData(), 'dish'));
		if (dishId === null || !(await removeDish(familyId, dishId))) error(404, 'Not found.');
	}
};
