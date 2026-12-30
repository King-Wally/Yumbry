import type { ChatStep } from '#lib/shared/ai/chat-events.ts';
import type { AiRecipeDraft } from '#lib/shared/ai/recipe-draft.ts';
import type { KindedErrorData } from '#lib/shared/kinded-error.ts';

/** What the server is doing while it reads a photo, in order. */
export type PhotoStep = Extract<ChatStep, 'reading' | 'ingredients' | 'instructions'>;

/** What reading a photo sends while it runs. The last one is always `done` or `error`. */
export type PhotoEvent =
	| { type: 'step'; step: PhotoStep }
	| { type: 'done'; draft: AiRecipeDraft }
	/** Only the message when the failure is no known kind. */
	| { type: 'error'; error: KindedErrorData | { message: string } };
