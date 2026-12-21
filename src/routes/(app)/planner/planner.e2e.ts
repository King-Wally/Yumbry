import type { Page } from '@playwright/test';
import { recipeAction } from '../../../e2e/support/app.ts';
import { expect, test } from '../../../e2e/support/fixtures.ts';

const FIRST_DINNER = 'Dinner, Fri, Aug 13';

function servings(page: Page) {
	return page.getByRole('status', { name: 'Servings' });
}

function dish(page: Page, title: string) {
	return page
		.getByRole('region', { name: 'Fri, Aug 13' })
		.getByRole('listitem')
		.filter({ has: page.getByRole('link', { name: title, exact: true }) });
}

async function pick(page: Page, heading: string, title: string) {
	await expect(page.getByRole('heading', { name: heading })).toBeVisible();
	await page.getByRole('searchbox').fill(title);
	await page.getByRole('button', { name: title, exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Week planner' })).toBeVisible();
}

test('plans a week: headcount and diet groups, a dish with a variation', async ({
	page,
	user,
	db
}) => {
	const chili = await db.insertRecipe(user.familyId, user.id, {
		title: 'Chili',
		servings: 4,
		ingredients: [
			{ raw: '500 g minced beef', amount: 500, unit: 'g', name: 'minced beef' },
			{ raw: '1 onion', amount: 1, name: 'onion' }
		]
	});
	await db.insertRecipe(user.familyId, user.id, { title: 'Tomato soup', servings: 4 });

	// Camp settings: the groups can't outnumber the camp.
	await page.goto('/planner');
	await page.getByRole('link', { name: 'Camp settings' }).first().click();
	await expect(page.getByRole('heading', { name: 'Camp settings', level: 1 })).toBeVisible();
	await page.getByLabel('Number of people').fill('80');
	await page.getByRole('button', { name: 'Add diet group' }).click();
	await page.getByLabel('Name of diet group 1').fill('Vegetarians');
	await page.getByLabel('People in diet group 1').fill('90');
	await page.getByRole('button', { name: 'Save camp settings' }).click();
	await expect(
		page.getByRole('alert').filter({ hasText: 'The diet groups add up to more people' })
	).toBeVisible();

	await page.getByLabel('People in diet group 1').fill('6');
	await page.getByRole('button', { name: 'Add diet group' }).click();
	await page.getByLabel('Name of diet group 2').fill('Gluten-free');
	await page.getByLabel('People in diet group 2').fill('2');
	await page.getByRole('button', { name: 'Save camp settings' }).click();
	await expect(page.getByText('Camp settings saved.')).toBeVisible();
	// Saving again keeps the same two groups.
	const saved = page.waitForResponse((response) => response.url().includes('/save'));
	await page.getByRole('button', { name: 'Save camp settings' }).click();
	await saved;
	await page.reload();
	await expect(page.getByLabel('Name of diet group 2')).toHaveValue('Gluten-free');
	await expect(page.getByLabel('Name of diet group 3')).toHaveCount(0);

	// Every camp day shows every meal.
	await page.getByRole('link', { name: 'Planner', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Week planner' })).toBeVisible();
	await expect(page.getByRole('region')).toHaveCount(8);
	await expect(page.getByRole('heading', { name: 'Thu, Aug 19', level: 2 })).toBeVisible();
	for (const slot of ['Breakfast', 'Lunch', 'Snack', 'Dinner', 'Dessert']) {
		await expect(page.getByRole('heading', { name: slot, level: 3 })).toHaveCount(8);
	}

	// A dish.
	await page.getByRole('link', { name: `Add dish to ${FIRST_DINNER}` }).click();
	await pick(page, `Add a dish to ${FIRST_DINNER}`, 'Chili');

	// The vegetarians get beans instead of beef; the gluten-free keep eating the chili.
	await dish(page, 'Chili').getByRole('link', { name: 'Chili', exact: true }).click();
	await (await recipeAction(page, 'Edit')).click();
	await expect(page.getByRole('heading', { name: 'Edit recipe' })).toBeVisible();
	await page.getByRole('button', { name: 'Add change' }).click();
	await page.getByLabel('Change 1: diet').selectOption({ label: 'Vegetarians' });
	await page.getByLabel('Change 1: ingredient to replace').selectOption('500 g minced beef');
	await page.getByLabel('Change 1: replacement').fill('400 g kidney beans');
	await page.getByRole('button', { name: 'Save recipe' }).click();
	await expect(page.getByRole('heading', { name: 'Chili', level: 1 })).toBeVisible();

	await page.goto('/planner');

	// Several dishes in a slot keep their order; one can go.
	await page.getByRole('link', { name: `Add dish to ${FIRST_DINNER}` }).click();
	await pick(page, `Add a dish to ${FIRST_DINNER}`, 'Tomato soup');
	const dinner = page.getByRole('region', { name: 'Fri, Aug 13' }).getByRole('listitem');
	await expect(dinner.getByRole('link', { name: 'Tomato soup' })).toBeVisible();
	await expect(dinner.first()).toContainText('Chili');
	await dish(page, 'Tomato soup').getByRole('button', { name: 'Remove from plan' }).click();
	await expect(dinner).toHaveCount(1);

	// The recipe page opens at the whole camp's portions and lists the swap under its main line,
	// which is then for the 74 who still eat it.
	await dish(page, 'Chili').getByRole('link', { name: 'Chili', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'Chili', level: 1 })).toBeVisible();
	await expect(servings(page)).toHaveText('80');
	const beef = page.getByRole('listitem').filter({ hasText: '9250 g minced beef' });
	await expect(beef.getByText('600 g kidney beans', { exact: true })).toBeVisible();
	await expect(beef.getByText('(Vegetarians)')).toBeVisible();
	await page.getByRole('button', { name: 'Increase servings' }).click();
	await expect(servings(page)).toHaveText('81');

	// Editing the beef line in the recipe leaves the swap stale until it's fixed.
	await page.goto(`/recipes/${chili}/edit`);
	await page.getByLabel('Ingredient 1', { exact: true }).fill('600 g minced beef');
	await page.getByRole('button', { name: 'Save recipe' }).click();
	await expect(page.getByRole('heading', { name: 'Chili', level: 1 })).toBeVisible();
	await expect(page.getByRole('alert')).toContainText('Needs fixing');

	// A planned recipe can't be deleted.
	await page.goto(`/recipes/${chili}`);
	await (await recipeAction(page, 'Delete')).click();
	const dialog = page.getByRole('dialog', { name: 'Delete this recipe?' });
	await dialog.getByRole('button', { name: 'Delete' }).click();
	await expect(dialog.getByRole('alert')).toHaveText(
		'This recipe is planned for Fri, Aug 13 – Dinner. Take it out of the planner first.'
	);
	await page.goto(`/recipes/${chili}`);
	await expect(page.getByRole('heading', { name: 'Chili', level: 1 })).toBeVisible();
});

test('recipe pages keep their own servings until a headcount is set', async ({
	page,
	user,
	db
}) => {
	const id = await db.insertRecipe(user.familyId, user.id, { title: 'Stew', servings: 4 });
	await page.goto(`/recipes/${id}`);
	await expect(servings(page)).toHaveText('4');
	await page.goto('/planner');
	await expect(page.getByText("Set the camp's headcount")).toBeVisible();
});

test('prints the week grid without app chrome or controls', async ({ page, user, db }) => {
	const chili = await db.insertRecipe(user.familyId, user.id, { title: 'Chili', servings: 4 });
	await db.planDish(user.familyId, chili, '2027-08-13', 'dinner', {
		note: 'Soak the beans',
		daysBefore: 0
	});

	await page.goto('/planner');
	await expect(page.getByRole('link', { name: 'Download PDF' })).toBeVisible();
	await page.emulateMedia({ media: 'print' });

	await expect(page.getByRole('banner')).toBeHidden();
	await expect(page.getByRole('link', { name: 'Download PDF' })).toBeHidden();
	await expect(page.getByRole('link', { name: 'Shopping list' })).toBeHidden();
	await expect(page.getByRole('link', { name: 'Camp settings' })).toBeHidden();
	await expect(page.getByRole('link', { name: `Add dish to ${FIRST_DINNER}` })).toBeHidden();
	await expect(page.getByRole('button', { name: 'Remove from plan' })).toBeHidden();
	await expect(page.getByRole('link', { name: 'Edit prep reminder' })).toBeHidden();
	await expect(page.getByText('Soak the beans')).toBeVisible();
	await expect(page.getByText("Set the camp's headcount")).toBeHidden();

	await expect(page.getByRole('heading', { name: 'Week planner' })).toBeVisible();
	await expect(page.getByRole('heading', { level: 2 })).toHaveCount(8);
	for (const heading of await page.getByRole('heading', { level: 2 }).all()) {
		await expect(heading).toBeVisible();
	}
	await expect(page.getByText('Chili', { exact: true })).toBeVisible();
});

function dishOn(page: Page, day: string, title: string) {
	return page
		.getByRole('region', { name: day })
		.getByRole('listitem')
		.filter({ has: page.getByRole('link', { name: title, exact: true }) });
}

async function savePrep(page: Page, when: string, note: string) {
	await page.getByLabel('When').selectOption({ label: when });
	await page.getByLabel('What to do').fill(note);
	await page.getByRole('button', { name: 'Save reminder' }).click();
	await expect(page.getByRole('heading', { name: 'Week planner' })).toBeVisible();
}

test('sets a prep reminder and shows it on the earlier day', async ({ page, user, db }) => {
	const hummus = await db.insertRecipe(user.familyId, user.id, { title: 'Hummus' });
	const soup = await db.insertRecipe(user.familyId, user.id, { title: 'Soup' });
	await db.planDish(user.familyId, hummus, '2027-08-15', 'dinner');
	await db.planDish(user.familyId, soup, '2027-08-13', 'lunch');
	const saturday = page.getByRole('region', { name: 'Sat, Aug 14' });
	const sunday = page.getByRole('region', { name: 'Sun, Aug 15' });

	await page.goto('/planner');
	await dishOn(page, 'Sun, Aug 15', 'Hummus')
		.getByRole('link', { name: 'Add prep reminder' })
		.click();
	await expect(
		page.getByRole('heading', { name: 'Prep reminder for Dinner, Sun, Aug 15: Hummus' })
	).toBeVisible();

	// The note is required.
	await page.getByRole('button', { name: 'Save reminder' }).click();
	await expect(page.getByRole('alert')).toHaveText('Write down what has to be done.');

	await savePrep(page, '1 day before', 'Soak chickpeas');
	await expect(saturday.getByText('Prep for upcoming meals')).toBeVisible();
	await expect(saturday.getByRole('listitem').filter({ hasText: 'Soak chickpeas' })).toContainText(
		'for Dinner, Sun, Aug 15: Hummus'
	);

	// Prep for the first lunch falls before the camp.
	await dishOn(page, 'Fri, Aug 13', 'Soup')
		.getByRole('link', { name: 'Add prep reminder' })
		.click();
	await savePrep(page, '1 day before', 'Thaw the stock');
	const friday = page.getByRole('region', { name: 'Fri, Aug 13' });
	await expect(friday.getByText('Before camp')).toBeVisible();
	await expect(friday.getByRole('listitem').filter({ hasText: 'Thaw the stock' })).toContainText(
		'Thu, Aug 12: Thaw the stock – for Lunch, Fri, Aug 13: Soup'
	);

	// Edited to the same day, it moves to the meal's own day.
	await dishOn(page, 'Sun, Aug 15', 'Hummus')
		.getByRole('link', { name: 'Edit prep reminder' })
		.click();
	await expect(page.getByLabel('What to do')).toHaveValue('Soak chickpeas');
	await savePrep(page, 'Earlier the same day', 'Soak chickpeas in the morning');
	await expect(saturday.getByText('Soak chickpeas')).toHaveCount(0);
	await expect(sunday.getByText('Soak chickpeas in the morning')).toBeVisible();

	// Cleared, it's gone.
	await dishOn(page, 'Sun, Aug 15', 'Hummus')
		.getByRole('link', { name: 'Edit prep reminder' })
		.click();
	await page.getByRole('button', { name: 'Clear reminder' }).click();
	await expect(page.getByRole('heading', { name: 'Week planner' })).toBeVisible();
	await expect(sunday.getByText('Soak chickpeas')).toHaveCount(0);
	await expect(
		dishOn(page, 'Sun, Aug 15', 'Hummus').getByRole('link', { name: 'Add prep reminder' })
	).toBeVisible();
});

test('sets a prep reminder before hydration', async ({ page, browser, user, db }) => {
	const stew = await db.insertRecipe(user.familyId, user.id, { title: 'Stew' });
	await db.planDish(user.familyId, stew, '2027-08-16', 'dinner');
	await page.goto('/planner');

	const noJs = await browser.newContext({
		baseURL: new URL(page.url()).origin,
		storageState: await page.context().storageState(),
		javaScriptEnabled: false
	});
	const noJsPage = await noJs.newPage();
	await noJsPage.goto('/planner');
	await dishOn(noJsPage, 'Mon, Aug 16', 'Stew')
		.getByRole('link', { name: 'Add prep reminder' })
		.click();
	await savePrep(noJsPage, '2 days before', 'Thaw the meat');
	await expect(
		noJsPage.getByRole('region', { name: 'Sat, Aug 14' }).getByText('Thaw the meat')
	).toBeVisible();
	await noJs.close();
});

test('downloads the planner as a landscape PDF', async ({ page, user, db, fakes }) => {
	const chili = await db.insertRecipe(user.familyId, user.id, { title: 'Planner PDF Chili' });
	await db.planDish(user.familyId, chili, '2027-08-13', 'dinner');

	await page.goto('/planner');
	const href = await page.getByRole('link', { name: 'Download PDF' }).getAttribute('href');
	const response = await page.request.get(href!);

	expect(response.status()).toBe(200);
	expect(response.headers()['content-type']).toBe('application/pdf');
	expect(response.headers()['content-disposition']).toBe('attachment; filename="planner.pdf"');
	const [posted] = await fakes.pdfRequests('Planner PDF Chili');
	expect(posted.raw).toMatch(/name="landscape"\r\n\r\ntrue/);
	expect(posted.raw).not.toContain('<script');
});
