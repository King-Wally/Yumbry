export type PdfErrorKind = 'not_configured' | 'unreachable' | 'render_failed';

/** A PDF that couldn't be made. The message is for the logs; the user reads the kind's translated
 * message (#lib/server/http/kinded-errors.ts). */
export class PdfError extends Error {
	readonly kind: PdfErrorKind;

	constructor(message: string, kind: PdfErrorKind, cause?: unknown) {
		super(message, cause !== undefined ? { cause } : undefined);
		this.name = 'PdfError';
		this.kind = kind;
	}
}
