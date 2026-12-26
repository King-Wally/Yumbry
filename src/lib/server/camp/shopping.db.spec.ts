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

// Every name is produce; the real decisions are sections.db.spec.ts's business.
vi.mock('#lib/server/ai/sections.ts', () => ({
	classifyIngredients: async (names: string[]) => new Map(names.map((name) => [name, 'produce']))
}));
vi.mock('#lib/server/ai/swedish.ts', () => ({
	MAX_TRANSLATED: 50,
	TRANSLATE_TIMEOUT_MS: 5000,
	translateToSwedish: async (names: string[]) => new Map(names.map((name) => [name, `sv ${name}`]))
}));

const { addDish, getPlan, saveCampSettings } = await import('#lib/server/camp/camp.ts');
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

	const contents = (days: string[], sort: 'section' | 'recipe' = 'section') =>
		getShoppingContents({ familyId, userId: 'cook' }, days, sort, METRIC);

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

		const plan = await getPlan(familyId);
		const [fri, sun] = plan.filter((dish) => dish.date !== SAT);
		expect(await contents([FRI, SUN])).toEqual({
			hasHeadcount: true,
			hasDishes: true,
			groups: [
				{
					section: 'produce',
					lines: [
						{
							key: 'leeks|mass',
							name: 'leeks',
							amount: '1',
							unit: 'kg',
							sources: ['Soup'],
							dishIds: [fri.id, sun.id]
						}
					]
				}
			],
			swedish: new Map([['leeks', 'sv leeks']])
		});
	});

	it('by recipe, gives each planned dish its own amounts and leaves out dishes without lines', async () => {
		const id = await soup(familyId);
		await saveCampSettings(familyId, { headcount: 10, groups: [] });
		await addDish(familyId, FRI, 'lunch', id);
		await addDish(familyId, FRI, 'dinner', id);
		await addDish(familyId, FRI, 'snack', await insertRecipe(familyId, { title: 'Surprise' }));

		const { groups, swedish } = await contents([FRI], 'recipe');
		expect(
			groups.map((g) => [g.dish?.title, g.dish?.slot, g.lines.map((l) => `${l.amount} ${l.unit}`)])
		).toEqual([
			['Soup', 'lunch', ['500 g']],
			['Soup', 'dinner', ['500 g']]
		]);
		expect(swedish).toEqual(new Map([['leeks', 'sv leeks']]));
	});

	it('has no lines until the camp has a headcount', async () => {
		await addDish(familyId, FRI, 'lunch', await soup(familyId));
		expect(await contents([FRI])).toEqual({
			hasHeadcount: false,
			hasDishes: true,
			groups: [],
			swedish: new Map()
		});
	});

	it("leaves another family's plan out", async () => {
		const otherFamilyId = await insertFamily();
		await addDish(otherFamilyId, FRI, 'lunch', await soup(otherFamilyId));
		await saveCampSettings(familyId, { headcount: 10, groups: [] });
		expect(await contents([FRI])).toEqual({
			hasHeadcount: true,
			hasDishes: false,
			groups: [],
			swedish: new Map()
		});
	});
});
