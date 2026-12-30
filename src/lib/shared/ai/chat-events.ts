import type { AiRecipeDraft, AiTextChatMessage } from '#lib/shared/ai/recipe-draft.ts';
import type { KindedErrorData } from '#lib/shared/kinded-error.ts';

/** What the server is doing during a chat turn, in order. A turn skips the steps it doesn't need. */
export type ChatStep =
	'thinking' | 'searching' | 'reading' | 'planning' | 'ingredients' | 'instructions';

/** What a chat turn sends while it runs. The last one is always `done` or `error`. */
export type ChatEvent =
	| { type: 'step'; step: ChatStep }
	/** A new recipe as far as it is written. */
	| { type: 'draft'; draft: AiRecipeDraft }
	| { type: 'done'; messages: AiTextChatMessage[]; draft: AiRecipeDraft }
	| {
			type: 'error';
			/** Only the message when the failure is no known kind. */
			error: KindedErrorData | { message: string };
			messages: AiTextChatMessage[];
	  };
