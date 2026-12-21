import * as z from 'zod';
import { CAMP_START } from '#lib/shared/camp/dates.ts';

// Prep-ahead reminders: one per planned dish, shown on the day the work has to be done.

export const PREP_MAX_DAYS_BEFORE = 3;
export const MAX_PREP_NOTE = 500;

export interface PrepReminder {
	note: string;
	/** 0 (earlier the same day) to PREP_MAX_DAYS_BEFORE. */
	daysBefore: number;
}

export type PrepError = 'days_invalid' | 'note_required';

export interface PrepFormValues {
	daysBefore: string;
	note: string;
}

/** The ISO date `daysBefore` days before the meal. */
export function prepDay(mealDate: string, daysBefore: number): string {
	const day = new Date(`${mealDate}T00:00:00Z`);
	day.setUTCDate(day.getUTCDate() - daysBefore);
	return day.toISOString().slice(0, 10);
}

/** The dishes with a reminder, by the day it's due, in the order given. Due dates before the
 *  camp's first day go to `beforeCamp`, which the planner shows on that first day. */
export function groupPrep<T extends { date: string; prep: PrepReminder | null }>(dishes: T[]) {
	type Due = T & { prep: PrepReminder; prepDay: string };
	const beforeCamp: Due[] = [];
	const byDay: Record<string, Due[]> = {};
	for (const dish of dishes) {
		if (!dish.prep) continue;
		const item: Due = {
			...dish,
			prep: dish.prep,
			prepDay: prepDay(dish.date, dish.prep.daysBefore)
		};
		if (item.prepDay < CAMP_START) beforeCamp.push(item);
		else (byDay[item.prepDay] ??= []).push(item);
	}
	return { beforeCamp, byDay };
}

const DaysBefore = z.coerce.number().int().min(0).max(PREP_MAX_DAYS_BEFORE);

/** The reminder to save, or the first rule it breaks. */
export function parsePrep(values: PrepFormValues): { prep: PrepReminder } | { error: PrepError } {
	const days = values.daysBefore.trim();
	const daysBefore = DaysBefore.safeParse(days);
	if (days === '' || !daysBefore.success) return { error: 'days_invalid' };
	const note = values.note.trim().slice(0, MAX_PREP_NOTE);
	if (!note) return { error: 'note_required' };
	return { prep: { note, daysBefore: daysBefore.data } };
}
