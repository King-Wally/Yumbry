import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AiQuotaExceededError } from '#lib/server/ai/errors.ts';

const { assertGeminiQuota, chatWithAi } = vi.hoisted(() => ({
	assertGeminiQuota: vi.fn(),
	chatWithAi: vi.fn()
}));
vi.mock('#lib/server/ai/budget.ts', () => ({ assertGeminiQuota }));
vi.mock('#lib/server/ai/provider.ts', () => ({ chatWithAi }));

const { translateToSwedish } = await import('#lib/server/ai/swedish.ts');

describe('translateToSwedish', () => {
	const { signal } = new AbortController();
	const translate = async (names: string[]) => [
		...(await translateToSwedish(names, 'cook', signal))
	];

	beforeEach(() => {
		assertGeminiQuota.mockReset();
		chatWithAi.mockReset();
	});

	it('numbers the names, and maps the answers back', async () => {
		chatWithAi.mockResolvedValue('{"1": "gul lök", "2": " ≈ pepparkakor "}');
		expect(await translate(['ui', 'say "speculaas"'])).toEqual([
			['ui', 'gul lök'],
			['say "speculaas"', '≈ pepparkakor']
		]);

		const [messages, options] = chatWithAi.mock.calls[0];
		expect(JSON.parse(messages.at(-1).content)).toEqual({ '1': 'ui', '2': 'say "speculaas"' });
		expect(options).toMatchObject({ userId: 'cook', tier: 'small' });
		expect(options.signal).toBe(signal);
		expect(options.jsonSchema.schema.required).toEqual(['1', '2']);
	});

	it('leaves out a name with a missing or unusable answer, without shifting the others', async () => {
		chatWithAi.mockResolvedValue(
			JSON.stringify({ 2: '', 3: ['x'], 4: 'x'.repeat(101), 5: 'purjolök' })
		);
		expect(await translate(['a', 'b', 'c', 'd', 'leek'])).toEqual([['leek', 'purjolök']]);
	});

	it.each(['sorry, no', 'null', '["gul lök", "purjolök"]'])(
		'calls %j a malformed answer',
		async (raw) => {
			chatWithAi.mockResolvedValue(raw);
			await expect(translate(['ui'])).rejects.toMatchObject({ kind: 'malformed_response' });
		}
	);

	it('asks nothing once the day’s quota is spent', async () => {
		assertGeminiQuota.mockRejectedValue(new AiQuotaExceededError('shared', null));
		await expect(translate(['ui'])).rejects.toMatchObject({ kind: 'quota_exceeded' });
		expect(chatWithAi).not.toHaveBeenCalled();
	});
});
