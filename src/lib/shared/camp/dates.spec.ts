import { describe, expect, it } from 'vitest';
import { CAMP_DAYS, formatCampDay, isCampDay } from '#lib/shared/camp/dates.ts';

describe('CAMP_DAYS', () => {
	it('runs from Friday 13 to Friday 20 August 2027', () => {
		expect(CAMP_DAYS).toHaveLength(8);
		expect(CAMP_DAYS[0]).toBe('2027-08-13');
		expect(CAMP_DAYS.at(-1)).toBe('2027-08-20');
	});
});

describe('isCampDay', () => {
	it('accepts camp days only', () => {
		expect(isCampDay('2027-08-13')).toBe(true);
		expect(isCampDay('2027-08-20')).toBe(true);
		expect(isCampDay('2027-08-12')).toBe(false);
		expect(isCampDay('2027-08-21')).toBe(false);
		expect(isCampDay('tomorrow')).toBe(false);
		expect(isCampDay(null)).toBe(false);
	});
});

describe('formatCampDay', () => {
	it('names the weekday in the locale', () => {
		expect(formatCampDay('2027-08-13', 'en')).toBe('Fri, Aug 13');
	});
});
