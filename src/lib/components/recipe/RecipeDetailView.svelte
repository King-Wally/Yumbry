<script lang="ts">
	import { ExternalLink, TriangleAlert } from '@lucide/svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { VariationChange, VariationLine } from '#lib/shared/camp/variations.ts';
	import { DEFAULT_LOCALE, isSupportedLocale } from '#lib/shared/i18n/locale.ts';
	import { parseIngredientLine } from '#lib/shared/recipe/ingredient-parser.ts';
	import { toNumber } from '#lib/shared/recipe/numeric.ts';
	import type { RecipeDetail } from '#lib/shared/recipe/dto.ts';
	import { scaleIngredients } from '#lib/shared/recipe/scaling.ts';
	import IngredientList from '#lib/components/recipe/IngredientList.svelte';
	import InstructionList from '#lib/components/recipe/InstructionList.svelte';
	import NutritionStats from '#lib/components/recipe/NutritionStats.svelte';
	import RecipeHero from '#lib/components/recipe/RecipeHero.svelte';
	import RecipeTagBadges from '#lib/components/recipe/RecipeTagBadges.svelte';
	import ServingsStepper from '#lib/components/recipe/ServingsStepper.svelte';
	import TimeStat from '#lib/components/recipe/TimeStat.svelte';

	/**
	 * The read-only body of a recipe: summary card, photo, scalable ingredients and steps. Owns the
	 * servings stepper, which starts at `initialServings` or else the recipe's own servings — wrap
	 * it in `{#key}` per recipe so switching recipes starts over.
	 */
	interface Props {
		/** Only the displayed fields are read, so both a family recipe and one viewed through a
		 * public share link (which has no notes) fit. */
		recipe: Omit<
			RecipeDetail,
			'id' | 'share_token' | 'category_id' | 'created_at' | 'updated_at' | 'notes' | 'variations'
		> & { notes?: string | null };
		/** Where the stepper starts (the camp's servings); the recipe's own servings when absent. */
		initialServings?: number | null;
		/** A diet group's variation being shown: `recipe.ingredients` are then its lines, and
		 * `lines` says per index which were swapped or added. */
		variation?: {
			name: string;
			note: string | null;
			lines: VariationLine[];
			stale: VariationChange[];
		} | null;
	}

	let { recipe, initialServings, variation = null }: Props = $props();

	// Stored only as a valid http(s) URL (createRecipe), so this parses.
	const sourceHost = $derived(
		recipe.source_url ? new URL(recipe.source_url).hostname.replace(/^www\./, '') : null
	);

	const baseServings = $derived(toNumber(recipe.servings, 1));
	// Seeded once from the prop on purpose: the parent keys this component per recipe.
	// svelte-ignore state_referenced_locally
	let servings = $state(initialServings ?? toNumber(recipe.servings, 1));

	const locale = $derived.by(() => {
		const current = getLocale();
		return isSupportedLocale(current) ? current : DEFAULT_LOCALE;
	});

	const scaledIngredients = $derived(
		scaleIngredients(recipe.ingredients ?? [], baseServings, servings, locale)
	);
</script>

<div class="grid grid-cols-1 gap-6 lg:grid-cols-3">
	<div
		class="flex flex-col gap-4 rounded-xl border border-stone-200 bg-white p-4 shadow-sm sm:p-5 lg:col-span-1"
	>
		<div>
			<h1 class="font-serif text-3xl text-stone-900">{recipe.title}</h1>
			{#if recipe.description}
				<p class="mt-2 text-stone-600">{recipe.description}</p>
			{/if}
		</div>

		<RecipeTagBadges category={recipe.category?.name} tags={recipe.tags.map((tag) => tag.name)} />

		{#if sourceHost}
			<a
				href={recipe.source_url}
				target="_blank"
				rel="noopener noreferrer"
				aria-label={m.recipes_detail_source({ host: sourceHost })}
				class="inline-flex w-fit items-center gap-1 rounded-full border border-stone-200 px-3 py-1 text-xs text-stone-600 hover:border-clay/40 hover:text-clay"
			>
				<ExternalLink class="size-3" aria-hidden="true" />
				{sourceHost}
			</a>
		{/if}

		<div class="flex flex-wrap gap-3 lg:flex-col">
			{#if recipe.prep_time_minutes != null}
				<TimeStat icon="clock" label={m.recipes_detail_prep()} minutes={recipe.prep_time_minutes} />
			{/if}
			{#if recipe.cook_time_minutes != null}
				<TimeStat icon="flame" label={m.recipes_detail_cook()} minutes={recipe.cook_time_minutes} />
			{/if}
			{#if recipe.total_time_minutes != null}
				<TimeStat
					icon="timer"
					label={m.recipes_detail_total()}
					minutes={recipe.total_time_minutes}
				/>
			{/if}
		</div>

		<NutritionStats
			calories={recipe.calories}
			fatContent={recipe.fat_content}
			carbohydrateContent={recipe.carbohydrate_content}
			proteinContent={recipe.protein_content}
		/>
	</div>

	<div class="lg:col-span-2">
		<RecipeHero title={recipe.title} imagePath={recipe.image_path} />
	</div>
</div>

<!-- On a wide screen the notes sit in the ingredients column, under the ingredients, while the
     steps span both rows; on a phone they follow the steps. -->
<div class={['grid grid-cols-1 gap-6 lg:grid-cols-3', recipe.notes && 'lg:grid-rows-[auto_1fr]']}>
	<section class="rounded-xl border border-stone-200 bg-white p-4 shadow-sm sm:p-5 lg:col-span-1">
		<div class="mb-3 flex items-center justify-between">
			<h2 class="font-serif text-xl text-stone-900">{m.recipes_detail_ingredients()}</h2>
		</div>
		<ServingsStepper bind:value={servings} />
		{#if variation && variation.stale.length > 0}
			<div
				role="alert"
				class="mt-4 flex gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
			>
				<TriangleAlert class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
				<div>
					<p class="font-medium">{m.recipe_variation_needs_fixing()}</p>
					<p>{m.recipe_variation_stale_description()}</p>
					<ul class="mt-1 list-disc pl-5">
						{#each variation.stale as change, index (index)}
							<li>{change.from}{change.to ? ` → ${change.to}` : ''}</li>
						{/each}
					</ul>
				</div>
			</div>
		{/if}
		<div class="mt-4">
			<IngredientList
				items={scaledIngredients.map((ingredient) => ({
					key: ingredient.id,
					text: ingredient.displayText
				}))}
				line={variation ? variationLine : undefined}
			/>
		</div>
	</section>

	<section
		class={[
			'rounded-xl border border-stone-200 bg-white p-4 shadow-sm sm:p-5 lg:col-span-2',
			recipe.notes && 'lg:row-span-2'
		]}
	>
		<h2 class="mb-3 font-serif text-xl text-stone-900">
			{m.recipes_detail_instructions()}
		</h2>
		{#if variation?.note}
			<div class="mb-4 rounded-md border border-clay/30 bg-clay/5 px-3 py-2 text-stone-700">
				<p class="text-sm font-medium text-stone-900">
					{m.recipe_variation_note_for({ group: variation.name })}
				</p>
				<p class="whitespace-pre-line">{variation.note}</p>
			</div>
		{/if}
		<InstructionList
			items={(recipe.instructions ?? []).map((step) => ({
				key: step.id,
				step_number: step.step_number,
				text: step.text
			}))}
		/>
	</section>

	{#if recipe.notes}
		<section
			class="rounded-xl border border-stone-200 bg-white p-4 shadow-sm sm:p-5 lg:col-start-1 lg:self-start"
		>
			<h2 class="mb-3 font-serif text-xl text-stone-900">{m.recipes_detail_notes()}</h2>
			<p class="whitespace-pre-line text-stone-700">{recipe.notes}</p>
		</section>
	{/if}
</div>

{#snippet variationLine(index: number)}
	{@const line = variation?.lines[index]}
	{scaledIngredients[index].displayText}
	{#if line?.kind === 'swapped'}
		<span class="text-xs text-stone-500">
			<!-- The name only: the main line's amount is for the recipe's own servings. -->
			({m.recipe_variation_instead_of({ name: parseIngredientLine(line.replaces ?? '').name })})
		</span>
	{:else if line?.kind === 'added'}
		<span class="text-xs text-stone-500">({m.recipe_variation_added()})</span>
	{/if}
{/snippet}
