<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { AlarmClock, AlarmClockCheck, Plus, Settings2, ShoppingCart, X } from '@lucide/svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import PrintButton from '#lib/components/ui/PrintButton.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { CAMP_DAYS, formatCampDay } from '#lib/shared/camp/dates.ts';
	import { groupPrep } from '#lib/shared/camp/prep.ts';
	import { MEAL_SLOTS, slotLabel } from '#lib/shared/camp/slots.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const headcount = $derived(data.settings.headcount);
	const locale = $derived(getLocale());
	// `?shopping` turns the day headings into checkboxes that pick a shopping list's days.
	const selecting = $derived(page.url.searchParams.has('shopping'));
	const prep = $derived(groupPrep(data.dishes));
	// The prep reminders get a row above the meals, only when there are any.
	const prepRow = $derived(
		prep.beforeCamp.length > 0 || Object.keys(prep.byDay).length > 0 ? 1 : 0
	);

	const actionClass =
		'inline-flex items-center gap-2 rounded-md border border-stone-300 px-3 py-1.5 text-sm transition-colors hover:border-stone-400 hover:bg-stone-100';
	const cellClass = 'wide:[grid-column:var(--col)] wide:[grid-row:var(--row)]';
</script>

{#snippet reminder(item: (typeof prep.beforeCamp)[number])}
	<span class="whitespace-pre-line text-stone-900">{item.prep.note}</span>
	<span class="text-stone-600">
		– {m.planner_prep_for({
			slot: slotLabel(item.slot),
			day: formatCampDay(item.date, locale),
			title: item.title
		})}
	</span>
{/snippet}

<div class="space-y-4 [page:planner]">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<h1 class="font-serif text-2xl font-bold text-stone-900">{m.planner_title()}</h1>
		{#if selecting}
			<!-- The day checkboxes below join this form by its id: the grid holds forms of its own. -->
			<form
				id="shopping-days"
				method="GET"
				action="/shopping"
				class="flex flex-wrap items-center gap-2 print:hidden"
			>
				<p class="text-sm text-stone-600">{m.shopping_pick_days()}</p>
				<Button type="submit">{m.shopping_create()}</Button>
				<a href="/planner" class={actionClass}>{m.common_cancel()}</a>
			</form>
		{:else}
			<div class="flex flex-wrap items-center gap-2 print:hidden">
				<PrintButton pdfHref="/planner/pdf" />
				<a href="/planner?shopping" class={actionClass}>
					<ShoppingCart class="h-4 w-4" />
					{m.shopping_title()}
				</a>
				<a href="/camp/settings" class={actionClass}>
					<Settings2 class="h-4 w-4" />
					{m.camp_settings_title()}
				</a>
			</div>
		{/if}
	</div>

	{#if headcount === null}
		<p
			class="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 print:hidden"
		>
			{m.planner_no_headcount()}
			<a href="/camp/settings" class="font-medium underline">{m.camp_settings_title()}</a>
		</p>
	{/if}

	<!-- One markup for both layouts: on a phone every day is a card listing its meals; from `lg`, and
	     on paper, the day sections dissolve (display: contents) and their cells are placed on one
	     grid, days as columns and meals as rows. On paper the days shrink to fit the sheet
	     (--day-min) instead of scrolling. -->
	<div class="overflow-x-auto print:overflow-visible">
		<div
			class="grid grid-cols-1 gap-4 [--day-min:8rem] print:text-xs print:[--day-min:0] wide:grid-cols-[auto_repeat(8,minmax(var(--day-min),1fr))] wide:gap-2"
		>
			{#each MEAL_SLOTS as slot, s (slot)}
				<div
					aria-hidden="true"
					class="hidden self-center pr-2 text-sm font-medium text-stone-500 wide:block"
					style:grid-column="1"
					style:grid-row={s + 2 + prepRow}
				>
					{slotLabel(slot)}
				</div>
			{/each}

			{#each CAMP_DAYS as day, d (day)}
				{@const dayLabel = formatCampDay(day, locale)}
				{@const dayPrep = prep.byDay[day] ?? []}
				{@const beforeCamp = d === 0 ? prep.beforeCamp : []}
				<section
					id={day}
					aria-label={dayLabel}
					class="space-y-3 rounded-xl border border-stone-200 bg-white p-4 shadow-sm wide:contents"
				>
					<h2
						class="font-serif text-lg text-stone-900 wide:text-center wide:text-base {cellClass}"
						style:--col={d + 2}
						style:--row="1"
					>
						{#if selecting}
							<label class="inline-flex min-h-11 cursor-pointer items-center gap-2">
								<input
									type="checkbox"
									name="day"
									value={day}
									form="shopping-days"
									class="h-5 w-5 accent-clay"
								/>
								{dayLabel}
							</label>
						{:else}
							{dayLabel}
						{/if}
					</h2>

					{#if dayPrep.length > 0 || beforeCamp.length > 0}
						<div
							class="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-sm {cellClass}"
							style:--col={d + 2}
							style:--row="2"
						>
							{#if beforeCamp.length > 0}
								<div class="rounded-md border border-amber-300 bg-white p-2">
									<h3 class="text-xs font-medium tracking-wide text-amber-900 uppercase">
										{m.planner_prep_before_camp()}
									</h3>
									<ul class="mt-1 space-y-1">
										{#each beforeCamp as item (item.id)}
											<li>
												<span class="font-medium">{formatCampDay(item.prepDay, locale)}:</span>
												{@render reminder(item)}
											</li>
										{/each}
									</ul>
								</div>
							{/if}
							{#if dayPrep.length > 0}
								<h3 class="text-xs font-medium tracking-wide text-amber-900 uppercase">
									{m.planner_prep_heading()}
								</h3>
								<ul class="space-y-1">
									{#each dayPrep as item (item.id)}
										<li>{@render reminder(item)}</li>
									{/each}
								</ul>
							{/if}
						</div>
					{/if}

					{#each MEAL_SLOTS as slot, s (slot)}
						{@const dishes = data.dishes.filter((dish) => dish.date === day && dish.slot === slot)}
						<div
							class={[
								'flex flex-col gap-2 wide:rounded-lg wide:border wide:border-stone-200 wide:bg-white wide:p-2',
								cellClass,
								selecting && 'wide:min-h-12.5'
							]}
							style:--col={d + 2}
							style:--row={s + 2 + prepRow}
						>
							<h3 class="text-xs font-medium tracking-wide text-stone-500 uppercase wide:sr-only">
								{slotLabel(slot)}
							</h3>

							{#if dishes.length > 0}
								<ul class="space-y-2">
									{#each dishes as dish (dish.id)}
										<li class="rounded-md border border-stone-200 bg-stone-50 p-2 text-sm">
											<div class="flex items-start justify-between gap-1">
												<div class="mr-auto min-w-0">
													<a
														href="/recipes/{dish.recipeId}"
														class="font-medium break-words text-stone-900 hover:text-clay"
													>
														{dish.title}
													</a>
												</div>
												{#if !selecting}
													{@const prepLabel = dish.prep
														? m.planner_prep_edit()
														: m.planner_prep_add()}
													<div
														class="flex shrink-0 items-center gap-0.5 print:hidden wide:flex-col-reverse"
													>
														<a
															href="/planner/prep?dish={dish.id}"
															aria-label={prepLabel}
															title={prepLabel}
															class={[
																'rounded p-0.5 transition hover:bg-stone-200 hover:text-clay',
																dish.prep ? 'text-amber-700' : 'text-stone-500'
															]}
														>
															{#if dish.prep}
																<AlarmClockCheck class="h-4 w-4" />
															{:else}
																<AlarmClock class="h-4 w-4" />
															{/if}
														</a>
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
												{/if}
											</div>
										</li>
									{/each}
								</ul>
							{/if}

							{#if !selecting}
								<a
									href="/planner/pick?date={day}&slot={slot}"
									aria-label={m.planner_add_dish_label({ slot: slotLabel(slot), day: dayLabel })}
									class="flex min-h-8 flex-1 items-center justify-center rounded-md text-stone-500 hover:bg-stone-50 hover:text-clay print:hidden"
								>
									<Plus class="h-3.5 w-3.5" />
								</a>
							{/if}
						</div>
					{/each}
				</section>
			{/each}
		</div>
	</div>
</div>
