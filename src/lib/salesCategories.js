export const SALES_NAMES = ['Cash sales', 'RCBC sales', 'Grab sales', 'GCash sales'];
const aliases = {
  'Income › Restaurant sales › Food and beverage sales': 'Cash sales',
  'Other Current Assets › Sales clearing › Cash sales collections': 'Cash sales',
  'Other Current Assets › Sales clearing › Card sales settlements': 'RCBC sales',
  'Other Current Assets › Sales clearing › Grab sales settlements': 'Grab sales',
  'Other Current Assets › Sales clearing › GCash sales collections': 'GCash sales',
};
export function restaurantSalesName(name) {
  return aliases[name] ? `Income › Restaurant sales › ${aliases[name]}` : name;
}
export function planSalesCategories(entries, accounts) {
  const definitions = new Map(accounts.map(a => [a.id, a]));
  const categories = [], archive = [], targets = new Map();
  for (const leaf of SALES_NAMES) {
    const name = `Income › Restaurant sales › ${leaf}`;
    const candidates = accounts.filter(a => restaurantSalesName(a.name) === name);
    const target = candidates.find(a => a.name === name) || candidates.find(a => a.name.startsWith('Income › Restaurant sales')) || candidates[0];
    if (!target) continue;
    targets.set(name, target.id);
    const description = `${leaf}. Enter the full amount received, including service charge. Salary payments include employees’ service-charge shares; no separate deduction is made from sales.`;
    if (target.description !== description || target.name !== name || target.type !== 'Revenue' || target.reportTreatment !== 'standard' || target.archived) categories.push({ ...target, name, type: 'Revenue', reportTreatment: 'standard', categoryPath: ['Income', 'Restaurant sales', leaf], archived: false, description, salesSetupBefore: target.salesSetupBefore || { name: target.name, type: target.type, reportTreatment: target.reportTreatment || 'standard', categoryPath: target.categoryPath || [] } });
    archive.push(...candidates.filter(a => a.id !== target.id && (!a.archived || a.mergedIntoId !== target.id)).map(a => ({ ...a, archived: true, mergedIntoId: target.id })));
  }
  const updates = entries.flatMap(entry => {
    const definition = definitions.get(entry.categoryId) || accounts.find(a => a.name === entry.category);
    const name = restaurantSalesName(definition?.name || entry.category);
    const id = targets.get(name);
    if (!id || (entry.category === name && entry.categoryId === id)) return [];
    return [{ id: entry.id, category: name, categoryId: id, salesCategoryBefore: entry.salesCategoryBefore || { category: entry.category || '', categoryId: entry.categoryId || '' } }];
  });
  return { categories, archive, updates };
}
