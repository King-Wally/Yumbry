<script lang="ts">
	import { Download, Printer } from '@lucide/svelte';
	import { page } from '$app/state';
	import { hydrated } from '#lib/client/hydrated.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';

	// `pdfHref` is the page's PDF download, `label` the link's text. Without it, or without the PDF
	// sidecar (`pdfConfigured`), the button opens the browser's print dialog instead.
	let { pdfHref, label = m.common_download_pdf() }: { pdfHref?: string; label?: string } = $props();

	const classes =
		'inline-flex items-center gap-2 rounded-md border border-stone-300 px-3 py-1.5 text-sm transition-colors hover:border-stone-400 hover:bg-stone-100';
</script>

{#if pdfHref && page.data.pdfConfigured}
	<!-- A real link, so it works before hydration; the reload keeps the router out of a download. -->
	<a href={pdfHref} download data-sveltekit-reload class={classes}>
		<Download class="h-4 w-4" />
		{label}
	</a>
{:else}
	<button type="button" onclick={() => window.print()} disabled={!hydrated.current} class={classes}>
		<Printer class="h-4 w-4" />
		{m.common_print()}
	</button>
{/if}
