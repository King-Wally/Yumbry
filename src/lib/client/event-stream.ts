import { goto } from '$app/navigation';

/** Posts to an endpoint that answers with `readEvents`' stream. Null when the session has lapsed:
 * the login page is open by then. */
export async function postForEvents(
	url: string,
	body: FormData,
	signal?: AbortSignal
): Promise<Response | null> {
	// The only redirect is requireUser's. Following it here would fail on a plain-HTTP install: the
	// CSP's upgrade-insecure-requests turns it into https.
	const response = await fetch(url, { method: 'POST', body, redirect: 'manual', signal });
	if (response.type !== 'opaqueredirect') return response;
	await goto('/login', { refreshAll: true });
	return null;
}

/** The events of a `text/event-stream` response, one JSON value per `data:` line, as they arrive.
 * `EventSource` can't do this: it only sends GET requests. */
export async function* readEvents<T>(body: ReadableStream<Uint8Array>): AsyncGenerator<T> {
	const decoder = new TextDecoder();
	const reader = body.getReader();
	let buffer = '';
	for (;;) {
		const { done, value } = await reader.read();
		if (done) return;
		buffer += decoder.decode(value, { stream: true });
		const events = buffer.split('\n\n');
		// What follows the last separator is an event still on its way.
		buffer = events.pop() ?? '';
		for (const event of events) yield JSON.parse(event.slice('data: '.length)) as T;
	}
}
