import { describe, expect, it } from 'vitest';
import { extractJsonText, parseJsonLoosely, parsePartialJson } from './json.ts';

describe('extractJsonText', () => {
	it('strips <think> blocks and markdown fences', () => {
		expect(extractJsonText('<think>hmm {no}</think>\n```json\n{"a": 1}\n```')).toBe('{"a": 1}');
	});

	it('leaves bare JSON alone', () => {
		expect(extractJsonText('  {"a": 1}  ')).toBe('{"a": 1}');
	});
});

describe('parseJsonLoosely', () => {
	it('parses plain JSON', () => {
		expect(parseJsonLoosely('{"a": [1, 2]}')).toEqual({ a: [1, 2] });
	});

	it('finds the object inside a sentence of commentary', () => {
		expect(parseJsonLoosely('Here you go: {"a": {"b": 1}} Enjoy!')).toEqual({ a: { b: 1 } });
	});

	it('ignores braces and escaped quotes inside strings', () => {
		const text = 'Sure. {"note": "use a {small} pan, \\"really\\"}", "n": 2} and {"x": 1}';
		expect(parseJsonLoosely(text)).toEqual({ note: 'use a {small} pan, "really"}', n: 2 });
	});

	it('throws when there is no object to find', () => {
		expect(() => parseJsonLoosely('no json here')).toThrow();
	});

	it('throws on an object that never closes', () => {
		expect(() => parseJsonLoosely('{"a": {"b": 1}')).toThrow();
	});
});

describe('parsePartialJson', () => {
	it.each([
		['nothing yet', '', null],
		['a first value halfway', '{"title": "So', null],
		['a string halfway', '{"title": "Soup", "note": "with, {bas', { title: 'Soup' }],
		['a number that may go on', '{"title": "Soup", "servings": 1', { title: 'Soup' }],
		['a list', '{"steps": ["Chop, then fry.", "Sim', { steps: ['Chop, then fry.'] }],
		[
			'an object in a list halfway',
			'{"list": [{"a": 1, "b": 2}, {"a": 3, ',
			{ list: [{ a: 1, b: 2 }] }
		],
		['a list in a listed object', '{"n": 1, "list": [{"a": [1, 2], "b', { n: 1 }],
		['an open code fence', '```json\n{"a": 1, "b"', { a: 1 }],
		['reasoning first', '<think>{no}</think>{"a": 1, "b"', { a: 1 }],
		['reasoning only', '<think>maybe {this, or', null],
		['a complete answer with more text', '{"a": {"b": 1}} Enjoy, cook!', { a: { b: 1 } }]
	])('reads %s', (_name, text, expected) => {
		expect(parsePartialJson(text)).toEqual(expected);
	});
});
