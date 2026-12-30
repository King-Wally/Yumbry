<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { prefersReducedMotion } from 'svelte/motion';
	import { slide } from 'svelte/transition';
	import { applyAction, deserialize } from '$app/forms';
	import { Camera, Upload, X } from '@lucide/svelte';
	import { postForEvents, readEvents } from '#lib/client/event-stream.ts';
	import AiErrorBanner, { type AiError } from '#lib/components/ai/AiErrorBanner.svelte';
	import AiThinking from '#lib/components/ai/AiThinking.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import Card from '#lib/components/ui/Card.svelte';
	import PageHeader from '#lib/components/ui/PageHeader.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { PhotoEvent, PhotoStep } from '#lib/shared/ai/photo-events.ts';
	import type { AiRecipeDraft } from '#lib/shared/ai/recipe-draft.ts';
	import { PHOTO_LIMIT_MB, photoErrorMessage } from '#lib/shared/recipe/photo.ts';

	// An object URL beats a base64 data URL: the file goes up as multipart, so nothing else needs it
	// in memory.
	let photo = $state<{ file: File; url: string } | null>(null);
	let pending = $state(false);
	/** What the server is doing with the photo. */
	let step = $state<PhotoStep>('reading');
	let error = $state.raw<AiError | null>(null);
	/** The recipe read off this photo, so a retry after a failed hand-off doesn't pay for a second reading. */
	let recipe: AiRecipeDraft | null = null;

	const STEP_TEXT: Record<PhotoStep, () => string> = {
		reading: m.import_photo_reading,
		ingredients: m.ai_chat_step_ingredients,
		instructions: m.ai_chat_step_instructions
	};

	// Revokes the previous URL whenever the photo changes, and the last one on unmount.
	$effect(() => {
		if (!photo) return;
		const { url } = photo;
		return () => URL.revokeObjectURL(url);
	});

	// Leaving the page stops listening, so a late answer never pulls the cook to the recipe form.
	const left = new AbortController();
	onMount(() => () => left.abort());

	/** The card slides from the buttons to the photo and back. */
	const slideMs = $derived(prefersReducedMotion.current ? 0 : 300);

	async function choosePhoto(input: HTMLInputElement) {
		const file = input.files?.[0];
		if (!file) return;
		const url = URL.createObjectURL(file);
		// Decoded first, so the card knows how far to slide open. A file the browser can't show goes
		// ahead too: the server says what is wrong with it.
		const image = new Image();
		image.src = url;
		await image.decode().catch(() => {});
		photo = { file, url };
		error = null;
	}

	/** A photo picked before hydration fired no change handler; show it now. Untracked, so the
	 * attachment doesn't re-run on the state it sets. */
	function catchUpEarlyPick(input: HTMLInputElement) {
		untrack(() => choosePhoto(input));
	}

	function removePhoto() {
		photo = null;
		recipe = null;
		error = null;
	}

	/** Reads the photo and goes on to the recipe form. A failure keeps the photo, so the cook can
	 * retry. */
	async function readPhoto() {
		if (!photo || pending) return;
		pending = true;
		step = 'reading';
		error = null;
		try {
			error = recipe ? await review(recipe) : await followReading(photo.file);
		} catch {
			// A dropped connection, a crash, or a server that stopped halfway.
			error = { message: m.common_something_went_wrong() };
		} finally {
			pending = false;
		}
	}

	/** Posts the photo and follows the answer to its last event. Returns what went wrong, if anything. */
	async function followReading(file: File): Promise<AiError | null> {
		// Checked before the upload: past BODY_SIZE_LIMIT the server's refusal is not ours to word.
		if (file.size > PHOTO_LIMIT_MB * 1024 * 1024) {
			return { message: photoErrorMessage('too_large') };
		}
		const body = new FormData();
		body.set('photo', file);
		const response = await postForEvents('/import/photo/read', body, left.signal);
		if (!response) return null;
		if (!response.ok) return (await response.json()) as AiError;
		if (!response.body) throw new Error('The answer had no body.');
		for await (const event of readEvents<PhotoEvent>(response.body)) {
			if (event.type === 'step') step = event.step;
			else if (event.type === 'error') return event.error;
			else {
				recipe = event.draft;
				return review(recipe);
			}
		}
		throw new Error('The answer stopped before its last event.');
	}

	/** Hands the recipe to the recipe form and goes there. A stream can't set the cookie that takes. */
	async function review(draft: AiRecipeDraft): Promise<AiError | null> {
		const body = new FormData();
		body.set('draft', JSON.stringify(draft));
		const response = await fetch('?/review', {
			method: 'POST',
			body,
			headers: { 'x-sveltekit-action': 'true' },
			signal: left.signal
		});
		const result = deserialize(await response.text());
		// A recipe the form refuses would be refused again, so the next try reads the photo anew.
		if (result.type === 'failure') recipe = null;
		if (result.type !== 'redirect') return { message: m.common_something_went_wrong() };
		if (!left.signal.aborted) await applyAction(result);
		return null;
	}

	const pickClass =
		'flex cursor-pointer items-center justify-center gap-2 rounded-md px-4 py-2 text-sm font-medium transition-colors duration-150 focus-within:ring-2 focus-within:ring-clay/50';
</script>

<!-- Laid out like the start of the AI chat: centred in the window, with a plain white card. -->
<div class="flex flex-1 flex-col gap-4">
	<PageHeader backHref="/" title={m.import_photo_title()} />

	<div class="mx-auto my-auto w-full max-w-2xl">
		{#if !photo}
			<div class="pb-4 text-center" transition:slide={{ duration: slideMs }}>
				<h2 class="font-serif text-2xl text-stone-900">{m.import_photo_start_title()}</h2>
				<p class="mt-2 text-sm text-stone-600">{m.import_photo_examples()}</p>
			</div>
		{/if}
		<Card>
			{#if !photo}
				<div
					class="mx-auto flex w-fit flex-col gap-3 sm:flex-row"
					transition:slide={{ duration: slideMs }}
				>
					<!-- `capture` asks a phone for the camera directly; desktop browsers ignore it and fall
				     back to the file picker, which is why the second button exists. -->
					<label class={[pickClass, 'bg-clay text-white hover:bg-clay/90']}>
						<input
							{@attach catchUpEarlyPick}
							type="file"
							accept="image/*"
							capture="environment"
							class="sr-only"
							onchange={(event) => choosePhoto(event.currentTarget)}
						/>
						<Camera size={16} />
						{m.import_photo_take_photo()}
					</label>
					<label
						class={[
							pickClass,
							'border border-stone-300 text-stone-800 hover:border-stone-400 hover:bg-stone-100'
						]}
					>
						<input
							{@attach catchUpEarlyPick}
							type="file"
							accept="image/*"
							class="sr-only"
							onchange={(event) => choosePhoto(event.currentTarget)}
						/>
						<Upload size={16} />
						{m.import_photo_upload_photo()}
					</label>
				</div>
			{:else}
				<div class="flex flex-col items-center gap-4" transition:slide={{ duration: slideMs }}>
					<div class="photo-frame relative overflow-hidden rounded-lg border border-stone-200">
						<img
							src={photo.url}
							alt={m.import_photo_preview_alt()}
							class="max-h-[60dvh] max-w-full"
						/>
						{#if pending}
							<div class="photo-scan" aria-hidden="true"></div>
						{:else}
							<button
								type="button"
								onclick={removePhoto}
								aria-label={m.import_photo_remove_photo()}
								class="absolute top-3 right-3 flex h-8 w-8 items-center justify-center rounded-full bg-white/90 text-stone-600 shadow-sm hover:bg-white"
							>
								<X size={16} />
							</button>
						{/if}
					</div>

					<div class="flex min-h-9 items-center">
						{#if pending}
							<p role="status" class="text-sm"><AiThinking text={STEP_TEXT[step]()} /></p>
						{:else}
							<Button onclick={readPhoto}>{m.import_photo_submit()}</Button>
						{/if}
					</div>
					{#if error}
						<AiErrorBanner {error} />
					{/if}
				</div>
			{/if}
		</Card>
	</div>
</div>
