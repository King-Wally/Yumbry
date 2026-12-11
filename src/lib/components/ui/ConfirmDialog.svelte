<script lang="ts">
	import { enhance } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/components/ui/Button.svelte';
	import Dialog from '#lib/components/ui/Dialog.svelte';

	interface Props {
		open: boolean;
		title: string;
		description?: string;
		confirmLabel?: string;
		/** The form action to POST to on confirm (e.g. `?/delete`). The dialog closes once it succeeds. */
		action: string;
		danger?: boolean;
		/** Why the action was refused, shown above the buttons. */
		error?: string;
	}

	let {
		open = $bindable(),
		title,
		description,
		confirmLabel,
		action,
		danger = false,
		error
	}: Props = $props();

	let submitting = $state(false);
</script>

<Dialog bind:open {title} {description}>
	<form
		method="POST"
		{action}
		use:enhance={() => {
			submitting = true;
			return async ({ result, update }) => {
				submitting = false;
				if (result.type === 'success') open = false;
				await update();
			};
		}}
	>
		{#if error}
			<p role="alert" class="mb-4 text-sm text-red-600">{error}</p>
		{/if}
		<div class="flex justify-end gap-2">
			<button
				type="button"
				onclick={() => (open = false)}
				class="rounded-md border border-stone-300 px-4 py-2 text-sm transition-colors hover:border-stone-400 hover:bg-stone-100"
			>
				{m.common_cancel()}
			</button>
			<Button
				type="submit"
				variant={danger ? 'dangerSolid' : 'primary'}
				loading={submitting}
				loadingLabel={m.common_working()}
			>
				{confirmLabel ?? m.common_confirm()}
			</Button>
		</div>
	</form>
</Dialog>
