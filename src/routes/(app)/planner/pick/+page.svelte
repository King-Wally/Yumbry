<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { afterNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import { Plus } from '@lucide/svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import PageHeader from '#lib/components/ui/PageHeader.svelte';
	import SearchBar from '#lib/components/recipe-list/SearchBar.svelte';
	import { formatCampDay } from '#lib/shared/camp/dates.ts';
	import { slotLabel } from '#lib/shared/camp/slots.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const title = $derived(
		m.planner_pick_add_title({
			slot: slotLabel(data.target.slot),
			day: formatCampDay(data.target.date, getLocale())
		})
	);

	// As on the recipe list: live search once hydrated, the GET form (Enter) before that.
	let search = $state(untrack(() => data.search));
	afterNavigate(({ type }) => {
		if (type !== 'goto') search = data.search;
	});

	function navigate() {
		const url = new URL(page.url.href);
		if (search) url.searchParams.set('search', search);
		else url.searchParams.delete('search');
		goto(url, { replace: true, reset: false });
	}
</script>

{#snippet target()}
	<input type="hidden" name="date" value={data.target.date} />
	<input type="hidden" name="slot" value={data.target.slot} />
{/snippet}

<div class="mx-auto max-w-settings space-y-4">
	<PageHeader backHref="/planner#{data.target.date}" {title} />

	<form method="GET" onsubmit={(event) => event.preventDefault()}>
		{@render target()}
		<SearchBar bind:value={search} oninput={navigate} />
	</form>

	{#if data.recipes.length === 0}
		<p class="text-stone-500">{m.recipes_list_empty()}</p>
	{:else}
		<ul class="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white shadow-sm">
			{#each data.recipes as recipe (recipe.id)}
				<li>
					<form method="POST" action="?/pick" use:enhance>
						{@render target()}
						<input type="hidden" name="recipe" value={recipe.id} />
						<button
							type="submit"
							class="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-stone-800 transition hover:bg-stone-50"
						>
							{recipe.title}
							<Plus class="h-4 w-4 shrink-0 text-stone-400" aria-hidden="true" />
						</button>
					</form>
				</li>
			{/each}
		</ul>
	{/if}
</div>
