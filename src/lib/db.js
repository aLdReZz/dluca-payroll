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
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  },
  delete(key) {
    localStorage.removeItem(PREFIX + key);
  },
  append(key, item) {
    const arr = this.get(key, []);
    arr.push(item);
    this.set(key, arr);
  },
  clear(key) {
    localStorage.removeItem(PREFIX + key);
  }
};
