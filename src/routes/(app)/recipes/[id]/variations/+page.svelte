<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { Salad, TriangleAlert } from '@lucide/svelte';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/components/ui/Button.svelte';
	import Card from '#lib/components/ui/Card.svelte';
	import CardHeader from '#lib/components/ui/CardHeader.svelte';
	import PageHeader from '#lib/components/ui/PageHeader.svelte';
	import ReorderableListEditor from '#lib/components/ui/ReorderableListEditor.svelte';
	import { decimalString } from '#lib/shared/recipe/numeric.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const input =
		'min-h-11 rounded-md border border-stone-300 px-3 py-2 text-base focus:border-clay focus:outline-none';

	let nextKey = 0;
	const keyed = <T extends object>(item: T) => ({ ...item, key: nextKey++ });

	function savedBlocks() {
		return data.groups.map((group) => ({
			id: group.id,
			note: group.note,
			changes: group.changes.map((c) => keyed({ from: c.from ?? '', to: c.to ?? '' }))
		}));
	}

	let blocks = $state(untrack(savedBlocks));
	let saving = $state(false);

	const isStale = (from: string) =>
		from !== '' && !data.lines.some((l) => l.trim() === from.trim());
</script>

<div class="mx-auto max-w-settings">
	<PageHeader
		backHref="/recipes/{data.recipeId}"
		title={m.recipe_variations_title({ title: data.title })}
		class="mb-4"
	/>

	{#if data.groups.length === 0}
		<p class="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
			{m.recipe_variations_no_groups()}
			<a href="/camp/settings" class="font-medium underline">{m.camp_settings_title()}</a>
		</p>
	{:else}
		<p class="mb-4 text-sm text-stone-600">
			{m.recipe_variations_description({ servings: decimalString(data.servings) })}
		</p>

		<form
			method="POST"
			action="?/save"
			class="flex flex-col gap-6"
			use:enhance={() => {
				saving = true;
				return async ({ result, update }) => {
					saving = false;
					await update({ reset: false });
					if (result.type === 'success') blocks = savedBlocks();
				};
			}}
		>
			{#each blocks as block, b (block.id)}
				{@const group = data.groups[b]}
				<Card>
					<CardHeader
						title={group.name}
						description={m.recipe_variations_group_description({ count: group.count })}
					>
						{#snippet icon()}<Salad size={20} strokeWidth={2} />{/snippet}
					</CardHeader>
					<input type="hidden" name="group" value={block.id} />

					{#if group.stale.length > 0}
						<p
							class="mb-3 flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
						>
							<TriangleAlert class="size-4 shrink-0" aria-hidden="true" />
							{m.recipe_variation_stale_description()}
						</p>
					{/if}

					<ReorderableListEditor
						bind:items={block.changes}
						label={m.recipe_variations_changes_label({ group: group.name })}
						addLabel={m.recipe_variations_add()}
						dragHandleLabel={m.recipe_variations_drag_handle()}
						removeLabel={(i) => m.recipe_variations_remove({ group: group.name, number: i + 1 })}
						createItem={() => keyed({ from: '', to: '' })}
					>
						{#snippet row(change, index)}
							<div class="flex flex-1 flex-wrap items-center gap-2">
								<select
									name="from_{block.id}"
									bind:value={change.from}
									aria-label={m.recipe_variations_from({ group: group.name, number: index + 1 })}
									class="{input} min-w-0 flex-1 basis-48 bg-white"
								>
									<option value="">{m.recipe_variations_from_none()}</option>
									{#each data.lines as line, i (i)}
										<option value={line}>{line}</option>
									{/each}
									{#if isStale(change.from)}
										<option value={change.from}>
											{m.recipe_variations_from_stale({ line: change.from })}
										</option>
									{/if}
								</select>
								<span aria-hidden="true" class="text-stone-400">→</span>
								<input
									type="text"
									name="to_{block.id}"
									bind:value={change.to}
									defaultValue={untrack(() => change.to)}
									aria-label={m.recipe_variations_to({ group: group.name, number: index + 1 })}
									placeholder={m.recipe_variations_to_placeholder()}
									class="{input} min-w-0 flex-1 basis-48"
								/>
							</div>
						{/snippet}
					</ReorderableListEditor>

					<label class="mt-4 block text-sm font-medium text-stone-700">
						{m.recipe_variations_note()}
						<textarea
							name="note_{block.id}"
							rows="2"
							aria-label={m.recipe_variations_note_label({ group: group.name })}
							bind:value={block.note}
							defaultValue={untrack(() => block.note)}
							placeholder={m.recipe_variations_note_placeholder()}
							class="{input} mt-1.5 block w-full"></textarea>
					</label>
				</Card>
			{/each}

			<div class="flex flex-wrap items-center gap-4">
				<Button type="submit" loading={saving} loadingLabel={m.camp_settings_saving()}>
					{m.recipe_variations_save()}
				</Button>
				{#if form?.saved}
					<p class="text-[13px] text-green-700">{m.recipe_variations_saved()}</p>
				{/if}
			</div>
		</form>
	{/if}
</div>
