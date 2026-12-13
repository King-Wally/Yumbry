import { describe, expect, it } from 'vitest';
import {
	applyVariation,
	parseVariations,
	variantRowsFromFormData,
	variationsFromRows
} from '#lib/shared/camp/variations.ts';

const CHILI = ['500 g minced beef', '1 onion', '400 g tomatoes'];

describe('applyVariation', () => {
	it('keeps the main lines without changes', () => {
		expect(applyVariation(CHILI, [])).toEqual({
			lines: CHILI.map((text) => ({ text, kind: 'main' })),
			stale: [],
			removed: []
		});
	});

	it('swaps in place, removes, and adds at the end', () => {
		const { lines, stale } = applyVariation(CHILI, [
			{ from: 'paprika', to: null },
			{ from: '500 g minced beef', to: '400 g kidney beans' },
			{ from: '1 onion', to: null },
			{ from: null, to: '1 tsp smoked paprika' }
		]);
		expect(lines).toEqual([
			{ text: '400 g kidney beans', kind: 'swapped', replaces: '500 g minced beef', mainIndex: 0 },
			{ text: '400 g tomatoes', kind: 'main' },
			{ text: '1 tsp smoked paprika', kind: 'added' }
		]);
		expect(stale).toEqual([{ from: 'paprika', to: null }]);
	});

	it('matches lines ignoring surrounding spaces', () => {
		const { lines } = applyVariation([' 1 onion '], [{ from: '1 onion', to: '1 leek' }]);
		expect(lines).toEqual([
			{ text: '1 leek', kind: 'swapped', replaces: ' 1 onion ', mainIndex: 0 }
		]);
	});

	it('changes each of two identical lines once', () => {
		const { lines, stale } = applyVariation(
			['1 egg', '1 egg'],
			[
				{ from: '1 egg', to: '1 tbsp flax' },
				{ from: '1 egg', to: null },
				{ from: '1 egg', to: '50 g tofu' }
			]
		);
		expect(lines).toEqual([
			{ text: '1 tbsp flax', kind: 'swapped', replaces: '1 egg', mainIndex: 0 },
			{ text: '50 g tofu', kind: 'added' }
		]);
		expect(stale).toEqual([{ from: '1 egg', to: '50 g tofu' }]);
	});

	it('still adds the line of a stale swap', () => {
		const { lines, stale } = applyVariation(
			['600 g minced beef'],
			[{ from: '500 g minced beef', to: '400 g kidney beans' }]
		);
		expect(lines).toEqual([
			{ text: '600 g minced beef', kind: 'main' },
			{ text: '400 g kidney beans', kind: 'added' }
		]);
		expect(stale).toHaveLength(1);
	});
});

describe('variations form', () => {
	it('reads the rows, groups them and drops empty rows and bad groups', () => {
		const data = new FormData();
		for (const [key, value] of [
			['variation_group', '1'],
			['variation_from', '500 g minced beef'],
			['variation_to', ' 400 g kidney beans '],
			['variation_group', '2'],
			['variation_from', ''],
			['variation_to', ' '],
			['variation_group', '1'],
			['variation_from', ''],
			['variation_to', '1 tsp paprika'],
			['variation_group', 'x'],
			['variation_from', 'a'],
			['variation_to', 'b']
		]) {
			data.append(key, value);
		}
		const rows = variantRowsFromFormData(data);
		expect(rows).toHaveLength(4);
		expect(parseVariations(variationsFromRows(rows))).toEqual([
			{
				dietGroupId: 1,
				changes: [
					{ from: '500 g minced beef', to: '400 g kidney beans' },
					{ from: null, to: '1 tsp paprika' }
				]
			}
		]);
	});

	it('keeps a removal and leaves a group without changes out', () => {
		expect(
			parseVariations([
				{ groupId: '1', changes: [{ from: '1 onion', to: '' }] },
				{ groupId: '2', changes: [] }
			])
		).toEqual([{ dietGroupId: 1, changes: [{ from: '1 onion', to: null }] }]);
	});
});
