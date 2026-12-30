import type { RequestEvent } from '@sveltejs/kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readEvents } from '#lib/client/event-stream.ts';
import type { SignedIn } from '#lib/server/auth/guards.ts';
import { AiProviderError } from '#lib/server/ai/errors.ts';
import { chatWithAi } from '#lib/server/ai/provider.ts';
import { findWebRecipes } from '#lib/server/ai/web-recipes.ts';
import type { ChatEvent } from '#lib/shared/ai/chat-events.ts';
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

describe('chatTurn', () => {
	const signedIn = { user: { id: 'cook', locale: 'nl' }, familyId: 1 } as unknown as SignedIn;

	type State = Extract<ChatEvent, { type: 'done' }>;

	/** Posts `message` the way the page does, with the state the previous turn answered. */
	async function events(message: string, previous?: State): Promise<ChatEvent[]> {
		const body = new FormData();
		body.set('message', message);
		body.set('messages', JSON.stringify(previous?.messages ?? []));
		body.set('current_draft', previous?.draft ? JSON.stringify(previous.draft) : '');
		const event = { request: new Request('http://localhost', { method: 'POST', body }) };
		const response = await chatTurn(event as unknown as RequestEvent, signedIn, 'create');
		return Array.fromAsync(readEvents<ChatEvent>(response.body!));
	}

	async function send(message: string, previous?: State): Promise<State> {
		const last = (await events(message, previous)).at(-1);
		if (last?.type !== 'done') throw new Error('The turn failed.');
		return last;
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
			'cook',
			expect.any(Function)
		);
	});

	it('stops searching once there is a recipe', async () => {
		answer(stew, 'Klaar.');
		const drafted = await send('stoofvlees');
		answer(stew, 'Aangepast.');
		await send('minder zout', drafted);

		expect(findWebRecipes).toHaveBeenCalledTimes(1);
	});

	/** Has the model answer one character at a time. */
	const type = (recipe: unknown) =>
		vi.mocked(chatWithAi).mockImplementationOnce(async (_messages, { onText }) => {
			const raw = JSON.stringify({ recipe, reply: 'Klaar.' });
			for (let end = 1; end <= raw.length; end += 1) onText?.(raw.slice(0, end));
			return raw;
		});
	const { title, ...rest } = stew;
	const fullStew = { title, servings: 4, ...rest };

	it('sends each step once, and a new recipe line by line', async () => {
		vi.mocked(findWebRecipes).mockImplementationOnce(async (_messages, _locale, _user, onStep) => {
			onStep('searching');
			onStep('reading');
			return [];
		});
		type(fullStew);

		const sent = await events('stoofvlees');

		expect(sent.map((event) => (event.type === 'step' ? event.step : event.type))).toEqual([
			'searching',
			'reading',
			'planning',
			'ingredients',
			'draft',
			'draft',
			'instructions',
			'draft',
			'done'
		]);
		const drafts = sent.filter((event) => event.type === 'draft').map((event) => event.draft);
		expect(drafts.map((draft) => draft.ingredients.length)).toEqual([0, 1, 1]);
		expect(drafts.map((draft) => draft.instructions.length)).toEqual([0, 0, 1]);
	});

	it('sends no unfinished version of a recipe being changed', async () => {
		answer(stew, 'Klaar.');
		const drafted = await send('stoofvlees');
		type(fullStew);

		const sent = await events('minder zout', drafted);

		expect(sent.map((event) => event.type)).toEqual(['step', 'step', 'done']);
	});

	it('ends with the error and the transcript when the model or the app fails', async () => {
		const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
		const messages = [{ role: 'user', content: 'stoofvlees' }];

		vi.mocked(chatWithAi).mockRejectedValueOnce(new AiProviderError('down', 'unreachable'));
		expect(await events('stoofvlees')).toEqual([
			{ type: 'error', error: expect.objectContaining({ kind: 'unreachable' }), messages }
		]);
		expect(logged).not.toHaveBeenCalled();

		vi.mocked(chatWithAi).mockRejectedValueOnce(new Error('a bug, with internals'));
		expect(await events('stoofvlees')).toEqual([
			{ type: 'error', error: { message: 'Something went wrong.' }, messages }
		]);
		expect(logged).toHaveBeenCalledOnce();
	});

	it('gives up on an answer that stalls', async () => {
		const limit = new AbortController();
		const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(limit.signal);
		// The SDK ends an aborted stream quietly, with what had arrived.
		vi.mocked(chatWithAi).mockImplementationOnce(async (_messages, { signal }) => {
			const aborted = new Promise((resolve) => signal?.addEventListener('abort', resolve));
			limit.abort();
			await aborted;
			return '{"recipe": {"title": "Sto';
		});

		const last = (await events('stoofvlees')).at(-1);
		timeout.mockRestore();

		expect(last).toMatchObject({ type: 'error', error: { kind: 'malformed_response' } });
	});

	it('finishes the call when the cook leaves', async () => {
		let answered = false;
		vi.mocked(chatWithAi).mockImplementationOnce(async (_messages, { onText }) => {
			await new Promise((resolve) => setTimeout(resolve, 5));
			onText?.(JSON.stringify({ recipe: fullStew }));
			answered = true;
			return JSON.stringify({ recipe: fullStew, reply: 'Klaar.' });
		});
		const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
		const body = new FormData();
		body.set('message', 'stoofvlees');
		const event = { request: new Request('http://localhost', { method: 'POST', body }) };
		const response = await chatTurn(event as unknown as RequestEvent, signedIn, 'create');
		await response.body!.cancel();
		await vi.waitFor(() => expect(answered).toBe(true));
		await new Promise((resolve) => setTimeout(resolve, 5));
		expect(logged).not.toHaveBeenCalled();
	});
});
