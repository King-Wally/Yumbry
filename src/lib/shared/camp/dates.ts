// The camp this instance cooks for. There is one camp per instance, so its dates are fixed here.
export const CAMP_START = '2027-08-13';
export const CAMP_LENGTH_DAYS = 8;

/** Every camp day as an ISO date, first to last. */
export const CAMP_DAYS: readonly string[] = Array.from({ length: CAMP_LENGTH_DAYS }, (_, i) => {
	const day = new Date(`${CAMP_START}T00:00:00Z`);
	day.setUTCDate(day.getUTCDate() + i);
	return day.toISOString().slice(0, 10);
});

export function isCampDay(value: unknown): value is string {
	return typeof value === 'string' && CAMP_DAYS.includes(value);
}

/** "Fri 13 Aug" in the given locale. Dates are calendar days, so they're formatted in UTC. */
export function formatCampDay(isoDate: string, locale: string): string {
	return new Intl.DateTimeFormat(locale, {
		weekday: 'short',
		day: 'numeric',
		month: 'short',
		timeZone: 'UTC'
	}).format(new Date(`${isoDate}T00:00:00Z`));
}
