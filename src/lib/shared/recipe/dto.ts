import type { VariationChange } from '#lib/shared/camp/variations.ts';

export interface Tag {
	id: number;
	name: string;
}

export interface Category {
	id: number;
	name: string;
}

export interface Ingredient {
	id: number;
	recipe_id: number;
	raw_text: string;
	amount: string | null;
	unit: string | null;
	name: string;
	is_scalable: boolean;
	sort_order: number;
}

export interface Instruction {
	id: number;
	recipe_id: number;
	step_number: number;
	text: string;
}

/** A recipe as the list shows it. Decimal columns are strings (see `decimalString`). */
export interface RecipeSummary {
	id: number;
	title: string;
	description: string | null;
	/** `/uploads/recipes/<id>/<file>` for an uploaded photo, or a remote http(s) URL from an import. */
	image_path: string | null;
	prep_time_minutes: number | null;
	cook_time_minutes: number | null;
	total_time_minutes: number | null;
	servings: string;
	// Per single serving: kcal and grams.
	calories: string | null;
	fat_content: string | null;
	carbohydrate_content: string | null;
	protein_content: string | null;
	category_id: number | null;
	/** Null while the recipe isn't shared. Family-visible only: the public share page strips it. */
	share_token: string | null;
	created_at: Date;
	updated_at: Date;
	category: Category | null;
	/** Sorted by name. */
	tags: Tag[];
}

/** A recipe as its detail page shows it. */
export interface RecipeDetail extends RecipeSummary {
	/** The family's own remarks. Family-visible only: the public share page strips it. */
	notes: string | null;
	/** The page a URL import came from. */
	source_url: string | null;
	/** In `sort_order`. */
	ingredients: Ingredient[];
	/** In `step_number` order. */
	instructions: Instruction[];
	/** The diet groups' variations, in the groups' order. Family-visible only. */
	variations: RecipeVariation[];
}

/** How one diet group's version of the recipe differs from the main dish. */
export interface RecipeVariation {
	diet_group_id: number;
	group_name: string;
	note: string | null;
	changes: VariationChange[];
}

/** A recipe as a public share link shows it: without its own ids, the token or the notes, plus the
 * viewer's family's id for it when that family owns it (so the page can point there instead). */
export type SharedRecipe = Omit<
	RecipeDetail,
	'id' | 'share_token' | 'category_id' | 'notes' | 'variations'
> & {
	own_recipe_id: number | null;
};

export interface RecipeInput {
	title: string;
	description?: string | null;
	notes?: string | null;
	image_path?: string | null;
	source_url?: string | null;
	prep_time_minutes?: number | null;
	cook_time_minutes?: number | null;
	total_time_minutes?: number | null;
	servings: number;
	// Nutrition is per single serving — never for the whole recipe. `calories` is kcal,
	// the other three are grams.
	calories?: number | null;
	fat_content?: number | null;
	carbohydrate_content?: number | null;
	protein_content?: number | null;
	ingredients: string[];
	instructions: { step_number: number; text: string }[];
	tags: string[];
	category: string | null;
}

// Which flow the turn belongs to. It never reaches the prompt — the server uses it (together with
// the turn count) to decide which model tier to spend on, since only the opening turn of a new
// recipe writes one from nothing.
export type AiChatMode = 'create' | 'improve';
