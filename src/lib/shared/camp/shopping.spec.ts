import { describe, expect, it } from 'vitest';
import {
	buildShoppingList,
	groupBySection,
	nameKey,
	tickKeys,
	toCsv,
	type ShoppingRecipe
} from '#lib/shared/camp/shopping.ts';
import type { RecipeVariation } from '#lib/shared/recipe/dto.ts';
import { parseIngredientLine } from '#lib/shared/recipe/ingredient-parser.ts';
import type { RenderContext } from '#lib/shared/units/format.ts';

const METRIC: RenderContext = { locale: 'en', unitSystem: 'metric' };

let nextId = 1;
function recipe(
	title: string,
	servings: number,
	lines: string[],
	variations: RecipeVariation[] = []
): ShoppingRecipe {
	const id = nextId++;
	return {
		id,
		title,
		servings: String(servings),
		variations,
		ingredients: lines.map((raw, i) => {
			const parsed = parseIngredientLine(raw);
			return {
				...parsed,
				amount: parsed.amount === null ? null : String(parsed.amount),
				id: i,
				recipe_id: id,
				sort_order: i
			};
		})
	};
}

const VEGGIES = { id: 1, name: 'Vegetarians', count: 6, icon: 'leaf' as const };

function list(
	recipes: ShoppingRecipe[],
	{
		dishes = recipes.map((r, i) => ({ id: i + 1, recipeId: r.id })),
		headcount = 10,
		groups = [] as (typeof VEGGIES)[],
		context = METRIC
	} = {}
) {
	return buildShoppingList(
		dishes,
		new Map(recipes.map((r) => [r.id, r])),
		headcount,
		groups,
		context
	);
}

/** "name: amount unit" per line. */
function lines(result: ReturnType<typeof list>): string[] {
	return result.map((l) => `${l.name}: ${[l.amount, l.unit].filter(Boolean).join(' ')}`.trim());
}

describe('buildShoppingList', () => {
	it('scales each recipe to the headcount and adds up across recipes and units', () => {
		const soup = recipe('Soup', 4, ['200 g butter']);
		const cake = recipe('Cake', 10, ['1 kg butter']);
		expect(lines(list([soup, cake]))).toEqual(['butter: 1.5 kg']);
	});

	it('counts a recipe planned twice twice', () => {
		const soup = recipe('Soup', 10, ['100 g rice']);
		const dishes = [
			{ id: 1, recipeId: soup.id },
			{ id: 2, recipeId: soup.id }
		];
		const result = list([soup], { dishes });
		expect(lines(result)).toEqual(['rice: 200 g']);
		expect(result[0].dishIds).toEqual([1, 2]);
	});

	it('prints totals in the reader’s unit system', () => {
		const soup = recipe('Soup', 10, ['500 g butter']);
		const imperial = { locale: 'en', unitSystem: 'imperial' } as const;
		expect(lines(list([soup], { context: imperial }))).toEqual(['butter: 1 1/8 lb']);
	});

	it('keeps a name in two dimensions as two lines', () => {
		const soup = recipe('Soup', 10, ['450 g butter', '2 tbsp butter']);
		expect(lines(list([soup]))).toEqual(['butter: 450 g', 'butter: 2 tbsp']);
	});

	it('combines a culinary unit only with the same word', () => {
		const a = recipe('A', 10, ['2 cloves garlic', '1 slice garlic']);
		const b = recipe('B', 10, ['3 Cloves garlic']);
		expect(lines(list([a, b]))).toEqual(['garlic: 5 cloves', 'garlic: 1 slice']);
	});

	it('combines bare counts, case- and space-insensitively, but not plurals', () => {
		const a = recipe('A', 10, ['2 eggs', '1 onion']);
		const b = recipe('B', 5, ['3 Eggs ', '1 onions']);
		expect(lines(list([a, b]))).toEqual(['eggs: 8', 'onion: 1', 'onions: 2']);
	});

	it('lists a line without an amount once, with every recipe it comes from', () => {
		const a = recipe('A', 4, ['salt and pepper']);
		const b = recipe('B', 4, ['Salt and pepper']);
		expect(list([a, b])).toEqual([
			{
				key: 'salt and pepper|none',
				name: 'salt and pepper',
				amount: null,
				unit: null,
				sources: ['A', 'B'],
				dishIds: [1, 2]
			}
		]);
	});

	it('gives each kind of line a stable key', () => {
		const a = recipe('A', 10, ['1 kg Flour', '1 l milk', '2 cloves garlic', '2 eggs', 'salt']);
		expect(list([a]).map((l) => l.key)).toEqual([
			'eggs|count',
			'flour|mass',
			'garlic|u:cloves',
			'milk|volume',
			'salt|none'
		]);
	});

	describe('variations', () => {
		const chili = (changes: RecipeVariation['changes']) =>
			recipe(
				'Chili',
				10,
				['1000 g minced beef', '10 onions', '100 g cheese'],
				[{ diet_group_id: VEGGIES.id, group_name: VEGGIES.name, changes }]
			);
		const camp = { headcount: 80, groups: [VEGGIES] };

		it('counts a swap for its group and the main line for everyone else', () => {
			const result = lines(list([chili([{ from: '1000 g minced beef', to: '1 kg beans' }])], camp));
			expect(result).toEqual([
				'beans: 600 g',
				'cheese: 800 g',
				'minced beef: 7.4 kg',
				'onions: 80'
			]);
		});

		it('leaves a removed line out for the group', () => {
			const result = lines(list([chili([{ from: '100 g cheese', to: null }])], camp));
			expect(result).toContain('cheese: 740 g');
			expect(result).toContain('minced beef: 8 kg');
		});

		it('counts an addition and a stale change’s replacement for the group', () => {
			const result = lines(
				list(
					[
						chili([
							{ from: null, to: '50 g nuts' },
							{ from: '2 kg pork', to: '100 g tofu' }
						])
					],
					camp
				)
			);
			expect(result).toContain('nuts: 30 g');
			expect(result).toContain('tofu: 60 g');
			expect(result).toContain('minced beef: 8 kg');
		});
	});
});

describe('tickKeys', () => {
	it('ticks a combined line with the keys its dishes have on their own', () => {
		const soup = recipe('Soup', 10, ['100 g rice', '1 onion']);
		const curry = recipe('Curry', 10, ['1 kg rice']);
		const dishes = [
			{ id: 7, recipeId: soup.id },
			{ id: 8, recipeId: curry.id }
		];
		const rice = list([soup, curry], { dishes }).find((l) => l.name === 'rice')!;
		const perDish = dishes.flatMap((dish) =>
			list([soup, curry], { dishes: [dish] })
				.filter((l) => l.name === 'rice')
				.flatMap(tickKeys)
		);
		expect(tickKeys(rice)).toEqual(['7/rice|mass', '8/rice|mass']);
		expect(perDish).toEqual(tickKeys(rice));
	});
});

describe('groupBySection', () => {
	it('follows the walking order, skips empty sections and ends with the unsorted lines', () => {
		const a = recipe('A', 10, [
			'1 l Milk',
			'2 onions',
			'100 g butter',
			'2 tbsp butter',
			'3 gizmos'
		]);
		const groups = groupBySection(
			list([a]),
			new Map([
				['milk', 'dairy_eggs'],
				['butter', 'dairy_eggs'],
				['onions', 'produce']
			])
		);
		expect(groups.map((g) => [g.section, g.lines.map((l) => l.name)])).toEqual([
			['produce', ['onions']],
			['dairy_eggs', ['butter', 'butter', 'Milk']],
			[null, ['gizmos']]
		]);
	});
});

describe('nameKey', () => {
	it('trims, collapses spaces and lowercases', () => {
		expect(nameKey('  Red   Onion ')).toBe('red onion');
	});
});

describe('toCsv', () => {
	it('starts with a BOM, quotes every field and ends lines with CRLF', () => {
		expect(
			toCsv([
				['Section', 'Item'],
				['Crème fraîche', 'say "hi", ok']
			])
		).toBe('﻿"Section","Item"\r\n"Crème fraîche","say ""hi"", ok"\r\n');
	});
});
