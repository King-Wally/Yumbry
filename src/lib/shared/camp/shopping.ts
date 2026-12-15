// A shopping list: every planned dish of some camp days, scaled to its portions the way the recipe
// page scales it and combined per ingredient name.
import { mainLineShares, recipeVariants } from '#lib/shared/camp/parts.ts';
import type { DietGroup } from '#lib/shared/camp/portions.ts';
import type { Ingredient, RecipeDetail } from '#lib/shared/recipe/dto.ts';
import { toNumber } from '#lib/shared/recipe/numeric.ts';
import {
	formatMeasurementParts,
	formatScaledAmount,
	type RenderContext
} from '#lib/shared/units/format.ts';
import { RECOGNIZED_UNITS } from '#lib/shared/units/labels.ts';
import { toBase, UNIT_META, type Dimension, type UnitCode } from '#lib/shared/units/unit-model.ts';

/** How an ingredient name is matched: "Butter " and "butter" are the same thing to buy. */
export function nameKey(name: string): string {
	return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export type ShoppingRecipe = Pick<
	RecipeDetail,
	'id' | 'title' | 'servings' | 'ingredients' | 'variations'
>;

export interface ShoppingLine {
	/** Stable while the name and the kind of amount stay the same; ticks are stored against it. */
	key: string;
	name: string;
	/** Null for a line without an amount ("salt and pepper"). */
	amount: string | null;
	unit: string | null;
	/** The recipes it comes from, by title. */
	sources: string[];
}

const BASE_UNIT: Record<Dimension, UnitCode> = { mass: 'g', volume: 'ml', length: 'cm' };

interface Bucket {
	name: string;
	/** A recognised dimension, a unit word as written, a bare count, or no amount at all. */
	measure: { dimension: Dimension } | { word: string } | 'count' | 'none';
	/** The unit word as first written, for a line combined by its word. */
	unitWord: string | null;
	total: number;
	sources: Set<string>;
}

/**
 * The list for these dishes (a recipe planned twice counts twice). Each main line is made for
 * everyone but the diet groups that swap it or leave it out, each swap and addition for its own
 * group: the same counts the recipe page shows at the camp's headcount.
 */
export function buildShoppingList(
	dishes: readonly { recipeId: number }[],
	recipes: ReadonlyMap<number, ShoppingRecipe>,
	headcount: number,
	dietGroups: readonly DietGroup[],
	context: RenderContext
): ShoppingLine[] {
	const buckets = new Map<string, Bucket>();

	const add = (ingredient: Ingredient, servings: number, recipe: ShoppingRecipe) => {
		if (servings <= 0) return;
		const base = toNumber(recipe.servings);
		const factor = base > 0 ? servings / base : 1;
		const scalable = ingredient.is_scalable && ingredient.amount !== null;
		const word = scalable ? ingredient.unit : null;
		const code = word ? RECOGNIZED_UNITS.get(word.toLowerCase().replace(/\.$/, '')) : undefined;

		const measure: Bucket['measure'] = !scalable
			? 'none'
			: code
				? { dimension: UNIT_META[code].dimension }
				: word
					? { word: word.toLowerCase() }
					: 'count';
		const key = itemKey(ingredient.name, measure);
		const bucket = buckets.get(key) ?? {
			name: ingredient.name.trim(),
			measure,
			unitWord: word,
			total: 0,
			sources: new Set<string>()
		};
		if (scalable) {
			const amount = toNumber(ingredient.amount) * factor;
			bucket.total += code ? toBase(amount, code) : amount;
		}
		bucket.sources.add(recipe.title);
		buckets.set(key, bucket);
	};

	for (const dish of dishes) {
		const recipe = recipes.get(dish.recipeId);
		if (!recipe) continue;
		const variants = recipeVariants(recipe, headcount, dietGroups);
		const shares = mainLineShares(recipe.ingredients.length, variants, headcount);
		recipe.ingredients.forEach((ingredient, i) => add(ingredient, headcount * shares[i], recipe));
		for (const variant of variants) {
			variant.ingredients.forEach((ingredient, i) => {
				if (variant.lines[i].kind !== 'main') add(ingredient, variant.servings ?? 0, recipe);
			});
		}
	}

	return [...buckets]
		.map(([key, bucket]) => ({
			key,
			name: bucket.name,
			...amountOf(bucket, context),
			sources: [...bucket.sources]
		}))
		.sort((a, b) => a.name.localeCompare(b.name, context.locale) || a.key.localeCompare(b.key));
}

function itemKey(name: string, measure: Bucket['measure']): string {
	const kind =
		typeof measure === 'string'
			? measure
			: 'dimension' in measure
				? measure.dimension
				: `u:${measure.word}`;
	return `${nameKey(name)}|${kind}`;
}

function amountOf(bucket: Bucket, context: RenderContext): Pick<ShoppingLine, 'amount' | 'unit'> {
	const { measure, total, unitWord } = bucket;
	if (measure === 'none') return { amount: null, unit: null };
	if (measure === 'count')
		return { amount: formatScaledAmount(total, null, context.locale), unit: null };
	if ('word' in measure) {
		return { amount: formatScaledAmount(total, unitWord, context.locale), unit: unitWord };
	}
	return formatMeasurementParts(total, BASE_UNIT[measure.dimension], context);
}

// --- CSV -------------------------------------------------------------------------------------

/** Rows as a CSV file Excel and Google Sheets open cleanly: a UTF-8 BOM (Excel reads accents
 * wrong without it), every field quoted, CRLF line ends. */
export function toCsv(rows: readonly (readonly string[])[]): string {
	const quote = (field: string) => `"${field.replace(/"/g, '""')}"`;
	return '﻿' + rows.map((row) => row.map(quote).join(',')).join('\r\n') + '\r\n';
}
