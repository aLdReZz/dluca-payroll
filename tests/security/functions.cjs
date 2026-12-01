const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../../functions/index.js'), 'utf8');
function load(role) {
  let reads = 0, sends = 0;
  class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
  const functions = { https: { onRequest: f => f, onCall: f => f, HttpsError }, logger: { error() {}, info() {} } };
  functions.runWith = () => functions;
  functions.pubsub = { schedule: () => ({ timeZone: () => ({ onRun: f => f }) }) };
  const admin = { apps: [], initializeApp() {}, auth: () => ({ verifyIdToken: async () => ({ uid: 'test-user' }) }), firestore: () => ({ collection: () => ({ doc: () => ({ get: async () => { reads++; return { exists: !!role, data: () => ({ role }) }; } }) }) }), messaging: () => ({ sendEachForMulticast: () => { sends++; } }) };
  const sandbox = { exports: {}, process: { env: {} }, Buffer, console, require: name => ({ 'firebase-functions': functions, 'firebase-admin': admin, cors: () => (req, res, next) => next(), nodemailer: {}, '@sparticuz/chromium': {}, 'puppeteer-core': {} })[name] };
  vm.runInNewContext(source, sandbox);
  return { api: sandbox.exports, counts: () => ({ reads, sends }) };
}
function response() { return { code: 200, body: null, set() { return this; }, status(n) { this.code = n; return this; }, json(data) { this.body = data; return this; } }; }
test('retired diagnostic never reads private data, authenticated or not', () => {
  const env = load(); for (const headers of [{}, { authorization: 'Bearer example' }]) { const res = response(); env.api.queryEmployeeData({ headers }, res); assert.equal(res.code, 410); assert.deepEqual(Object.keys(res.body), ['error']); }
  assert.equal(env.counts().reads, 0);
});
test('staff cannot send payslips or broadcast push notifications', async () => {
  const env = load('staff'), res = response();
  env.api.sendPayslip({ method: 'POST', headers: { authorization: 'Bearer example' }, body: {} }, res);
  await new Promise(resolve => setImmediate(resolve)); assert.equal(res.code, 403);
  await assert.rejects(env.api.sendPushNotification({}, { auth: { uid: 'staff' } }), e => e.code === 'permission-denied');
  assert.equal(env.counts().sends, 0);
});
test('unauthenticated send actions are rejected', async () => {
  const env = load(), res = response(); env.api.sendPayslip({ method: 'POST', headers: {} }, res); assert.equal(res.code, 401);
  await assert.rejects(env.api.sendPushNotification({}, {}), e => e.code === 'unauthenticated');
  assert.equal(env.counts().reads, 0);
});
