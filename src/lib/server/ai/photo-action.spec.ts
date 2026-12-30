import type { RequestEvent } from '@sveltejs/kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readEvents } from '#lib/client/event-stream.ts';
import type { SignedIn } from '#lib/server/auth/guards.ts';
import { assertOpenRouterBudget } from '#lib/server/ai/budget.ts';
import { AiProviderError, AiQuotaExceededError } from '#lib/server/ai/errors.ts';
import { chatWithAi } from '#lib/server/ai/provider.ts';
import type { PhotoEvent } from '#lib/shared/ai/photo-events.ts';
import { readPhoto } from './photo-action.ts';

vi.mock('#lib/server/ai/budget.ts', () => ({ assertOpenRouterBudget: vi.fn() }));
vi.mock('#lib/server/ai/provider.ts', () => ({ chatWithAi: vi.fn() }));
vi.mock('#lib/server/ai/web-recipes.ts', () => ({ findWebRecipes: vi.fn() }));
vi.mock('#lib/server/recipes/recipes.ts', () => ({ getRecipeNotes: vi.fn() }));
vi.mock('#lib/server/recipes/tags-categories.ts', () => ({
	listVocabulary: vi.fn(async () => ({ tags: [], categories: [] }))
}));
vi.mock('#lib/server/uploads/image-prep.ts', () => ({
	prepareImageForModel: vi.fn(async () => Buffer.from('jpeg')),
	UnreadableImageError: class extends Error {}
}));

describe('readPhoto', () => {
	const signedIn = { user: { id: 'cook', locale: 'en' }, familyId: 1 } as unknown as SignedIn;

	function post(photo = new File(['pixels'], 'card.jpg', { type: 'image/jpeg' })) {
		const body = new FormData();
		body.set('photo', photo);
		const request = new Request('http://localhost', { method: 'POST', body });
		const event = { request, getClientAddress: () => '127.0.0.1' } as unknown as RequestEvent;
		return { request, response: readPhoto(event, signedIn) };
	}

	const events = async () => Array.fromAsync(readEvents<PhotoEvent>((await post().response).body!));

	const ingredient = (item: string) => ({
		item,
		quantity: 100,
		unit: 'g',
		note: null,
		density_key: 'none'
	});
	const whole = JSON.stringify({
		recipe: {
			title: 'Pie',
			servings: 4,
			ingredients: [ingredient('flour'), ingredient('butter')],
			instructions: ['Bake.']
		},
		reply: 'Read it.'
	});

	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('sends each step once, then the whole recipe', async () => {
		vi.mocked(chatWithAi).mockImplementationOnce(async (_messages, { onText }) => {
			for (let end = 1; end <= whole.length; end++) onText!(whole.slice(0, end));
			return whole;
		});
		const sent = (await events()).map((event) => {
			if (event.type === 'step') return event.step;
			if (event.type === 'error') return event.error.message;
			return `done ${event.draft.ingredients.length}+${event.draft.instructions.length}`;
		});
		expect(sent).toEqual(['ingredients', 'instructions', 'done 2+1']);
	});

	it('explains a photo without a recipe in the words of the model', async () => {
		vi.mocked(chatWithAi).mockResolvedValueOnce('{"recipe": null, "reply": "That is a beach."}');
		expect(await events()).toEqual([
			{ type: 'error', error: { message: 'That is a beach.', kind: 'no_recipe_found' } }
		]);
	});

	it('ends in an error when the model fails', async () => {
		vi.mocked(chatWithAi).mockRejectedValueOnce(new AiProviderError('down', 'unreachable'));
		expect(await events()).toMatchObject([{ type: 'error', error: { kind: 'unreachable' } }]);
	});

	it('refuses on a spent budget before the upload is read', async () => {
		vi.mocked(assertOpenRouterBudget).mockRejectedValueOnce(new AiQuotaExceededError('user', null));
		const { request, response } = post();
		expect((await response).status).toBe(429);
		expect(await (await response).json()).toMatchObject({ kind: 'quota_exceeded', scope: 'user' });
		expect(request.bodyUsed).toBe(false);
	});

	it('refuses a file that is no photo without calling the model', async () => {
		const response = await post(new File(['text'], 'a.txt', { type: 'text/plain' })).response;
		expect(response.status).toBe(400);
		expect(await response.json()).toMatchObject({ kind: 'unsupported_type' });
		expect(chatWithAi).not.toHaveBeenCalled();
	});
});
