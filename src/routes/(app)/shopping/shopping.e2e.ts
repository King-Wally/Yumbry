import { readFile } from 'node:fs/promises';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../../../e2e/support/fixtures.ts';

function item(page: Page | Locator, name: string) {
	return page.getByRole('button', { name, exact: true });
}

/** A heading of the list with its items. */
function group(page: Page, name: string) {
	return page.getByRole('region', { name, exact: true });
}

/** How often the model was asked for sections and for Swedish names. */
function askedFor(requests: { model: string }[]) {
	const sections = requests.filter(({ model }) => model === 'gemini-decision-1').length;
	return { sections, names: requests.length - sections };
}

/** From the planner: turn on day selection, tick the days, make the list. */
async function makeList(page: Page, days: string[]) {
	await page.goto('/planner');
	await page.getByRole('link', { name: 'Shopping list' }).click();
	for (const day of days) await page.getByRole('checkbox', { name: day }).check();
	await page.getByRole('button', { name: 'Make shopping list' }).click();
	await expect(page.getByRole('heading', { name: 'Shopping list', level: 1 })).toBeVisible();
}

test('picks days on the planner, then shops: totals, ticks, extra items, print and CSV', async ({
	page,
	user,
	db
}) => {
	await db.setHeadcount(user.familyId, 10);
	const vegetarians = await db.insertDietGroup(user.familyId, 'Vegetarians', 2);
	const chili = await db.insertRecipe(user.familyId, user.id, {
		title: 'Chili',
		servings: 4,
		ingredients: [
			{ raw: '500 g minced beef', amount: 500, unit: 'g', name: 'minced beef' },
			{ raw: '1 onion', amount: 1, name: 'onion' }
		]
	});
	await db.insertVariation(chili, vegetarians, [
		{ from: '500 g minced beef', to: '400 g kidney beans' }
	]);
	const pasta = await db.insertRecipe(user.familyId, user.id, {
		title: 'Pasta',
		servings: 10,
		ingredients: [
			{ raw: '1 kg minced beef', amount: 1, unit: 'kg', name: 'minced beef' },
			{ raw: '200 g Gruyère râpé', amount: 200, unit: 'g', name: 'Gruyère râpé' },
			{ raw: 'salt and pepper' }
		]
	});
	await db.planDish(user.familyId, chili, '2027-08-13', 'dinner');
	// Between the chosen days, so it's left out.
	await db.planDish(user.familyId, chili, '2027-08-14', 'lunch');
	await db.planDish(user.familyId, pasta, '2027-08-15', 'lunch');

	// Shopping starts on the planner, not in the top bar.
	await page.goto('/planner');
	await expect(page.getByRole('banner').getByRole('link', { name: /shopping/i })).toHaveCount(0);
	await expect(page.getByRole('checkbox')).toHaveCount(0);

	// Selection mode: a checkbox per day, no editing; Cancel leaves it.
	await page.getByRole('link', { name: 'Shopping list' }).click();
	await expect(page.getByRole('checkbox')).toHaveCount(8);
	await expect(page.getByRole('button', { name: 'Remove from plan' })).toHaveCount(0);
	await expect(page.getByRole('link', { name: /^Add dish to/ })).toHaveCount(0);
	await page.getByRole('link', { name: 'Cancel' }).click();
	await expect(page.getByRole('checkbox')).toHaveCount(0);

	await makeList(page, ['Fri, Aug 13', 'Sun, Aug 15']);
	const listUrl = page.url();
	await expect(page.getByText('Fri, Aug 13 · Sun, Aug 15')).toBeVisible();

	// Beef from both recipes, but the vegetarians' chili portions get beans: 500 g × 8/4 + 1 kg.
	await expect(item(page, '2 kg minced beef')).toBeVisible();
	await expect(item(page, '200 g kidney beans')).toBeVisible();
	// With its name in a Swedish shop, when the model knows one.
	await expect(item(page, '2 1/2 onion · gul lök')).toBeVisible();
	await expect(item(page, 'salt and pepper')).toBeVisible();
	await expect(page.getByText('For: Chili, Pasta')).toBeVisible();

	// Under the shop's sections, in walking order.
	await expect(page.getByRole('heading', { level: 3 })).toHaveText([
		'Fruit & vegetables · Frukt & grönt',
		'Meat & poultry · Kött & fågel',
		'Cheese & deli · Ost & chark',
		'Pasta, rice & canned goods · Pasta, ris & konserver',
		'Herbs, spices, oils & sauces · Kryddor, oljor & såser'
	]);

	// Ticks and extra items stay on this device.
	await item(page, '2 kg minced beef').click();
	// An extra item is written like an ingredient, so "2 kg" is read as its amount.
	await page.getByRole('button', { name: 'Add item' }).click();
	await page.getByLabel('Item', { exact: true }).fill('2 kg Charcoal');
	await page.getByLabel('Item', { exact: true }).press('Enter');
	const charcoal = '2 kg Charcoal · grillkol';
	await expect(item(page, charcoal)).toBeVisible();
	await page.getByRole('button', { name: 'Add item' }).click();
	await page.getByLabel('Item', { exact: true }).fill('Foil');
	await page.getByLabel('Item', { exact: true }).press('Enter');
	await item(page, 'Foil').click();
	await page.reload();
	await expect(item(page, '2 kg minced beef')).toHaveAttribute('aria-pressed', 'true');
	await expect(item(page, charcoal)).toHaveAttribute('aria-pressed', 'false');
	await expect(item(page, 'Foil')).toHaveAttribute('aria-pressed', 'true');

	// Other days are another list.
	await makeList(page, ['Fri, Aug 13']);
	await expect(item(page, '1 kg minced beef')).toHaveAttribute('aria-pressed', 'false');
	await expect(item(page, charcoal)).toHaveCount(0);

	// Print shows the list only, extra items included.
	await page.goto(listUrl);
	await expect(item(page, charcoal)).toBeVisible();
	await page.emulateMedia({ media: 'print' });
	await expect(page.getByRole('banner')).toBeHidden();
	await expect(page.getByRole('button', { name: 'Download CSV' })).toBeHidden();
	await expect(page.getByRole('button', { name: 'Add item' })).toBeHidden();
	await expect(page.getByRole('button', { name: 'Remove Charcoal' })).toBeHidden();
	await expect(page.getByRole('link', { name: 'By recipe' })).toBeHidden();
	await expect(page.getByLabel('Section for minced beef')).toBeHidden();
	await expect(page.getByRole('heading', { name: 'Meat & poultry · Kött & fågel' })).toBeVisible();
	await expect(item(page, '2 kg minced beef')).toBeVisible();
	await expect(item(page, charcoal)).toBeVisible();
	await page.emulateMedia({ media: 'screen' });

	// The CSV opens in a spreadsheet: a BOM for Excel, quoted fields, accents intact.
	const downloading = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Download CSV' }).click();
	const download = await downloading;
	expect(download.suggestedFilename()).toBe('shopping-list.csv');
	const body = await readFile(await download.path());
	expect([...body.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
	expect(body.subarray(3).toString('utf8').split('\r\n')).toEqual([
		'"Section","Item","Swedish","Amount","Unit","Ticked","Recipes"',
		'"Fruit & vegetables · Frukt & grönt","onion","gul lök","2 1/2","","","Chili"',
		'"Meat & poultry · Kött & fågel","minced beef","","2","kg","yes","Chili, Pasta"',
		'"Cheese & deli · Ost & chark","Gruyère râpé","","200","g","","Pasta"',
		'"Pasta, rice & canned goods · Pasta, ris & konserver","kidney beans","","200","g","","Chili"',
		'"Herbs, spices, oils & sauces · Kryddor, oljor & såser","salt and pepper","","","","","Pasta"',
		'"Extra items","Charcoal","grillkol","2 kg","","",""',
		'"Extra items","Foil","","","","yes",""',
		''
	]);

	// An extra item can go again.
	await page.getByRole('button', { name: 'Remove Charcoal' }).click();
	await page.reload();
	await expect(item(page, 'Foil')).toHaveAttribute('aria-pressed', 'true');
	await expect(item(page, charcoal)).toHaveCount(0);
});

test('by recipe: a heading per planned meal, with ticks that carry over', async ({
	page,
	user,
	db
}) => {
	await db.setHeadcount(user.familyId, 10);
	const beef = (amount: number) => [
		{ raw: `${amount} g minced beef`, amount, unit: 'g', name: 'minced beef' }
	];
	const chili = await db.insertRecipe(user.familyId, user.id, {
		title: 'Chili',
		servings: 10,
		ingredients: beef(500)
	});
	const pasta = await db.insertRecipe(user.familyId, user.id, {
		title: 'Pasta',
		servings: 10,
		ingredients: beef(800)
	});
	await db.planDish(user.familyId, chili, '2027-08-13', 'dinner');
	await db.planDish(user.familyId, pasta, '2027-08-13', 'lunch');
	await db.planDish(user.familyId, chili, '2027-08-15', 'lunch');

	await makeList(page, ['Fri, Aug 13', 'Sun, Aug 15']);
	await page.getByRole('link', { name: 'By recipe' }).click();
	const meals = [
		'Pasta · Fri, Aug 13 · Lunch',
		'Chili · Fri, Aug 13 · Dinner',
		'Chili · Sun, Aug 15 · Lunch'
	];
	await expect(page.getByRole('heading', { level: 3 })).toHaveText(meals);
	const beefFor = (meal: string) => group(page, meal).getByRole('button', { name: /minced beef$/ });
	await expect(beefFor(meals[0])).toHaveText('800 g minced beef');
	await expect(beefFor(meals[1])).toHaveText('500 g minced beef');

	// One meal's beef doesn't tick the total; every meal's beef does.
	await beefFor(meals[0]).click();
	await beefFor(meals[1]).click();
	await expect(beefFor(meals[2])).toHaveAttribute('aria-pressed', 'false');
	await page.getByRole('link', { name: 'By section' }).click();
	const total = item(page, '1.8 kg minced beef');
	await expect(total).toHaveAttribute('aria-pressed', 'false');

	// And the total ticks every meal's.
	await total.click();
	await page.getByRole('link', { name: 'By recipe' }).click();
	for (const meal of meals) await expect(beefFor(meal)).toHaveAttribute('aria-pressed', 'true');

	// The order is in the URL, and the CSV follows it.
	await page.reload();
	await expect(page.getByRole('heading', { level: 3 })).toHaveText(meals);
	const downloading = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Download CSV' }).click();
	const csv = await readFile(await (await downloading).path(), 'utf8');
	expect(csv.split('\r\n').slice(0, 2)).toEqual([
		'\uFEFF"Meal","Item","Swedish","Amount","Unit","Ticked","Recipes"',
		'"Pasta · Fri, Aug 13 · Lunch","minced beef","","800","g","yes","Pasta"'
	]);
});

test('asks for a section and a Swedish name once, and keeps the section picked by hand', async ({
	page,
	user,
	db,
	fakes
}) => {
	await db.setHeadcount(user.familyId, 4);
	// Unique names, to find this spec's requests and fail only those.
	const gizmo = `gizmo ${user.familyId}`;
	const leek = `leek ${user.familyId}`;
	const soup = await db.insertRecipe(user.familyId, user.id, {
		title: 'Soup',
		servings: 4,
		ingredients: [{ raw: gizmo }]
	});
	const stew = await db.insertRecipe(user.familyId, user.id, {
		title: 'Stew',
		servings: 4,
		ingredients: [{ raw: leek }]
	});
	await db.planDish(user.familyId, soup, '2027-08-13', 'lunch');
	await db.planDish(user.familyId, stew, '2027-08-13', 'dinner');

	await makeList(page, ['Fri, Aug 13']);
	const translated = `${gizmo} · ≈ manick`;
	await expect(item(group(page, 'Other · Övrigt'), translated)).toBeVisible();
	await expect(item(group(page, 'Fruit & vegetables · Frukt & grönt'), leek)).toBeVisible();
	await expect(group(page, 'Not sorted yet')).toHaveCount(0);
	expect(askedFor(await fakes.requests(gizmo))).toEqual({ sections: 1, names: 1 });

	await page.getByLabel(`Section for ${gizmo}`).selectOption('Drinks');
	await expect(item(group(page, 'Drinks · Dryck'), translated)).toBeVisible();
	await page.reload();
	await expect(item(group(page, 'Drinks · Dryck'), translated)).toBeVisible();
	await expect(group(page, 'Other · Övrigt')).toHaveCount(0);
	expect(askedFor(await fakes.requests(gizmo))).toEqual({ sections: 1, names: 1 });
});

test('opens while the model is down, and leaves the Swedish names alone for a while', async ({
	page,
	user,
	db,
	fakes
}) => {
	await db.setHeadcount(user.familyId, 4);
	const gizmo = `gizmo ${user.familyId}`;
	const soup = await db.insertRecipe(user.familyId, user.id, {
		title: 'Soup',
		servings: 4,
		ingredients: [{ raw: gizmo }]
	});
	await db.planDish(user.familyId, soup, '2027-08-13', 'lunch');

	// Down for both questions.
	await fakes.queue(gizmo, { status: 503 });
	await fakes.queue(gizmo, { status: 503 });
	await makeList(page, ['Fri, Aug 13']);
	await expect(item(group(page, 'Not sorted yet'), gizmo)).toBeVisible();

	// The next opening asks for the section again, but not for the name.
	await page.reload();
	await expect(item(group(page, 'Other · Övrigt'), gizmo)).toBeVisible();
	await page.getByLabel(`Section for ${gizmo}`).selectOption('Drinks');
	await expect(item(group(page, 'Drinks · Dryck'), gizmo)).toBeVisible();
	expect(askedFor(await fakes.requests(gizmo))).toEqual({ sections: 2, names: 1 });
});

test('an extra item stays when it cannot be translated, and gets its name later', async ({
	page,
	user,
	db
}) => {
	await db.setHeadcount(user.familyId, 4);
	await makeList(page, ['Fri, Aug 13']);

	// No signal in the shop. The health check fails too, so an outage cover would show.
	await page.route(/translate|api\/health/, (route) => route.abort());
	const failed = page.waitForEvent('requestfailed', (request) =>
		request.url().includes('translate')
	);
	await page.getByRole('button', { name: 'Add item' }).click();
	await page.getByLabel('Item', { exact: true }).fill('Charcoal');
	await page.getByLabel('Item', { exact: true }).press('Enter');
	await failed;
	await item(page, 'Charcoal').click();
	await expect(item(page, 'Charcoal')).toHaveAttribute('aria-pressed', 'true');
	await expect(page.getByRole('alertdialog')).toHaveCount(0);

	await page.unrouteAll();
	await page.reload();
	await expect(item(page, 'Charcoal · grillkol')).toHaveAttribute('aria-pressed', 'true');
});

test('without a camp day there is nothing to list: back to picking days', async ({
	page,
	user,
	db
}) => {
	await db.setHeadcount(user.familyId, 4);
	for (const query of ['', '?day=2027-01-01']) {
		await page.goto(`/shopping${query}`);
		await expect(page).toHaveURL(/\/planner\?shopping/);
		await expect(page.getByRole('checkbox')).toHaveCount(8);
	}
});

test('picking days works before hydration', async ({ page, browser, user, db }) => {
	await db.setHeadcount(user.familyId, 4);
	const soup = await db.insertRecipe(user.familyId, user.id, {
		title: 'Soup',
		servings: 4,
		ingredients: [{ raw: '2 leeks', amount: 2, name: 'leeks' }]
	});
	await db.planDish(user.familyId, soup, '2027-08-13', 'lunch');
	await page.goto('/planner');

	const noJs = await browser.newContext({
		baseURL: new URL(page.url()).origin,
		storageState: await page.context().storageState(),
		javaScriptEnabled: false
	});
	const noJsPage = await noJs.newPage();
	await makeList(noJsPage, ['Fri, Aug 13']);
	await expect(item(noJsPage, '2 leeks')).toBeVisible();
	await noJs.close();
});
