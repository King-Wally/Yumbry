import { afterEach, describe, expect, it } from 'vitest';
import { loadMarks, saveMarks } from './shopping-marks.ts';

const EMPTY = { ticked: [], extras: [] };

describe('shopping marks', () => {
	afterEach(() => localStorage.clear());

	it('keeps marks per key', () => {
		const marks = {
			ticked: ['milk|volume'],
			extras: [{ text: 'Bin bags', amount: '2 rolls', ticked: true }]
		};
		saveMarks('a', marks);
		expect(loadMarks('a')).toEqual(marks);
		expect(loadMarks('b')).toEqual(EMPTY);
	});

	it.each(['{not json', 'null', '{"ticked":1}'])('starts empty on unreadable data: %s', (raw) => {
		localStorage.setItem('a', raw);
		expect(loadMarks('a')).toEqual(EMPTY);
	});
});
