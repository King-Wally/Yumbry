import { describe, expect, it } from 'vitest';
import { makeSelfContained } from '#lib/server/pdf/inline.ts';

const PAGE = `<!doctype html><html><head>
<link href="../../_app/immutable/assets/0.abc.css" rel="stylesheet">
<link rel="modulepreload" href="/_app/immutable/entry/start.js">
<link rel="manifest" href="/manifest.webmanifest">
<style>p{margin:0}</style>
<script>window.__kit = 1;</script>
</head><body><p>Chili</p><script type="application/json">{"a":1}</script></body></html>`;

describe('makeSelfContained', () => {
	it('inlines stylesheets and drops scripts and other links', async () => {
		const asked: string[] = [];
		const html = await makeSelfContained(PAGE, async (href) => {
			asked.push(href);
			return 'h1{color:#b5603f}';
		});

		expect(asked).toEqual(['../../_app/immutable/assets/0.abc.css']);
		expect(html).toContain('<style>h1{color:#b5603f}</style>');
		expect(html).toContain('<style>p{margin:0}</style>');
		expect(html).toContain('<p>Chili</p>');
		expect(html).not.toMatch(/<script|<link/);
	});

	it("can't be closed early by the stylesheet's own text", async () => {
		const html = await makeSelfContained(PAGE, async () => 'a{}</style><p>x</p>');
		expect(html).not.toContain('</style><p>x');
	});
});
