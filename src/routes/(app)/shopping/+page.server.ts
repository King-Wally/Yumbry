import { redirect } from '@sveltejs/kit';
import { readerPreferences } from '#lib/server/ai/chat-action.ts';
import { requireUser } from '#lib/server/auth/guards.ts';
import { getShoppingContents } from '#lib/server/camp/shopping.ts';
import { CAMP_DAYS } from '#lib/shared/camp/dates.ts';
import type { PageServerLoad } from './$types';

// The shopping list for the camp days in the query (?day=&day=), picked on the planner.
export const load: PageServerLoad = async (event) => {
	const { user, familyId } = requireUser(event);
	const picked = event.url.searchParams.getAll('day');
	const days = CAMP_DAYS.filter((day) => picked.includes(day));
	if (days.length === 0) redirect(303, '/planner?shopping');
	return {
		days,
		contents: await getShoppingContents(familyId, days, readerPreferences(user)),
		// Where this browser keeps the list's ticks and extra items.
		marksKey: `yumbry-shopping:${familyId}:${days.join(',')}`
	};
};
