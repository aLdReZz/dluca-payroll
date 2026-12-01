export function stockStatus(item) {
  if ((item.currentStock || 0) <= 0) return 'out';
  return item.lowStockThreshold > 0 && (item.currentStock || 0) <= item.lowStockThreshold ? 'low' : 'ok';
}
export function createStockValuation(pricelist) {
  const prices = new Map();
  for (const price of pricelist) if (!prices.has(price.id)) prices.set(price.id, price);
  return item => {
    const price = item.pricelistId && prices.get(item.pricelistId);
    return !price?.packageQty ? 0 : (item.currentStock || 0) * ((price.packagePrice || 0) / price.packageQty);
  };
}
