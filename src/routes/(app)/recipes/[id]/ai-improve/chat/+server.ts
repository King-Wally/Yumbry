import { chatTurn } from '#lib/server/ai/chat-action.ts';
import { requireRecipe } from '#lib/server/auth/guards.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async (event) =>
	chatTurn(event, await requireRecipe(event, event.params.id), 'improve');
