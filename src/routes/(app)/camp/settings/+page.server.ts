import { fail } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages.js';
import { requireUser } from '#lib/server/auth/guards.ts';
import { getCampSettings, saveCampSettings } from '#lib/server/camp/camp.ts';
import {
	campSettingsFromFormData,
	parseCampSettings,
	type CampSettingsError
} from '#lib/shared/camp/settings.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { familyId } = requireUser(event);
	return { settings: await getCampSettings(familyId) };
};

const ERROR_MESSAGES: Record<CampSettingsError, () => string> = {
	headcount_invalid: m.camp_settings_error_headcount,
	count_invalid: m.camp_settings_error_count,
	duplicate_name: m.camp_settings_error_duplicate_name,
	counts_exceed_headcount: m.camp_settings_error_counts_exceed
};

export const actions: Actions = {
	save: async (event) => {
		const { familyId } = requireUser(event);
		const values = campSettingsFromFormData(await event.request.formData());
		const parsed = parseCampSettings(values);
		// The submitted values come back so a submit made before hydration keeps what was typed.
		if ('error' in parsed) return fail(400, { values, error: ERROR_MESSAGES[parsed.error]() });
		await saveCampSettings(familyId, parsed.input);
		return { saved: true };
	}
};
