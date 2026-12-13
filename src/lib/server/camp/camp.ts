// The camp's settings (headcount, diet groups) and its week plan. Everything belongs to a family
// and every query filters on it. The diet groups' variations belong to the recipes
// (#lib/server/recipes/recipes.ts).
import { and, asc, eq, max, notInArray } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { dietGroups, families, plannedDishes } from '#lib/server/db/schema.ts';
import { recipeBelongsToFamily } from '#lib/server/recipes/recipes.ts';
import { toDietIcon } from '#lib/shared/camp/icons.ts';
import { isCampDay } from '#lib/shared/camp/dates.ts';
import type { DietGroup } from '#lib/shared/camp/portions.ts';
import type { CampSettingsInput } from '#lib/shared/camp/settings.ts';
import { isMealSlot, MEAL_SLOTS, type MealSlot } from '#lib/shared/camp/slots.ts';

export interface CampSettings {
	/** Null until the camp settings are first saved. */
	headcount: number | null;
	dietGroups: DietGroup[];
}

export interface PlannedDish {
	id: number;
	date: string;
	slot: MealSlot;
	recipeId: number;
	title: string;
}

export async function getCampSettings(familyId: number): Promise<CampSettings> {
	const [family, groups] = await Promise.all([
		db.select({ headcount: families.headcount }).from(families).where(eq(families.id, familyId)),
		db
			.select({
				id: dietGroups.id,
				name: dietGroups.name,
				count: dietGroups.count,
				icon: dietGroups.icon
			})
			.from(dietGroups)
			.where(eq(dietGroups.familyId, familyId))
			.orderBy(asc(dietGroups.sortOrder), asc(dietGroups.id))
	]);
	return {
		headcount: family[0]?.headcount ?? null,
		dietGroups: groups.map((group) => ({ ...group, icon: toDietIcon(group.icon) }))
	};
}

/** Replaces the headcount and the diet groups. A group left out is deleted with its replacements. */
export async function saveCampSettings(familyId: number, input: CampSettingsInput): Promise<void> {
	await db.transaction(async (tx) => {
		await tx.update(families).set({ headcount: input.headcount }).where(eq(families.id, familyId));

		const keptIds = input.groups.flatMap((g) => (g.id === null ? [] : [g.id]));
		await tx
			.delete(dietGroups)
			.where(
				and(
					eq(dietGroups.familyId, familyId),
					keptIds.length > 0 ? notInArray(dietGroups.id, keptIds) : undefined
				)
			);

		for (const [sortOrder, group] of input.groups.entries()) {
			const values = { name: group.name, count: group.count, icon: group.icon, sortOrder };
			if (group.id !== null) {
				// Filtered by family, so a forged id touches nothing.
				await tx
					.update(dietGroups)
					.set(values)
					.where(and(eq(dietGroups.id, group.id), eq(dietGroups.familyId, familyId)));
			} else {
				await tx.insert(dietGroups).values({ ...values, familyId });
			}
		}
	});
}

/** Every planned dish, by day, slot and position in the slot. */
export async function getPlan(familyId: number): Promise<PlannedDish[]> {
	const rows = await db.query.plannedDishes.findMany({
		where: eq(plannedDishes.familyId, familyId),
		columns: { id: true, date: true, slot: true, recipeId: true, sortOrder: true },
		with: { recipe: { columns: { title: true } } }
	});
	return rows
		.filter((row): row is typeof row & { slot: MealSlot } => isMealSlot(row.slot))
		.sort(
			(a, b) =>
				a.date.localeCompare(b.date) ||
				MEAL_SLOTS.indexOf(a.slot) - MEAL_SLOTS.indexOf(b.slot) ||
				a.sortOrder - b.sortOrder ||
				a.id - b.id
		)
		.map(({ id, date, slot, recipeId, recipe }) => ({
			id,
			date,
			slot,
			recipeId,
			title: recipe.title
		}));
}

/** Adds the recipe at the end of a slot. False if the day, the slot or the recipe isn't valid. */
export async function addDish(
	familyId: number,
	date: string,
	slot: string,
	recipeId: number
): Promise<boolean> {
	if (!isCampDay(date) || !isMealSlot(slot)) return false;
	if (!(await recipeBelongsToFamily(recipeId, familyId))) return false;
	const cell = and(
		eq(plannedDishes.familyId, familyId),
		eq(plannedDishes.date, date),
		eq(plannedDishes.slot, slot)
	);
	const [{ last }] = await db
		.select({ last: max(plannedDishes.sortOrder) })
		.from(plannedDishes)
		.where(cell);
	await db
		.insert(plannedDishes)
		.values({ familyId, date, slot, recipeId, sortOrder: (last ?? -1) + 1 });
	return true;
}

export async function removeDish(familyId: number, dishId: number): Promise<boolean> {
	const deleted = await db
		.delete(plannedDishes)
		.where(and(eq(plannedDishes.id, dishId), eq(plannedDishes.familyId, familyId)))
		.returning({ id: plannedDishes.id });
	return deleted.length > 0;
}

/** Where the recipe is planned: distinct day and slot pairs. */
export async function plannedUses(
	familyId: number,
	recipeId: number
): Promise<{ date: string; slot: MealSlot }[]> {
	const rows = await db
		.selectDistinct({ date: plannedDishes.date, slot: plannedDishes.slot })
		.from(plannedDishes)
		.where(and(eq(plannedDishes.familyId, familyId), eq(plannedDishes.recipeId, recipeId)));
	return rows
		.filter((row): row is { date: string; slot: MealSlot } => isMealSlot(row.slot))
		.sort(
			(a, b) =>
				a.date.localeCompare(b.date) || MEAL_SLOTS.indexOf(a.slot) - MEAL_SLOTS.indexOf(b.slot)
		);
}
