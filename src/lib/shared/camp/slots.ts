import { m } from '#lib/paraglide/messages.js';

/** The meals of every camp day, in order. Fixed for this instance; the labels are translated. */
export const MEAL_SLOTS = ['breakfast', 'lunch', 'snack', 'dinner', 'dessert'] as const;

export type MealSlot = (typeof MEAL_SLOTS)[number];

export function isMealSlot(value: unknown): value is MealSlot {
	return typeof value === 'string' && (MEAL_SLOTS as readonly string[]).includes(value);
}

const LABELS: Record<MealSlot, () => string> = {
	breakfast: m.camp_slot_breakfast,
	lunch: m.camp_slot_lunch,
	snack: m.camp_slot_snack,
	dinner: m.camp_slot_dinner,
	dessert: m.camp_slot_dessert
};

/** The slot's name in the current language. */
export function slotLabel(slot: MealSlot): string {
	return LABELS[slot]();
}
