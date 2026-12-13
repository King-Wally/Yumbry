import { describe, expect, it } from 'vitest';
import { DEFAULT_DIET_ICON, toDietIcon } from './icons.ts';

describe('toDietIcon', () => {
	it('keeps a known key', () => {
		expect(toDietIcon('milk-off')).toBe('milk-off');
	});
	it('falls back for an unknown or missing key', () => {
		expect(toDietIcon('skull')).toBe(DEFAULT_DIET_ICON);
		expect(toDietIcon(undefined)).toBe(DEFAULT_DIET_ICON);
	});
});
