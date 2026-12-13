<script lang="ts">
	import { TriangleAlert } from '@lucide/svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { mainLineShares, variantShare, type RecipeVariant } from '#lib/shared/camp/parts.ts';
	import { DEFAULT_LOCALE, isSupportedLocale } from '#lib/shared/i18n/locale.ts';
	import type { Ingredient } from '#lib/shared/recipe/dto.ts';
	import { scaleIngredients } from '#lib/shared/recipe/scaling.ts';
	import DietIcon from '#lib/components/ui/DietIcon.svelte';
	import IngredientList from '#lib/components/recipe/IngredientList.svelte';

	/**
	 * A recipe's ingredient lines scaled to `servings`. Each diet group's swap or removal sits under
	 * the main line it changes, marked with the group's icon and name; its additions follow the
	 * list. A swap is scaled to its group (the stepper's servings times the group's share of the
	 * camp), and the main line it changes to everyone else.
	 */
	interface Props {
		ingredients: readonly Ingredient[];
		baseServings: number;
		servings: number;
		variants?: RecipeVariant[];
		/** The camp's headcount the stepper starts at; a group's share is its count over this. */
		campServings?: number | null;
	}

	let { ingredients, baseServings, servings, variants = [], campServings = null }: Props = $props();

	const locale = $derived.by(() => {
		const current = getLocale();
		return isSupportedLocale(current) ? current : DEFAULT_LOCALE;
	});

	const shares = $derived(mainLineShares(ingredients.length, variants, campServings));
	const main = $derived(
		ingredients.map(
			(ingredient, i) =>
				scaleIngredients([ingredient], baseServings, servings * shares[i], locale)[0]
		)
	);
	// Per variant, its lines scaled; a line's index is the same as in `variant.lines`.
	const scaledVariants = $derived(
		variants.map((variant) =>
			scaleIngredients(
				variant.ingredients,
				baseServings,
				servings * variantShare(variant, campServings),
				locale
			)
		)
	);

	/** What the variants do to main line `index`, in the groups' order. */
	function changesTo(index: number) {
		return variants.flatMap((variant, v) => {
			const swapped = variant.lines.findIndex((line) => line.mainIndex === index);
			if (swapped !== -1) {
				return [{ variant, text: scaledVariants[v][swapped].displayText, removed: false }];
			}
			return variant.removed.includes(index) ? [{ variant, text: '', removed: true }] : [];
		});
	}

	const added = $derived(
		variants.flatMap((variant, v) =>
			variant.lines.flatMap((line, i) =>
				line.kind === 'added' ? [{ variant, text: scaledVariants[v][i].displayText }] : []
			)
		)
	);

	const stale = $derived(variants.filter((variant) => variant.stale.length > 0));
</script>

{#each stale as variant (variant.groupId)}
	<div
		role="alert"
		class="mb-4 flex gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
	>
		<TriangleAlert class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
		<div>
			<p class="font-medium">{m.recipe_variation_needs_fixing()} · {variant.name}</p>
			<p>{m.recipe_variation_stale_description()}</p>
			<ul class="mt-1 list-disc pl-5">
				{#each variant.stale as change, index (index)}
					<li>{change.from}{change.to ? ` → ${change.to}` : ''}</li>
				{/each}
			</ul>
		</div>
	</div>
{/each}
<IngredientList
	items={[
		...main.map((ingredient) => ({ key: ingredient.id, text: ingredient.displayText })),
		...added.map((_, i) => ({ key: `added-${i}`, text: '' }))
	]}
	line={addedLine}
	after={mainChanges}
/>

{#snippet mainChanges(index: number)}
	{#if index < main.length}
		{#each changesTo(index) as change (change.variant.groupId)}
			<span class="mt-0.5 flex items-baseline gap-1.5 text-sm text-stone-600">
				<DietIcon icon={change.variant.icon} size={14} />
				{#if change.removed}
					{m.recipe_variation_left_out({ group: change.variant.name })}
				{:else}
					<span>{change.text}</span>
					<span class="text-xs text-stone-500">({change.variant.name})</span>
				{/if}
			</span>
		{/each}
	{/if}
{/snippet}

{#snippet addedLine(index: number)}
	{#if index < main.length}
		{main[index].displayText}
	{:else}
		{@const line = added[index - main.length]}
		<span class="flex items-baseline gap-1.5">
			<DietIcon icon={line.variant.icon} size={14} />
			<span>{line.text}</span>
			<span class="text-xs text-stone-500">
				({m.recipe_variation_added_for({ group: line.variant.name })})
			</span>
		</span>
	{/if}
{/snippet}
