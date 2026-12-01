import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createLatestRead } from '../src/lib/latestRead.js';
import { beginDraft, beginSave, finishSave, getSaveStatus, resetSaveStatus } from '../src/lib/saveStatus.js';
import { leaveStatus, registerLeavePrompt, requestLeave, runAfterLeave } from '../src/lib/navigationSafety.js';

const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
afterEach(resetSaveStatus);

test('late attendance response cannot replace the newer response', async () => {
  const gate = createLatestRead(), old = deferred(), recent = deferred();
  let screen;
  const read = async (response, current) => { const rows = await response; if (current()) screen = rows; };
  const first = read(old.promise, gate.begin());
  const second = read(recent.promise, gate.begin());
  recent.resolve(['1:00 PM']); await second;
  old.resolve(['12:00 PM']); await first;
  assert.deepEqual(screen, ['1:00 PM']);
});

test('new metadata invalidates the old read before the new debounce starts', async () => {
  const gate = createLatestRead(), old = deferred(); let applied = false;
  const current = gate.begin();
  const result = old.promise.then(() => { if (current()) applied = true; });
  gate.begin(); old.resolve(); await result;
  assert.equal(applied, false);
});

test('obsolete failures cannot put a healthy attendance session into recovery', async () => {
  const gate = createLatestRead(), old = deferred(); let error;
  const current = gate.begin();
  const result = old.promise.catch(failure => { if (current()) error = failure; });
  gate.begin(); old.reject(Error('old offline request')); await result;
  assert.equal(error, undefined);
});

test('unmount or account change cancels old reads without invalidating a new session', () => {
  const old = createLatestRead(), previous = old.begin(); old.dispose();
  const next = createLatestRead(), current = next.begin();
  assert.equal(previous(), false); assert.equal(old.begin()(), false); assert.equal(current(), true);
});

test('clean navigation does not prompt', async () => {
  const unregister = registerLeavePrompt(() => assert.fail('unnecessary warning'));
  try { assert.equal(await requestLeave(), true); } finally { unregister(); }
});

test('keep editing cancels sign-out action and preserves draft registration', async () => {
  beginDraft('entry'); let signedOut = false;
  const unregister = registerLeavePrompt(async () => false);
  try {
    assert.equal(await runAfterLeave(() => { signedOut = true; }), false);
    assert.equal(signedOut, false); assert.equal(getSaveStatus().unsaved, true);
  } finally { unregister(); }
});

test('explicit discard allows the action once, without erasing unrelated save status', async () => {
  beginDraft('entry'); let calls = 0;
  const unregister = registerLeavePrompt(async () => true);
  try { await runAfterLeave(() => calls++); assert.equal(calls, 1); assert.equal(getSaveStatus().unsaved, true); }
  finally { unregister(); }
});

test('even accepted confirmation cannot sign out during an in-flight save', async () => {
  beginSave('payment'); let calls = 0;
  const unregister = registerLeavePrompt(async () => true);
  try {
    assert.equal(await runAfterLeave(() => calls++), false); assert.equal(calls, 0);
    assert.equal(getSaveStatus().pending, true);
  } finally { unregister(); }
});

test('a save started while the confirmation is open prevents navigation', async () => {
  beginDraft('entry'); const answer = deferred();
  const unregister = registerLeavePrompt(() => answer.promise);
  try {
    const leaving = requestLeave(); beginSave('new-save'); answer.resolve(true);
    assert.equal(await leaving, false);
  } finally { unregister(); }
});

test('modal dismissal checks its own draft, but never ignores a running or failed save', () => {
  beginDraft('other'); assert.equal(leaveStatus({ draftIds: ['modal'] }).unsaved, false);
  beginDraft('modal'); assert.equal(leaveStatus({ draftIds: ['modal'] }).unsaved, true);
  beginSave('save'); assert.equal(leaveStatus({ draftIds: [] }).pending, true);
  finishSave('save', Error('not saved')); assert.deepEqual(leaveStatus({ draftIds: [] }).errors, ['not saved']);
});

test('failed saves require a choice, and successful unrelated saves cannot hide them', async () => {
  beginSave('failed'); finishSave('failed', Error('offline'));
  beginSave('ok'); finishSave('ok');
  let prompts = 0; const unregister = registerLeavePrompt(async () => { prompts++; return false; });
  try { assert.equal(await requestLeave(), false); assert.equal(prompts, 1); }
  finally { unregister(); }
});

test('missing or unmounted prompt fails closed for a draft', async () => {
  beginDraft('entry'); const unregister = registerLeavePrompt(async () => true); unregister();
  assert.equal(await requestLeave(), false);
});
