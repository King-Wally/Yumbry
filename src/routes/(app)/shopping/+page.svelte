<script lang="ts">
	import { FileSpreadsheet, ShoppingBasket, Square, SquareCheck, X } from '@lucide/svelte';
	import { downloadBlob, shareOrDownloadFile } from '#lib/client/export-share.ts';
	import { hydrated } from '#lib/client/hydrated.svelte.ts';
	import { isStandalonePwa } from '#lib/client/install-platform.ts';
	import { loadMarks, saveMarks, type ShoppingMarks } from '#lib/client/shopping-marks.ts';
	import Card from '#lib/components/ui/Card.svelte';
	import CardHeader from '#lib/components/ui/CardHeader.svelte';
	import PageHeader from '#lib/components/ui/PageHeader.svelte';
	import PrintButton from '#lib/components/ui/PrintButton.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { formatCampDay } from '#lib/shared/camp/dates.ts';
	import { parseIngredientLine } from '#lib/shared/recipe/ingredient-parser.ts';
	import { toCsv } from '#lib/shared/camp/shopping.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const locale = $derived(getLocale());
	const contents = $derived(data.contents);
	const marksKey = $derived(data.marksKey);

	// Ticks and extra items live in this browser, so the server renders the list without them.
	let marks = $derived<ShoppingMarks>(
		hydrated.current ? loadMarks(marksKey) : { ticked: [], extras: [] }
	);

	function change(next: Partial<ShoppingMarks>) {
		marks = { ...marks, ...next };
		saveMarks(marksKey, marks);
	}

	function toggleLine(key: string) {
		change({
			ticked: marks.ticked.includes(key)
				? marks.ticked.filter((k) => k !== key)
				: [...marks.ticked, key]
		});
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
	}

	const focus = (node: HTMLInputElement) => node.focus();

	// Built here rather than on the server, which doesn't know the ticks and extra items.
	function downloadCsv() {
		const yes = (ticked: boolean) => (ticked ? m.shopping_csv_yes() : '');
		const csv = toCsv([
			[
				m.shopping_csv_item(),
				m.shopping_csv_amount(),
				m.shopping_csv_unit(),
				m.shopping_csv_ticked(),
				m.shopping_csv_sources()
			],
			...contents.lines.map((line) => [
				line.name,
				line.amount ?? '',
				line.unit ?? '',
				yes(marks.ticked.includes(line.key)),
				line.sources.join(', ')
			]),
			...marks.extras.map((extra) => [extra.text, extra.amount, '', yes(extra.ticked), ''])
		]);
		const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
		const filename = 'shopping-list.csv';
		if (isStandalonePwa()) void shareOrDownloadFile({ blob, filename });
		else downloadBlob(blob, filename);
	}
</script>

{#snippet tick(ticked: boolean, amount: string, name: string, onclick: () => void)}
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
		</span>
	</button>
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
		<ul class="divide-y divide-stone-100">
			{#each contents.lines as line (line.key)}
				<li class="break-inside-avoid">
					{@render tick(
						marks.ticked.includes(line.key),
						[line.amount, line.unit].filter(Boolean).join(' '),
						line.name,
						() => toggleLine(line.key)
					)}
					<p class="pb-2 pl-10 text-xs text-stone-500">
						{m.shopping_from_recipes({ recipes: line.sources.join(', ') })}
					</p>
				</li>
			{/each}
			{#each marks.extras as extra, i (i)}
				<li class="flex break-inside-avoid items-start gap-1">
					{@render tick(extra.ticked, extra.amount, extra.text, () => toggleExtra(i))}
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
