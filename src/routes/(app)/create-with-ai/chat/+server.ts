import { chatTurn } from '#lib/server/ai/chat-action.ts';
import { requireUser } from '#lib/server/auth/guards.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = (event) => chatTurn(event, requireUser(event), 'create');
