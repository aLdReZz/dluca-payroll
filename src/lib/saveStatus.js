const operations = new Map();
const listeners = new Set();
let counter = 0;
const notify = () => listeners.forEach(listener => listener());
export function beginDraft(id) { operations.set(id, { draft: true }); notify(); }
export function beginSave(id) { operations.set(id, { pending: true }); notify(); }
export function finishSave(id, error) { if (!operations.has(id)) return; if (error) operations.set(id, { error: error.message || String(error) }); else operations.delete(id); notify(); }
export function subscribeSaves(listener) { listeners.add(listener); return () => listeners.delete(listener); }
export function getSaveStatus(draftIds) { return { pending: [...operations.values()].some(o => o.pending), unsaved: [...operations.entries()].some(([id, o]) => o.draft && (!draftIds || draftIds.includes(id))), errors: [...operations.values()].filter(o => o.error).map(o => o.error) }; }
export async function trackSave(promise) {
  const id = `save:${++counter}`; beginSave(id);
  try { const result = await promise; finishSave(id); return result; }
  catch (error) { finishSave(id, error); throw error; }
}

export function acknowledgeSaveErrors() { for (const [key, value] of operations) if (value.error) operations.delete(key); notify(); }

export function resetSaveStatus() { operations.clear(); notify(); }
