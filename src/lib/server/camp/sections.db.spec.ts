import { afterAll, beforeEach, expect, it, vi } from 'vitest';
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

const classifyIngredients = vi.hoisted(() => vi.fn());
vi.mock('#lib/server/ai/sections.ts', () => ({ classifyIngredients }));

const { MAX_SECTION_NAME, sectionsFor, setSection } = await import('#lib/server/camp/sections.ts');

describeDb('ingredient sections', () => {
	let familyId: number;

	beforeEach(async () => {
		await resetTestDatabase();
		familyId = await insertFamily();
		classifyIngredients
			.mockReset()
			.mockImplementation(async (names: string[]) => new Map(names.map((n) => [n, 'produce'])));
	});

	afterAll(closeTestDatabase);

	const sections = async (names: string[], family = familyId) =>
		Object.fromEntries(await sectionsFor(family, 'cook', names));

	it('asks about each name once, however it is written', async () => {
		expect(await sections(['Leek', ' leek '])).toEqual({ leek: 'produce' });
		expect(await sections(['LEEK', 'kale'])).toEqual({ leek: 'produce', kale: 'produce' });
		expect(await sections(['leek', 'kale'])).toEqual({ leek: 'produce', kale: 'produce' });
		expect(classifyIngredients.mock.calls).toEqual([
			[['leek'], 'cook'],
			[['kale'], 'cook']
		]);
	});

	it('keeps a section picked by hand, before or after the model decided', async () => {
		await setSection(familyId, 'Peas', 'frozen');
		await sections(['leek']);
		await setSection(familyId, 'leek', 'other');
		expect(await sections(['peas', 'leek'])).toEqual({ peas: 'frozen', leek: 'other' });
		expect(classifyIngredients).toHaveBeenCalledTimes(1);
	});

	it('does not overwrite a section picked while the model was deciding', async () => {
		classifyIngredients.mockImplementationOnce(async () => {
			await setSection(familyId, 'peas', 'frozen');
			return new Map([['peas', 'produce']]);
		});
		await sections(['peas']);
		expect(await sections(['peas'])).toEqual({ peas: 'frozen' });
	});

	it('keeps families apart', async () => {
		const otherFamilyId = await insertFamily();
		await setSection(familyId, 'peas', 'frozen');
		expect(await sections(['peas'], otherFamilyId)).toEqual({ peas: 'produce' });
		expect(await sections(['peas'])).toEqual({ peas: 'frozen' });
	});

	it('returns what is known when the model fails, and asks again next time', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		await setSection(familyId, 'peas', 'frozen');
		classifyIngredients.mockRejectedValueOnce(new AiProviderError('down', 'unreachable'));
		expect(await sections(['peas', 'leek'])).toEqual({ peas: 'frozen' });
		expect(await sections(['peas', 'leek'])).toEqual({ peas: 'frozen', leek: 'produce' });
	});

	it('leaves out a name too long to store', async () => {
		expect(await sections(['x'.repeat(MAX_SECTION_NAME + 1)])).toEqual({});
		expect(classifyIngredients).not.toHaveBeenCalled();
	});

	it('does not hide other errors', async () => {
		classifyIngredients.mockRejectedValueOnce(new Error('bug'));
		await expect(sections(['leek'])).rejects.toThrow('bug');
	});
});
