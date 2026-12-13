import { GOTENBERG_URL } from '$app/env/private';
import type { RequestEvent } from '@sveltejs/kit';
import { PdfError } from '#lib/server/pdf/errors.ts';
import { makeSelfContained } from '#lib/server/pdf/inline.ts';

// PDFs come from Gotenberg (headless Chromium behind an HTTP API, the compose `pdf` sidecar) at
// GOTENBERG_URL; unset means PDF export is off. The sidecar never sees the app or the user's
// session: the app fetches its own printable page with the caller's cookies (`event.fetch`, so the
// page's own guards apply), makes it self-contained and posts that HTML. Chromium prints it with
// the page's `print:` styles, and Gotenberg adds no header or footer, so no date or URL on paper.

const TIMEOUT_MS = 35_000;
// A4 in inches, which is what Gotenberg takes, with a 15 mm margin.
const A4 = { width: 8.27, height: 11.7 };
const MARGIN = 0.6;

/** The PDF of one of the app's own pages (a path such as `/recipes/3/print`), as the signed-in
 * user sees it. */
export async function renderPagePdf(
	event: RequestEvent,
	path: string,
	options: { landscape?: boolean; scale?: number } = {}
): Promise<ArrayBuffer> {
	if (!GOTENBERG_URL) throw new PdfError('GOTENBERG_URL is not set.', 'not_configured');

	const page = await event.fetch(path);
	if (!page.ok) throw new PdfError(`The page ${path} answered ${page.status}.`, 'render_failed');

	const base = new URL(path, event.url);
	const html = await makeSelfContained(await page.text(), async (href) => {
		const target = new URL(href, base);
		// Only the app's own stylesheets: a link to another origin is left out, never fetched.
		if (target.origin !== event.url.origin) return '';
		// Not event.fetch: built stylesheets are served by adapter-node before Kit, so Kit's own
		// fetch would 404 them. Ask the app's listener on loopback instead.
		let response: Response;
		try {
			response = await fetch(
				`http://127.0.0.1:${process.env.PORT || 3000}${target.pathname}${target.search}`
			);
		} catch (err) {
			throw new PdfError(`The stylesheet ${href} is unreachable.`, 'render_failed', err);
		}
		if (!response.ok) {
			throw new PdfError(`The stylesheet ${href} answered ${response.status}.`, 'render_failed');
		}
		return await response.text();
	});

	const form = new FormData();
	form.append('files', new Blob([html], { type: 'text/html' }), 'index.html');
	form.append('emulatedMediaType', 'print');
	form.append('printBackground', 'true');
	form.append('paperWidth', String(A4.width));
	form.append('paperHeight', String(A4.height));
	form.append('landscape', String(Boolean(options.landscape)));
	if (options.scale) form.append('scale', String(options.scale));
	for (const side of ['Top', 'Bottom', 'Left', 'Right'])
		form.append(`margin${side}`, String(MARGIN));

	let response: Response;
	try {
		response = await fetch(`${GOTENBERG_URL.replace(/\/+$/, '')}/forms/chromium/convert/html`, {
			method: 'POST',
			body: form,
			signal: AbortSignal.timeout(TIMEOUT_MS)
		});
	} catch (err) {
		throw new PdfError('The PDF renderer is unreachable.', 'unreachable', err);
	}
	if (!response.ok) {
		throw new PdfError(`The PDF renderer answered ${response.status}.`, 'render_failed');
	}
	return await response.arrayBuffer();
}
