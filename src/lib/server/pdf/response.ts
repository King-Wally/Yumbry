import { error, type RequestEvent } from '@sveltejs/kit';
import { kindedError } from '#lib/server/http/kinded-errors.ts';
import { limitClient, pdfLimiter } from '#lib/server/http/rate-limit.ts';
import { PdfError } from '#lib/server/pdf/errors.ts';
import { renderPagePdf } from '#lib/server/pdf/render.ts';

/** The download answer for a PDF endpoint, once the caller has been authorised. A refusal or a
 * renderer failure becomes the app's error page, since the user got here by clicking a link. */
export async function pdfDownload(
	event: RequestEvent,
	path: string,
	options: { filename: string; landscape?: boolean; scale?: number }
): Promise<Response> {
	const limit = limitClient(event, pdfLimiter);
	if (limit.limited) {
		error(429, limit.message);
	}
	try {
		const pdf = await renderPagePdf(event, path, {
			landscape: options.landscape,
			scale: options.scale
		});
		return new Response(pdf, {
			headers: {
				'Content-Type': 'application/pdf',
				'Content-Disposition': `attachment; filename="${options.filename}"`,
				'Cache-Control': 'private, no-store'
			}
		});
	} catch (err) {
		const known = kindedError(err);
		if (!known) throw err;
		if (!(err instanceof PdfError && err.kind === 'not_configured')) console.error('[pdf]', err);
		error(known.status, known.message);
	}
}

/** A file-name-safe version of a title. */
export function slugify(title: string, fallback: string): string {
	return (
		title
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '') || fallback
	);
}
