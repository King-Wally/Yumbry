<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import Button from '#lib/components/ui/Button.svelte';
	import PageHeader from '#lib/components/ui/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { formatCampDay } from '#lib/shared/camp/dates.ts';
	import { MAX_PREP_NOTE, PREP_MAX_DAYS_BEFORE } from '#lib/shared/camp/prep.ts';
	import { slotLabel } from '#lib/shared/camp/slots.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const dish = $derived(data.dish);
	// After a refused submit, show what was submitted; otherwise the saved reminder (1 day by default).
	const values = $derived(
		form?.values ?? {
			daysBefore: String(dish.prep?.daysBefore ?? 1),
			note: dish.prep?.note ?? ''
		}
	);
	// Bound with a defaultValue so hydration keeps a note typed before it (see CLAUDE.md).
	const startNote = untrack(() => values.note);
	let note = $state(startNote);
	const days = Array.from({ length: PREP_MAX_DAYS_BEFORE + 1 }, (_, i) => i);

	const input =
		'mt-1.5 block w-full rounded-md border border-stone-300 px-3 py-2 text-base focus:border-clay focus:outline-none';
</script>

<div class="mx-auto max-w-settings space-y-4">
	<PageHeader
		backHref="/planner#{dish.date}"
		title={m.planner_prep_title({
			slot: slotLabel(dish.slot),
			day: formatCampDay(dish.date, getLocale()),
			title: dish.title
		})}
	/>

	<form method="POST" action="?dish={dish.id}&/save" use:enhance class="flex flex-col gap-4">
		<label class="block text-sm font-medium text-stone-700">
			{m.planner_prep_days_label()}
			<select name="days_before" class="{input} min-h-11">
				{#each days as count (count)}
					<option value={String(count)} selected={values.daysBefore === String(count)}>
						{count === 0 ? m.planner_prep_same_day() : m.planner_prep_days_before({ count })}
					</option>
				{/each}
			</select>
		</label>
		<label class="block text-sm font-medium text-stone-700">
			{m.planner_prep_note_label()}
			<textarea
				name="note"
				rows="4"
				maxlength={MAX_PREP_NOTE}
				bind:value={note}
				defaultValue={startNote}
				class={input}></textarea>
		</label>
		<div class="flex flex-wrap items-center gap-3">
			<Button type="submit">{m.planner_prep_save()}</Button>
			{#if form?.error}
				<p role="alert" class="text-[13px] text-red-600">{form.error}</p>
			{/if}
		</div>
	</form>

	{#if dish.prep}
		<form method="POST" action="?dish={dish.id}&/clear" use:enhance>
			<Button type="submit" variant="danger">{m.planner_prep_clear()}</Button>
		</form>
	{/if}
</div>
