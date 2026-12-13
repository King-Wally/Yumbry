import { describe, expect, it } from 'vitest';
import { mainLineShares, recipeVariants } from '#lib/shared/camp/parts.ts';
import type { Ingredient, RecipeVariation } from '#lib/shared/recipe/dto.ts';

const VEGETARIANS = { id: 1, name: 'Vegetarians', count: 6, icon: 'leaf' as const };
const GLUTEN_FREE = { id: 2, name: 'Gluten-free', count: 2, icon: 'wheat-off' as const };

const ingredient = (id: number, raw: string): Ingredient => ({
	id,
	recipe_id: 10,
	raw_text: raw,
	amount: null,
	unit: null,
	name: raw,
	is_scalable: false,
	sort_order: id
});

const BEEF = ingredient(1, '500 g minced beef');
const ONION = ingredient(2, '1 onion');

const veggie = (changes: RecipeVariation['changes']): RecipeVariation => ({
	diet_group_id: 1,
	group_name: 'Vegetarians',
	changes
});

const chili = (variations: RecipeVariation[]) => ({
	id: 10,
	ingredients: [BEEF, ONION],
	variations
});

describe('recipeVariants', () => {
	it('is empty without variations', () => {
		expect(recipeVariants(chili([]), 80, [VEGETARIANS])).toEqual([]);
	});

	it('gives each variation its group count and icon', () => {
		const variants = recipeVariants(
			chili([veggie([{ from: '500 g minced beef', to: '400 g kidney beans' }])]),
			80,
			[VEGETARIANS, GLUTEN_FREE]
		);
		expect(variants.map((v) => [v.name, v.servings])).toEqual([['Vegetarians', 6]]);
		expect(variants[0]).toMatchObject({ icon: 'leaf', removed: [] });
	});

	it('has no servings without a headcount', () => {
		const variants = recipeVariants(chili([veggie([])]), null, [VEGETARIANS]);
		expect(variants.map((v) => v.servings)).toEqual([null]);
	});

	it("parses a variation's swapped and added lines into ingredients", () => {
		const [part] = recipeVariants(
			chili([
				veggie([
					{ from: '500 g minced beef', to: '400 g kidney beans' },
					{ from: null, to: '1 tsp cumin' }
				])
			]),
			80,
			[VEGETARIANS]
		);
		expect(part.lines.map((l) => l.kind)).toEqual(['swapped', 'main', 'added']);
		expect(part.ingredients[0]).toMatchObject({
			raw_text: '400 g kidney beans',
			amount: '400',
			unit: 'g',
			name: 'kidney beans',
			is_scalable: true,
			id: 0,
			sort_order: 0
		});
		expect(part.ingredients.map((i) => i.raw_text)).toEqual([
			'400 g kidney beans',
			'1 onion',
			'1 tsp cumin'
		]);
	});

	it('passes stale changes through', () => {
		const change = { from: '600 g minced beef', to: '400 g kidney beans' };
		const [part] = recipeVariants(chili([veggie([change])]), 80, [VEGETARIANS]);
		expect(part.stale).toEqual([change]);
	});
});

describe('mainLineShares', () => {
	const VEGANS = { id: 3, name: 'Vegans', count: 3, icon: 'vegan' as const };
	const chiliForTwoGroups = chili([
		veggie([{ from: '500 g minced beef', to: '400 g kidney beans' }]),
		{ diet_group_id: 3, group_name: 'Vegans', changes: [{ from: '500 g minced beef', to: null }] }
	]);

	it('leaves out of a main line every group that swaps or removes it', () => {
		const variants = recipeVariants(chiliForTwoGroups, 80, [VEGETARIANS, VEGANS]);
		expect(mainLineShares(2, variants, 80)).toEqual([71 / 80, 1]);
	});

	it('keeps every line whole without a headcount', () => {
		const variants = recipeVariants(chiliForTwoGroups, null, [VEGETARIANS, VEGANS]);
		expect(mainLineShares(2, variants, null)).toEqual([1, 1]);
	});
});
