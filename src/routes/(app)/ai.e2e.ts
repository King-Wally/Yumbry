import { writeFile } from 'node:fs/promises';
import { type Locator, type Page } from '@playwright/test';
import { DEFAULT_RECIPE } from '../../e2e/fakes/defaults.ts';
import { chooseAddRecipe, FIXTURE_FILES, recipeAction } from '../../e2e/support/app.ts';
import { MODELS } from '../../e2e/support/env.ts';
import { type Db } from '../../e2e/support/db.ts';
import { type FakesClient } from '../../e2e/support/fakes-client.ts';
import { expect, test } from '../../e2e/support/fixtures.ts';
import { type TestUser } from '../../e2e/support/users.ts';

const AI_DRAFT_BANNER = 'Reviewing an AI-generated draft — check it carefully before saving.';
const PHOTO_DRAFT_BANNER =
	'Reviewing a recipe read from a photo — check the amounts carefully before saving.';

/** The draft preview on the AI chat page renders the recipe title as its only level-2 heading. */
function previewTitle(page: Page, title: string): Locator {
	return page.getByRole('heading', { name: title, level: 2 });
}

async function openCreateWithAi(page: Page): Promise<void> {
	await page.goto('/');
	await chooseAddRecipe(page, 'Create with AI');
	await expect(page.getByRole('heading', { name: 'Create with AI', level: 1 })).toBeVisible();
}

async function sendChat(page: Page, placeholder: string, text: string): Promise<void> {
	const input = page.getByPlaceholder(placeholder);
	await expect(input).toBeEnabled();
	await input.fill(text);
	await page.getByRole('button', { name: 'Send' }).click();
}

/** Whether each request about `key`, in order, carried the recipe the fake web search finds. */
async function webRecipesSent(fakes: FakesClient, key: string): Promise<boolean[]> {
	return (await fakes.requests(key)).map((request) =>
		JSON.stringify(request.body).includes('Fluffy Fixture Pancakes')
	);
}

const createPrompt = (page: Page, text: string) =>
	sendChat(page, "Tell the AI what you'd like to cook", text);
const changePrompt = (page: Page, text: string) =>
	sendChat(page, 'Tell the AI what to change', text);

/** Photo requests carry no key (the image is re-encoded server-side), so count by model. */
async function imageModelRequestCount(fakes: FakesClient): Promise<number> {
	const recorded = await fakes.requests(`"model":"${MODELS.image}"`);
	return recorded.filter((request) => request.model === MODELS.image).length;
}

test.describe('Create with AI', () => {
	test('a prompt drafts a recipe shown in the transcript and the live preview', async ({
		page,
		user,
		fakes,
		key
	}) => {
		void user;
		await fakes.queueRecipe(
			key,
			{ title: 'Smoky Chipotle Chili' },
			'A smoky chili that serves four.'
		);
		await openCreateWithAi(page);
		await expect(page.getByRole('heading', { name: 'What would you like to cook?' })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Save and review' })).toBeHidden();

		await createPrompt(page, `a smoky chili please ${key}`);

		await expect(page.getByText(`a smoky chili please ${key}`)).toBeVisible();
		await expect(page.getByText('A smoky chili that serves four.')).toBeVisible();
		await expect(previewTitle(page, 'Smoky Chipotle Chili')).toBeVisible();
		await expect(page.getByText('Soften the onion in the oil.')).toBeVisible();
	});

	test('the first turn uses the big model and follow-ups the medium one; saving goes through review', async ({
		page,
		user,
		db,
		fakes,
		key
	}) => {
		await fakes.queueRecipe(key, { title: 'First Draft Risotto' });
		await fakes.queueRecipe(key, { title: 'Mushroom Risotto' }, 'Added mushrooms.');
		await openCreateWithAi(page);

		const save = page.getByRole('button', { name: 'Save and review' });
		await createPrompt(page, `a creamy risotto ${key}`);
		await expect(previewTitle(page, 'First Draft Risotto')).toBeVisible();
		await expect(save).toBeEnabled();

		await createPrompt(page, 'add mushrooms');
		await expect(page.getByText('Added mushrooms.')).toBeVisible();
		await expect(previewTitle(page, 'Mushroom Risotto')).toBeVisible();

		const models = (await fakes.requests(key)).map((request) => request.model);
		// Only the turn that writes the recipe from nothing searches the web. The medium model writes
		// its query first.
		expect(models).toEqual([MODELS.medium, MODELS.big, MODELS.medium]);
		expect(await webRecipesSent(fakes, key)).toEqual([false, true, false]);

		await save.click();
		await expect(page).toHaveURL('/recipes/new');
		await expect(page.getByText(AI_DRAFT_BANNER)).toBeVisible();
		await expect(page.getByLabel('Title')).toHaveValue('Mushroom Risotto');
		await expect(page.getByPlaceholder('e.g. 1 1/2 cups flour')).toHaveCount(
			DEFAULT_RECIPE.ingredients.length
		);
		await expect(page.getByPlaceholder('Describe this step').first()).toHaveValue(
			DEFAULT_RECIPE.instructions[0]
		);
		expect(await db.recipeTitles(user.familyId)).toEqual([]);

		await page.getByRole('button', { name: 'Save recipe' }).click();
		await expect(page).toHaveURL(/\/recipes\/\d+$/);
		await expect(page.getByRole('heading', { name: 'Mushroom Risotto', level: 1 })).toBeVisible();
		expect(await db.recipeTitles(user.familyId)).toEqual(['Mushroom Risotto']);
	});

	test('switching units to imperial redraws the preview without asking the AI again', async ({
		page,
		user,
		fakes,
		key
	}) => {
		void user;
		await fakes.queueRecipe(key, { title: 'Unit Switch Soup' });
		await openCreateWithAi(page);
		await createPrompt(page, `tomato soup ${key}`);
		await expect(previewTitle(page, 'Unit Switch Soup')).toBeVisible();
		await expect(page.getByText('800 g tomatoes')).toBeVisible();
		const requestsBefore = (await fakes.requests(key)).length;

		await page.getByRole('button', { name: 'Metric (g, ml, °C)' }).click();
		await page.getByLabel('Units').selectOption({ label: 'Imperial (oz, cups, °F)' });

		await expect(page.getByText('800 g tomatoes')).toBeHidden();
		await expect(page.getByText(/\boz tomatoes\b|\blb tomatoes\b/)).toBeVisible();
		await expect(previewTitle(page, 'Unit Switch Soup')).toBeVisible();
		expect((await fakes.requests(key)).length).toBe(requestsBefore);
	});

	test('a failing AI provider shows an error and the chat stays usable', async ({
		page,
		user,
		fakes,
		key
	}) => {
		void user;
		await fakes.queue(key, { status: 503 });
		await fakes.queueRecipe(key, { title: 'Second Try Stew' });
		await openCreateWithAi(page);

		await createPrompt(page, `a hearty stew ${key}`);
		await expect(page.getByText(/AI provider/i)).toBeVisible();
		await expect(
			page.getByText('Your recipe will appear here once you start chatting.')
		).toBeVisible();

		await createPrompt(page, `try again ${key}`);
		await expect(previewTitle(page, 'Second Try Stew')).toBeVisible();
		await expect(page.getByText(/AI provider/i)).toBeHidden();
		// Each try writes a query, then asks for the recipe.
		expect(await webRecipesSent(fakes, key)).toEqual([false, true, false, true]);
	});
});

test.describe('AI chat page', () => {
	const EDITED_INGREDIENTS = [
		...DEFAULT_RECIPE.ingredients,
		{ item: 'basil', quantity: 5, unit: 'g', note: null, density_key: 'none' }
	];

	test('a change is marked in the recipe, and Undo and Redo move it without asking the AI', async ({
		page,
		user,
		fakes,
		key
	}) => {
		void user;
		await fakes.queueRecipe(key, null, 'Hello! What are you in the mood for?');
		await fakes.queueRecipe(key, { title: 'Plain Soup' }, 'A plain soup.');
		await fakes.queueRecipe(key, null, 'It keeps for three days.');
		await fakes.queueRecipe(
			key,
			{ title: 'Basil Soup', ingredients: EDITED_INGREDIENTS },
			'Added basil.'
		);
		await fakes.queueRecipe(key, { title: 'Thyme Soup' }, 'Added thyme.');
		const undo = page.getByRole('button', { name: 'Undo' });
		const redo = page.getByRole('button', { name: 'Redo' });
		const input = page.getByPlaceholder("Tell the AI what you'd like to cook");
		await openCreateWithAi(page);
		await createPrompt(page, `hello ${key}`);
		await expect(page.getByText('What are you in the mood for?')).toBeVisible();
		await createPrompt(page, `a soup ${key}`);
		await expect(previewTitle(page, 'Plain Soup')).toBeVisible();
		await expect(page.locator('mark')).toHaveCount(0);
		// The first recipe has nothing before it to go back to.
		await expect(undo).toBeHidden();

		// A reply that only answers a question is not a change either.
		await createPrompt(page, 'how long does it keep?');
		await expect(page.getByText('It keeps for three days.')).toBeVisible();
		await expect(page.locator('mark')).toHaveCount(0);
		await expect(undo).toBeHidden();

		await createPrompt(page, 'add basil');
		await expect(previewTitle(page, 'Basil Soup')).toBeVisible();
		await expect(page.locator('mark')).toHaveText(['5 g basil']);
		await expect(redo).toBeHidden();
		const requestsBefore = (await fakes.requests(key)).length;

		await undo.click();
		await expect(previewTitle(page, 'Plain Soup')).toBeVisible();
		await expect(page.getByText('5 g basil')).toBeHidden();
		await expect(page.getByText('Added basil.')).toBeHidden();
		await expect(page.getByText('It keeps for three days.')).toBeVisible();
		await expect(input).toHaveValue('add basil');
		await expect(undo).toBeHidden();

		await redo.click();
		await expect(previewTitle(page, 'Basil Soup')).toBeVisible();
		await expect(page.locator('mark')).toHaveText(['5 g basil']);
		await expect(page.getByText('Added basil.')).toBeVisible();
		await expect(input).toHaveValue('');
		await expect(redo).toBeHidden();
		expect((await fakes.requests(key)).length).toBe(requestsBefore);

		// A new change replaces the one that was taken back.
		await undo.click();
		await createPrompt(page, 'add thyme');
		await expect(previewTitle(page, 'Thyme Soup')).toBeVisible();
		await expect(undo).toBeVisible();
		await expect(redo).toBeHidden();
	});

	test('Undo brings back ingredients a reply left out', async ({ page, user, fakes, key }) => {
		void user;
		await fakes.queueRecipe(key, { title: 'Whole Soup' });
		await fakes.queueRecipe(key, { title: 'Hollow Soup', ingredients: [] });
		await openCreateWithAi(page);
		await createPrompt(page, `a soup ${key}`);
		await expect(previewTitle(page, 'Whole Soup')).toBeVisible();
		await createPrompt(page, 'rename it');
		await expect(previewTitle(page, 'Hollow Soup')).toBeVisible();
		await expect(page.getByText('800 g tomatoes')).toBeHidden();

		await page.getByRole('button', { name: 'Undo' }).click();
		await expect(previewTitle(page, 'Whole Soup')).toBeVisible();
		await expect(page.getByText('800 g tomatoes')).toBeVisible();
	});

	test('Enter sends and Shift+Enter starts a new line', async ({ page, user, fakes, key }) => {
		void user;
		await fakes.queueRecipe(key, { title: 'Two Line Stew' });
		await openCreateWithAi(page);
		const input = page.getByPlaceholder("Tell the AI what you'd like to cook");
		await expect(input).toBeEnabled();
		await input.fill('a stew');
		await input.press('Shift+Enter');
		await input.pressSequentially(key);
		await expect(input).toHaveValue(`a stew\n${key}`);
		await input.press('Enter');
		await expect(previewTitle(page, 'Two Line Stew')).toBeVisible();
		await expect(input).toHaveValue('');
	});

	test('leaving a conversation asks first', async ({ page, user, fakes, key }) => {
		void user;
		await fakes.queueRecipe(key, { title: 'Guarded Gratin' });
		await openCreateWithAi(page);
		await createPrompt(page, `a gratin ${key}`);
		await expect(previewTitle(page, 'Guarded Gratin')).toBeVisible();

		const dialog = page.getByRole('dialog', { name: 'Leave this conversation?' });
		// The menu's link to this same page loses nothing, so it doesn't ask.
		await chooseAddRecipe(page, 'Create with AI');
		await expect(previewTitle(page, 'Guarded Gratin')).toBeVisible();
		await expect(dialog).toBeHidden();

		await page.getByRole('link', { name: 'Back' }).click();
		await dialog.getByRole('button', { name: 'Stay' }).click();
		await expect(dialog).toBeHidden();
		await expect(page).toHaveURL('/create-with-ai');
		await expect(previewTitle(page, 'Guarded Gratin')).toBeVisible();

		await page.goBack();
		await dialog.getByRole('button', { name: 'Leave' }).click();
		await expect(page).toHaveURL('/');
	});

	test('going back to the login page asks first too', async ({ page, user, fakes, key }) => {
		await fakes.queueRecipe(key, { title: 'Bookmarked Broth' });
		await page.context().clearCookies();
		await page.goto('/create-with-ai');
		await expect(page).toHaveURL(/\/login/);
		await page.getByLabel('Email').fill(user.email);
		await page.getByLabel('Password').fill(user.password);
		await page.getByRole('button', { name: 'Log in' }).click();
		await expect(page).toHaveURL('/create-with-ai');
		await createPrompt(page, `a broth ${key}`);
		await expect(previewTitle(page, 'Bookmarked Broth')).toBeVisible();

		await page.goBack();
		const dialog = page.getByRole('dialog', { name: 'Leave this conversation?' });
		await dialog.getByRole('button', { name: 'Stay' }).click();
		await expect(page).toHaveURL('/create-with-ai');
		await expect(previewTitle(page, 'Bookmarked Broth')).toBeVisible();
	});

	test('a dropped connection while saving keeps the conversation', async ({
		page,
		user,
		fakes,
		key
	}) => {
		void user;
		await fakes.queueRecipe(key, { title: 'Steady Stew' }, 'A steady stew.');
		await openCreateWithAi(page);
		await createPrompt(page, `a stew ${key}`);
		await expect(previewTitle(page, 'Steady Stew')).toBeVisible();

		const isReview = (url: URL) => url.search.startsWith('?/review');
		await page.route(isReview, (route) => route.abort());
		const save = page.getByRole('button', { name: 'Save and review' });
		await save.click();
		await expect(page.getByRole('alert')).toHaveText('Something went wrong.');
		await expect(page.getByText('A steady stew.')).toBeVisible();
		await expect(previewTitle(page, 'Steady Stew')).toBeVisible();

		await page.unroute(isReview);
		await save.click();
		await expect(page).toHaveURL('/recipes/new');
		await expect(page.getByLabel('Title')).toHaveValue('Steady Stew');
	});

	test('a dropped connection keeps the conversation', async ({ page, user, fakes, key }) => {
		void user;
		await fakes.queueRecipe(key, { title: 'Sturdy Stew' });
		await openCreateWithAi(page);
		await createPrompt(page, `a stew ${key}`);
		await expect(previewTitle(page, 'Sturdy Stew')).toBeVisible();

		await page.route(
			(url) => url.pathname === '/create-with-ai/chat',
			(route) => route.abort()
		);
		await createPrompt(page, 'add carrots');
		await expect(page.getByRole('alert')).toHaveText('Something went wrong.');
		await expect(page.getByText('add carrots')).toBeVisible();
		await expect(previewTitle(page, 'Sturdy Stew')).toBeVisible();
	});

	test('a new recipe appears while it is being written', async ({ page, user, fakes, key }) => {
		void user;
		await fakes.queueRecipe(key, { title: 'Growing Gumbo' }, 'All done.', '"instructions"');
		await openCreateWithAi(page);
		await createPrompt(page, `a gumbo ${key}`);

		await expect(previewTitle(page, 'Growing Gumbo')).toBeVisible();
		await expect(page.getByText('800 g tomatoes')).toBeVisible();
		await expect(page.getByRole('status')).toHaveText('Writing the ingredients');
		const save = page.getByRole('button', { name: 'Save and review' });
		await expect(save).toBeDisabled();

		await fakes.release(key);
		await expect(page.getByText('All done.')).toBeVisible();
		await expect(page.getByText(DEFAULT_RECIPE.instructions[0])).toBeVisible();
		await expect(page.getByRole('status')).toBeHidden();
		await expect(save).toBeEnabled();
		await expect(page.getByRole('button', { name: 'Undo' })).toBeHidden();
	});

	test('a recipe being changed stays as it was until the new version is complete', async ({
		page,
		user,
		fakes,
		key
	}) => {
		void user;
		await fakes.queueRecipe(key, { title: 'Old Orzo' });
		await fakes.queueRecipe(key, { title: 'New Orzo' }, 'Changed.', '"reply"');
		await openCreateWithAi(page);
		await createPrompt(page, `an orzo ${key}`);
		await expect(previewTitle(page, 'Old Orzo')).toBeVisible();

		await createPrompt(page, 'rename it');
		await expect(page.getByRole('status')).toHaveText('Writing the steps');
		await expect(previewTitle(page, 'Old Orzo')).toBeVisible();

		await fakes.release(key);
		await expect(previewTitle(page, 'New Orzo')).toBeVisible();
	});

	test('a recipe that breaks off halfway goes away again', async ({ page, user, fakes, key }) => {
		void user;
		const whole = JSON.stringify({ recipe: { ...DEFAULT_RECIPE, title: 'Broken Bisque' } });
		const instructions = whole.indexOf('"instructions"');
		// Held just before the end, then cut off there.
		await fakes.queue(key, {
			content: `${whole.slice(0, instructions)}"instructions": ["Boil`,
			holdBefore: '"instructions"'
		});
		await openCreateWithAi(page);
		await createPrompt(page, `a bisque ${key}`);
		await expect(previewTitle(page, 'Broken Bisque')).toBeVisible();

		await fakes.release(key);
		await expect(page.getByRole('alert')).toBeVisible();
		await expect(previewTitle(page, 'Broken Bisque')).toBeHidden();
		await expect(page.getByText(`a bisque ${key}`)).toBeVisible();
		// Nor does a phone's Recipe button still announce it.
		await page.setViewportSize({ width: 375, height: 812 });
		await expect(page.getByRole('button', { name: 'Recipe', exact: true })).toBeVisible();
	});

	test('a lapsed session leads to the login page', async ({ page, user }) => {
		void user;
		await openCreateWithAi(page);
		await page.context().clearCookies();
		await createPrompt(page, 'a soup');
		await expect(page).toHaveURL(/\/login/);
	});

	test('a phone shows the chat, with the message field, or the recipe', async ({
		page,
		user,
		fakes,
		key
	}) => {
		void user;
		await page.setViewportSize({ width: 375, height: 812 });
		await fakes.queueRecipe(key, { title: 'Pocket Pasta' }, 'A quick pasta.', '"instructions"');
		await page.goto('/create-with-ai');
		await createPrompt(page, `a pasta ${key}`);
		// The chat stays in front while the recipe is written; the Recipe button says there is one.
		await expect(page.getByRole('button', { name: 'Recipe Recipe updated' })).toBeVisible();
		await expect(page.getByRole('status')).toBeVisible();
		await fakes.release(key);
		await expect(page.getByText('A quick pasta.')).toBeVisible();
		await expect(previewTitle(page, 'Pocket Pasta')).toBeHidden();
		const input = page.getByPlaceholder("Tell the AI what you'd like to cook");
		await expect(input).toBeInViewport({ ratio: 1 });

		await page.getByRole('button', { name: 'Recipe Recipe updated' }).click();
		await expect(previewTitle(page, 'Pocket Pasta')).toBeVisible();
		await expect(page.getByText('A quick pasta.')).toBeHidden();
		await expect(page.getByRole('button', { name: 'Recipe', exact: true })).toHaveAttribute(
			'aria-pressed',
			'true'
		);
		await expect(input).toBeHidden();
		const save = page.getByRole('button', { name: 'Save and review' });
		await expect(save).toBeInViewport({ ratio: 1 });

		// An error shows in the chat, so it brings the chat back.
		await page.route(
			(url) => url.search.startsWith('?/review'),
			(route) => route.abort()
		);
		await save.click();
		await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 });
		await expect(input).toBeInViewport({ ratio: 1 });

		// On a short screen a long message pushes the button down rather than sliding under it.
		await page.setViewportSize({ width: 375, height: 553 });
		await input.fill('a line\n'.repeat(12));
		const field = (await input.boundingBox())!;
		expect((await save.boundingBox())!.y).toBeGreaterThan(field.y + field.height);
	});
});

test.describe('Improve with AI', () => {
	test('the preview starts from the saved recipe, and the change lands on the edit form', async ({
		page,
		user,
		db,
		fakes,
		key
	}) => {
		const title = `Plain Lentil Dal ${key}`;
		const recipeId = await db.insertRecipe(user.familyId, user.id, {
			title,
			notes: 'Too bland last time.',
			servings: 2,
			ingredients: [{ raw: '200 g red lentils', amount: 200, unit: 'g', name: 'red lentils' }],
			instructions: ['Simmer the lentils until soft.']
		});
		await fakes.queueRecipe(key, { title: 'Spicy Lentil Dal' }, 'Made it spicier.');

		await page.goto(`/recipes/${recipeId}`);
		await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
		await (await recipeAction(page, 'Improve with AI')).click();
		await expect(page).toHaveURL(`/recipes/${recipeId}/ai-improve`);
		await expect(page.getByRole('heading', { name: 'Improve with AI', level: 1 })).toBeVisible();

		// Seeded from the saved recipe without asking the AI anything.
		await expect(previewTitle(page, title)).toBeVisible();
		await expect(page.getByText('200 g red lentils')).toBeVisible();
		expect(await fakes.requests(key)).toHaveLength(0);

		await changePrompt(page, 'make it spicier');
		await expect(page.getByText('Made it spicier.')).toBeVisible();
		await expect(previewTitle(page, 'Spicy Lentil Dal')).toBeVisible();

		const [request] = await fakes.requests(key);
		expect(request.model).toBe(MODELS.medium);
		expect(await webRecipesSent(fakes, key)).toEqual([false]);
		expect(JSON.stringify(request.body)).toContain(title);
		expect(JSON.stringify(request.body)).toContain('red lentils');
		// The model reads the family's notes, from the server rather than the page.
		expect(JSON.stringify(request.body)).toContain('Too bland last time.');

		await page.getByRole('button', { name: 'Save and review' }).click();
		await expect(page).toHaveURL(`/recipes/${recipeId}/edit`);
		await expect(page.getByText(AI_DRAFT_BANNER)).toBeVisible();
		await expect(page.getByLabel('Title')).toHaveValue('Spicy Lentil Dal');
		await expect(page.getByLabel('Notes')).toHaveValue('Too bland last time.');

		await page.getByRole('button', { name: 'Save recipe' }).click();
		await expect(page).toHaveURL(`/recipes/${recipeId}`);
		await expect(page.getByRole('heading', { name: 'Spicy Lentil Dal', level: 1 })).toBeVisible();
		await expect(page.getByText('Too bland last time.')).toBeVisible();
		expect(await db.recipeTitles(user.familyId)).toEqual(['Spicy Lentil Dal']);
	});
});

test.describe('Improve with AI highlights', () => {
	test('switching units does not mark lines the AI left alone', async ({
		page,
		user,
		db,
		fakes,
		key
	}) => {
		const recipeId = await db.insertRecipe(user.familyId, user.id, {
			title: `Marked Dal ${key}`,
			ingredients: [{ raw: '200 g lentils', amount: 200, unit: 'g', name: 'lentils' }],
			instructions: ['Simmer.']
		});
		const ingredient = { unit: 'g', note: null, density_key: 'none' };
		await fakes.queueRecipe(key, {
			title: 'Basil Dal',
			ingredients: [
				{ ...ingredient, item: 'lentils', quantity: 200 },
				{ ...ingredient, item: 'basil', quantity: 5 }
			],
			instructions: ['Simmer.']
		});

		await page.goto(`/recipes/${recipeId}/ai-improve`);
		await changePrompt(page, 'add basil');
		await expect(previewTitle(page, 'Basil Dal')).toBeVisible();
		await expect(page.locator('mark')).toHaveText(['5 g basil']);

		await page.getByRole('button', { name: 'Metric (g, ml, °C)' }).click();
		const units = page.getByLabel('Units');
		await units.selectOption({ label: 'Imperial (oz, cups, °F)' });
		await expect(page.getByText('200 g lentils')).toBeHidden();
		await expect(page.locator('mark')).toHaveCount(0);

		await units.selectOption({ label: 'Metric (g, ml, °C)' });
		await expect(page.locator('mark')).toHaveText(['5 g basil']);
	});
});

test.describe('Improve with AI failures', () => {
	test('a failing provider shows an error and the saved recipe stays untouched', async ({
		page,
		user,
		db,
		fakes,
		key
	}) => {
		const title = `Stable Soup ${key}`;
		const recipeId = await db.insertRecipe(user.familyId, user.id, {
			title,
			ingredients: [{ raw: '1 onion', amount: 1, name: 'onion' }],
			instructions: ['Simmer.']
		});
		await fakes.queue(key, { status: 503 });

		await page.goto(`/recipes/${recipeId}/ai-improve`);
		await expect(previewTitle(page, title)).toBeVisible();
		await changePrompt(page, `make it richer ${key}`);

		await expect(page.getByText(/AI provider/i)).toBeVisible();
		await expect(previewTitle(page, title)).toBeVisible();
		expect(await db.recipeTitles(user.familyId)).toEqual([title]);
		expect(await db.recipeVersionCount(recipeId)).toBe(0);
	});

	test('applying a change through the edit form saves a version of the old recipe', async ({
		page,
		user,
		db,
		fakes,
		key
	}) => {
		const title = `Versioned Dal ${key}`;
		const recipeId = await db.insertRecipe(user.familyId, user.id, {
			title,
			ingredients: [{ raw: '200 g lentils', amount: 200, unit: 'g', name: 'lentils' }],
			instructions: ['Simmer.']
		});
		await fakes.queueRecipe(key, { title: `Better Dal ${key}` }, 'Improved.');

		await page.goto(`/recipes/${recipeId}/ai-improve`);
		await expect(previewTitle(page, title)).toBeVisible();
		await changePrompt(page, `improve ${key}`);
		await expect(page.getByText('Improved.')).toBeVisible();
		await page.getByRole('button', { name: 'Save and review' }).click();
		await expect(page).toHaveURL(`/recipes/${recipeId}/edit`);
		await page.getByRole('button', { name: 'Save recipe' }).click();
		await expect(page).toHaveURL(`/recipes/${recipeId}`);

		await expect.poll(() => db.recipeVersionCount(recipeId)).toBe(1);
	});
});

test.describe('Photo import', () => {
	test('a photo is read by the vision model into a draft for review', async ({
		page,
		user,
		db,
		fakes
	}) => {
		const imageRequestsBefore = await imageModelRequestCount(fakes);
		await page.goto('/');
		await chooseAddRecipe(page, 'From a photo');
		await expect(page.getByRole('heading', { name: 'Add from a photo' })).toBeVisible();

		await page.getByLabel('Upload a photo').setInputFiles(FIXTURE_FILES.dishJpg);
		await expect(page.getByRole('img', { name: 'The photo to import' })).toBeVisible();
		await page.getByRole('button', { name: 'Create recipe from photo' }).click();

		await expect(page).toHaveURL('/recipes/new');
		await expect(page.getByText(PHOTO_DRAFT_BANNER)).toBeVisible();
		await expect(page.getByLabel('Title')).toHaveValue(DEFAULT_RECIPE.title);
		await expect(page.getByPlaceholder('Describe this step')).toHaveCount(
			DEFAULT_RECIPE.instructions.length
		);
		expect(await imageModelRequestCount(fakes)).toBeGreaterThan(imageRequestsBefore);
		expect(await db.recipeTitles(user.familyId)).toEqual([]);
	});

	/** Uploads a photo whose answer can be queued under `key`: the photo itself carries no key, but the
	 * family's tags are in the prompt. */
	async function readPhoto(page: Page, db: Db, user: TestUser, key: string): Promise<void> {
		await db.insertRecipe(user.familyId, user.id, { title: 'Tagged', tags: [key] });
		await page.goto('/import/photo');
		await page.getByLabel('Upload a photo').setInputFiles(FIXTURE_FILES.dishJpg);
		await page.getByRole('button', { name: 'Create recipe from photo' }).click();
	}

	test('the page says what is being read, then opens the recipe in the form', async ({
		page,
		user,
		db,
		fakes,
		key
	}) => {
		await fakes.queueRecipe(key, { title: 'Arriving Apple Pie' }, 'Read it.', '"instructions"');
		await readPhoto(page, db, user, key);

		await expect(page.getByRole('status')).toHaveText('Writing the ingredients');
		await expect(previewTitle(page, 'Arriving Apple Pie')).toBeHidden();
		await expect(page.getByRole('button', { name: 'Remove photo' })).toBeHidden();

		await fakes.release(key);
		await expect(page).toHaveURL('/recipes/new');
		await expect(page.getByText(PHOTO_DRAFT_BANNER)).toBeVisible();
		await expect(page.getByLabel('Title')).toHaveValue('Arriving Apple Pie');
	});

	test('a removed photo makes way for the buttons again', async ({ page, user }) => {
		void user;
		await page.goto('/import/photo');
		const photo = page.getByRole('img', { name: 'The photo to import' });
		await page.getByLabel('Upload a photo').setInputFiles(FIXTURE_FILES.dishJpg);
		await page.getByRole('button', { name: 'Remove photo' }).click();
		await expect(photo).toBeHidden();
		await page.getByLabel('Upload a photo').setInputFiles(FIXTURE_FILES.dishPng);
		await expect(photo).toBeVisible();
	});

	test('an answer that breaks off shows an error and keeps the photo', async ({
		page,
		user,
		db,
		fakes,
		key
	}) => {
		const whole = JSON.stringify({ recipe: { ...DEFAULT_RECIPE, title: 'Broken Brownies' } });
		await fakes.queue(key, {
			content: `${whole.slice(0, whole.indexOf('"instructions"'))}"instructions": ["Boil`,
			holdBefore: '"instructions"'
		});
		await readPhoto(page, db, user, key);
		await expect(page.getByRole('status')).toHaveText('Writing the ingredients');

		await fakes.release(key);
		await expect(page.getByRole('alert')).toBeVisible();
		await expect(page.getByRole('img', { name: 'The photo to import' })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Create recipe from photo' })).toBeEnabled();
	});

	test('a retry after a failed hand-off keeps the recipe that was read', async ({
		page,
		user,
		db,
		fakes,
		key
	}) => {
		await fakes.queueRecipe(key, { title: 'Kept Kedgeree' });
		await page.route(
			(url) => url.search.includes('/review'),
			(route) => route.abort(),
			{ times: 1 }
		);
		await readPhoto(page, db, user, key);
		await expect(page.getByRole('alert')).toBeVisible();

		await page.getByRole('button', { name: 'Create recipe from photo' }).click();
		await expect(page).toHaveURL('/recipes/new');
		await expect(page.getByLabel('Title')).toHaveValue('Kept Kedgeree');
		expect(await db.aiUsageCount(user.id)).toBe(1);
	});

	test('a photo without a recipe shows what the model saw instead', async ({
		page,
		user,
		db,
		fakes,
		key
	}) => {
		await fakes.queueRecipe(key, null, 'That looks like a beach.');
		await readPhoto(page, db, user, key);
		await expect(page.getByRole('alert')).toHaveText('That looks like a beach.');
		await expect(page).toHaveURL('/import/photo');
	});

	test('leaving while the photo is read stays left', async ({ page, user, db, fakes, key }) => {
		await fakes.queueRecipe(key, { title: 'Late Lasagne' }, 'Read it.', '"instructions"');
		await readPhoto(page, db, user, key);
		await expect(page.getByRole('status')).toHaveText('Writing the ingredients');

		await page.getByRole('link', { name: 'Back' }).click();
		await expect(page).toHaveURL('/');
		let reviewed = false;
		page.on('request', (request) => (reviewed ||= request.url().includes('review')));
		await fakes.release(key);
		// The server finishes the reading all the same, so its cost is on record.
		await expect.poll(() => db.aiUsageCount(user.id)).toBe(1);
		await expect(page).toHaveURL('/');
		expect(reviewed).toBe(false);
	});

	test('a lapsed session leads to the login page', async ({ page, user }) => {
		void user;
		await page.goto('/import/photo');
		await page.getByLabel('Upload a photo').setInputFiles(FIXTURE_FILES.dishJpg);
		await page.context().clearCookies();
		await page.getByRole('button', { name: 'Create recipe from photo' }).click();
		await expect(page).toHaveURL(/\/login/);
	});
});

test.describe('Photo import refusals', () => {
	test('a photo over the limit is refused before it is uploaded', async ({ page, user }, info) => {
		void user;
		// A path, because Playwright takes no buffer this large. Past the server's own body limit too.
		const huge = info.outputPath('huge.jpg');
		await writeFile(huge, Buffer.alloc(31 * 1024 * 1024));
		let uploaded = false;
		page.on('request', (request) => (uploaded ||= request.url().includes('/photo/read')));
		await page.goto('/import/photo');
		await page.getByLabel('Upload a photo').setInputFiles(huge);
		await page.getByRole('button', { name: 'Create recipe from photo' }).click();

		await expect(page.getByRole('alert')).toHaveText(
			'That photo is too large. Please use one under 25 MB.'
		);
		expect(uploaded).toBe(false);
	});

	test('a file that is not an image is refused', async ({ page, user }) => {
		void user;
		await page.goto('/import/photo');
		await expect(page.getByRole('heading', { name: 'Add from a photo' })).toBeVisible();
		await page.getByLabel('Upload a photo').setInputFiles(FIXTURE_FILES.notAnImage);
		await page.getByRole('button', { name: 'Create recipe from photo' }).click();

		await expect(page.getByText('Only image uploads are allowed.')).toBeVisible();
		await expect(page).toHaveURL('/import/photo');
	});
});

test.describe('Nutrition estimate', () => {
	test('Estimate with AI fills the nutrition fields, keeping typed values the AI leaves blank', async ({
		page,
		user,
		fakes,
		key
	}) => {
		void user;
		await fakes.queue(key, {
			content: { calories: 321, fat_content: null, carbohydrate_content: 40, protein_content: 12 }
		});
		await page.goto('/');
		await chooseAddRecipe(page, 'Manually');
		await expect(page.getByRole('heading', { name: 'Add a recipe' })).toBeVisible();

		const estimate = page.getByRole('button', { name: 'Estimate with AI' });
		await expect(estimate).toBeDisabled();

		await page.getByLabel('Title').fill(`Nutrition Bowl ${key}`);
		await page.getByPlaceholder('e.g. 1 1/2 cups flour').first().fill('150 g cooked rice');
		await page.getByLabel('Fat (g)').fill('9');
		await estimate.click();

		await expect(page.getByLabel('Calories (kcal)')).toHaveValue('321');
		await expect(page.getByLabel('Carbs (g)')).toHaveValue('40');
		await expect(page.getByLabel('Protein (g)')).toHaveValue('12');
		await expect(page.getByLabel('Fat (g)')).toHaveValue('9');

		const models = (await fakes.requests(key)).map((request) => request.model);
		expect(models).toEqual([MODELS.small]);
	});
});
