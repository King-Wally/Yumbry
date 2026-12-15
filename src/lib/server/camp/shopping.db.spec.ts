import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import {
	closeTestDatabase,
	describeDb,
	insertFamily,
	insertRecipe,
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

const { addDish, saveCampSettings } = await import('#lib/server/camp/camp.ts');
const { getShoppingContents } = await import('#lib/server/camp/shopping.ts');

const METRIC = { locale: 'en', unitSystem: 'metric' } as const;
const FRI = '2027-08-13';
const SAT = '2027-08-14';
const SUN = '2027-08-15';

describeDb('shopping list service', () => {
	let familyId: number;

	beforeEach(async () => {
		await resetTestDatabase();
		familyId = await insertFamily();
	});

	afterAll(closeTestDatabase);

	const soup = (family: number) =>
		insertRecipe(family, {
			title: 'Soup',
			servings: 4,
			ingredients: [{ raw: '200 g leeks', amount: 200, unit: 'g', name: 'leeks' }]
		});

	it('adds up the dishes of the chosen days only, gaps included', async () => {
		const id = await soup(familyId);
		await saveCampSettings(familyId, { headcount: 10, groups: [] });
		await addDish(familyId, FRI, 'lunch', id);
		await addDish(familyId, SAT, 'lunch', id);
		await addDish(familyId, SAT, 'dinner', id);
		await addDish(familyId, SUN, 'lunch', id);

		expect(await getShoppingContents(familyId, [FRI, SUN], METRIC)).toEqual({
			hasHeadcount: true,
			hasDishes: true,
			lines: [{ key: 'leeks|mass', name: 'leeks', amount: '1', unit: 'kg', sources: ['Soup'] }]
		});
	});

	it('has no lines until the camp has a headcount', async () => {
		await addDish(familyId, FRI, 'lunch', await soup(familyId));
		expect(await getShoppingContents(familyId, [FRI], METRIC)).toEqual({
			hasHeadcount: false,
			hasDishes: true,
			lines: []
		});
	});

	it("leaves another family's plan out", async () => {
		const otherFamilyId = await insertFamily();
		await addDish(otherFamilyId, FRI, 'lunch', await soup(otherFamilyId));
		await saveCampSettings(familyId, { headcount: 10, groups: [] });
		expect(await getShoppingContents(familyId, [FRI], METRIC)).toEqual({
			hasHeadcount: true,
			hasDishes: false,
			lines: []
		});
	});
});
