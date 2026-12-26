import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AiProviderError } from '#lib/server/ai/errors.ts';
import {
	closeTestDatabase,
	describeDb,
	insertFamily,
	resetTestDatabase
} from '#lib/server/db/testing.ts';

vi.mock('#lib/server/db/index.ts', async () => {
	const { testDb } = await import('#lib/server/db/testing.ts');
	return {
		get db() {
			return testDb();
		}
	};
});

const translateToSwedish = vi.hoisted(() => vi.fn());
vi.mock('#lib/server/ai/swedish.ts', () => ({
	translateToSwedish,
	MAX_TRANSLATED: 2,
	TRANSLATE_TIMEOUT_MS: 5000
}));
vi.mock('#lib/server/ai/sections.ts', () => ({ classifyIngredients: vi.fn() }));

const { swedishFor } = await import('#lib/server/camp/translations.ts');

describeDb('Swedish ingredient names', () => {
	let familyId: number;

	beforeEach(async () => {
		await resetTestDatabase();
		familyId = await insertFamily();
		translateToSwedish
			.mockReset()
			.mockImplementation(async (names: string[]) => new Map(names.map((n) => [n, `sv ${n}`])));
	});

	afterEach(() => vi.useRealTimers());
	afterAll(closeTestDatabase);

	const swedish = async (names: string[], family = familyId) =>
		Object.fromEntries(await swedishFor(family, 'cook', names));
	const asked = () => translateToSwedish.mock.calls.map(([names]) => names);

	it('asks about each name once, however it is written', async () => {
		expect(await swedish(['Leek', ' leek '])).toEqual({ leek: 'sv leek' });
		expect(await swedish(['LEEK', 'kale'])).toEqual({ leek: 'sv leek', kale: 'sv kale' });
		expect(await swedish(['leek', 'kale'])).toEqual({ leek: 'sv leek', kale: 'sv kale' });
		expect(asked()).toEqual([['leek'], ['kale']]);
	});

	it('keeps families apart', async () => {
		await swedish(['leek']);
		await swedish(['leek'], await insertFamily());
		expect(asked()).toEqual([['leek'], ['leek']]);
	});

	it('keeps the other batches when one fails, and asks for the failed one again after a minute', async () => {
		vi.useFakeTimers({ toFake: ['Date'], now: 0 });
		vi.spyOn(console, 'error').mockImplementation(() => {});
		translateToSwedish.mockRejectedValueOnce(new AiProviderError('slow', 'unreachable'));
		expect(await swedish(['a', 'b', 'c'])).toEqual({ c: 'sv c' });
		vi.setSystemTime(59_999);
		expect(await swedish(['a', 'b', 'c', 'd'])).toEqual({ c: 'sv c' });
		// Another family isn't held up.
		expect(await swedish(['a'], await insertFamily())).toEqual({ a: 'sv a' });
		vi.setSystemTime(60_000);
		expect(await swedish(['a', 'b', 'c'])).toEqual({ a: 'sv a', b: 'sv b', c: 'sv c' });
		expect(asked()).toEqual([['a', 'b'], ['c'], ['a'], ['a', 'b']]);
	});

	it('does not hide other errors', async () => {
		translateToSwedish.mockRejectedValueOnce(new Error('bug'));
		await expect(swedish(['leek'])).rejects.toThrow('bug');
	});
});
