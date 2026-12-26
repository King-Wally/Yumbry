import { error, redirect } from '@sveltejs/kit';
import { readerPreferences } from '#lib/server/ai/chat-action.ts';
import {
	MAX_TRANSLATED,
	translateToSwedish,
	TRANSLATE_TIMEOUT_MS
} from '#lib/server/ai/swedish.ts';
import { requireUser } from '#lib/server/auth/guards.ts';
import { MAX_SECTION_NAME, setSection } from '#lib/server/camp/sections.ts';
import { getShoppingContents } from '#lib/server/camp/shopping.ts';
import { formString } from '#lib/server/http/form.ts';
import { failKinded } from '#lib/server/http/kinded-errors.ts';
import { CAMP_DAYS } from '#lib/shared/camp/dates.ts';
import { isShoppingSection } from '#lib/shared/camp/sections.ts';
import type { Actions, PageServerLoad } from './$types';

// The shopping list for the camp days in the query (?day=&day=), picked on the planner.
export const load: PageServerLoad = async (event) => {
	const { user, familyId } = requireUser(event);
	const picked = event.url.searchParams.getAll('day');
	const days = CAMP_DAYS.filter((day) => picked.includes(day));
	if (days.length === 0) redirect(303, '/planner?shopping');
	const sort = event.url.searchParams.get('sort') === 'recipe' ? 'recipe' : 'section';
	return {
		days,
		sort,
		contents: await getShoppingContents(
			{ familyId, userId: user.id },
			days,
			sort,
			readerPreferences(user)
		),
		// Where this browser keeps the list's ticks and extra items.
		marksKey: `yumbry-shopping:${familyId}:${days.join(',')}`
	};
};

export const actions: Actions = {
	/** Puts an ingredient in another section, for every list of the family. */
	move: async (event) => {
		const { familyId } = requireUser(event);
		const data = await event.request.formData();
		const name = formString(data, 'name').trim();
		const section = formString(data, 'section');
		if (!name || name.length > MAX_SECTION_NAME || !isShoppingSection(section)) {
			error(400, 'Invalid section.');
		}
		await setSection(familyId, name, section);
	},

	/** The Swedish names of extra items, which only the browser keeps. */
	translate: async (event) => {
		const { user } = requireUser(event);
		const names = (await event.request.formData()).getAll('name').map(String);
		if (
			names.length === 0 ||
			names.length > MAX_TRANSLATED ||
			names.some((name) => !name.trim() || name.length > MAX_SECTION_NAME)
		) {
			error(400, 'Invalid names.');
		}
		try {
			const signal = AbortSignal.timeout(TRANSLATE_TIMEOUT_MS);
			return { swedish: await translateToSwedish(names, user.id, signal) };
		} catch (err) {
			return failKinded(err);
		}
	}
};
