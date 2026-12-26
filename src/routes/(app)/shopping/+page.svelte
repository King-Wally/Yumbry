<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { deserialize, enhance } from '$app/forms';
	import {
		ArrowRightLeft,
		FileSpreadsheet,
		ShoppingBasket,
		Square,
		SquareCheck,
		X
	} from '@lucide/svelte';
	import { downloadBlob, shareOrDownloadFile } from '#lib/client/export-share.ts';
	import { hydrated } from '#lib/client/hydrated.svelte.ts';
	import { isStandalonePwa } from '#lib/client/install-platform.ts';
	import { backgroundFetch } from '#lib/client/server-status.svelte.ts';
	import { loadMarks, saveMarks, type ShoppingMarks } from '#lib/client/shopping-marks.ts';
	import Card from '#lib/components/ui/Card.svelte';
	import CardHeader from '#lib/components/ui/CardHeader.svelte';
	import PageHeader from '#lib/components/ui/PageHeader.svelte';
	import PrintButton from '#lib/components/ui/PrintButton.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { formatCampDay } from '#lib/shared/camp/dates.ts';
	import {
		SHOPPING_SECTIONS,
		sectionLabel,
		SWEDISH_SECTIONS,
		type ShoppingSection
	} from '#lib/shared/camp/sections.ts';
	import { nameKey, tickKeys, toCsv, type ShoppingLine } from '#lib/shared/camp/shopping.ts';
	import { slotLabel } from '#lib/shared/camp/slots.ts';
	import { parseIngredientLine } from '#lib/shared/recipe/ingredient-parser.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const locale = $derived(getLocale());
	const contents = $derived(data.contents);
	const marksKey = $derived(data.marksKey);
	const bySection = $derived(data.sort === 'section');
	const daysQuery = $derived(data.days.map((day) => `day=${day}`).join('&'));

	const groups = $derived(
		contents.groups.map(({ section, dish, lines }) => ({
			key: dish ? `dish-${dish.id}` : (section ?? 'unsorted'),
			title: dish
				? `${dish.title} · ${formatCampDay(dish.date, locale)} · ${slotLabel(dish.slot)}`
				: section
					? sectionLabel(section)
					: m.shopping_unsorted(),
			section: section ?? null,
			unsorted: section === null,
			lines
		}))
	);

	// Ticks and extra items live in this browser, so the server renders the list without them.
	let marks = $derived<ShoppingMarks>(
		hydrated.current ? loadMarks(marksKey) : { ticked: [], extras: [] }
	);

	function change(next: Partial<ShoppingMarks>) {
		marks = { ...marks, ...next };
		saveMarks(marksKey, marks);
	}

	function isTicked(line: ShoppingLine) {
		return tickKeys(line).every((key) => marks.ticked.includes(key));
	}

	function toggleLine(line: ShoppingLine) {
		const keys = tickKeys(line);
		const others = marks.ticked.filter((key) => !keys.includes(key));
		change({ ticked: isTicked(line) ? others : [...others, ...keys] });
	}

	function toggleExtra(index: number) {
		change({
			extras: marks.extras.map((e, i) => (i === index ? { ...e, ticked: !e.ticked } : e))
		});
	}

	// The same free-text line as an ingredient: "2 kg charcoal" is read the way recipes read it.
	let adding = $state(false);

	function addExtra(line: string) {
		adding = false;
		if (!line.trim()) return;
		const { amount, unit, name } = parseIngredientLine(line);
		change({
			extras: [
				...marks.extras,
				{ text: name.trim(), amount: [amount, unit].filter(Boolean).join(' '), ticked: false }
			]
		});
		void translateExtras();
	}

	/** The Swedish name to show next to `name`: none when it is the same word. */
	function swedishName(name: string, swedish: string | undefined) {
		return swedish && nameKey(swedish) !== nameKey(name) ? swedish : '';
	}

	let left = false;
	onDestroy(() => (left = true));

	/** Asks for the Swedish names the extra items lack. Silent when it fails: the next opening of the
	 * list tries again. */
	async function translateExtras() {
		const untranslated = marks.extras.filter((extra) => extra.text && !extra.swedish);
		// The action refuses more (MAX_TRANSLATED, #lib/server/ai/swedish.ts).
		const names = [...new Set(untranslated.map((extra) => extra.text))].slice(0, 25);
		if (names.length === 0 || !data.nutritionConfigured) return;
		const key = marksKey;
		const body = new FormData();
		for (const name of names) body.append('name', name);
		try {
			const response = await backgroundFetch('?/translate', {
				method: 'POST',
				body,
				headers: { 'x-sveltekit-action': 'true' }
			});
			const result = deserialize<{ swedish: Map<string, string> }, never>(await response.text());
			// Another list's marks, or newer ones, may be in storage by now.
			if (left || marksKey !== key || result.type !== 'success' || !result.data) return;
			const { swedish } = result.data;
			if (!marks.extras.some((extra) => !extra.swedish && swedish.has(extra.text))) return;
			change({
				extras: marks.extras.map((extra) =>
					extra.swedish ? extra : { ...extra, swedish: swedish.get(extra.text) }
				)
			});
		} catch {
			// Offline, or not an answer of ours.
		}
	}

	// An effect rather than onMount: the marks are read once the root layout has set `hydrated`.
	$effect(() => {
		if (hydrated.current && marksKey) untrack(() => void translateExtras());
	});

	const headingClass = 'break-after-avoid font-serif text-base font-bold text-stone-900';

	const focus = (node: HTMLInputElement) => node.focus();

	// Built here rather than on the server, which doesn't know the ticks and extra items.
	function downloadCsv() {
		const yes = (ticked: boolean) => (ticked ? m.shopping_csv_yes() : '');
		const csv = toCsv([
			[
				bySection ? m.shopping_csv_section() : m.shopping_csv_meal(),
				m.shopping_csv_item(),
				m.shopping_csv_swedish(),
				m.shopping_csv_amount(),
				m.shopping_csv_unit(),
				m.shopping_csv_ticked(),
				m.shopping_csv_sources()
			],
			...groups.flatMap((group) =>
				group.lines.map((line) => [
					group.section ? `${group.title} · ${SWEDISH_SECTIONS[group.section]}` : group.title,
					line.name,
					swedishName(line.name, contents.swedish.get(nameKey(line.name))),
					line.amount ?? '',
					line.unit ?? '',
					yes(isTicked(line)),
					line.sources.join(', ')
				])
			),
			...marks.extras.map((extra) => [
				m.shopping_extras(),
				extra.text,
				swedishName(extra.text, extra.swedish),
				extra.amount,
				'',
				yes(extra.ticked),
				''
			])
		]);
		const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
		const filename = 'shopping-list.csv';
		if (isStandalonePwa()) void shareOrDownloadFile({ blob, filename });
		else downloadBlob(blob, filename);
	}
</script>

{#snippet tick(
	ticked: boolean,
	amount: string,
	name: string,
	swedish: string | undefined,
	onclick: () => void
)}
	<button
		type="button"
		aria-pressed={ticked}
		disabled={!hydrated.current}
		{onclick}
		class="flex w-full items-start gap-3 rounded-md px-2 py-2 text-left transition hover:bg-stone-50"
	>
		{#if ticked}
			<SquareCheck class="mt-0.5 h-5 w-5 shrink-0 text-clay" aria-hidden="true" />
		{:else}
			<Square class="mt-0.5 h-5 w-5 shrink-0 text-stone-400" aria-hidden="true" />
		{/if}
		<span class={['min-w-0', ticked && 'text-stone-400 line-through']}>
			{#if amount}<span class="font-medium">{amount}</span>{/if}
			{name}
			{#if swedishName(name, swedish)}
				<span lang="sv" class={[!ticked && 'text-stone-500']}>· {swedish}</span>
			{/if}
		</span>
	</button>
{/snippet}

{#snippet sortLink(label: string, href: string, active: boolean)}
	<a
		{href}
		aria-current={active ? 'true' : undefined}
		data-sveltekit-replacestate
		data-sveltekit-noscroll
		class={[
			'rounded-full px-3 py-1 text-sm transition',
			active ? 'bg-clay text-white' : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
		]}
	>
		{label}
	</a>
{/snippet}

{#snippet sectionPicker(name: string, section: ShoppingSection | null)}
	<!-- The days go along: the action's own query replaces the page's. -->
	<form
		method="POST"
		action="?/move&{daysQuery}"
		use:enhance
		class="relative mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-stone-500 focus-within:outline-2 focus-within:outline-clay hover:bg-stone-100 hover:text-clay print:hidden"
	>
		<ArrowRightLeft class="h-4 w-4" aria-hidden="true" />
		<input type="hidden" name="name" value={name} />
		<!-- Invisible over the icon: the heading already names the section. -->
		<select
			name="section"
			aria-label={m.shopping_section_pick({ item: name })}
			title={m.shopping_section_pick({ item: name })}
			disabled={!hydrated.current}
			onchange={(event) => event.currentTarget.form?.requestSubmit()}
			class="absolute inset-0 cursor-pointer opacity-0"
		>
			{#if section === null}
				<option value="" selected disabled>{m.shopping_unsorted()}</option>
			{/if}
			{#each SHOPPING_SECTIONS as option (option)}
				<option value={option} selected={option === section}>{sectionLabel(option)}</option>
			{/each}
		</select>
	</form>
{/snippet}

<article class="mx-auto max-w-settings space-y-6">
	<!-- The title prints; the back link and the actions don't. -->
	<PageHeader backHref="/planner" title={m.shopping_title()} class="print:[&>a]:hidden">
		<div class="flex flex-wrap items-center justify-end gap-2 print:hidden">
			<PrintButton />
			<button
				type="button"
				onclick={downloadCsv}
				disabled={!hydrated.current}
				class="inline-flex items-center gap-2 rounded-md border border-stone-300 px-3 py-1.5 text-sm transition-colors hover:border-stone-400 hover:bg-stone-100"
			>
				<FileSpreadsheet class="h-4 w-4" />
				{m.shopping_csv()}
			</button>
		</div>
	</PageHeader>

	{#if !contents.hasHeadcount}
		<p
			class="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 print:hidden"
		>
			{m.shopping_no_headcount()}
			<a href="/camp/settings" class="font-medium underline">{m.camp_settings_title()}</a>
		</p>
	{:else if !contents.hasDishes}
		<p class="text-stone-600 print:hidden">{m.shopping_nothing_planned()}</p>
	{/if}

	<Card class="print:border-0 print:p-0 print:shadow-none">
		<CardHeader
			title={m.shopping_items_title()}
			description={data.days.map((day) => formatCampDay(day, locale)).join(' · ')}
		>
			{#snippet icon()}<ShoppingBasket size={20} strokeWidth={2} />{/snippet}
		</CardHeader>
		<!-- Real links, so the order can be switched before hydration. -->
		<nav aria-label={m.shopping_sort_label()} class="mb-4 flex flex-wrap gap-2 print:hidden">
			{@render sortLink(m.shopping_sort_section(), `?${daysQuery}`, bySection)}
			{@render sortLink(m.shopping_sort_recipe(), `?${daysQuery}&sort=recipe`, !bySection)}
		</nav>
		<div class="space-y-6">
			{#each groups as group (group.key)}
				<section aria-labelledby="group-{group.key}">
					<h3 id="group-{group.key}" class={headingClass}>
						{group.title}
						{#if group.section}
							<span lang="sv" class="text-stone-500">· {SWEDISH_SECTIONS[group.section]}</span>
						{/if}
					</h3>
					{#if group.unsorted}
						<p class="text-[13px] text-stone-500 print:hidden">{m.shopping_unsorted_hint()}</p>
					{/if}
					<ul class="divide-y divide-stone-100">
						{#each group.lines as line (line.key)}
							<li class="break-inside-avoid">
								<div class="flex items-start gap-1">
									{@render tick(
										isTicked(line),
										[line.amount, line.unit].filter(Boolean).join(' '),
										line.name,
										contents.swedish.get(nameKey(line.name)),
										() => toggleLine(line)
									)}
									{#if bySection}
										{@render sectionPicker(line.name, group.section)}
									{/if}
								</div>
								{#if bySection}
									<p class="-mt-1 pb-2 pl-10 text-xs text-stone-500">
										{m.shopping_from_recipes({ recipes: line.sources.join(', ') })}
									</p>
								{/if}
							</li>
						{/each}
					</ul>
				</section>
			{/each}
			{#if marks.extras.length > 0}
				<section aria-labelledby="group-extras">
					<h3 id="group-extras" class={headingClass}>{m.shopping_extras()}</h3>
					<ul class="divide-y divide-stone-100">
						{#each marks.extras as extra, i (i)}
							<li class="flex break-inside-avoid items-start gap-1">
								{@render tick(extra.ticked, extra.amount, extra.text, extra.swedish, () =>
									toggleExtra(i)
								)}
								<button
									type="button"
									aria-label={m.shopping_extra_remove({ item: extra.text })}
									onclick={() => change({ extras: marks.extras.filter((_, other) => other !== i) })}
									class="rounded p-2 text-stone-500 transition hover:bg-stone-100 hover:text-red-700 print:hidden"
								>
									<X class="h-4 w-4" />
								</button>
							</li>
						{/each}
					</ul>
				</section>
			{/if}
		</div>
		<div class="mt-2 space-y-2 print:hidden">
			{#if adding}
				<input
					type="text"
					maxlength="250"
					aria-label={m.shopping_extra_text()}
					placeholder={m.shopping_extra_placeholder()}
					{@attach focus}
					onkeydown={(e) => {
						if (e.key === 'Enter') {
							e.preventDefault();
							addExtra(e.currentTarget.value);
						} else if (e.key === 'Escape') adding = false;
					}}
					onblur={(e) => adding && addExtra(e.currentTarget.value)}
					class="min-h-11 w-full rounded-md border border-stone-300 px-3 py-2 text-base focus:border-clay focus:outline-none"
				/>
			{/if}
			<div class="flex justify-end">
				<button
					type="button"
					onclick={() => (adding = true)}
					disabled={!hydrated.current}
					class="inline-flex min-h-11 items-center rounded-md border border-dashed border-stone-300 px-4 text-sm text-stone-500 transition-colors duration-200 hover:border-clay hover:text-clay"
				>
					{m.shopping_extra_add()}
				</button>
			</div>
		</div>
	</Card>
</article>
