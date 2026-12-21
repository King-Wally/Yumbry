import { describe, expect, it } from 'vitest';
import { groupPrep, MAX_PREP_NOTE, parsePrep, prepDay } from '#lib/shared/camp/prep.ts';

describe('prepDay', () => {
	it('counts back from the meal day', () => {
		expect(prepDay('2027-08-15', 0)).toBe('2027-08-15');
		expect(prepDay('2027-08-15', 1)).toBe('2027-08-14');
		expect(prepDay('2027-08-13', 3)).toBe('2027-08-10');
	});
});

describe('groupPrep', () => {
	const dish = (id: number, date: string, daysBefore: number | null) => ({
		id,
		date,
		prep: daysBefore === null ? null : { note: `note ${id}`, daysBefore }
	});

	it('groups reminders by the day they are due, in order, skipping dishes without one', () => {
		const { beforeCamp, byDay } = groupPrep([
			dish(1, '2027-08-15', 1),
			dish(2, '2027-08-15', null),
			dish(3, '2027-08-16', 2),
			dish(4, '2027-08-17', 0)
		]);
		expect(beforeCamp).toEqual([]);
		expect(byDay['2027-08-14'].map((d) => d.id)).toEqual([1, 3]);
		expect(byDay['2027-08-17']).toEqual([{ ...dish(4, '2027-08-17', 0), prepDay: '2027-08-17' }]);
		expect(Object.keys(byDay)).toEqual(['2027-08-14', '2027-08-17']);
	});

	it('keeps 0 days before on the first camp day itself', () => {
		const { beforeCamp, byDay } = groupPrep([dish(1, '2027-08-13', 0)]);
		expect(beforeCamp).toEqual([]);
		expect(byDay['2027-08-13'].map((d) => d.id)).toEqual([1]);
	});

	it('puts reminders due before the camp in beforeCamp', () => {
		const { beforeCamp, byDay } = groupPrep([
			dish(1, '2027-08-13', 1),
			dish(2, '2027-08-14', 2),
			dish(3, '2027-08-14', 1)
		]);
		expect(beforeCamp.map((d) => [d.id, d.prepDay])).toEqual([
			[1, '2027-08-12'],
			[2, '2027-08-12']
		]);
		expect(byDay['2027-08-13'].map((d) => d.id)).toEqual([3]);
	});
});

describe('parsePrep', () => {
	it('accepts 0 to 3 days before with a note', () => {
		expect(parsePrep({ daysBefore: '0', note: 'Soak chickpeas' })).toEqual({
			prep: { note: 'Soak chickpeas', daysBefore: 0 }
		});
		expect(parsePrep({ daysBefore: '3', note: ' Thaw meat\n' })).toEqual({
			prep: { note: 'Thaw meat', daysBefore: 3 }
		});
	});

	it('refuses days before outside 0–3', () => {
		for (const daysBefore of ['-1', '4', '1.5', 'abc', '', ' ']) {
			expect(parsePrep({ daysBefore, note: 'x' })).toEqual({ error: 'days_invalid' });
		}
	});

	it('requires a note', () => {
		expect(parsePrep({ daysBefore: '1', note: '' })).toEqual({ error: 'note_required' });
		expect(parsePrep({ daysBefore: '1', note: '  \n ' })).toEqual({ error: 'note_required' });
	});

	it('caps the note', () => {
		const parsed = parsePrep({ daysBefore: '1', note: 'a'.repeat(MAX_PREP_NOTE + 10) });
		expect('prep' in parsed && parsed.prep.note).toHaveLength(MAX_PREP_NOTE);
	});
});
