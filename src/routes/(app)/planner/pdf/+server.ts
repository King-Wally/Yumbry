import { requireUser } from '#lib/server/auth/guards.ts';
import { pdfDownload } from '#lib/server/pdf/response.ts';
import type { RequestHandler } from './$types';

// The planner page as a landscape PDF download.
export const GET: RequestHandler = async (event) => {
	requireUser(event);
	return pdfDownload(event, '/planner', { filename: 'planner.pdf', landscape: true });
};
