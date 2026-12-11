<script lang="ts">
	import { enhance } from '$app/forms';
	import { Plus, Settings2, X } from '@lucide/svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { CAMP_DAYS, formatCampDay } from '#lib/shared/camp/dates.ts';
	import { MEAL_SLOTS, slotLabel } from '#lib/shared/camp/slots.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const headcount = $derived(data.settings.headcount);
	const locale = $derived(getLocale());

	const cellClass = 'lg:[grid-column:var(--col)] lg:[grid-row:var(--row)]';
</script>

<div class="space-y-4">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<h1 class="font-serif text-2xl font-bold text-stone-900">{m.planner_title()}</h1>
		<a
			href="/camp/settings"
			class="inline-flex items-center gap-2 rounded-md border border-stone-300 px-3 py-1.5 text-sm transition-colors hover:border-stone-400 hover:bg-stone-100"
		>
			<Settings2 class="h-4 w-4" />
			{m.camp_settings_title()}
		</a>
	</div>

	{#if headcount === null}
		<p class="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
			{m.planner_no_headcount()}
			<a href="/camp/settings" class="font-medium underline">{m.camp_settings_title()}</a>
		</p>
	{/if}

	<!-- One markup for both layouts: on a phone every day is a card listing its meals; from `lg` the
	     day sections dissolve (display: contents) and their cells are placed on one grid, days as
	     columns and meals as rows. -->
	<div class="overflow-x-auto">
		<div class="grid grid-cols-1 gap-4 lg:grid-cols-[auto_repeat(8,minmax(8rem,1fr))] lg:gap-2">
			{#each MEAL_SLOTS as slot, s (slot)}
				<div
					aria-hidden="true"
					class="hidden self-center pr-2 text-sm font-medium text-stone-500 lg:block"
					style:grid-column="1"
					style:grid-row={s + 2}
				>
					{slotLabel(slot)}
				</div>
			{/each}

			{#each CAMP_DAYS as day, d (day)}
				{@const dayLabel = formatCampDay(day, locale)}
				<section
					id={day}
					aria-label={dayLabel}
					class="space-y-3 rounded-xl border border-stone-200 bg-white p-4 shadow-sm lg:contents"
				>
					<h2
						class="font-serif text-lg text-stone-900 lg:text-center lg:text-base {cellClass}"
						style:--col={d + 2}
						style:--row="1"
					>
						{dayLabel}
					</h2>

					{#each MEAL_SLOTS as slot, s (slot)}
						{@const dishes = data.dishes.filter((dish) => dish.date === day && dish.slot === slot)}
						<div
							class="flex flex-col gap-2 lg:rounded-lg lg:border lg:border-stone-200 lg:bg-white lg:p-2 {cellClass}"
							style:--col={d + 2}
							style:--row={s + 2}
						>
							<h3 class="text-xs font-medium tracking-wide text-stone-500 uppercase lg:sr-only">
								{slotLabel(slot)}
							</h3>

							{#if dishes.length > 0}
								<ul class="space-y-2">
									{#each dishes as dish (dish.id)}
										<li class="rounded-md border border-stone-200 bg-stone-50 p-2 text-sm">
											<div class="flex items-start justify-between gap-1">
												<div class="min-w-0">
													<a
														href="/recipes/{dish.recipeId}"
														class="font-medium break-words text-stone-900 hover:text-clay"
													>
														{dish.title}
													</a>
												</div>
												<form method="POST" action="?/remove" use:enhance>
													<input type="hidden" name="dish" value={dish.id} />
													<button
														type="submit"
														aria-label={m.planner_remove()}
														class="shrink-0 rounded p-0.5 text-stone-500 transition hover:bg-stone-200 hover:text-red-700"
													>
														<X class="h-4 w-4" />
													</button>
												</form>
											</div>
										</li>
									{/each}
								</ul>
							{/if}

							<a
								href="/planner/pick?date={day}&slot={slot}"
								aria-label={m.planner_add_dish_label({ slot: slotLabel(slot), day: dayLabel })}
								class="flex min-h-8 flex-1 items-center justify-center rounded-md text-stone-500 hover:bg-stone-50 hover:text-clay"
							>
								<Plus class="h-3.5 w-3.5" />
							</a>
						</div>
					{/each}
				</section>
			{/each}
		</div>
	</div>
</div>
