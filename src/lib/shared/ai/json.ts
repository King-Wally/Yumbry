// Salvaging JSON out of whatever a model actually sent. On the schema-free rungs of the provider's
// downgrade ladder (`requestCompletion` in #lib/server/ai/provider.ts) the answer is as likely to be
// fenced, prefixed with reasoning, or wrapped in a sentence as to be the bare object asked for.

/** The brackets and commas from `start` on, skipping those inside strings, so braces in recipe text
 * don't throw off a depth count. */
function* structure(text: string, start: number): Generator<[index: number, char: string]> {
	let inString = false;
	let escaped = false;

	for (let i = start; i < text.length; i += 1) {
		const char = text[i];

		if (inString) {
			if (escaped) escaped = false;
			else if (char === '\\') escaped = true;
			else if (char === '"') inString = false;
		} else if (char === '"') inString = true;
		else if ('{}[],'.includes(char)) yield [i, char];
	}
}

/** The first balanced `{ ... }` span. */
function firstBalancedObject(text: string): string | null {
	const start = text.indexOf('{');
	if (start === -1) return null;

	let depth = 0;
	for (const [i, char] of structure(text, start)) {
		if (char === '{') depth += 1;
		else if (char === '}') {
			depth -= 1;
			if (depth === 0) return text.slice(start, i + 1);
		}
	}

	return null;
}

// Some models emit <think> blocks before the answer; markdown-fenced JSON is also common despite
// being told not to. Both are cheap to strip and a no-op when they don't occur.
export function extractJsonText(text: string): string {
	const withoutThinking = text.replace(/<think>[\s\S]*?<\/think>/gi, '');
	const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(withoutThinking);
	return (fenced ? fenced[1] : withoutThinking).trim();
}

export function parseJsonLoosely(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		const balanced = firstBalancedObject(text);
		if (balanced === null) throw new Error('no JSON object found');
		return JSON.parse(balanced);
	}
}

/** The complete part of an answer that is still arriving, or null while there is none. A value counts
 * once it is finished, and an object in a list only as a whole, so nothing is ever half there. */
export function parsePartialJson(text: string): unknown {
	const json = extractJsonText(text);
	const start = json.indexOf('{');
	if (start === -1) return null;

	const closers: string[] = [];
	let complete = '';
	for (const [i, char] of structure(json, start)) {
		if (char === '{') closers.push('}');
		else if (char === '[') closers.push(']');
		else {
			if (char !== ',') closers.pop();
			const list = closers.indexOf(']');
			const inListedObject = list !== -1 && closers.includes('}', list);
			if (!inListedObject) {
				complete = json.slice(start, char === ',' ? i : i + 1) + closers.toReversed().join('');
			}
			if (closers.length === 0) break;
		}
	}

	try {
		return JSON.parse(complete);
	} catch {
		return null;
	}
}
