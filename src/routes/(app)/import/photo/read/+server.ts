import { readPhoto } from '#lib/server/ai/photo-action.ts';
import { requireUser } from '#lib/server/auth/guards.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = (event) => readPhoto(event, requireUser(event));
