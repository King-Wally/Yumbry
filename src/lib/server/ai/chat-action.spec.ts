import type { RequestEvent } from '@sveltejs/kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SignedIn } from '#lib/server/auth/guards.ts';
import { chatWithAi } from '#lib/server/ai/provider.ts';
import { findWebRecipes } from '#lib/server/ai/web-recipes.ts';
import { chatTier, chatTurn } from './chat-action.ts';

vi.mock('#lib/server/ai/budget.ts', () => ({ assertOpenRouterBudget: vi.fn() }));
vi.mock('#lib/server/ai/provider.ts', () => ({ chatWithAi: vi.fn() }));
vi.mock('#lib/server/ai/web-recipes.ts', () => ({ findWebRecipes: vi.fn(async () => []) }));
vi.mock('#lib/server/recipes/recipes.ts', () => ({ getRecipeNotes: vi.fn() }));
vi.mock('#lib/server/recipes/tags-categories.ts', () => ({
	listVocabulary: vi.fn(async () => ({ tags: [], categories: [] }))
}));

describe('chatTier', () => {
	it('uses the big model only for the first turn of a new recipe', () => {
		expect(chatTier('create', 1)).toBe('big');
		expect(chatTier('create', 3)).toBe('medium');
		expect(chatTier('improve', 1)).toBe('medium');
	});
});

describe('chatTurn web search', () => {
	const signedIn = { user: { id: 'cook', locale: 'nl' }, familyId: 1 } as unknown as SignedIn;

	/** Posts `message` the way the page does, with the state the previous turn answered. */
	async function send(message: string, previous?: { messages: unknown; draft: unknown }) {
		const body = new FormData();
		body.set('message', message);
		body.set('messages', JSON.stringify(previous?.messages ?? []));
		body.set('current_draft', previous?.draft ? JSON.stringify(previous.draft) : '');
		const event = { request: new Request('http://localhost', { method: 'POST', body }) };
		const result = await chatTurn(event as unknown as RequestEvent, signedIn, 'create');
		if (!('draft' in result)) throw new Error('The turn failed.');
		return result;
	}

	const answer = (recipe: unknown, reply: string) =>
		vi.mocked(chatWithAi).mockResolvedValueOnce(JSON.stringify({ recipe, reply }));
	const stew = {
		title: 'Stoofvlees',
		ingredients: [
			{ item: 'rundvlees', quantity: 1000, unit: 'g', note: null, density_key: 'none' }
		],
		instructions: ['Laat sudderen.']
	};

	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('still searches after small talk, with the whole conversation', async () => {
		answer(null, 'Hallo! Wat wil je koken?');
		const greeted = await send('hallo');
		answer(stew, 'Klaar.');
		await send('stoofvlees', greeted);

		expect(findWebRecipes).toHaveBeenLastCalledWith(
			[
				{ role: 'user', content: 'hallo' },
				{ role: 'assistant', content: 'Hallo! Wat wil je koken?' },
				{ role: 'user', content: 'stoofvlees' }
			],
			'nl',
			'cook'
		);
	});

	it('stops searching once there is a recipe', async () => {
		answer(stew, 'Klaar.');
		const drafted = await send('stoofvlees');
		answer(stew, 'Aangepast.');
		await send('minder zout', drafted);

		expect(findWebRecipes).toHaveBeenCalledTimes(1);
	});
});
