// The Swedish names of a family's ingredients. The model is asked about each name once; its answer is
// kept in `ingredient_translations`.
import { and, eq, inArray } from 'drizzle-orm';
import { AiProviderError } from '#lib/server/ai/errors.ts';
import {
	MAX_TRANSLATED,
	translateToSwedish,
	TRANSLATE_TIMEOUT_MS
} from '#lib/server/ai/swedish.ts';
import { MAX_SECTION_NAME } from '#lib/server/camp/sections.ts';
import { db } from '#lib/server/db/index.ts';
import { ingredientTranslations } from '#lib/server/db/schema.ts';
import { nameKey } from '#lib/shared/camp/shopping.ts';

// The list loads again on every move to another section, so without a pause an outage would spend the
// day's Gemini quota on retries.
const RETRY_AFTER_MS = 60_000;
/** Until when not to ask again after a failure, per family. */
const pausedUntil = new Map<number, number>();

/** The Swedish name per `nameKey`, asking the model for the names that have none yet. Names it
 * couldn't answer in time are left out, and asked again by the first call after RETRY_AFTER_MS. */
export async function swedishFor(
	familyId: number,
	userId: string,
	names: readonly string[]
): Promise<Map<string, string>> {
	const keys = [...new Set(names.map(nameKey))];
	if (keys.length === 0) return new Map();
	const rows = await db
		.select({ name: ingredientTranslations.name, swedish: ingredientTranslations.swedish })
		.from(ingredientTranslations)
		.where(
			and(eq(ingredientTranslations.familyId, familyId), inArray(ingredientTranslations.name, keys))
		);
	const known = new Map(rows.map(({ name, swedish }) => [name, swedish]));
	if (Date.now() < (pausedUntil.get(familyId) ?? 0)) return known;

	const missing = keys.filter((key) => key && !known.has(key) && key.length <= MAX_SECTION_NAME);
	const signal = AbortSignal.timeout(TRANSLATE_TIMEOUT_MS);
	// Each batch is saved on its own, so a long list that runs out of time gets further every opening.
	const translateBatch = async (batch: string[]) => {
		try {
			const translated = [...(await translateToSwedish(batch, userId, signal))];
			if (translated.length === 0) return;
			await db
				.insert(ingredientTranslations)
				.values(translated.map(([name, swedish]) => ({ familyId, name, swedish })))
				.onConflictDoNothing();
			for (const [name, swedish] of translated) known.set(name, swedish);
		} catch (err) {
			if (!(err instanceof AiProviderError)) throw err;
			if (err.kind !== 'not_configured') {
				pausedUntil.set(familyId, Date.now() + RETRY_AFTER_MS);
				console.error(`[shopping] could not translate names: ${err.message}`);
			}
		}
	};
	const batches: Promise<void>[] = [];
	for (let i = 0; i < missing.length; i += MAX_TRANSLATED) {
		batches.push(translateBatch(missing.slice(i, i + MAX_TRANSLATED)));
	}
	await Promise.all(batches);
	return known;
}
