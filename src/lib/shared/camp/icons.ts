// The icons a diet group can carry, stored by key on `diet_groups.icon`. The components live in
// the Svelte layer (`DietIcon.svelte`); this module only knows the keys.

export const DIET_ICONS = [
	'leaf',
	'vegan',
	'wheat-off',
	'milk-off',
	'egg-off',
	'nut-off',
	'fish-off',
	'flame'
] as const;

export type DietIconKey = (typeof DIET_ICONS)[number];

export const DEFAULT_DIET_ICON: DietIconKey = 'leaf';

export function isDietIcon(value: unknown): value is DietIconKey {
	return DIET_ICONS.includes(value as DietIconKey);
}

/** An unknown or missing key falls back to the default. */
export function toDietIcon(value: unknown): DietIconKey {
	return isDietIcon(value) ? value : DEFAULT_DIET_ICON;
}
