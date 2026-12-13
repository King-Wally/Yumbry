import { recipeAction } from '../../../../e2e/support/app.ts';
import { expect, test } from '../../../../e2e/support/fixtures.ts';

const CHILI = {
	title: 'Chili',
	servings: 4,
	ingredients: [
		{ raw: '500 g minced beef', amount: 500, unit: 'g', name: 'minced beef' },
		{ raw: '1 onion', amount: 1, name: 'onion' }
	],
	instructions: ['Brown the beef.', 'Simmer for an hour.']
};

test('Print downloads the recipe page as a PDF named after the recipe', async ({
	page,
	user,
	db,
	fakes
}) => {
	const id = await db.insertRecipe(user.familyId, user.id, { ...CHILI, title: 'Pdf Chili Pot' });
	await db.setHeadcount(user.familyId, 80);
	const vegetarians = await db.insertDietGroup(user.familyId, 'Vegetarians', 6);
	await db.insertVariation(id, vegetarians, [
		{ from: '500 g minced beef', to: '400 g kidney beans' }
	]);

	await page.goto(`/recipes/${id}`);
	const print = await recipeAction(page, 'Print');
	await expect(print).toHaveAttribute('href', `/recipes/${id}/print.pdf`);
	await expect(print).toHaveAttribute('download', '');

	const response = await page.request.get(`/recipes/${id}/print.pdf`);
	expect(response.status()).toBe(200);
	expect(response.headers()['content-type']).toBe('application/pdf');
	expect(response.headers()['content-disposition']).toBe(
		'attachment; filename="pdf-chili-pot.pdf"'
	);
	const [posted] = await fakes.pdfRequests('Pdf Chili Pot');
	// The renderer gets the recipe page itself, styled, with no script and no link to load.
	expect(posted.raw).toContain('9250 g minced beef');
	expect(posted.raw).toContain('Brown the beef.');
	expect(posted.raw).toContain('<style');
	expect(posted.raw).not.toContain('<script');
	expect(posted.raw).not.toMatch(/<link[^>]*stylesheet/);
});

test('the recipe page hides the header, menu and photo in print', async ({ page, user, db }) => {
	const id = await db.insertRecipe(user.familyId, user.id, CHILI);
	await page.goto(`/recipes/${id}`);
	await page.emulateMedia({ media: 'print' });

	await expect(page.getByRole('heading', { name: 'Chili', level: 1 })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Edit', exact: true })).toBeHidden();
	await expect(page.getByRole('link', { name: 'Yumbry' })).toBeHidden();
	await expect(page.getByRole('button', { name: 'Increase servings' })).toBeHidden();
});

test("another family cannot download the recipe's PDF", async ({ newSession, user, db }) => {
	const id = await db.insertRecipe(user.familyId, user.id, CHILI);
	const other = await newSession();
	const response = await other.page.request.get(`/recipes/${id}/print.pdf`);
	expect(response.status()).toBe(404);
});

test('a signed-out visitor is sent to log in for the PDF', async ({ browser, user, db }) => {
	const id = await db.insertRecipe(user.familyId, user.id, CHILI);
	const context = await browser.newContext();
	const response = await context.request.get(`/recipes/${id}/print.pdf`, { maxRedirects: 0 });
	expect(response.status()).toBe(303);
	await context.close();
});
