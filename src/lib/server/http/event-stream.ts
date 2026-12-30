/** Runs `run` while the events it sends go out as server-sent events, a type Cloudflare Tunnel passes
 * on without buffering. The status is 200 by then, so `run` reports its failures as events. */
export function streamEvents<T>(run: (send: (event: T) => void) => Promise<void>): Response {
	const encoder = new TextEncoder();
	let listening = true;
	const body = new ReadableStream<Uint8Array>({
		async start(controller) {
			await run((event) => {
				if (listening) controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
			});
			if (listening) controller.close();
		},
		// The cook left. The run still goes on to its end, so what it costs reaches the ledger.
		cancel() {
			listening = false;
		}
	});
	return new Response(body, {
		headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }
	});
}
