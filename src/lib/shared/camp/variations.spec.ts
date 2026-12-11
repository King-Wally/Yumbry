import { describe, expect, it } from 'vitest';
import {
	applyVariation,
	parseVariations,
	variationsFromFormData
} from '#lib/shared/camp/variations.ts';

const CHILI = ['500 g minced beef', '1 onion', '400 g tomatoes'];

describe('applyVariation', () => {
	it('keeps the main lines without changes', () => {
		expect(applyVariation(CHILI, [])).toEqual({
			lines: CHILI.map((text) => ({ text, kind: 'main' })),
			stale: []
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
			{ text: '400 g kidney beans', kind: 'swapped', replaces: '500 g minced beef' },
			{ text: '400 g tomatoes', kind: 'main' },
			{ text: '1 tsp smoked paprika', kind: 'added' }
		]);
		expect(stale).toEqual([{ from: 'paprika', to: null }]);
	});

	it('matches lines ignoring surrounding spaces', () => {
		const { lines } = applyVariation([' 1 onion '], [{ from: '1 onion', to: '1 leek' }]);
		expect(lines).toEqual([{ text: '1 leek', kind: 'swapped', replaces: ' 1 onion ' }]);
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
			{ text: '1 tbsp flax', kind: 'swapped', replaces: '1 egg' },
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
	it('reads the blocks and drops empty rows and groups', () => {
		const data = new FormData();
		for (const [key, value] of [
			['group', '1'],
			['from_1', '500 g minced beef'],
			['to_1', ' 400 g kidney beans '],
			['from_1', ''],
			['to_1', ''],
			['from_1', ''],
			['to_1', '1 tsp paprika'],
			['note_1', ' Skip browning. '],
			['group', '2'],
			['from_2', ''],
			['to_2', ' '],
			['note_2', ''],
			['group', 'x'],
			['note_x', 'forged']
		]) {
			data.append(key, value);
		}
		const values = variationsFromFormData(data);
		expect(values[0]).toEqual({
			groupId: '1',
			note: ' Skip browning. ',
			changes: [
				{ from: '500 g minced beef', to: ' 400 g kidney beans ' },
				{ from: '', to: '' },
				{ from: '', to: '1 tsp paprika' }
			]
		});
		expect(parseVariations(values)).toEqual([
			{
				dietGroupId: 1,
				note: 'Skip browning.',
				changes: [
					{ from: '500 g minced beef', to: '400 g kidney beans' },
					{ from: null, to: '1 tsp paprika' }
				]
			}
		]);
	});

	it('keeps a removal and a note-only variation', () => {
		expect(
			parseVariations([
				{ groupId: '1', note: '', changes: [{ from: '1 onion', to: '' }] },
				{ groupId: '2', note: 'Serve without croutons.', changes: [] }
			])
		).toEqual([
			{ dietGroupId: 1, note: null, changes: [{ from: '1 onion', to: null }] },
			{ dietGroupId: 2, note: 'Serve without croutons.', changes: [] }
		]);
	});
});
