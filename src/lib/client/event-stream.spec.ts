import { expect, it } from 'vitest';
import { readEvents } from './event-stream.ts';

it('puts events together however the network cuts them', async () => {
	const bytes = new TextEncoder().encode('data: {"n":"crème"}\n\ndata: {"n":2}\n\ndata: {"n":');
	for (const size of [1, 7, bytes.length]) {
		const body = new ReadableStream<Uint8Array>({
			start(controller) {
				for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size));
				controller.close();
			}
		});
		// The last event never arrived in full.
		expect(await Array.fromAsync(readEvents(body))).toEqual([{ n: 'crème' }, { n: 2 }]);
	}
});
