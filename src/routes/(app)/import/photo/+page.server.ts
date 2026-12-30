import { reviewDraft } from '#lib/server/ai/chat-action.ts';
import { requireUser } from '#lib/server/auth/guards.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = (event) => {
	requireUser(event);
	return { fillHeight: true };
};

export const actions: Actions = {
	review: (event) => reviewDraft(event, requireUser(event), null, 'photo')
};
