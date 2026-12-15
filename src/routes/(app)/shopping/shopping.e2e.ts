import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expect, test } from '../../../e2e/support/fixtures.ts';

function item(page: Page, name: string) {
	return page.getByRole('button', { name, exact: true });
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
	await expect(item(page, '2 1/2 onion')).toBeVisible();
	await expect(item(page, 'salt and pepper')).toBeVisible();
	await expect(page.getByText('For: Chili, Pasta')).toBeVisible();

	// Ticks and extra items stay on this device.
	await item(page, '2 kg minced beef').click();
	// An extra item is written like an ingredient, so "2 kg" is read as its amount.
	await page.getByRole('button', { name: 'Add item' }).click();
	await page.getByLabel('Item', { exact: true }).fill('2 kg Charcoal');
	await page.getByLabel('Item', { exact: true }).press('Enter');
	await page.getByRole('button', { name: 'Add item' }).click();
	await page.getByLabel('Item', { exact: true }).fill('Foil');
	await page.getByLabel('Item', { exact: true }).press('Enter');
	await item(page, 'Foil').click();
	await page.reload();
	await expect(item(page, '2 kg minced beef')).toHaveAttribute('aria-pressed', 'true');
	await expect(item(page, '2 kg Charcoal')).toHaveAttribute('aria-pressed', 'false');
	await expect(item(page, 'Foil')).toHaveAttribute('aria-pressed', 'true');

	// Other days are another list.
	await makeList(page, ['Fri, Aug 13']);
	await expect(item(page, '1 kg minced beef')).toHaveAttribute('aria-pressed', 'false');
	await expect(item(page, '2 kg Charcoal')).toHaveCount(0);

	// Print shows the list only, extra items included.
	await page.goto(listUrl);
	await expect(item(page, '2 kg Charcoal')).toBeVisible();
	await page.emulateMedia({ media: 'print' });
	await expect(page.getByRole('banner')).toBeHidden();
	await expect(page.getByRole('button', { name: 'Download CSV' })).toBeHidden();
	await expect(page.getByRole('button', { name: 'Add item' })).toBeHidden();
	await expect(page.getByRole('button', { name: 'Remove Charcoal' })).toBeHidden();
	await expect(item(page, '2 kg minced beef')).toBeVisible();
	await expect(item(page, '2 kg Charcoal')).toBeVisible();
	await page.emulateMedia({ media: 'screen' });

	// The CSV opens in a spreadsheet: a BOM for Excel, quoted fields, accents intact.
	const downloading = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Download CSV' }).click();
	const download = await downloading;
	expect(download.suggestedFilename()).toBe('shopping-list.csv');
	const body = await readFile(await download.path());
	expect([...body.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
	expect(body.subarray(3).toString('utf8').split('\r\n')).toEqual([
		'"Item","Amount","Unit","Ticked","Recipes"',
		'"Gruyère râpé","200","g","","Pasta"',
		'"kidney beans","200","g","","Chili"',
		'"minced beef","2","kg","yes","Chili, Pasta"',
		'"onion","2 1/2","","","Chili"',
		'"salt and pepper","","","","Pasta"',
		'"Charcoal","2 kg","","",""',
		'"Foil","","","yes",""',
		''
	]);

	// An extra item can go again.
	await page.getByRole('button', { name: 'Remove Charcoal' }).click();
	await page.reload();
	await expect(item(page, 'Foil')).toHaveAttribute('aria-pressed', 'true');
	await expect(item(page, '2 kg Charcoal')).toHaveCount(0);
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
