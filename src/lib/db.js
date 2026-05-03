// ─── Storage abstraction (swap to Firebase later) ───────────
const PREFIX = 'dluca_';

export const db = {
  get(key, fallback = null) {
    try {
      const raw = localStorage.getItem(PREFIX + key);
      return raw ? JSON.parse(raw) : fallback;
    } catch { return fallback; }
  },
  set(key, value) {
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value));
    } catch (err) {
      console.warn(`[LocalDB] Failed to save "${key}" to local storage (likely quota exceeded). Cloud sync will still work.`, err);
    }
  },
  delete(key) {
    localStorage.removeItem(PREFIX + key);
  },
  append(key, item) {
    const arr = this.get(key, []);
    arr.push(item);
    this.set(key, arr);
  }
};
