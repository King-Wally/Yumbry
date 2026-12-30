import { readerPreferences, reviewDraft } from '#lib/server/ai/chat-action.ts';
import { requireUser } from '#lib/server/auth/guards.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = (event) => {
	const { user } = requireUser(event);
	return { preferences: readerPreferences(user), fillHeight: true };
};

export const actions: Actions = {
	review: (event) => reviewDraft(event, requireUser(event), null)
};
