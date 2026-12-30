import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chatWithAi } from '#lib/server/ai/provider.ts';
import { safeFetchHtml } from '#lib/server/url-import/safe-fetch.ts';
import type { SupportedLocale } from '#lib/shared/i18n/locale.ts';

const { env } = vi.hoisted(() => ({ env: {} as { SEARXNG_URL?: string } }));

vi.mock('$app/env/private', () => ({
	get SEARXNG_URL() {
		return env.SEARXNG_URL;
	}
}));
vi.mock('#lib/server/url-import/safe-fetch.ts', () => ({ safeFetchHtml: vi.fn() }));

vi.mock('#lib/server/ai/provider.ts', () => ({ chatWithAi: vi.fn() }));

const { findWebRecipes } = await import('./web-recipes.ts');

const onStep = vi.fn();

const find = (request: string, locale: SupportedLocale = 'en') =>
	findWebRecipes([{ role: 'user', content: request }], locale, 'cook', onStep);

function page(
	name: string,
	overrides: Record<string, unknown> = {}
): { html: string; contentType: string; finalUrl: string } {
	const recipe = {
		'@type': 'Recipe',
		name,
		recipeYield: '4',
		recipeIngredient: ['1 kg beef'],
		recipeInstructions: ['Simmer.'],
		...overrides
	};
	return {
		html: `<script type="application/ld+json">${JSON.stringify(recipe)}</script>`,
		contentType: 'text/html',
		finalUrl: 'https://example.com'
	};
}

function stubSearch(urls: string[], status = 200) {
	const fetchMock = vi.fn<(url: string) => Promise<Response>>(async () =>
		Response.json({ results: urls.map((url) => ({ url })), unresponsive_engines: [] }, { status })
	);
	vi.stubGlobal('fetch', fetchMock);
	return fetchMock;
}

describe('findWebRecipes', () => {
	beforeEach(() => {
		env.SEARXNG_URL = 'http://searxng:8080/';
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		vi.mocked(safeFetchHtml).mockReset();
		onStep.mockClear();
		vi.mocked(chatWithAi).mockReset().mockResolvedValue('{"query": "a recipe", "language": "en"}');
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it('searches for the model’s query, in the language it chose', async () => {
		const fetchMock = stubSearch([]);
		vi.mocked(chatWithAi).mockResolvedValue(
			'{"query": "authentic pad thai recipe", "language": "en"}'
		);

		await find('een authentiek pad thai recept', 'nl');

		expect(fetchMock.mock.calls[0][0]).toBe(
			'http://searxng:8080/search?q=authentic+pad+thai+recipe&format=json&language=en'
		);
		expect(chatWithAi).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({ userId: 'cook', tier: 'medium', signal: expect.any(AbortSignal) })
		);
	});

	it('does not search when the cook has not named any food', async () => {
		const fetchMock = stubSearch(['https://a.test']);
		vi.mocked(chatWithAi).mockResolvedValue('{"query": null, "language": "en"}');

		expect(await find('hello')).toEqual([]);
		expect(fetchMock).not.toHaveBeenCalled();
		expect(onStep).not.toHaveBeenCalled();
	});

	it.each([
		['fails', () => Promise.reject(new Error('timed out'))],
		['answers nonsense', () => Promise.resolve('Sure!')]
	])('searches for the cook’s own words when the model %s', async (_, answer) => {
		const fetchMock = stubSearch([]);
		vi.mocked(chatWithAi).mockImplementation(answer);

		await findWebRecipes(
			[
				{ role: 'user', content: 'stoofvlees' },
				{ role: 'assistant', content: 'Er ging iets mis.' },
				{ role: 'user', content: 'opnieuw' }
			],
			'nl',
			'cook',
			onStep
		);

		expect(fetchMock.mock.calls[0][0]).toBe(
			'http://searxng:8080/search?q=stoofvlees+opnieuw+recept&format=json&language=nl'
		);
	});

	it('keeps the latest words when the cook’s own are too long to search for', async () => {
		const fetchMock = stubSearch([]);
		vi.mocked(chatWithAi).mockRejectedValue(new Error('timed out'));

		await findWebRecipes(
			[
				{ role: 'user', content: 'pancakes '.repeat(30) },
				{ role: 'user', content: 'never mind, make lasagne' }
			],
			'en',
			'cook',
			onStep
		);

		expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get('q')).toMatch(
			/never mind, make lasagne recipe$/
		);
	});

	it('goes on with what it has when a page outlasts the time limit', async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		stubSearch(['https://a.test', 'https://stuck.test']);
		vi.mocked(safeFetchHtml).mockImplementation((url) =>
			url === 'https://stuck.test' ? new Promise(() => {}) : Promise.resolve(page(url))
		);

		const recipes = find('soup');
		await vi.waitFor(() => expect(safeFetchHtml).toHaveBeenCalledTimes(2));
		await vi.advanceTimersByTimeAsync(6_000);

		expect(await recipes).toHaveLength(1);
	});

	it('does not wait for a slow page once it has four recipes', async () => {
		stubSearch(['https://slow.test', ...[1, 2, 3, 4].map((index) => `https://${index}.test`)]);
		vi.mocked(safeFetchHtml).mockImplementation((url) =>
			url === 'https://slow.test' ? new Promise(() => {}) : Promise.resolve(page(url))
		);

		expect(await find('soup')).toHaveLength(4);
	});

	it('skips pages it cannot use', async () => {
		stubSearch(['https://a.test', 'https://b.test', 'https://c.test']);
		vi.mocked(safeFetchHtml)
			.mockResolvedValueOnce(page('Stoofvlees'))
			.mockRejectedValueOnce(new Error('blocked'))
			.mockResolvedValueOnce({ ...page(''), html: '<p>No recipe here.</p>' });

		expect(await find('stoofvlees', 'nl')).toEqual([
			{ title: 'Stoofvlees', servings: 4, ingredients: ['1 kg beef'], instructions: ['Simmer.'] }
		]);
		expect(onStep.mock.calls).toEqual([['searching'], ['reading']]);
	});

	it('opens at most ten pages and keeps at most four recipes', async () => {
		stubSearch(Array.from({ length: 12 }, (_, index) => `https://${index}.test`));
		vi.mocked(safeFetchHtml).mockImplementation(async (url) => page(url));

		const recipes = await find('soup');

		expect(safeFetchHtml).toHaveBeenCalledTimes(10);
		expect(recipes.map((recipe) => recipe.title)).toEqual([
			'https://0.test',
			'https://1.test',
			'https://2.test',
			'https://3.test'
		]);
	});

	it('skips a recipe without ingredients, so it takes no slot', async () => {
		stubSearch(['https://a.test', 'https://b.test']);
		vi.mocked(safeFetchHtml)
			.mockResolvedValueOnce(page('Empty', { recipeIngredient: [] }))
			.mockResolvedValueOnce(page('Full'));

		const recipes = await find('soup');
		expect(recipes.map((recipe) => recipe.title)).toEqual(['Full']);
	});

	it('leaves the servings open when the page does not give them', async () => {
		stubSearch(['https://a.test', 'https://b.test']);
		vi.mocked(safeFetchHtml)
			.mockResolvedValueOnce(page('No yield', { recipeYield: undefined }))
			.mockResolvedValueOnce(page('Bread', { recipeYield: '1 loaf' }));

		const recipes = await find('bread');
		expect(recipes.map((recipe) => recipe.servings)).toEqual([null, null]);
	});

	it('returns nothing when the search fails', async () => {
		stubSearch([], 403);
		expect(await find('soup')).toEqual([]);

		vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
		expect(await find('soup')).toEqual([]);

		vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>')));
		expect(await find('soup')).toEqual([]);
	});

	it('does not search without SEARXNG_URL', async () => {
		env.SEARXNG_URL = undefined;
		const fetchMock = stubSearch(['https://a.test']);

		expect(await find('soup')).toEqual([]);
		expect(fetchMock).not.toHaveBeenCalled();
		expect(chatWithAi).not.toHaveBeenCalled();
	});
});
