import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import { families, recipes, recipeVariations, recipeVersions } from '#lib/server/db/schema.ts';
import {
	closeTestDatabase,
	describeDb,
	insertFamily,
	insertRecipe,
	resetTestDatabase,
	testDb
} from '#lib/server/db/testing.ts';

vi.mock('#lib/server/db/index.ts', async () => {
	const { testDb } = await import('#lib/server/db/testing.ts');
	return {
		get db() {
			return testDb();
		}
	};
});

const {
	addDish,
	getCampSettings,
	getDish,
	getPlan,
	plannedUses,
	removeDish,
	saveCampSettings,
	setPrep
} = await import('#lib/server/camp/camp.ts');
const { getRecipe, updateRecipe } = await import('#lib/server/recipes/recipes.ts');
const { listVersions, revertToVersion, snapshotToRecipeBody } =
	await import('#lib/server/recipes/versions.ts');
const { toRecipeSnapshot } = await import('#lib/shared/recipe/snapshot.ts');

/** Saves only the variations: the recipe as it is, through updateRecipe. */
async function saveVariations(
	recipeId: number,
	familyId: number,
	variations: Parameters<typeof updateRecipe>[3]
) {
	const recipe = await getRecipe(recipeId, familyId);
	if (!recipe) return false;
	return updateRecipe(
		recipeId,
		snapshotToRecipeBody(toRecipeSnapshot(recipe)),
		familyId,
		variations
	);
}

const BEANS = { from: '500 g minced beef', to: '400 g kidney beans' };

const DAY = '2027-08-13';

describeDb('camp service', () => {
	let familyId: number;
	let otherFamilyId: number;
	let lasagne: number;
	let chili: number;
	let soup: number;

	beforeEach(async () => {
		await resetTestDatabase();
		familyId = await insertFamily();
		otherFamilyId = await insertFamily();
		lasagne = await insertRecipe(familyId, { title: 'Lasagne' });
		chili = await insertRecipe(familyId, {
			title: 'Chili',
			ingredients: [{ raw: '500 g minced beef' }, { raw: '1 onion' }]
		});
		soup = await insertRecipe(familyId, { title: 'Soup' });
	});

	afterAll(closeTestDatabase);

	async function saveGroups() {
		await saveCampSettings(familyId, {
			headcount: 80,
			groups: [
				{ id: null, name: 'Vegetarians', count: 6, icon: 'leaf' },
				{ id: null, name: 'Gluten-free', count: 2, icon: 'leaf' }
			]
		});
		return (await getCampSettings(familyId)).dietGroups;
	}

	async function titlesIn(slot = 'dinner') {
		return (await getPlan(familyId))
			.filter((d) => d.date === DAY && d.slot === slot)
			.map((d) => d.title);
	}

	it('has no headcount and no groups before the first save', async () => {
		expect(await getCampSettings(familyId)).toEqual({ headcount: null, dietGroups: [] });
	});

	it('saves the headcount and syncs the groups: update, insert, delete and reorder', async () => {
		const [veg, gf] = await saveGroups();
		await saveCampSettings(familyId, {
			headcount: 90,
			groups: [
				{ id: null, name: 'Vegan', count: 3, icon: 'leaf' },
				{ id: veg.id, name: 'Veggies', count: 7, icon: 'leaf' }
			]
		});
		const settings = await getCampSettings(familyId);
		expect(settings.headcount).toBe(90);
		expect(settings.dietGroups.map((g) => [g.name, g.count])).toEqual([
			['Vegan', 3],
			['Veggies', 7]
		]);
		expect(settings.dietGroups.find((g) => g.id === gf.id)).toBeUndefined();
	});

	it('removes a deleted group with its variations', async () => {
		const [veg, gf] = await saveGroups();
		await saveVariations(chili, familyId, [{ dietGroupId: veg.id, changes: [BEANS] }]);
		const before = (await getRecipe(chili, familyId))?.variations.map((v) => v.diet_group_id);
		expect(before).toEqual([veg.id]);

		await saveCampSettings(familyId, {
			headcount: 80,
			groups: [{ id: gf.id, name: 'Gluten-free', count: 2, icon: 'leaf' }]
		});
		expect((await getRecipe(chili, familyId))?.variations).toEqual([]);
	});

	it('adds dishes at the end of a slot and removes them', async () => {
		await addDish(familyId, DAY, 'dinner', soup);
		await addDish(familyId, DAY, 'dinner', lasagne);
		await addDish(familyId, DAY, 'lunch', chili);
		expect(await titlesIn()).toEqual(['Soup', 'Lasagne']);

		const lasagneDish = (await getPlan(familyId)).find((d) => d.title === 'Lasagne')!;
		expect(await removeDish(familyId, lasagneDish.id)).toBe(true);
		expect(await titlesIn()).toEqual(['Soup']);
		expect(await titlesIn('lunch')).toEqual(['Chili']);
	});

	it('sets, edits and clears a prep reminder on a dish', async () => {
		await addDish(familyId, DAY, 'dinner', soup);
		const [dish] = await getPlan(familyId);
		expect(dish.prep).toBeNull();

		const soak = { note: 'Soak chickpeas', daysBefore: 1 };
		expect(await setPrep(familyId, dish.id, soak)).toBe(true);
		expect((await getPlan(familyId))[0].prep).toEqual(soak);
		expect(await getDish(familyId, dish.id)).toEqual({ ...dish, prep: soak });

		expect(await setPrep(familyId, dish.id, { note: 'Thaw', daysBefore: 0 })).toBe(true);
		expect((await getDish(familyId, dish.id))?.prep).toEqual({ note: 'Thaw', daysBefore: 0 });

		expect(await setPrep(familyId, dish.id, null)).toBe(true);
		expect((await getDish(familyId, dish.id))?.prep).toBeNull();
	});

	it('orders the plan by day, then slot, then position', async () => {
		await addDish(familyId, '2027-08-14', 'breakfast', soup);
		await addDish(familyId, DAY, 'dinner', lasagne);
		await addDish(familyId, DAY, 'breakfast', chili);
		expect((await getPlan(familyId)).map((d) => [d.date, d.slot])).toEqual([
			[DAY, 'breakfast'],
			[DAY, 'dinner'],
			['2027-08-14', 'breakfast']
		]);
	});

	it('refuses a day outside the camp, an unknown slot and an unknown recipe', async () => {
		expect(await addDish(familyId, '2027-08-21', 'dinner', lasagne)).toBe(false);
		expect(await addDish(familyId, DAY, 'brunch', lasagne)).toBe(false);
		expect(await addDish(familyId, DAY, 'dinner', 999_999)).toBe(false);
		expect(await getPlan(familyId)).toEqual([]);
	});

	it('saves a variation per group', async () => {
		const [veg] = await saveGroups();
		expect(await saveVariations(chili, familyId, [{ dietGroupId: veg.id, changes: [BEANS] }])).toBe(
			true
		);
		expect((await getRecipe(chili, familyId))?.variations).toEqual([
			{ diet_group_id: veg.id, group_name: 'Vegetarians', changes: [BEANS] }
		]);
	});

	it('keeps the variations when the recipe form saves, even one it leaves stale', async () => {
		const [veg] = await saveGroups();
		await saveVariations(chili, familyId, [{ dietGroupId: veg.id, changes: [BEANS] }]);

		const recipe = (await getRecipe(chili, familyId))!;
		const body = snapshotToRecipeBody(toRecipeSnapshot(recipe));
		await updateRecipe(chili, { ...body, ingredients: ['600 g minced beef', '1 onion'] }, familyId);
		expect((await getRecipe(chili, familyId))?.variations).toEqual([
			{ diet_group_id: veg.id, group_name: 'Vegetarians', changes: [BEANS] }
		]);
	});

	it('versions a variations save and restores the variations on revert, by group id', async () => {
		const [veg] = await saveGroups();
		await saveVariations(chili, familyId, [{ dietGroupId: veg.id, changes: [BEANS] }]);
		await saveVariations(chili, familyId, []);
		const [newest] = await listVersions(chili, familyId);
		expect(await testDb().select().from(recipeVersions)).toHaveLength(2);

		// The group is renamed in between: still matched by its id.
		await saveCampSettings(familyId, {
			headcount: 80,
			groups: [{ id: veg.id, name: 'Veggies', count: 6, icon: 'leaf' }]
		});
		expect(await revertToVersion(chili, newest.id, familyId)).toBe(true);
		expect((await getRecipe(chili, familyId))?.variations).toEqual([
			{ diet_group_id: veg.id, group_name: 'Veggies', changes: [BEANS] }
		]);
	});

	it('restores a variation to a group removed and added again, by name', async () => {
		const [veg] = await saveGroups();
		await saveVariations(chili, familyId, [{ dietGroupId: veg.id, changes: [BEANS] }]);
		await saveVariations(chili, familyId, []);
		const [newest] = await listVersions(chili, familyId);
		await saveCampSettings(familyId, { headcount: 80, groups: [] });
		await saveCampSettings(familyId, {
			headcount: 80,
			groups: [{ id: null, name: 'VEGETARIANS', count: 6, icon: 'leaf' }]
		});
		const [again] = (await getCampSettings(familyId)).dietGroups;

		expect(await revertToVersion(chili, newest.id, familyId)).toBe(true);
		expect((await getRecipe(chili, familyId))?.variations).toEqual([
			{ diet_group_id: again.id, group_name: 'VEGETARIANS', changes: [BEANS] }
		]);
	});

	it('drops a variation whose group is gone when reverting', async () => {
		const [veg, gf] = await saveGroups();
		await saveVariations(chili, familyId, [{ dietGroupId: veg.id, changes: [BEANS] }]);
		await saveVariations(chili, familyId, []);
		const [newest] = await listVersions(chili, familyId);
		await saveCampSettings(familyId, {
			headcount: 80,
			groups: [{ id: gf.id, name: 'Gluten-free', count: 2, icon: 'leaf' }]
		});
		expect(await revertToVersion(chili, newest.id, familyId)).toBe(true);
		expect((await getRecipe(chili, familyId))?.variations).toEqual([]);
	});

	it('finds where a recipe is planned', async () => {
		await addDish(familyId, '2027-08-14', 'lunch', chili);
		await addDish(familyId, DAY, 'dinner', lasagne);
		await addDish(familyId, DAY, 'dinner', soup);
		await addDish(familyId, DAY, 'dinner', chili);

		expect(await plannedUses(familyId, chili)).toEqual([
			{ date: DAY, slot: 'dinner' },
			{ date: '2027-08-14', slot: 'lunch' }
		]);
		expect(await plannedUses(familyId, soup)).toEqual([{ date: DAY, slot: 'dinner' }]);
		expect(await plannedUses(otherFamilyId, soup)).toEqual([]);
	});

	// The recipe page refuses to delete a planned recipe (plannedUses); the keys only keep a delete
	// that gets through anyway, and a whole family's, from failing.
	it('takes deleted recipes and families out of the plan', async () => {
		const [veg] = await saveGroups();
		await addDish(familyId, DAY, 'dinner', chili);
		await addDish(familyId, DAY, 'lunch', soup);
		await saveVariations(chili, familyId, [{ dietGroupId: veg.id, changes: [BEANS] }]);

		await testDb().delete(recipes).where(eq(recipes.id, chili));
		expect((await getPlan(familyId)).map((d) => d.title)).toEqual(['Soup']);

		await testDb().delete(families).where(eq(families.id, familyId));
		expect(await testDb().select().from(recipeVariations)).toEqual([]);
		expect(await getPlan(familyId)).toEqual([]);
	});

	describeDb('family isolation', () => {
		let theirRecipe: number;
		let theirDishId: number;
		let theirGroupId: number;

		beforeEach(async () => {
			theirRecipe = await insertRecipe(otherFamilyId, { title: 'Their stew' });
			await saveCampSettings(otherFamilyId, {
				headcount: 10,
				groups: [{ id: null, name: 'Vegan', count: 1, icon: 'leaf' }]
			});
			theirGroupId = (await getCampSettings(otherFamilyId)).dietGroups[0].id;
			await addDish(otherFamilyId, DAY, 'dinner', theirRecipe);
			theirDishId = (await getPlan(otherFamilyId))[0].id;
		});

		it("never shows another family's plan, groups or headcount", async () => {
			expect(await getPlan(familyId)).toEqual([]);
			expect(await getCampSettings(familyId)).toEqual({ headcount: null, dietGroups: [] });
		});

		it("can't plan another family's recipe or give it variations", async () => {
			expect(await addDish(familyId, DAY, 'dinner', theirRecipe)).toBe(false);
			const [veg] = await saveGroups();
			expect(
				await saveVariations(theirRecipe, familyId, [{ dietGroupId: veg.id, changes: [BEANS] }])
			).toBe(false);
			expect(await testDb().select().from(recipeVariations)).toEqual([]);
		});

		it("can't touch another family's dishes or groups", async () => {
			expect(await removeDish(familyId, theirDishId)).toBe(false);

			// Their group on our recipe is dropped.
			await saveVariations(chili, familyId, [{ dietGroupId: theirGroupId, changes: [BEANS] }]);
			expect((await getRecipe(chili, familyId))?.variations).toEqual([]);

			// A forged group id in our save neither renames nor deletes theirs.
			await saveCampSettings(familyId, {
				headcount: 80,
				groups: [{ id: theirGroupId, name: 'Hijacked', count: 1, icon: 'leaf' }]
			});
			expect((await getCampSettings(otherFamilyId)).dietGroups[0].name).toBe('Vegan');
			expect(await getPlan(otherFamilyId)).toHaveLength(1);
		});

		it("can't read or set another family's prep reminder", async () => {
			expect(await getDish(familyId, theirDishId)).toBeNull();
			expect(await setPrep(familyId, theirDishId, { note: 'Hijacked', daysBefore: 1 })).toBe(false);
			expect(await setPrep(familyId, theirDishId, null)).toBe(false);
			expect((await getDish(otherFamilyId, theirDishId))?.prep).toBeNull();
		});
	});
});
