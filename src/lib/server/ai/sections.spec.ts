import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AiQuotaExceededError } from '#lib/server/ai/errors.ts';

const { env, assertGeminiQuota, recordAiUsage } = vi.hoisted(() => ({
	env: {} as { GEMINI_API_KEY?: string; GEMINI_BASE_URL?: string },
	assertGeminiQuota: vi.fn(),
	recordAiUsage: vi.fn()
}));

// Getters, so each test's values are what the module reads at call time.
vi.mock('$app/env/private', () => ({
	get GEMINI_API_KEY() {
		return env.GEMINI_API_KEY;
	},
	get GEMINI_BASE_URL() {
		return env.GEMINI_BASE_URL;
	}
}));
vi.mock('#lib/server/ai/budget.ts', () => ({ assertGeminiQuota, recordAiUsage }));

const { classifyIngredients } = await import('#lib/server/ai/sections.ts');

describe('classifyIngredients', () => {
	const fetchMock = vi.fn();

	const answer = (body: unknown, status = 200) =>
		fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));

	beforeEach(() => {
		env.GEMINI_API_KEY = 'test-key';
		env.GEMINI_BASE_URL = undefined;
		fetchMock.mockReset();
		assertGeminiQuota.mockReset();
		recordAiUsage.mockReset();
		vi.stubGlobal('fetch', fetchMock);
	});

	afterEach(() => vi.unstubAllGlobals());

	it('asks one question per name in one request, and maps the answers back', async () => {
		answer({
			answers: { i0: { type: 'choice', choice: 'dairy_eggs' }, i1: { choice: 'cheese_deli' } },
			usage: { total_input_tokens: 420 }
		});
		const result = await classifyIngredients(['crème fraîche', 'say "cheese"'], 'cook');
		expect([...result]).toEqual([
			['crème fraîche', 'dairy_eggs'],
			['say "cheese"', 'cheese_deli']
		]);

		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, init] = fetchMock.mock.calls[0];
		expect(String(url)).toBe('https://generativelanguage.googleapis.com/v1beta/decisions');
		expect(init.headers['x-goog-api-key']).toBe('test-key');
		const body = JSON.parse(init.body);
		expect(body.model).toBe('gemini-decision-1');
		expect(Object.keys(body.questions)).toEqual(['i0', 'i1']);
		expect(body.questions.i0).toMatchObject({
			type: 'choice',
			criteria: { frozen: '', other: '' }
		});
		expect(body.questions.i0.instructions).toContain('"crème fraîche"');
		expect(recordAiUsage).toHaveBeenCalledExactlyOnceWith({
			userId: 'cook',
			backend: 'gemini',
			tier: 'decision',
			model: 'gemini-decision-1',
			promptTokens: 420,
			costUsd: 0,
			requestCount: 1
		});
	});

	it('leaves out a name with an unknown or missing answer', async () => {
		answer({ answers: { i0: { choice: 'garden' }, i2: { choice: 'fish' } } });
		expect([...(await classifyIngredients(['a', 'b', 'c'], 'cook'))]).toEqual([['c', 'fish']]);
	});

	it.each([
		['an HTTP error', () => answer({ error: { message: 'overloaded' } }, 503), 'bad_status'],
		[
			'a timeout',
			() => fetchMock.mockRejectedValue(new DOMException('', 'TimeoutError')),
			'unreachable'
		],
		['an answer of another shape', () => answer({ nope: true }), 'malformed_response']
	])('turns %s into an AiProviderError and still books the request', async (_, setUp, kind) => {
		setUp();
		await expect(classifyIngredients(['a'], 'cook')).rejects.toMatchObject({ kind });
		expect(recordAiUsage).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ backend: 'gemini', requestCount: 1 })
		);
	});

	it('asks nothing without a key or once the day’s quota is spent', async () => {
		assertGeminiQuota.mockRejectedValue(new AiQuotaExceededError('shared', null));
		await expect(classifyIngredients(['a'], 'cook')).rejects.toMatchObject({
			kind: 'quota_exceeded'
		});
		env.GEMINI_API_KEY = undefined;
		await expect(classifyIngredients(['a'], 'cook')).rejects.toMatchObject({
			kind: 'not_configured'
		});
		expect(fetchMock).not.toHaveBeenCalled();
		expect(recordAiUsage).not.toHaveBeenCalled();
	});
});
