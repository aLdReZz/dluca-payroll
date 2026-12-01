import { getPricePerBaseUnit } from './utils.js';
const firstById = rows => {
  const index = new Map();
  for (const row of rows) if (!index.has(row.id)) index.set(row.id, row);
  return index;
};
// Preserve the existing unit, batch and subrecipe arithmetic. Cache only root
// evaluations: cyclic graphs depend on their traversal path. Preview objects
// use weak keys so editing cannot grow a retained cache of abandoned drafts.
export function createRecipeCosting(recipes, pricelist) {
  const recipesById = firstById(recipes), pricesById = firstById(pricelist);
  const roots = new WeakMap();
  function compute(recipe, visited) {
    if (!recipe?.ingredients?.length || visited.has(recipe.id)) return 0;
    visited.add(recipe.id);
    let total = 0;
    for (const ingredient of recipe.ingredients) {
      if (ingredient.pricelistId) {
        const price = pricesById.get(ingredient.pricelistId);
        if (price) total += getPricePerBaseUnit(price.packageQty, price.packageUnit, price.packagePrice).price * (ingredient.qty || 0);
      } else if (ingredient.recipeId) {
        const sub = recipesById.get(ingredient.recipeId);
        if (sub) total += compute(sub, new Set(visited)) * (ingredient.qty || 1);
      }
    }
    return total;
  }
  function totalCost(recipe) {
    if (!recipe) return 0;
    if (!roots.has(recipe)) roots.set(recipe, compute(recipe, new Set()));
    return roots.get(recipe);
  }
  function perPieceCost(recipe) {
    const total = totalCost(recipe);
    return recipe.type === 'batch' && recipe.yield > 0 ? total / recipe.yield : total;
  }
  const margin = recipe => recipe.sellingPrice - perPieceCost(recipe);
  const marginPercent = recipe => !recipe.sellingPrice || recipe.sellingPrice <= 0 ? 0 : margin(recipe) / recipe.sellingPrice * 100;
  return { recipesById, pricesById, totalCost, perPieceCost, margin, marginPercent };
}
