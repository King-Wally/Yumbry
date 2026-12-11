import type { VariationChange } from '#lib/shared/camp/variations.ts';
import type { RecipeDetail } from '#lib/shared/recipe/dto.ts';

/** The content of a recipe at one point in its history, as stored in `recipe_versions.snapshot`.
 *
 * Tags and the category are kept by name rather than id: an edit that drops the last use of one
 * deletes its row (see deleteOrphaned), so an id would dangle. Ingredients are kept as their raw
 * text line only — every write re-parses amount/unit/name from it, so the parsed columns carry
 * nothing a revert would need. The photo is deliberately absent: `image_path` changes only through a
 * photo upload, and a revert never touches it. `notes` is missing from snapshots written before
 * recipes had notes; read it as null. Variations keep their diet group's id and name: a revert
 * matches the id, then the name (a group removed and added again). They are missing from snapshots
 * written before recipes had them; read them as none. */
export interface RecipeSnapshot {
	title: string;
	description: string | null;
	notes?: string | null;
	prep_time_minutes: number | null;
	cook_time_minutes: number | null;
	total_time_minutes: number | null;
	/** Decimal columns, as `decimalString` prints them. */
	servings: string;
	calories: string | null;
	fat_content: string | null;
	carbohydrate_content: string | null;
	protein_content: string | null;
	category: string | null;
	tags: string[];
	ingredients: string[];
	instructions: { step_number: number; text: string }[];
	variations?: SnapshotVariation[];
}

export interface SnapshotVariation {
	group_id: number;
	group: string;
	note: string | null;
	changes: VariationChange[];
}

export interface RecipeVersionSummary {
	id: number;
	/** When this content became the recipe's current state — its `updated_at` at the time. */
	saved_at: string;
}

export interface RecipeVersion extends RecipeVersionSummary {
	snapshot: RecipeSnapshot;
}

export function toRecipeSnapshot(recipe: RecipeDetail): RecipeSnapshot {
	return {
		title: recipe.title,
		description: recipe.description,
		notes: recipe.notes,
		prep_time_minutes: recipe.prep_time_minutes,
		cook_time_minutes: recipe.cook_time_minutes,
		total_time_minutes: recipe.total_time_minutes,
		servings: recipe.servings,
		calories: recipe.calories,
		fat_content: recipe.fat_content,
		carbohydrate_content: recipe.carbohydrate_content,
		protein_content: recipe.protein_content,
		category: recipe.category?.name ?? null,
		tags: recipe.tags.map((tag) => tag.name).sort((a, b) => a.localeCompare(b)),
		ingredients: [...recipe.ingredients]
			.sort((a, b) => a.sort_order - b.sort_order)
			.map((ingredient) => ingredient.raw_text),
		instructions: [...recipe.instructions]
			.sort((a, b) => a.step_number - b.step_number)
			.map(({ step_number, text }) => ({ step_number, text })),
		variations: recipe.variations.map(({ diet_group_id, group_name, note, changes }) => ({
			group_id: diet_group_id,
			group: group_name,
			note,
			changes
		}))
	};
}
