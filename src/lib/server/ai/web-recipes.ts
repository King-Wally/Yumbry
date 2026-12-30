import * as z from 'zod';
import { SEARXNG_URL } from '$app/env/private';
import { chatWithAi } from '#lib/server/ai/provider.ts';
import { safeFetchHtml } from '#lib/server/url-import/safe-fetch.ts';
import { extractRecipeFromHtml } from '#lib/server/url-import/scrape.ts';
import type { AiTextChatMessage, WebRecipe } from '#lib/shared/ai/recipe-draft.ts';
import {
	buildSearchQueryMessages,
	MAX_QUERY_LENGTH,
	parseSearchQuery,
	SEARCH_QUERY_JSON_SCHEMA,
	type RecipeSearch
} from '#lib/shared/ai/search-query.ts';
import type { SupportedLocale } from '#lib/shared/i18n/locale.ts';

const QUERY_TIMEOUT_MS = 3_000;
const SEARCH_TIMEOUT_MS = 8_000;
const PAGE_TIMEOUT_MS = 6_000;
const MAX_PAGES = 10;
const MAX_RECIPES = 4;

const RECIPE_WORD: Record<SupportedLocale, string> = {
	en: 'recipe',
	nl: 'recept',
	fr: 'recette',
	es: 'receta'
};

const SearchResponseSchema = z.object({
	results: z.array(z.object({ url: z.string() })),
	/** `[engine, reason]` pairs: engines that timed out or blocked the search. */
	unresponsive_engines: z.array(z.unknown()).optional()
});

/** What to search for, written by the model, or null when the cook hasn't named any food yet. When
 * the model fails or is slow, the cook's own words, in their language. */
async function writeSearch(
	conversation: readonly AiTextChatMessage[],
	locale: SupportedLocale,
	userId: string
): Promise<RecipeSearch | null> {
	try {
		return parseSearchQuery(
			await chatWithAi(buildSearchQueryMessages(conversation, locale), {
				userId,
				tier: 'medium',
				jsonSchema: SEARCH_QUERY_JSON_SCHEMA,
				signal: AbortSignal.timeout(QUERY_TIMEOUT_MS)
			})
		);
	} catch (err) {
		console.warn('[web-recipes] no query from the model, searching for the request itself:', err);
		// Everything the cook said so far: "try again" alone names no dish. Cut from the front, since
		// later messages override earlier ones.
		const request = conversation
			.filter((turn) => turn.role === 'user')
			.map((turn) => turn.content)
			.join(' ');
		return {
			query: `${request.slice(-MAX_QUERY_LENGTH)} ${RECIPE_WORD[locale]}`,
			language: locale
		};
	}
}

async function searchPages(searxngUrl: string, { query, language }: RecipeSearch) {
	const params = new URLSearchParams({ q: query, format: 'json', language });
	const response = await fetch(`${searxngUrl.replace(/\/+$/, '')}/search?${params}`, {
		signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS)
	});
	if (!response.ok) throw new Error(`SearXNG responded with HTTP ${response.status}.`);

	const { results, unresponsive_engines } = SearchResponseSchema.parse(await response.json());
	if (unresponsive_engines?.length) {
		console.warn('[web-recipes] engines without an answer:', JSON.stringify(unresponsive_engines));
	}
	return results.slice(0, MAX_PAGES).map((result) => result.url);
}

/** The page's recipe, or null: plenty of results block us, time out or hold no recipe data. */
async function readRecipe(url: string): Promise<WebRecipe | null> {
	try {
		const { html } = await safeFetchHtml(url, { timeoutMs: PAGE_TIMEOUT_MS });
		const recipe = extractRecipeFromHtml(html);
		if (recipe.ingredients.length === 0) return null;
		return {
			title: recipe.title,
			// The parser answers 1 when the page doesn't say, or says "1 loaf".
			servings: recipe.servings > 1 ? recipe.servings : null,
			ingredients: recipe.ingredients,
			instructions: recipe.instructions.map((step) => step.text)
		};
	} catch {
		return null;
	}
}

/** The first `MAX_RECIPES` recipes to arrive, so one slow site doesn't hold up the rest. */
async function readRecipes(urls: string[]): Promise<WebRecipe[]> {
	const recipes: WebRecipe[] = [];
	await new Promise<void>((resolve) => {
		// safeFetchHtml's own timeout starts only after the DNS lookup.
		setTimeout(resolve, PAGE_TIMEOUT_MS);
		const reads = urls.map(async (url) => {
			const recipe = await readRecipe(url);
			if (recipe && recipes.push(recipe) === MAX_RECIPES) resolve();
		});
		void Promise.all(reads).then(() => resolve());
	});
	return recipes.slice(0, MAX_RECIPES);
}

/** Published recipes for what the cook asked for, found through SearXNG. Never throws: without
 * `SEARXNG_URL`, or when the search fails, the model writes from what it knows. The caller checks
 * the AI budget first. */
export async function findWebRecipes(
	conversation: readonly AiTextChatMessage[],
	locale: SupportedLocale,
	userId: string,
	onStep: (step: 'searching' | 'reading') => void
): Promise<WebRecipe[]> {
	if (!SEARXNG_URL) return [];
	try {
		const search = await writeSearch(conversation, locale, userId);
		if (!search) return [];
		onStep('searching');
		const pages = await searchPages(SEARXNG_URL, search);
		onStep('reading');
		const recipes = await readRecipes(pages);
		if (recipes.length === 0) console.warn('[web-recipes] no usable recipe among the results');
		return recipes;
	} catch (err) {
		console.warn('[web-recipes] search failed:', err);
		return [];
	}
}
