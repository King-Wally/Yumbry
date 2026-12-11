// A recipe's variation for a diet group: changes to its ingredient lines, plus a note for the
// steps. A change points at a main line by its text, so editing that line in the recipe leaves the
// change stale until someone fixes it.

export interface VariationChange {
	/** The main line it swaps or removes; null for a line it adds. */
	from: string | null;
	/** The line eaten instead, or added; null when `from` is simply left out. */
	to: string | null;
}

export interface VariationLine {
	text: string;
	kind: 'main' | 'swapped' | 'added';
	/** The main line a swapped line stands in for. */
	replaces?: string;
}

/**
 * The group's ingredient lines: the main lines with the swaps made in place and the removals left
 * out, then the added lines. A change whose `from` matches no line is stale: its `to`, if any, is
 * still added, so a vegetarian never gets the meat counted for them.
 */
export function applyVariation(
	mainLines: readonly string[],
	changes: readonly VariationChange[]
): { lines: VariationLine[]; stale: VariationChange[] } {
	const lines: (VariationLine | null)[] = mainLines.map((text) => ({ text, kind: 'main' }));
	const used = mainLines.map(() => false);
	const added: VariationLine[] = [];
	const stale: VariationChange[] = [];
	for (const change of changes) {
		if (change.from !== null) {
			const from = change.from.trim();
			// The first line not changed yet, so a recipe with two identical lines can swap both.
			const index = mainLines.findIndex((line, i) => !used[i] && line.trim() === from);
			if (index !== -1) {
				used[index] = true;
				lines[index] =
					change.to === null
						? null
						: { text: change.to, kind: 'swapped', replaces: mainLines[index] };
				continue;
			}
			stale.push(change);
		}
		if (change.to !== null) added.push({ text: change.to, kind: 'added' });
	}
	return { lines: [...lines.filter((line) => line !== null), ...added], stale };
}

export interface VariationInput {
	dietGroupId: number;
	note: string | null;
	changes: VariationChange[];
}

/** One diet group's block of the variations form, every field kept as typed. */
export interface VariationFormGroup {
	groupId: string;
	note: string;
	changes: { from: string; to: string }[];
}

const MAX_LINE = 500;
const MAX_NOTE = 5000;

/** Reads the form: a hidden `group` per block, then `from_<id>`, `to_<id>` and `note_<id>`. */
export function variationsFromFormData(data: FormData): VariationFormGroup[] {
	const all = (key: string) => data.getAll(key).map((value) => String(value));
	return all('group').map((groupId) => {
		const froms = all(`from_${groupId}`);
		const tos = all(`to_${groupId}`);
		return {
			groupId,
			note: String(data.get(`note_${groupId}`) ?? ''),
			changes: froms.map((from, i) => ({ from, to: tos[i] ?? '' }))
		};
	});
}

/** What to save: blank rows dropped, a group with no changes and no note left without a variation. */
export function parseVariations(groups: readonly VariationFormGroup[]): VariationInput[] {
	const input: VariationInput[] = [];
	for (const group of groups) {
		const dietGroupId = Number(group.groupId);
		if (!Number.isSafeInteger(dietGroupId) || dietGroupId <= 0) continue;
		const changes = group.changes.flatMap(({ from, to }) => {
			const change = { from: text(from, MAX_LINE), to: text(to, MAX_LINE) };
			return change.from === null && change.to === null ? [] : [change];
		});
		const note = text(group.note, MAX_NOTE);
		if (changes.length > 0 || note !== null) input.push({ dietGroupId, note, changes });
	}
	return input;
}

function text(value: string, max: number): string | null {
	return value.trim().slice(0, max) || null;
}
