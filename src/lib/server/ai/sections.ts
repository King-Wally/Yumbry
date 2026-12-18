// Which supermarket section an ingredient is sold in, decided by Gemini's decision model. It has an
// endpoint of its own that answers closed questions with one of the given options, so it doesn't go
// through chatWithAi.
import * as z from 'zod';
import { GEMINI_API_KEY, GEMINI_BASE_URL } from '$app/env/private';
import { assertGeminiQuota, recordAiUsage } from '#lib/server/ai/budget.ts';
import { AiProviderError, parseModelAnswer } from '#lib/server/ai/errors.ts';
import { isShoppingSection, type ShoppingSection } from '#lib/shared/camp/sections.ts';

const MODEL = 'gemini-decision-1';
const DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/';
// The shopping list waits for the answer, and opens without it when it takes longer.
const TIMEOUT_MS = 5000;
// shortcut: at most this many names per call, to stay under the free tier's 50,000 input tokens a
// minute; the next opening of the list decides the rest. Send several calls if lists outgrow it.
const MAX_NAMES = 300;

// What the model chooses from; it reads the keys too.
const SECTIONS: Record<ShoppingSection, string> = {
	produce: 'Fresh fruit, vegetables, potatoes, mushrooms, salad and fresh herbs.',
	bakery: 'Fresh bread, rolls, wraps, cakes and pastries.',
	meat: 'Fresh meat, minced meat, sausages and poultry.',
	fish: 'Fresh or smoked fish and seafood.',
	dairy_eggs: 'Milk, butter, cream, yoghurt, plant-based milk and eggs.',
	cheese_deli: 'Cheese, ham, bacon, cold cuts, olives and fresh spreads.',
	vegetarian: 'Tofu, tempeh, seitan and other meat substitutes.',
	pasta_rice_canned: 'Dry pasta, rice, grains, pulses, and canned or jarred food.',
	herbs_oils_sauces: 'Dried herbs, spices, salt, stock, oil, vinegar, condiments and sauces.',
	baking_breakfast: 'Flour, sugar, yeast, chocolate, nuts, cereal, jam and honey.',
	frozen: 'Food sold frozen, and ice cream.',
	drinks: 'Water, soft drinks, juice, coffee, tea, beer and wine.',
	other: 'Anything outside these sections.'
};

// The descriptions go in the input all questions share: repeated as each question's criteria, they
// would more than double the tokens.
const INPUT = [
	'A cook buys the ingredients of some recipes in a European supermarket. The ingredient names are ' +
		'in Dutch, English, French or Spanish. Preparation words in a name, such as "chopped", do not matter.',
	'The sections of the supermarket:',
	...Object.entries(SECTIONS).map(([section, description]) => `${section}: ${description}`)
].join('\n');

const CRITERIA = Object.fromEntries(Object.keys(SECTIONS).map((section) => [section, '']));

const DecisionsSchema = z.object({
	answers: z.record(z.string(), z.object({ choice: z.string().optional() })),
	usage: z.object({ total_input_tokens: z.number().optional() }).optional()
});

/** The section of each name, billed to `userId` in the usage ledger. A name the model gave no usable
 * answer for is left out. Throws an AiProviderError when the call fails or the day's quota is spent. */
export async function classifyIngredients(
	names: readonly string[],
	userId: string
): Promise<Map<string, ShoppingSection>> {
	if (!GEMINI_API_KEY) throw new AiProviderError('GEMINI_API_KEY is not set.', 'not_configured');
	await assertGeminiQuota();

	const asked = names.slice(0, MAX_NAMES);
	let promptTokens: number | undefined;
	try {
		const { answers, usage } = await requestDecisions(asked, GEMINI_API_KEY);
		promptTokens = usage?.total_input_tokens;
		return new Map(
			asked.flatMap((name, i) => {
				const choice = answers[`i${i}`]?.choice;
				return isShoppingSection(choice) ? [[name, choice]] : [];
			})
		);
	} finally {
		// A failed call spends a request of the daily quota too.
		await recordAiUsage({
			userId,
			backend: 'gemini',
			tier: 'decision',
			model: MODEL,
			promptTokens,
			costUsd: 0,
			requestCount: 1
		});
	}
}

async function requestDecisions(names: readonly string[], apiKey: string) {
	// Question keys must be ASCII and the model never sees them, so the name goes in the question.
	const questions = Object.fromEntries(
		names.map((name, i) => [
			`i${i}`,
			{
				type: 'choice',
				instructions: `In which section of the supermarket is ${JSON.stringify(name)} sold?`,
				criteria: CRITERIA
			}
		])
	);

	let status: number;
	let body: string;
	try {
		const response = await fetch(
			new URL('decisions', GEMINI_BASE_URL?.trim() || DEFAULT_BASE_URL),
			{
				method: 'POST',
				headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
				body: JSON.stringify({ model: MODEL, input: INPUT, questions }),
				signal: AbortSignal.timeout(TIMEOUT_MS)
			}
		);
		status = response.status;
		body = await response.text();
	} catch (err) {
		throw new AiProviderError('Could not reach Gemini.', 'unreachable', err);
	}
	if (status !== 200) {
		throw new AiProviderError(`Gemini responded with HTTP ${status}: ${body}`, 'bad_status');
	}
	return parseModelAnswer(() => DecisionsSchema.parse(JSON.parse(body)));
}
