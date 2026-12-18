// The supermarket section of a family's ingredients. The model decides each name once; the outcome,
// or the section someone picked instead, is kept in `ingredient_sections`.
import { and, eq, inArray } from 'drizzle-orm';
import { AiProviderError } from '#lib/server/ai/errors.ts';
import { classifyIngredients } from '#lib/server/ai/sections.ts';
import { db } from '#lib/server/db/index.ts';
import { ingredientSections } from '#lib/server/db/schema.ts';
import { isShoppingSection, type ShoppingSection } from '#lib/shared/camp/sections.ts';
import { nameKey } from '#lib/shared/camp/shopping.ts';

/** Longer names get no section: the primary key's index can't hold them, and they name no product. */
export const MAX_SECTION_NAME = 500;

/** The section per `nameKey`, asking the model for the names that have none yet. When it can't
 * answer, those names are left out and the next call asks again. */
export async function sectionsFor(
	familyId: number,
	userId: string,
	names: readonly string[]
): Promise<Map<string, ShoppingSection>> {
	const keys = [...new Set(names.map(nameKey))];
	if (keys.length === 0) return new Map();
	const rows = await db
		.select({ name: ingredientSections.name, section: ingredientSections.section })
		.from(ingredientSections)
		.where(and(eq(ingredientSections.familyId, familyId), inArray(ingredientSections.name, keys)));
	const known = new Map(
		rows.flatMap(({ name, section }) => (isShoppingSection(section) ? [[name, section]] : []))
	);

	const missing = keys.filter((key) => !known.has(key) && key.length <= MAX_SECTION_NAME);
	if (missing.length === 0) return known;
	try {
		const decided = await classifyIngredients(missing, userId);
		if (decided.size > 0) {
			await db
				.insert(ingredientSections)
				.values([...decided].map(([name, section]) => ({ familyId, name, section })))
				// A section picked by hand in the meantime wins.
				.onConflictDoNothing();
		}
		return new Map([...decided, ...known]);
	} catch (err) {
		if (!(err instanceof AiProviderError)) throw err;
		if (err.kind !== 'not_configured') {
			console.error(`[shopping] could not decide sections: ${err.message}`);
		}
		return known;
	}
}

/** Puts an ingredient in a section by hand; the model isn't asked about it again. */
export async function setSection(
	familyId: number,
	name: string,
	section: ShoppingSection
): Promise<void> {
	await db
		.insert(ingredientSections)
		.values({ familyId, name: nameKey(name), section })
		.onConflictDoUpdate({
			target: [ingredientSections.familyId, ingredientSections.name],
			set: { section }
		});
}
