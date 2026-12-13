// A recipe's variation for a diet group: changes to its ingredient lines. A change points at a main
// line by its text, so editing that line in the recipe leaves the change stale until someone fixes
// it.

export interface VariationChange {
	/** The main line it swaps or removes; null for a line it adds. */
	from: string | null;
	/** The line eaten instead, or added; null when `from` is simply left out. */
	to: string | null;
}

export interface VariationLine {
	text: string;
	kind: 'main' | 'swapped' | 'added';
	/** The main line a swapped line stands in for, and its index among the main lines. */
	replaces?: string;
	mainIndex?: number;
}

/**
 * The group's ingredient lines: the main lines with the swaps made in place and the removals left
 * out (their indexes are in `removed`), then the added lines. A change whose `from` matches no line is stale: its `to`, if any, is
 * still added, so a vegetarian never gets the meat counted for them.
 */
export function applyVariation(
	mainLines: readonly string[],
	changes: readonly VariationChange[]
): { lines: VariationLine[]; stale: VariationChange[]; removed: number[] } {
	const lines: (VariationLine | null)[] = mainLines.map((text) => ({ text, kind: 'main' }));
	const used = mainLines.map(() => false);
	const added: VariationLine[] = [];
	const stale: VariationChange[] = [];
	const removed: number[] = [];
	for (const change of changes) {
		if (change.from !== null) {
			const from = change.from.trim();
			// The first line not changed yet, so a recipe with two identical lines can swap both.
			const index = mainLines.findIndex((line, i) => !used[i] && line.trim() === from);
			if (index !== -1) {
				used[index] = true;
				if (change.to === null) removed.push(index);
				lines[index] =
					change.to === null
						? null
						: { text: change.to, kind: 'swapped', replaces: mainLines[index], mainIndex: index };
				continue;
			}
			stale.push(change);
		}
		if (change.to !== null) added.push({ text: change.to, kind: 'added' });
	}
	return { lines: [...lines.filter((line) => line !== null), ...added], stale, removed };
}

export interface VariationInput {
	dietGroupId: number;
	changes: VariationChange[];
}

/** One diet group's changes, every field kept as typed. */
export interface VariationFormGroup {
	groupId: string;
	changes: { from: string; to: string }[];
}

/** One row of the recipe form's variants card, every field kept as typed. */
export interface VariantRow {
	group: string;
	from: string;
	to: string;
}

const MAX_LINE = 500;

/** Reads the form's rows: parallel `variation_group`, `variation_from` and `variation_to` fields. */
export function variantRowsFromFormData(data: FormData): VariantRow[] {
	const all = (key: string) => data.getAll(key).map((value) => String(value));
	const froms = all('variation_from');
	const tos = all('variation_to');
	return all('variation_group').map((group, i) => ({
		group,
		from: froms[i] ?? '',
		to: tos[i] ?? ''
	}));
}

/** Rows grouped by diet group, keeping row order within a group. */
export function variationsFromRows(rows: readonly VariantRow[]): VariationFormGroup[] {
	const groups = new Map<string, VariationFormGroup>();
	for (const { group, from, to } of rows) {
		const entry = groups.get(group) ?? { groupId: group, changes: [] };
		entry.changes.push({ from, to });
		groups.set(group, entry);
	}
	return [...groups.values()];
}

/** What to save: blank rows dropped, a group with no changes left without a variation. */
export function parseVariations(groups: readonly VariationFormGroup[]): VariationInput[] {
	const input: VariationInput[] = [];
	for (const group of groups) {
		const dietGroupId = Number(group.groupId);
		if (!Number.isSafeInteger(dietGroupId) || dietGroupId <= 0) continue;
		const changes = group.changes.flatMap(({ from, to }) => {
			const change = { from: text(from, MAX_LINE), to: text(to, MAX_LINE) };
			return change.from === null && change.to === null ? [] : [change];
		});
		if (changes.length > 0) input.push({ dietGroupId, changes });
	}
	return input;
}

function text(value: string, max: number): string | null {
	return value.trim().slice(0, max) || null;
}
