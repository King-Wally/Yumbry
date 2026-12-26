// What a shopper ticks off and adds to a shopping list, kept in this browser only.

export interface ShoppingExtra {
	text: string;
	/** Free text ("2 rolls"), or empty. */
	amount: string;
	ticked: boolean;
	/** What a Swedish shop calls it, once the server has answered. */
	swedish?: string;
}

export interface ShoppingMarks {
	/** The keys of the ticked lines. */
	ticked: string[];
	extras: ShoppingExtra[];
}

/** The marks stored under `key`; none when there are none, or the browser blocks storage. */
export function loadMarks(key: string): ShoppingMarks {
	try {
		const stored = JSON.parse(localStorage.getItem(key) ?? '');
		if (Array.isArray(stored.ticked) && Array.isArray(stored.extras)) return stored;
	} catch {
		// Nothing stored, unreadable or blocked: start empty.
	}
	return { ticked: [], extras: [] };
}

export function saveMarks(key: string, marks: ShoppingMarks): void {
	try {
		localStorage.setItem(key, JSON.stringify(marks));
	} catch {
		// Blocked or full: the marks last until the page is left.
	}
}
