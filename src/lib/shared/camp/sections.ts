import { m } from '#lib/paraglide/messages.js';

/** The supermarket's sections, in the order a shopper walks past them. `other` is everything else. */
export const SHOPPING_SECTIONS = [
	'produce',
	'bakery',
	'meat',
	'fish',
	'dairy_eggs',
	'cheese_deli',
	'vegetarian',
	'pasta_rice_canned',
	'herbs_oils_sauces',
	'baking_breakfast',
	'frozen',
	'drinks',
	'other'
] as const;

export type ShoppingSection = (typeof SHOPPING_SECTIONS)[number];

export function isShoppingSection(value: unknown): value is ShoppingSection {
	return typeof value === 'string' && (SHOPPING_SECTIONS as readonly string[]).includes(value);
}

const LABELS: Record<ShoppingSection, () => string> = {
	produce: m.shopping_section_produce,
	bakery: m.shopping_section_bakery,
	meat: m.shopping_section_meat,
	fish: m.shopping_section_fish,
	dairy_eggs: m.shopping_section_dairy_eggs,
	cheese_deli: m.shopping_section_cheese_deli,
	vegetarian: m.shopping_section_vegetarian,
	pasta_rice_canned: m.shopping_section_pasta_rice_canned,
	herbs_oils_sauces: m.shopping_section_herbs_oils_sauces,
	baking_breakfast: m.shopping_section_baking_breakfast,
	frozen: m.shopping_section_frozen,
	drinks: m.shopping_section_drinks,
	other: m.shopping_section_other
};

/** The sections as a Swedish shop signs them. Not messages: Swedish isn't a language of the app. */
export const SWEDISH_SECTIONS: Record<ShoppingSection, string> = {
	produce: 'Frukt & grönt',
	bakery: 'Bröd & bageri',
	meat: 'Kött & fågel',
	fish: 'Fisk & skaldjur',
	dairy_eggs: 'Mejeri & ägg',
	cheese_deli: 'Ost & chark',
	vegetarian: 'Vegetariskt & veganskt',
	pasta_rice_canned: 'Pasta, ris & konserver',
	herbs_oils_sauces: 'Kryddor, oljor & såser',
	baking_breakfast: 'Bakning & frukost',
	frozen: 'Fryst',
	drinks: 'Dryck',
	other: 'Övrigt'
};

/** The section's name in the current language. */
export function sectionLabel(section: ShoppingSection): string {
	return LABELS[section]();
}
