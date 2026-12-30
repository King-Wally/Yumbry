<script lang="ts">
	import { untrack } from 'svelte';
	import { ArrowUp, Settings2 } from '@lucide/svelte';
	import { applyAction, enhance, type SubmitFunction } from '$app/forms';
	import { beforeNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import AiErrorBanner, { type AiError } from '#lib/components/ai/AiErrorBanner.svelte';
	import RecipePreview from '#lib/components/ai/RecipePreview.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import Dialog from '#lib/components/ui/Dialog.svelte';
	import PageHeader from '#lib/components/ui/PageHeader.svelte';
	import PopoverMenu from '#lib/components/ui/PopoverMenu.svelte';
	import { readEvents } from '#lib/client/event-stream.ts';
	import { hydrated } from '#lib/client/hydrated.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { ChatEvent, ChatStep } from '#lib/shared/ai/chat-events.ts';
	import type { AiRecipeDraft, AiTextChatMessage } from '#lib/shared/ai/recipe-draft.ts';
	import type { SupportedLocale } from '#lib/shared/i18n/locale.ts';
	import { renderDraftForReader } from '#lib/shared/ai/render-draft.ts';
	import { listDiff } from '#lib/shared/recipe/diff.ts';
	import { SMALL_VOLUME_STYLES, type SmallVolumeStyle } from '#lib/shared/units/small-volumes.ts';
	import { UNIT_SYSTEMS, type UnitSystem } from '#lib/shared/units/unit-system.ts';

	/**
	 * The AI assistant's page body, shared by /create-with-ai and /recipes/[id]/ai-improve. The
	 * transcript and draft live here and travel with every message to the route's `chat` endpoint, which
	 * streams its progress and ends with the whole next state. The chat is inherently interactive, so its controls wait for hydration.
	 *
	 * It fills the window (`fillHeight` in the routes' loads): chat beside recipe on wide screens, one
	 * of the two at a time on narrow ones.
	 */
	interface Props {
		mode: 'create' | 'improve';
		/** Improve: seeded from the saved recipe. */
		initialDraft: AiRecipeDraft | null;
		preferences: {
			locale: SupportedLocale;
			unitSystem: UnitSystem;
			smallVolumes: SmallVolumeStyle;
		};
		backHref: string;
	}

	let { mode, initialDraft, preferences, backHref }: Props = $props();

	// Seeded once: from here on the page owns this state.
	const start = untrack(() => ({ initialDraft, preferences }));
	let messages = $state.raw<AiTextChatMessage[]>([]);
	let draft = $state.raw<AiRecipeDraft | null>(start.initialDraft);
	/** A state to go back or forward to, with the message that asked for the change between it and its
	 * neighbour and the units that message was sent in. */
	interface Step {
		messages: AiTextChatMessage[];
		draft: AiRecipeDraft | null;
		request: string;
		units: { unitSystem: UnitSystem; smallVolumes: SmallVolumeStyle };
	}
	/** The state before each turn that changed an existing recipe. Writing the first one is no such
	 * turn: there is nothing to go back to. */
	let undoStack = $state.raw<Step[]>([]);
	/** The state each undo left, until the next reply. */
	let redoStack = $state.raw<Step[]>([]);
	let error = $state.raw<AiError | null>(null);
	let pending = $state(false);
	/** What the server is doing for the pending message. */
	let step = $state<ChatStep>('thinking');
	/** A new recipe while it is being written. It becomes `draft` only once it is complete. */
	let arriving = $state.raw<AiRecipeDraft | null>(null);
	let reviewing = $state(false);
	let input = $state('');
	let unitSystem = $state<UnitSystem>(start.preferences.unitSystem);
	let smallVolumes = $state<SmallVolumeStyle>(start.preferences.smallVolumes);
	let inputEl = $state<HTMLTextAreaElement>();

	/** Which half a narrow screen shows. Wide screens show both. */
	let view = $state<'chat' | 'recipe'>('chat');
	/** The recipe changed while a narrow screen showed the chat. */
	let unseenChange = $state(false);

	/** A new recipe before its first message: just the question and the message field. */
	const starting = $derived(messages.length === 0 && draft === null);
	const placeholder = $derived(
		mode === 'create' ? m.ai_chat_cook_placeholder() : m.ai_chat_change_placeholder()
	);

	// The draft the server sent is already rendered, but a preference can change after it arrives,
	// so redraw from the canonical amounts that travel with it.
	const render = (recipe: AiRecipeDraft | null) =>
		renderDraftForReader(recipe, { locale: preferences.locale, unitSystem, smallVolumes });
	const shownDraft = $derived(render(arriving ?? draft));

	/** What the last change touched. Both sides are drawn in the current units, so switching those
	 * never counts as a change. A saved recipe can't be redrawn, so its marks hide in other units. */
	const changes = $derived.by(() => {
		const last = undoStack.at(-1);
		const before = render(last?.draft ?? null);
		if (!last || !before?.ingredients.length || !shownDraft) return null;
		const switched =
			last.units.unitSystem !== unitSystem || last.units.smallVolumes !== smallVolumes;
		if (switched && !before.ingredients_structured?.length) return null;
		const steps = (recipe: AiRecipeDraft) => recipe.instructions.map((step) => step.text);
		return {
			ingredients: listDiff(before.ingredients, shownDraft.ingredients)[1],
			instructions: listDiff(steps(before), steps(shownDraft))[1]
		};
	});

	/** A chat-only reply hands the draft back as it was, or a blank one when there is no recipe yet. */
	function changesRecipe(next: AiRecipeDraft): boolean {
		if (!draft && !next.ingredients.length) return false;
		// Both as the reader sees them: the text of an older draft can still be in the previous units.
		const before = render(draft);
		const after = render(next);
		if (!before || !after) return true;
		return (Object.keys(after) as (keyof AiRecipeDraft)[]).some(
			(key) =>
				key !== 'ingredients_structured' &&
				JSON.stringify(after[key]) !== JSON.stringify(before[key])
		);
	}

	const isTouch = () => matchMedia('(pointer: coarse)').matches;

	const STEP_TEXT: Record<ChatStep, () => string> = {
		thinking: m.ai_chat_thinking,
		searching: m.ai_chat_step_searching,
		reading: m.ai_chat_step_reading,
		planning: m.ai_chat_step_planning,
		ingredients: m.ai_chat_step_ingredients,
		instructions: m.ai_chat_step_instructions
	};

	async function sendTurn(event: SubmitEvent) {
		event.preventDefault();
		const request = input.trim();
		if (!request || pending) return;
		// Without messages that never got a reply, so undoing a retry also drops the failed try.
		const before = messages.slice(0, messages.findLastIndex((msg) => msg.role === 'assistant') + 1);
		const units = { unitSystem, smallVolumes };
		// The transcript without this message; the server appends it.
		const body = new FormData();
		body.set('message', request);
		body.set('messages', JSON.stringify(messages));
		body.set('current_draft', draft ? JSON.stringify(draft) : '');
		// Shown here straight away.
		messages = [...messages, { role: 'user', content: request }];
		input = '';
		error = null;
		step = 'thinking';
		pending = true;
		view = 'chat';
		// Clicking Send took the focus. On a touch screen it would only bring the keyboard back up.
		if (!isTouch()) inputEl?.focus();
		try {
			const last = await runTurn(body);
			if (last === 'signed-out') await goto('/login', { refreshAll: true });
			else if (last.type === 'done') finishTurn(last, { messages: before, draft, request, units });
			else ({ error, messages } = last);
		} catch {
			// A dropped connection, a crash, or a server that stopped halfway.
			error = { message: m.common_something_went_wrong() };
		} finally {
			if (error) {
				// The chat is where an error shows.
				view = 'chat';
				// The half-written recipe goes away, so there is nothing new to see.
				if (arriving) unseenChange = false;
			}
			pending = false;
			arriving = null;
		}
	}

	/** Posts a message and follows the turn to its last event. */
	async function runTurn(body: FormData) {
		// The only redirect is requireUser's. Following it here would fail on a plain-HTTP install: the
		// CSP's upgrade-insecure-requests turns it into https.
		const response = await fetch(`${page.url.pathname}/chat`, {
			method: 'POST',
			body,
			redirect: 'manual'
		});
		if (response.type === 'opaqueredirect') return 'signed-out';
		if (!response.ok || !response.body) throw new Error(`The chat answered ${response.status}.`);
		for await (const event of readEvents<ChatEvent>(response.body)) {
			if (event.type === 'step') step = event.step;
			else if (event.type === 'draft') {
				arriving = event.draft;
				unseenChange = view === 'chat';
			} else return event;
		}
		throw new Error('The chat stopped before its last event.');
	}

	function finishTurn(done: Extract<ChatEvent, { type: 'done' }>, before: Step) {
		if (changesRecipe(done.draft)) {
			// Small talk before the first recipe leaves a blank draft, which is no recipe either.
			if (mode === 'improve' || draft?.ingredients.length || draft?.instructions.length) {
				undoStack = [...undoStack, before];
			}
			unseenChange = view === 'chat';
		}
		redoStack = [];
		({ messages, draft } = done);
	}

	/** Takes back the transcript along with the recipe: the prompt puts the current draft inside the
	 * last reply, so a reply about a change that is gone would contradict it. */
	function undo() {
		const last = undoStack.at(-1);
		if (!last) return;
		undoStack = undoStack.slice(0, -1);
		redoStack = [...redoStack, { ...last, messages, draft }];
		restore(last);
		if (!input.trim()) input = last.request;
	}

	function redo() {
		const next = redoStack.at(-1);
		if (!next) return;
		redoStack = redoStack.slice(0, -1);
		undoStack = [...undoStack, { ...next, messages, draft }];
		restore(next);
		// Undo put the message back in the field; it is in the transcript again now.
		if (input.trim() === next.request) input = '';
	}

	function restore(step: Step) {
		({ messages, draft } = step);
		error = null;
		unseenChange = false;
		// The button may be gone now, and the focus with it.
		if (!isTouch()) inputEl?.focus();
	}

	function show(next: 'chat' | 'recipe') {
		view = next;
		if (next === 'recipe') unseenChange = false;
	}

	/** Enter sends and Shift+Enter breaks the line, except on a touch keyboard, which has no Shift+Enter,
	 * and while an input method is still composing a word (in Safari only key code 229 says so). */
	function sendOnEnter(event: KeyboardEvent & { currentTarget: HTMLTextAreaElement }) {
		const composing = event.isComposing || event.keyCode === 229;
		if (event.key !== 'Enter' || event.shiftKey || composing || isTouch()) return;
		event.preventDefault();
		if (input.trim() && !pending) event.currentTarget.form?.requestSubmit();
	}

	/** Reruns whenever something is added. */
	function keepAtEnd(node: HTMLElement) {
		const shown = { messages, pending };
		if (shown.messages.length > 0) node.scrollTop = node.scrollHeight;
	}

	// The conversation exists only on this page, so leaving asks first. Not for "Save and review", nor
	// for /login: by then the session is gone and staying is no use.
	let leaveOpen = $state(false);
	let leaving = false;
	let leaveTo: { url: URL; delta?: number } | null = null;

	beforeNavigate((navigation) => {
		if (messages.length === 0 || reviewing || leaving) return;
		// Back to the login page is different: that session is fine.
		if (navigation.type !== 'popstate' && navigation.to?.url.pathname === '/login') return;
		// A link to this same page keeps the component, and the conversation with it.
		if (navigation.to && navigation.to.url.pathname === navigation.from?.url.pathname) return;
		navigation.cancel();
		// Closing the tab: the browser asks for itself.
		if (navigation.type === 'leave' || !navigation.to) return;
		leaveTo = {
			url: navigation.to.url,
			delta: navigation.type === 'popstate' ? navigation.delta : undefined
		};
		leaveOpen = true;
	});

	function leave() {
		if (!leaveTo) return;
		leaving = true;
		leaveOpen = false;
		if (leaveTo.delta) history.go(leaveTo.delta);
		else goto(leaveTo.url);
	}

	/** Stored like any other preference, but changed here because the preview is where it shows. The
	 * preview has already redrawn, so only a redirect (a lapsed session) needs following. */
	const savePreference: SubmitFunction = () => {
		return async ({ result }) => {
			if (result.type === 'redirect') await applyAction(result);
		};
	};

	/** Saving the draft hands it to the recipe form, so the page leaves on success; the button stays
	 * busy until then, and is released again if the action fails, with the conversation still here. */
	const startReview: SubmitFunction = () => {
		reviewing = true;
		error = null;
		return async ({ result }) => {
			if (result.type === 'redirect') await applyAction(result);
			else {
				error = { message: m.common_something_went_wrong() };
				view = 'chat';
			}
			reviewing = false;
		};
	};

	/** On a narrow screen the chat and the recipe share one grid cell and slide with the view buttons.
	 * The one that is out of view turns invisible once it is there, so it can't be focused or read. */
	const panelClass =
		'max-md:col-start-1 max-md:row-start-1 transition-[translate,visibility] duration-200 ease-out motion-reduce:transition-none';

	const selectClass =
		'mt-1 w-full rounded-md border border-stone-300 px-2 py-1.5 text-sm text-stone-700 focus:border-clay focus:outline-none disabled:opacity-50';
</script>

{#snippet saveForm(buttonClass: string)}
	<!-- Saves exactly what is on screen, not the server's last rendering of it. -->
	<form method="POST" action="?/review" use:enhance={startReview}>
		<input type="hidden" name="draft" value={shownDraft ? JSON.stringify(shownDraft) : ''} />
		<Button
			type="submit"
			disabled={!shownDraft || arriving !== null}
			loading={reviewing}
			loadingLabel={m.common_working()}
			class={buttonClass}
		>
			{m.ai_chat_save_and_review()}
		</Button>
	</form>
{/snippet}

{#snippet viewButton(target: 'chat' | 'recipe', label: string)}
	<button
		type="button"
		aria-pressed={view === target}
		disabled={!hydrated.current}
		onclick={() => show(target)}
		class={[
			'relative flex items-center justify-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-colors duration-200 disabled:cursor-not-allowed',
			view === target ? 'text-white' : 'text-stone-600 hover:text-stone-900'
		]}
	>
		{label}
		{#if target === 'recipe' && unseenChange}
			<span class="h-2 w-2 rounded-full bg-clay"></span>
			<span class="sr-only">{m.ai_chat_recipe_updated()}</span>
		{/if}
	</button>
{/snippet}

<div class="flex min-h-0 flex-1 flex-col gap-4">
	<PageHeader
		{backHref}
		title={mode === 'create' ? m.ai_chat_create_title() : m.ai_chat_improve_title()}
	>
		{#if !starting}
			<div class="hidden md:block">{@render saveForm('')}</div>
		{/if}
	</PageHeader>

	{#if !starting}
		<div
			class="relative -mb-2 grid grid-cols-2 gap-1 rounded-lg border border-stone-200 bg-white p-1 md:hidden"
		>
			<!-- The pressed button's background, one column wide, sliding between the two. -->
			<div
				class={[
					'absolute inset-y-1 left-1 w-[calc(50%-0.375rem)] rounded-md bg-clay transition-transform duration-200 ease-out motion-reduce:transition-none',
					view === 'recipe' && 'translate-x-[calc(100%+0.25rem)]'
				]}
			></div>
			{@render viewButton('chat', m.ai_chat_view_chat())}
			{@render viewButton('recipe', m.ai_chat_view_recipe())}
		</div>
	{/if}

	<!-- The message field stays the same element in every layout, so it keeps its text and focus. What
	     doesn't fit a short screen scrolls in the page. The negative margin lets the panels slide to the
	     edge of a narrow screen before they are cut off. -->
	<div
		class={starting
			? 'mx-auto my-auto flex w-full max-w-2xl flex-col gap-4'
			: 'grid min-h-0 flex-1 grid-cols-1 grid-rows-[1fr_auto] gap-y-3 max-md:-mx-4 max-md:overflow-x-clip max-md:px-4 md:grid-cols-2 md:gap-x-6 md:gap-y-0 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]'}
	>
		{#if starting}
			<div class="text-center">
				<h2 class="font-serif text-2xl text-stone-900">{m.ai_chat_start_title()}</h2>
				<p class="mt-2 text-sm text-stone-600">{m.ai_chat_create_example()}</p>
			</div>
		{/if}

		<div
			class={[
				'rounded-xl border border-stone-200 bg-white shadow-sm',
				!starting && [
					'flex flex-col',
					panelClass,
					view !== 'chat' && 'max-md:invisible max-md:-translate-x-[calc(100%+1rem)]'
				]
			]}
		>
			{#if !starting}
				<!-- No basis, so a long chat scrolls instead of making the panel taller. -->
				<div {@attach keepAtEnd} class="min-h-32 grow basis-0 space-y-3 overflow-y-auto p-4">
					{#if messages.length === 0}
						<p class="text-sm text-stone-600">{m.ai_chat_improve_example()}</p>
					{/if}
					<div role="log" class="space-y-3">
						{#each messages as message, index (index)}
							<div
								class={message.role === 'user'
									? 'ml-auto w-fit max-w-[80%] rounded-lg bg-clay px-3 py-2 text-sm wrap-break-word whitespace-pre-wrap text-white selection:bg-white/30 selection:text-white'
									: 'mr-auto w-fit max-w-[80%] rounded-lg bg-stone-100 px-3 py-2 text-sm wrap-break-word whitespace-pre-wrap text-stone-700 selection:bg-clay/30 selection:text-stone-900'}
							>
								{message.content}
							</div>
						{/each}
					</div>
					{#if pending}
						<div class="mr-auto w-fit rounded-lg bg-stone-100 px-3 py-2 text-sm" role="status">
							<!-- Keyed, so each step fades in. -->
							{#key step}
								<span class="ai-thinking">
									<span class="ai-thinking-text">{STEP_TEXT[step]()}</span>
									<span class="ai-thinking-dots" aria-hidden="true">
										<span class="ai-thinking-dot"></span>
										<span class="ai-thinking-dot"></span>
										<span class="ai-thinking-dot"></span>
									</span>
								</span>
							{/key}
						</div>
					{/if}
				</div>
			{/if}

			<div class="space-y-3 p-3">
				{#if error}
					<AiErrorBanner {error} />
				{/if}
				<form class="flex items-end gap-2" onsubmit={sendTurn}>
					<!-- maxlength is the server's own limit (chat-schema.ts). -->
					<textarea
						bind:this={inputEl}
						required
						rows="1"
						maxlength="4000"
						autocomplete="off"
						bind:value={input}
						defaultValue=""
						onkeydown={sendOnEnter}
						aria-label={placeholder}
						{placeholder}
						disabled={!hydrated.current}
						class="field-sizing-content max-h-40 min-w-0 flex-1 resize-none rounded-md border border-stone-300 px-3 py-2 focus:border-clay focus:outline-none disabled:opacity-50"
					></textarea>
					<button
						type="submit"
						aria-label={m.ai_chat_send()}
						disabled={!hydrated.current || pending || !input.trim()}
						class="flex size-10.5 shrink-0 items-center justify-center rounded-full bg-clay text-white transition-colors duration-200 hover:bg-clay/90 disabled:cursor-not-allowed disabled:opacity-50"
					>
						<ArrowUp size={20} />
					</button>
				</form>
			</div>
		</div>

		{#if !starting}
			<div
				class={[
					'flex min-h-0 flex-col rounded-xl border border-stone-200 bg-white shadow-sm md:col-start-2',
					panelClass,
					view !== 'recipe' && 'max-md:invisible max-md:translate-x-[calc(100%+1rem)]'
				]}
			>
				<div class="flex flex-wrap items-center gap-2 border-b border-stone-200 p-3">
					{#if undoStack.length > 0}
						<!-- A phone has no room for it beside the buttons; there the dot on the Recipe tab says it. -->
						<span class="text-sm text-stone-600 max-sm:sr-only">{m.ai_chat_recipe_updated()}</span>
						<Button variant="secondary" disabled={pending} onclick={undo}>
							{m.ai_chat_undo()}
						</Button>
					{/if}
					{#if redoStack.length > 0}
						<Button variant="secondary" disabled={pending} onclick={redo}>
							{m.ai_chat_redo()}
						</Button>
					{/if}
					<div class="ml-auto">{@render unitsMenu()}</div>
				</div>
				<div class="flex-1 overflow-y-auto p-5">
					<RecipePreview draft={shownDraft} {changes} />
				</div>
			</div>

			<div class="md:hidden">{@render saveForm('w-full')}</div>
		{/if}
	</div>
</div>

{#snippet unitsMenu()}
	<PopoverMenu
		triggerClass="flex items-center gap-2 rounded-md border border-stone-300 px-3 py-1.5 text-sm font-medium text-stone-800 transition-colors hover:border-stone-400 hover:bg-stone-100"
		panelClass="w-72 max-w-[calc(100vw-2rem)] rounded-md border border-stone-200 bg-white p-3 shadow-lg"
		align="end"
		keepOpen
	>
		{#snippet trigger()}
			<Settings2 size={16} />
			{unitSystem === 'metric'
				? m.ai_chat_units_options_metric()
				: m.ai_chat_units_options_imperial()}
		{/snippet}
		<form
			method="POST"
			action="/settings?/preferences"
			use:enhance={savePreference}
			class="space-y-3"
		>
			<label class="block text-xs font-medium text-stone-600" title={m.ai_chat_units_description()}>
				{m.ai_chat_units_label()}
				<select
					name="unitSystem"
					bind:value={unitSystem}
					onchange={(event) => event.currentTarget.form?.requestSubmit()}
					disabled={!hydrated.current}
					class={selectClass}
				>
					{#each UNIT_SYSTEMS as key (key)}
						<option value={key}>
							{key === 'metric'
								? m.ai_chat_units_options_metric()
								: m.ai_chat_units_options_imperial()}
						</option>
					{/each}
				</select>
			</label>

			<label
				class="block text-xs font-medium text-stone-600"
				title={m.ai_chat_small_volumes_description()}
			>
				{m.ai_chat_small_volumes_label()}
				<!-- Imperial has no alternative to spoons at these sizes, so there is nothing to pick. -->
				<select
					name="smallVolumes"
					bind:value={smallVolumes}
					onchange={(event) => event.currentTarget.form?.requestSubmit()}
					disabled={!hydrated.current || unitSystem === 'imperial'}
					class={selectClass}
				>
					{#each SMALL_VOLUME_STYLES as key (key)}
						<option value={key}>
							{key === 'spoons'
								? m.ai_chat_small_volumes_options_spoons()
								: m.ai_chat_small_volumes_options_millilitres()}
						</option>
					{/each}
				</select>
			</label>
		</form>
	</PopoverMenu>
{/snippet}

<Dialog
	bind:open={leaveOpen}
	title={m.ai_chat_leave_title()}
	description={m.ai_chat_leave_description()}
>
	<div class="flex justify-end gap-2">
		<Button variant="secondary" onclick={() => (leaveOpen = false)}>
			{m.ai_chat_leave_stay()}
		</Button>
		<Button variant="dangerSolid" onclick={leave}>{m.ai_chat_leave_confirm()}</Button>
	</div>
</Dialog>
