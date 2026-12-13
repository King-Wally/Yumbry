import { describe, expect, it } from 'vitest';
import { portionsForDish, type DietGroup } from '#lib/shared/camp/portions.ts';

const VEGETARIANS: DietGroup = { id: 1, name: 'Vegetarians', count: 6, icon: 'leaf' };
const GLUTEN_FREE: DietGroup = { id: 2, name: 'Gluten-free', count: 2, icon: 'leaf' };
const CHILI = 10;

const main = (servings: number) => ({
	recipeId: CHILI,
	servings,
	dietGroupId: null,
	dietGroupName: null
});

describe('portionsForDish', () => {
	it('gives everyone the main dish without diet groups', () => {
		expect(portionsForDish({ recipeId: CHILI, variationGroupIds: [] }, 80, [])).toEqual([main(80)]);
	});

	it('feeds a group without a variation from the main dish', () => {
		expect(portionsForDish({ recipeId: CHILI, variationGroupIds: [] }, 80, [GLUTEN_FREE])).toEqual([
			main(80)
		]);
	});

	it('takes a group with a variation out of the main portions', () => {
		const dish = { recipeId: CHILI, variationGroupIds: [1] };
		expect(portionsForDish(dish, 80, [VEGETARIANS, GLUTEN_FREE])).toEqual([
			main(74),
			{ recipeId: CHILI, servings: 6, dietGroupId: 1, dietGroupName: 'Vegetarians' }
		]);
	});

	it('handles several groups with variations, in the groups order', () => {
		const dish = { recipeId: CHILI, variationGroupIds: [2, 1] };
		expect(portionsForDish(dish, 80, [VEGETARIANS, GLUTEN_FREE])).toEqual([
			main(72),
			{ recipeId: CHILI, servings: 6, dietGroupId: 1, dietGroupName: 'Vegetarians' },
			{ recipeId: CHILI, servings: 2, dietGroupId: 2, dietGroupName: 'Gluten-free' }
		]);
	});

	it('ignores a variation for a group that no longer exists', () => {
		const dish = { recipeId: CHILI, variationGroupIds: [99] };
		expect(portionsForDish(dish, 80, [VEGETARIANS])).toEqual([main(80)]);
	});

	it('never goes below 0', () => {
		const dish = { recipeId: CHILI, variationGroupIds: [1] };
		expect(portionsForDish(dish, 4, [VEGETARIANS])[0].servings).toBe(0);
	});
});
