import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
const source = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
function worker() {
 const handlers = {}, cached = [], deleted = [];
 const ctx = { URL, Request, Response, self: { location: { origin: 'https://dluca-v2.web.app' }, addEventListener: (key, fn) => handlers[key] = fn, skipWaiting() {}, clients: { claim: async () => {} } },
  caches: { open: async () => ({ add: async r => cached.push(r.url), put: async r => cached.push(r.url) }), keys: async () => ['dluca-v2', 'unrelated-cache'], delete: async k => deleted.push(k), match: async () => undefined }, fetch: async () => new Response('sample') };
 vm.runInNewContext(source, ctx); return { handlers, cached, deleted };
}
test('service worker never intercepts restaurant APIs or cross-origin staff data', () => {
 const { handlers } = worker();
 for (const url of ['https://firestore.googleapis.com/v1/data', 'https://us-central1-dluca-v2.cloudfunctions.net/queryEmployeeData', 'https://dluca-v2.web.app/api/records']) {
  let intercepted = false; handlers.fetch({ request: { method: 'GET', mode: 'cors', url }, respondWith: () => intercepted = true }); assert.equal(intercepted, false);
 }
});
test('service worker caches static assets, and replaces only older app caches', async () => {
 const { handlers, cached, deleted } = worker(); let response;
 handlers.fetch({ request: { method: 'GET', mode: 'cors', url: 'https://dluca-v2.web.app/assets/app.js' }, respondWith: p => response = p }); await response; await new Promise(resolve => setImmediate(resolve));
 assert.equal(cached.length, 1); let activation; handlers.activate({ waitUntil: p => activation = p }); await activation; assert.deepEqual(deleted, ['dluca-v2']);
});
