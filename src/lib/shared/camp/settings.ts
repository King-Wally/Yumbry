import * as z from 'zod';
import { toDietIcon, type DietIconKey } from '#lib/shared/camp/icons.ts';
import { parseId } from '#lib/shared/id.ts';

// The rules behind the camp settings form. Every field stays a string, so a refused save re-renders
// exactly what was typed.

/** A saved diet group of the camp. */
export interface DietGroup {
	id: number;
	name: string;
	count: number;
	icon: DietIconKey;
}

export interface CampSettingsFormGroup {
	/** The saved group's id; '' for a row added in this edit. */
	id: string;
	name: string;
	count: string;
	icon: string;
}

export interface CampSettingsFormValues {
	headcount: string;
	groups: CampSettingsFormGroup[];
}

export interface CampSettingsInput {
	headcount: number;
	groups: { id: number | null; name: string; count: number; icon: DietIconKey }[];
}

export type CampSettingsError =
	'headcount_invalid' | 'count_invalid' | 'duplicate_name' | 'counts_exceed_headcount';

const MAX_PEOPLE = 100_000;
const MAX_TEXT = 100;
const People = z.coerce.number().int().min(1).max(MAX_PEOPLE);

export function campSettingsFromFormData(data: FormData): CampSettingsFormValues {
	const all = (key: string) => data.getAll(key).map((value) => String(value));
	const ids = all('group_id');
	const names = all('group_name');
	const counts = all('group_count');
	const icons = all('group_icon');
	return {
		headcount: String(data.get('headcount') ?? ''),
		groups: names.map((name, i) => ({
			id: ids[i] ?? '',
			name,
			count: counts[i] ?? '',
			icon: icons[i] ?? ''
		}))
	};
}

/** The settings to save, or the first rule they break. A row without a name is dropped. */
export function parseCampSettings(
	values: CampSettingsFormValues
): { input: CampSettingsInput } | { error: CampSettingsError } {
	const headcount = People.safeParse(values.headcount.trim());
	if (!headcount.success || values.headcount.trim() === '') return { error: 'headcount_invalid' };

	const groups: CampSettingsInput['groups'] = [];
	for (const row of values.groups) {
		const name = row.name.trim().slice(0, MAX_TEXT);
		if (!name) continue;
		const count = People.safeParse(row.count.trim());
		if (!count.success || row.count.trim() === '') return { error: 'count_invalid' };
		groups.push({
			id: parseId(row.id),
			name,
			count: count.data,
			icon: toDietIcon(row.icon)
		});
	}

	if (hasDuplicates(groups.map((g) => g.name))) return { error: 'duplicate_name' };
	const total = groups.reduce((sum, g) => sum + g.count, 0);
	if (total > headcount.data) return { error: 'counts_exceed_headcount' };

	return { input: { headcount: headcount.data, groups } };
}

function hasDuplicates(values: string[]): boolean {
	return new Set(values.map((v) => v.toLocaleLowerCase())).size !== values.length;
}
