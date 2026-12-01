import test, { after } from 'node:test';
import { Buffer } from 'node:buffer';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { initializeApp, deleteApp } from 'firebase/app';
import { getFirestore, doc, Timestamp, GeoPoint, Bytes, DocumentReference } from 'firebase/firestore';
import { BACKUP_ENCODING, encodeBackupValue, decodeBackupValue, iterateBackupParts, encodeBackupRows, decodeBackupRows, splitBackupText, validateBackupManifest, readBackupText, chunkRestoredItems } from '../src/lib/backupCodec.js';
import { validateBackupSections } from '../src/lib/backupSchema.js';

const app = initializeApp({ projectId: 'demo-dluca-codec-only' }, 'backup-codec-test');
const db = getFirestore(app);
after(() => deleteApp(app));
const types = { Timestamp, GeoPoint, Bytes, DocumentReference, bytes: value => Bytes.fromUint8Array(value), referencePath: ref => ref.path, reference: path => doc(db, path) };
const hash = text => createHash('sha256').update(text).digest('hex');
const encode = rows => {
  const result = encodeBackupRows(rows, types);
  return { ...result, info: { encoding: BACKUP_ENCODING, chunks: result.parts.length, count: rows.length, bytes: result.bytes, hash: hash(result.text) } };
};
const roundTrip = rows => { const data = encode(rows); return decodeBackupRows(readBackupText(data.parts, data.info), data.info, types); };

test('one 300 KB record spans backup pieces and round-trips without truncation', () => {
  const rows = [{ id: 'large', amount: 123.45, memo: 'x'.repeat(300000) }], data = encode(rows);
  assert.ok(data.parts.length > 1); assert.deepEqual(roundTrip(rows), rows);
});
test('a near-document-sized record has no artificial per-record backup ceiling', () => {
  const rows = [{ id: 'near-limit', memo: 'a'.repeat(1000000) }], data = encode(rows);
  assert.ok(data.parts.length >= 5); assert.deepEqual(roundTrip(rows), rows);
});
test('UTF-8 boundaries, escaped text and lone surrogates retain exact string content', () => {
  const row = { text: 'é😀漢字\n"\\'.repeat(60000) + '\ud800' };
  assert.deepEqual(roundTrip([row]), [row]);
  const text = 'é😀漢字'.repeat(7);
  for (const size of [4, 5, 7, 11]) {
    const parts = splitBackupText(text, size);
    assert.equal(parts.map(part => part.payload).join(''), text);
    assert.ok(parts.every(part => Buffer.byteLength(part.payload) <= size));
  }
});
test('every backup piece remains bounded and the hash covers the full stream', () => {
  const data = encode([{ memo: '"\\é😀'.repeat(90000) }]);
  assert.ok(data.parts.every(part => Buffer.byteLength(part.payload) <= 250000));
  assert.equal(hash(readBackupText(data.parts, data.info)), data.info.hash);
});
test('empty sections, row order and legitimate duplicate rows are preserved', () => {
  assert.deepEqual(roundTrip([]), []);
  const rows = [{ id: 'b', n: 1 }, { id: 'a', n: 2 }, { id: 'a', n: 2 }];
  assert.deepEqual(roundTrip(rows), rows);
});
test('record-wise serialization matches the whole typed stream without a full second object tree', () => {
  const rows = [{ a: [1, null, 'é'] }, { b: { n: 2 } }];
  assert.equal(encodeBackupRows(rows, types).text, JSON.stringify(encodeBackupValue(rows, types)));
});
test('streamed pieces match the complete typed payload across tiny UTF-8 boundaries', () => {
  const rows = [{ text: 'é😀漢字\\"'.repeat(17) }, { text: '😀', values: [1, 2] }];
  const text = JSON.stringify(encodeBackupValue(rows, types));
  for (const size of [4, 5, 11, 27]) {
    const parts = [...iterateBackupParts(rows, types, size)];
    assert.equal(parts.map(part => part.payload).join(''), text);
    assert.ok(parts.every(part => Buffer.byteLength(part.payload) <= size));
  }
});
test('Firestore timestamps, geopoints, bytes and local references keep their types', () => {
  const rows = [{ time: new Timestamp(1792620000, 123456789), point: new GeoPoint(14.6, 120.98), binary: Bytes.fromUint8Array(new Uint8Array([0, 1, 255])), ref: doc(db, 'stockItems', 'sample') }];
  const [restored] = roundTrip(rows);
  assert.ok(restored.time instanceof Timestamp); assert.ok(restored.time.isEqual(rows[0].time));
  assert.ok(restored.point.isEqual(rows[0].point)); assert.ok(restored.binary.isEqual(rows[0].binary));
  assert.equal(restored.ref.path, rows[0].ref.path); assert.equal(restored.ref.firestore, db);
});
test('special-looking user data and prototype-like field names cannot collide with codec tags', () => {
  const row = JSON.parse('{"__proto__":{"polluted":true},"constructor":"value","payload":["timestamp",1,2],"encoding":"typed-json-v1"}');
  const [restored] = roundTrip([row]); assert.deepEqual(restored, row);
  assert.equal({}.polluted, undefined); assert.equal(Object.getPrototypeOf(restored), Object.prototype);
});
test('Firestore special numeric values and dates are not silently coerced by JSON', () => {
  const [restored] = roundTrip([{ values: [NaN, Infinity, -Infinity, -0], date: new Date('2026-10-22T00:00:00Z') }]);
  assert.ok(Number.isNaN(restored.values[0])); assert.equal(restored.values[1], Infinity);
  assert.equal(restored.values[2], -Infinity); assert.ok(Object.is(restored.values[3], -0));
  assert.equal(restored.date.toISOString(), '2026-10-22T00:00:00.000Z');
});
test('missing pieces, incorrect byte counts and wrong record counts stop decoding', () => {
  const data = encode([{ memo: 'a'.repeat(300000) }]);
  assert.throws(() => readBackupText(data.parts.slice(1), data.info), /incomplete/);
  assert.throws(() => readBackupText(data.parts, { ...data.info, bytes: data.bytes - 1 }), /size verification/);
  assert.throws(() => decodeBackupRows(data.text, { ...data.info, count: 2 }, types), /count verification/);
});
test('invalid, future and unbounded manifests are rejected before loading', () => {
  const { info } = encode([]);
  for (const next of [{ ...info, chunks: 0 }, { ...info, chunks: 10001 }, { ...info, count: -1 }, { ...info, hash: 'bad' }, { ...info, encoding: 'future' }]) assert.throws(() => validateBackupManifest(next, 4));
  assert.throws(() => validateBackupManifest(info, 5), /Unsupported/);
  assert.throws(() => validateBackupManifest(info, 3), /Unsupported/);
});
test('malformed tags, duplicate map keys and invalid binary data fail closed', () => {
  for (const data of [['future', 1], ['map', [['a', 1], ['a', 2]]], ['bytes', [256]], ['timestamp', 1, -1], ['reference', 1]]) assert.throws(() => decodeBackupValue(data, types));
});
test('unsupported and cyclic values cannot silently disappear from a backup', () => {
  const cycle = {}; cycle.self = cycle;
  assert.throws(() => encodeBackupValue(cycle), /Cyclic/);
  assert.throws(() => encodeBackupValue({ value: undefined }), /Unsupported/);
  assert.throws(() => encodeBackupValue(new Map()), /Unsupported/);
});
test('piece size/count bounds prevent accidental unbounded staging', () => {
  assert.throws(() => splitBackupText('a', 3), /Invalid/);
  assert.throws(() => splitBackupText('a', 250001), /Invalid/);
  assert.throws(() => splitBackupText('a'.repeat(40001), 4), /too many/);
});
test('restoring a large canonical row preserves order and isolates it in its own staged chunk', () => {
  const rows = [{ id: 'before' }, { id: 'large', memo: 'x'.repeat(500000) }, { id: 'after' }];
  const chunks = chunkRestoredItems(rows);
  assert.deepEqual(chunks.flat(), rows); assert.deepEqual(chunks.map(chunk => chunk.length), [1, 1, 1]);
});
test('browser and server codecs stay identical and both schemas accept v3 and v4', async () => {
  const browser = await readFile(new URL('../src/lib/backupCodec.js', import.meta.url), 'utf8');
  const server = await readFile(new URL('../functions/backupCodec.cjs', import.meta.url), 'utf8');
  assert.equal(browser.slice(browser.indexOf('// V4 stores'), browser.indexOf('export {')), server.slice(0, server.indexOf('module.exports')));
  for (const version of [3, 4]) validateBackupSections(version, { employees: [{ id: 'sample', firstName: 'Sample' }] });
  assert.throws(() => validateBackupSections(2, { employees: [] }), /migration/);
});
