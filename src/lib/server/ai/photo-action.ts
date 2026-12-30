import { json, type RequestEvent } from '@sveltejs/kit';
import { m } from '#lib/paraglide/messages.js';
import { assertOpenRouterBudget } from '#lib/server/ai/budget.ts';
import { ANSWER_TIMEOUT_MS, parseEnvelope, readerPreferences } from '#lib/server/ai/chat-action.ts';
import { chatWithAi } from '#lib/server/ai/provider.ts';
import type { SignedIn } from '#lib/server/auth/guards.ts';
import { streamEvents } from '#lib/server/http/event-stream.ts';
import { kindedError } from '#lib/server/http/kinded-errors.ts';
import { limitClient, photoImportLimiter } from '#lib/server/http/rate-limit.ts';
import { listVocabulary } from '#lib/server/recipes/tags-categories.ts';
import { prepareImageForModel, UnreadableImageError } from '#lib/server/uploads/image-prep.ts';
import { checkPhotoFile } from '#lib/server/uploads/storage.ts';
import { buildPhotoImportMessages } from '#lib/shared/ai/photo-import.ts';
import type { PhotoEvent, PhotoStep } from '#lib/shared/ai/photo-events.ts';
import {
	AI_ENVELOPE_JSON_SCHEMA,
	parsePartialRecipe,
	RECIPE_SAMPLING
} from '#lib/shared/ai/recipe-draft.ts';
import { photoErrorMessage, type PhotoError } from '#lib/shared/recipe/photo.ts';

const refuse = (kind: PhotoError) =>
	json({ message: photoErrorMessage(kind), kind }, { status: 400 });

/** Reads a recipe off the posted photo with the vision model, answered as a stream of `PhotoEvent`s.
 * What can be refused before the model is called is a plain JSON error instead. The photo itself is
 * not kept, and neither is the draft: the page hands it to the recipe form for review. */
export async function readPhoto(
	event: RequestEvent,
	{ user, familyId }: SignedIn
): Promise<Response> {
	const limit = limitClient(event, photoImportLimiter);
	if (limit.limited) return json({ message: limit.message }, { status: 429 });

	let dataUrl: string;
	try {
		// Before the upload is read, so a refused import never has its photo taken in.
		await assertOpenRouterBudget(user.id);

		const file = (await event.request.formData()).get('photo');
		const refusal = checkPhotoFile(file);
		if (refusal) return refuse(refusal);

		const prepared = await prepareImageForModel(Buffer.from(await (file as File).arrayBuffer()));
		dataUrl = `data:image/jpeg;base64,${prepared.toString('base64')}`;
	} catch (err) {
		if (err instanceof UnreadableImageError) return refuse('unreadable_image');
		const known = kindedError(err);
		if (!known) throw err;
		const { status, ...data } = known;
		return json(data, { status });
	}

	return streamEvents<PhotoEvent>(async (send) => {
		try {
			const preferences = readerPreferences(user);
			const vocabulary = await listVocabulary(familyId);

			let step: PhotoStep = 'reading';
			const onText = (text: string) => {
				const partial = parsePartialRecipe(text, preferences);
				if (!partial) return;
				const next = partial.instructions.length > 0 ? 'instructions' : 'ingredients';
				if (next === step) return;
				step = next;
				send({ type: 'step', step });
			};
			const raw = await chatWithAi(
				buildPhotoImportMessages(dataUrl, preferences.locale, vocabulary),
				{
					userId: user.id,
					jsonSchema: AI_ENVELOPE_JSON_SCHEMA,
					sampling: RECIPE_SAMPLING,
					tier: 'image',
					signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
					onText
				}
			);
			const { recipe, reply } = parseEnvelope(raw, { currentDraft: null, ...preferences });
			// A photo with no recipe in it comes back as `"recipe": null`, which the parser fills with an
			// empty draft. Show the model's own explanation rather than a blank form.
			if (!recipe.ingredients.length && !recipe.instructions.length) {
				send({ type: 'error', error: { message: reply, kind: 'no_recipe_found' } });
			} else {
				send({ type: 'done', draft: recipe });
			}
		} catch (err) {
			// The response has started, so an unexpected error can't reach handleError any more.
			const known = kindedError(err);
			if (!known) console.error('[photo-import] reading failed:', err);
			send({ type: 'error', error: known ?? { message: m.common_something_went_wrong() } });
		}
	});
}
