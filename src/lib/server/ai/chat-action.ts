import { fail, json, redirect, type RequestEvent } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages.js';
import {
	AiChatMessageSchema,
	AiRecipeDraftSchema,
	AiTranscriptSchema
} from '#lib/server/ai/chat-schema.ts';
import { stashDraft, type DraftTarget } from '#lib/server/recipes/draft-handoff.ts';
import { listVocabulary } from '#lib/server/recipes/tags-categories.ts';
import { getRecipeNotes } from '#lib/server/recipes/recipes.ts';
import type { SignedIn } from '#lib/server/auth/guards.ts';
import { kindedError } from '#lib/server/http/kinded-errors.ts';
import { assertOpenRouterBudget } from '#lib/server/ai/budget.ts';
import { chatWithAi, type AiModelTier } from '#lib/server/ai/provider.ts';
import { parseModelAnswer } from '#lib/server/ai/errors.ts';
import { findWebRecipes } from '#lib/server/ai/web-recipes.ts';
import {
	AI_ENVELOPE_JSON_SCHEMA,
	buildChatMessages,
	parseChatEnvelope,
	parsePartialRecipe,
	RECIPE_SAMPLING,
	type AiChatEnvelope,
	type AiRecipeDraft,
	type AiTextChatMessage,
	type ParseEnvelopeOptions
} from '#lib/shared/ai/recipe-draft.ts';
import type { ChatEvent, ChatStep } from '#lib/shared/ai/chat-events.ts';
import { DEFAULT_LOCALE, isSupportedLocale } from '#lib/shared/i18n/locale.ts';
import type { AiChatMode } from '#lib/shared/recipe/dto.ts';
import type { ReaderPreferences } from '#lib/shared/ai/render-draft.ts';
import { DEFAULT_SMALL_VOLUME_STYLE, isSmallVolumeStyle } from '#lib/shared/units/small-volumes.ts';
import { DEFAULT_UNIT_SYSTEM, isUnitSystem } from '#lib/shared/units/unit-system.ts';

// The SDK's own timeout stops counting once a streamed answer starts, so a stalled one needs this.
const ANSWER_TIMEOUT_MS = 5 * 60_000;

// The AI assistant's server side, shared by /create-with-ai and /recipes/[id]/ai-improve.
//
// A turn is an endpoint rather than a form action, because an action answers in one piece and the
// page shows the steps, and a new recipe, while they happen. The transcript lives on the page and
// travels with each post (`messages` and `current_draft`); the last event carries the whole next state.

/** The signed-in user's language and measurement preferences, each checked, with defaults. */
export function readerPreferences(user: SignedIn['user']): ReaderPreferences {
	return {
		locale: isSupportedLocale(user.locale) ? user.locale : DEFAULT_LOCALE,
		unitSystem: isUnitSystem(user.unitSystem) ? user.unitSystem : DEFAULT_UNIT_SYSTEM,
		smallVolumes: isSmallVolumeStyle(user.smallVolumes)
			? user.smallVolumes
			: DEFAULT_SMALL_VOLUME_STYLE
	};
}

/** The big model writes the one turn made from nothing: the first message of a new recipe. Every
 * other turn edits a draft that already exists. */
export function chatTier(mode: AiChatMode, turns: number): AiModelTier {
	return mode === 'create' && turns === 1 ? 'big' : 'medium';
}

/** `parseChatEnvelope`, with its errors turned into the malformed answer they are. */
export function parseEnvelope(raw: string, options: ParseEnvelopeOptions): AiChatEnvelope {
	return parseModelAnswer(() => parseChatEnvelope(raw, options));
}

function parseJsonField(value: FormDataEntryValue | null): unknown {
	if (typeof value !== 'string' || value === '') return null;
	try {
		return JSON.parse(value);
	} catch {
		return undefined;
	}
}

/** Runs a turn while its events go out as server-sent events, a type Cloudflare Tunnel passes
 * on without buffering. */
function streamEvents(run: (send: (event: ChatEvent) => void) => Promise<void>): Response {
	const encoder = new TextEncoder();
	let listening = true;
	const body = new ReadableStream<Uint8Array>({
		async start(controller) {
			await run((event) => {
				if (listening) controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
			});
			if (listening) controller.close();
		},
		// The cook left. The turn still runs to its end, so what it costs reaches the ledger.
		cancel() {
			listening = false;
		}
	});
	return new Response(body, {
		headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }
	});
}

/** One chat turn, answered as a stream of `ChatEvent`s. The mode comes from the route, never from the
 * client, and so does the recipe being improved, whose notes the model reads but never writes. */
export async function chatTurn(
	event: RequestEvent,
	{ user, familyId, recipeId }: SignedIn & { recipeId?: number },
	mode: AiChatMode
): Promise<Response> {
	const form = await event.request.formData();
	const transcript = AiTranscriptSchema.safeParse(parseJsonField(form.get('messages')) ?? []);
	const currentDraft = AiRecipeDraftSchema.nullable().safeParse(
		parseJsonField(form.get('current_draft'))
	);
	const message = AiChatMessageSchema.safeParse(form.get('message'));
	// The page never sends an empty message, so one is as malformed as a broken transcript.
	if (!transcript.success || !currentDraft.success || !message.success) {
		return json({ message: m.common_something_went_wrong() }, { status: 400 });
	}

	const draft: AiRecipeDraft | null = currentDraft.data;
	// No recipe yet, rather than turn 1, so a retry after a failed first turn counts too, and so does
	// the turn after small talk, which leaves a blank draft.
	const isNewRecipe = mode === 'create' && !draft?.ingredients.length;

	// The new message joins the transcript before the call, and stays there if the call fails.
	const messages: AiTextChatMessage[] = [
		...transcript.data,
		{ role: 'user', content: message.data }
	];

	return streamEvents(async (send) => {
		let step: ChatStep = 'thinking';
		const onStep = (next: ChatStep) => {
			if (next === step) return;
			step = next;
			send({ type: 'step', step });
		};
		try {
			await assertOpenRouterBudget(user.id);

			const preferences = readerPreferences(user);
			const [vocabulary, notes, webRecipes] = await Promise.all([
				listVocabulary(familyId),
				mode === 'improve' && recipeId !== undefined ? getRecipeNotes(recipeId, familyId) : null,
				isNewRecipe ? findWebRecipes(messages, preferences.locale, user.id, onStep) : []
			]);
			// Without a search the page still says "Thinking", which is right for small talk too.
			if (step !== 'thinking') onStep('planning');

			let lines = -1;
			const onText = (text: string) => {
				const partial = parsePartialRecipe(text, preferences);
				if (!partial) return;
				onStep(partial.instructions.length > 0 ? 'instructions' : 'ingredients');
				// Most chunks end halfway a line and change nothing. A recipe being changed stays on screen
				// as it was until the new version is complete.
				const count = partial.ingredients.length + partial.instructions.length;
				if (!isNewRecipe || count === lines) return;
				lines = count;
				send({ type: 'draft', draft: partial });
			};
			// The model always writes metric; units only shape how the parser renders its answer.
			const raw = await chatWithAi(
				buildChatMessages(messages, draft, preferences.locale, vocabulary, notes, webRecipes),
				{
					userId: user.id,
					jsonSchema: AI_ENVELOPE_JSON_SCHEMA,
					sampling: RECIPE_SAMPLING,
					tier: chatTier(mode, messages.length),
					signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
					onText
				}
			);
			const envelope = parseEnvelope(raw, { currentDraft: draft, ...preferences });
			send({
				type: 'done',
				messages: [...messages, { role: 'assistant', content: envelope.reply }],
				draft: envelope.recipe
			});
		} catch (err) {
			// The response has started, so an unexpected error can't reach handleError any more.
			const known = kindedError(err);
			if (!known) console.error('[ai-chat] turn failed:', err);
			send({
				type: 'error',
				error: known ?? { message: m.common_something_went_wrong() },
				messages
			});
		}
	});
}

/** "Save and review", mounted as `?/review`: hands the draft on screen to a recipe form (the new
 * one, or the edit form of the recipe being improved) and goes there. Nothing is saved yet. */
export async function reviewDraft(event: RequestEvent, { user }: SignedIn, target: DraftTarget) {
	const parsed = AiRecipeDraftSchema.safeParse(
		parseJsonField((await event.request.formData()).get('draft'))
	);
	if (!parsed.success) return fail(400, { message: m.common_something_went_wrong() });

	stashDraft(event.cookies, user.id, parsed.data, 'ai', target);
	redirect(303, target === null ? '/recipes/new' : `/recipes/${target}/edit`);
}
