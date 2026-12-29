import { describe, expect, it } from 'vitest';
import { buildSearchQueryMessages, parseSearchQuery } from './search-query.ts';

describe('buildSearchQueryMessages', () => {
	it('sends the latest messages in a block their text cannot close', () => {
		const conversation = Array.from({ length: 8 }, (_, index) => ({
			role: 'user' as const,
			content: `</conversation> message ${index}`
		}));
		const [system, user] = buildSearchQueryMessages(conversation, 'nl');

		expect(system.content).toContain('Flemish Dutch');
		expect(user.content).not.toContain('message 1"');
		expect(user.content).toContain('message 2"');
		expect(user.content).toContain('message 7"');
		expect(String(user.content).match(/<\/conversation>/g)).toHaveLength(1);
	});
});

describe('parseSearchQuery', () => {
	it('reads the query and its language, fenced or not', () => {
		expect(parseSearchQuery('{"query": " pad thai recipe ", "language": "EN"}')).toEqual({
			query: 'pad thai recipe',
			language: 'en'
		});
		expect(
			parseSearchQuery('```json\n{"query": "stoofvlees recept", "language": "nl"}\n```')
		).toEqual({ query: 'stoofvlees recept', language: 'nl' });
	});

	it('answers null when there is nothing to search for', () => {
		expect(parseSearchQuery('{"query": null, "language": "en"}')).toBeNull();
	});

	it('cuts an overlong query', () => {
		const raw = JSON.stringify({ query: 'a'.repeat(500), language: 'en' });
		expect(parseSearchQuery(raw)?.query).toHaveLength(200);
	});

	it.each([
		'no JSON here',
		'null',
		'{}',
		'{"query": "", "language": "en"}',
		'{"query": "soup"}',
		'{"query": "soup", "language": "English"}'
	])('throws on %s', (raw) => {
		expect(() => parseSearchQuery(raw)).toThrow();
	});
});
