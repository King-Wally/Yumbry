import { error, fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages.js';
import { requireUser } from '#lib/server/auth/guards.ts';
import { formString } from '#lib/server/http/form.ts';
import { getDish, setPrep } from '#lib/server/camp/camp.ts';
import { parsePrep, type PrepError } from '#lib/shared/camp/prep.ts';
import { parseId } from '#lib/shared/id.ts';
import type { Actions, PageServerLoad } from './$types';

// Sets or clears a planned dish's prep reminder (?dish=). The forms post to `?dish=…&/save`, so a
// submit made before hydration renders this page again with its dish.

/** The family's dish, or 404: a malformed id and another family's dish are the same. */
async function dishOf(event: RequestEvent) {
	const { familyId } = requireUser(event);
	const dishId = parseId(event.url.searchParams.get('dish'));
	const dish = dishId === null ? null : await getDish(familyId, dishId);
	if (!dish) error(404, 'Not found.');
	return { familyId, dish };
}

export const load: PageServerLoad = async (event) => {
	const { dish } = await dishOf(event);
	return { dish };
};

const ERROR_MESSAGES: Record<PrepError, () => string> = {
	days_invalid: m.planner_prep_error_days,
	note_required: m.planner_prep_error_note
};

export const actions: Actions = {
	save: async (event) => {
		const { familyId, dish } = await dishOf(event);
		const data = await event.request.formData();
		const values = { daysBefore: formString(data, 'days_before'), note: formString(data, 'note') };
		const parsed = parsePrep(values);
		// The submitted values come back so a submit made before hydration keeps what was typed.
		if ('error' in parsed) return fail(400, { values, error: ERROR_MESSAGES[parsed.error]() });
		if (!(await setPrep(familyId, dish.id, parsed.prep))) error(404, 'Not found.');
		redirect(303, `/planner#${dish.date}`);
	},
	clear: async (event) => {
		const { familyId, dish } = await dishOf(event);
		await setPrep(familyId, dish.id, null);
		redirect(303, `/planner#${dish.date}`);
	}
};
