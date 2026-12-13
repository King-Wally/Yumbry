import { recipeNotFound, requireRecipe } from '#lib/server/auth/guards.ts';
import { pdfDownload, slugify } from '#lib/server/pdf/response.ts';
import { getRecipe } from '#lib/server/recipes/recipes.ts';
import type { RequestHandler } from './$types';

// The recipe page (..) as a PDF download. The scale makes the renderer's viewport wide enough for
// the page's two-column (`lg:`) layout.
export const GET: RequestHandler = async (event) => {
	const { recipeId, familyId } = await requireRecipe(event, event.params.id);
	const recipe = await getRecipe(recipeId, familyId);
	if (!recipe) recipeNotFound();

	return pdfDownload(event, `/recipes/${recipeId}`, {
		scale: 0.65,
		filename: `${slugify(recipe.title, 'recipe')}.pdf`
	});
};
