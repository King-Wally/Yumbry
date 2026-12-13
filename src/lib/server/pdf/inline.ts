const SCRIPT = /<script\b[\s\S]*?<\/script>/gi;
const LINK = /<link\b[^>]*>/gi;

function attribute(tag: string, name: string): string | null {
	return (
		tag
			.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'))
			?.slice(1)
			.find(Boolean) ?? null
	);
}

/** Turns a server-rendered page into one file the PDF renderer can print on its own: every
 * stylesheet link becomes a `<style>` (fetched through `loadCss`, given the link's href as the page
 * wrote it), and scripts and every other link (preloads, icons, the manifest) are dropped. The
 * renderer runs with JavaScript off and no network, and the app's fonts are system fonts. */
export async function makeSelfContained(
	html: string,
	loadCss: (href: string) => Promise<string>
): Promise<string> {
	const stylesheets = new Map<string, Promise<string>>();
	for (const tag of html.match(LINK) ?? []) {
		const href = attribute(tag, 'href');
		if (href && attribute(tag, 'rel')?.toLowerCase() === 'stylesheet' && !stylesheets.has(tag)) {
			stylesheets.set(tag, loadCss(href));
		}
	}
	const css = new Map<string, string>();
	for (const [tag, text] of stylesheets) css.set(tag, await text);

	return html
		.replace(SCRIPT, '')
		.replace(LINK, (tag) =>
			css.has(tag) ? `<style>${css.get(tag)!.replaceAll('</style', '<\\/style')}</style>` : ''
		);
}
