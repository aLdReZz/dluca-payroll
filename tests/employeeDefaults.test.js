import test from 'node:test';
import assert from 'node:assert/strict';
import { employeeRateHistory } from '../src/lib/employeeDefaults.js';
import { mergeEmployees } from '../src/lib/sessionSafety.js';
const normalize = raw => ({ ...raw, rateHistory: employeeRateHistory(raw) });

test('legacy fallback does not turn later reads into new rate-history events', () => {
  const NativeDate = globalThis.Date;
  let clock = '2026-10-22T00:00:00.000Z';
  globalThis.Date = class extends NativeDate { constructor(...args) { super(...(args.length ? args : [clock])); } };
  try {
    const raw = { id: 'legacy', firstName: 'Sample', rate: 60 };
    const local = normalize(raw);
    clock = '2026-10-22T00:00:00.001Z'; const baseline = normalize(raw);
    clock = '2026-10-22T00:00:00.002Z'; const server = normalize(raw);
    assert.deepEqual(local, baseline); assert.deepEqual(baseline, server);
    const merged = mergeEmployees([baseline], [local], [server]);
    assert.equal(merged[0].rateHistory.length, 1);
    assert.equal(JSON.stringify(merged), JSON.stringify([server]), 'read-only snapshots must not become eligible for employee autosave');
    assert.equal(merged[0].rate, 60); assert.equal(merged[0].rateHistory[0].rate, 60);
    assert.equal(merged[0].rateHistory[0].effectiveDate, '2026-01-01');
    assert.equal(raw.rateHistory, undefined, 'normalization must not modify the source snapshot');
  } finally { globalThis.Date = NativeDate; }
});
test('every saved history row and its timestamp remain the original objects', () => {
  const history = [{ id: 'actual', rate: 75, effectiveDate: '2026-04-01', createdAt: '2026-03-20T10:20:30.456Z', note: 'Actual approved change' }];
  assert.strictEqual(employeeRateHistory({ rate: 100, rateHistory: history }), history);
  assert.strictEqual(employeeRateHistory({ rateHistory: [] }).length, 0);
  assert.deepEqual(history, [{ id: 'actual', rate: 75, effectiveDate: '2026-04-01', createdAt: '2026-03-20T10:20:30.456Z', note: 'Actual approved change' }]);
});
test('repeated confirmed snapshots cannot append duplicate default rate rows', () => {
  const raw = { id: 'legacy', rate: 80 };
  let displayed = normalize(raw), baseline = normalize(raw);
  for (let i = 0; i < 50; i++) {
    const server = normalize(raw);
    displayed = mergeEmployees([baseline], [displayed], [server])[0];
    baseline = server;
    assert.equal(displayed.rateHistory.length, 1);
    assert.equal(JSON.stringify(displayed), JSON.stringify(server));
  }
});
test('legitimate local employee edits still merge without manufacturing a rate change', () => {
  const raw = { id: 'legacy', rate: 80, email: 'old@example.test', mobile: '' };
  const before = normalize(raw), local = { ...normalize(raw), mobile: 'sample-number' }, server = normalize({ ...raw, email: 'new@example.test' });
  const merged = mergeEmployees([before], [local], [server])[0];
  assert.equal(merged.mobile, 'sample-number'); assert.equal(merged.email, 'new@example.test');
  assert.equal(merged.rate, 80); assert.deepEqual(merged.rateHistory, before.rateHistory);
});
