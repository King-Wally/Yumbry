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
