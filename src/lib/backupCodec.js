// Keep the implementation in sync with functions/backupCodec.cjs (tested).
// V4 stores a typed JSON stream, so a record never has to fit in one backup doc.
const BACKUP_ENCODING = 'typed-json-v1';
const BACKUP_PART_BYTES = 250000;
const MAX_BACKUP_PARTS = 10000;
const utf8 = new TextEncoder();

function encodeBackupValue(value, types = {}, ancestors = new Set(), depth = 0) {
  if (depth > 100) throw new Error('Backup nesting is too deep.');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (Object.is(value, -0)) return ['number', '-0'];
    return Number.isFinite(value) ? value : ['number', String(value)];
  }
  if (!value || typeof value !== 'object') throw new Error('Unsupported backup value.');
  if (types.Timestamp && value instanceof types.Timestamp) return ['timestamp', value.seconds, value.nanoseconds];
  if (types.GeoPoint && value instanceof types.GeoPoint) return ['geopoint', value.latitude, value.longitude];
  if (types.DocumentReference && value instanceof types.DocumentReference) return ['reference', types.referencePath(value)];
  if (types.Bytes && value instanceof types.Bytes) return ['bytes', Array.from(value.toUint8Array())];
  if (value instanceof Uint8Array) return ['bytes', Array.from(value)];
  if (value instanceof Date) return ['date', value.toISOString()];
  if (ancestors.has(value)) throw new Error('Cyclic backup values are not supported.');
  ancestors.add(value);
  try {
    if (Array.isArray(value)) return ['array', value.map(item => encodeBackupValue(item, types, ancestors, depth + 1))];
    if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) throw new Error('Unsupported backup object type.');
    return ['map', Object.entries(value).map(([key, item]) => [key, encodeBackupValue(item, types, ancestors, depth + 1)])];
  } finally { ancestors.delete(value); }
}

function decodeBackupValue(value, types = {}, depth = 0) {
  if (depth > 100) throw new Error('Backup nesting is too deep.');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (!Array.isArray(value)) throw new Error('Invalid typed backup value.');
  const [tag, content, extra] = value;
  if (tag === 'array' && value.length === 2 && Array.isArray(content)) return content.map(item => decodeBackupValue(item, types, depth + 1));
  if (tag === 'map' && value.length === 2 && Array.isArray(content)) {
    const keys = new Set();
    return Object.fromEntries(content.map(entry => {
      if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== 'string' || keys.has(entry[0])) throw new Error('Invalid backup map.');
      keys.add(entry[0]);
      return [entry[0], decodeBackupValue(entry[1], types, depth + 1)];
    }));
  }
  if (tag === 'timestamp' && value.length === 3 && types.Timestamp && Number.isInteger(content) && Number.isInteger(extra)) return new types.Timestamp(content, extra);
  if (tag === 'geopoint' && value.length === 3 && types.GeoPoint && Number.isFinite(content) && Number.isFinite(extra)) return new types.GeoPoint(content, extra);
  if (tag === 'reference' && value.length === 2 && typeof content === 'string' && types.reference) return types.reference(content);
  if (tag === 'bytes' && value.length === 2 && Array.isArray(content) && content.every(n => Number.isInteger(n) && n >= 0 && n <= 255) && types.bytes) return types.bytes(Uint8Array.from(content));
  if (tag === 'date' && value.length === 2 && typeof content === 'string' && Number.isFinite(Date.parse(content))) return new Date(content);
  if (tag === 'number' && value.length === 2 && ['-0', 'NaN', 'Infinity', '-Infinity'].includes(content)) return Number(content);
  throw new Error('Invalid or unsupported typed backup value.');
}

function splitBackupText(text, maxBytes = BACKUP_PART_BYTES) {
  if (!Number.isInteger(maxBytes) || maxBytes < 4 || maxBytes > BACKUP_PART_BYTES) throw new Error('Invalid backup piece size.');
  const bytes = utf8.encode(text), parts = [];
  for (let start = 0; start < bytes.length;) {
    let end = Math.min(start + maxBytes, bytes.length);
    // Do not split a multibyte UTF-8 code point between documents.
    while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end--;
    parts.push({ payload: new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(start, end)) });
    if (parts.length > MAX_BACKUP_PARTS) throw new Error('Backup section has too many pieces.');
    start = end;
  }
  return parts;
}

function* iterateBackupParts(rows, types = {}, maxBytes = BACKUP_PART_BYTES) {
  if (!Array.isArray(rows)) throw new Error('Invalid backup section.');
  if (!Number.isInteger(maxBytes) || maxBytes < 4 || maxBytes > BACKUP_PART_BYTES) throw new Error('Invalid backup piece size.');
  const buffer = new Uint8Array(maxBytes);
  let used = 0, count = 0;
  const piece = () => {
    if (++count > MAX_BACKUP_PARTS) throw new Error('Backup section has too many pieces.');
    return { payload: new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, used)) };
  };
  function* fragments() {
    yield '["array",[';
    for (let i = 0; i < rows.length; i++) {
      if (i) yield ',';
      yield JSON.stringify(encodeBackupValue(rows[i], types));
    }
    yield ']]';
  }
  for (const fragment of fragments()) {
    const bytes = utf8.encode(fragment);
    for (let start = 0; start < bytes.length;) {
      let end = Math.min(start + maxBytes - used, bytes.length);
      while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end--;
      if (end === start) { yield piece(); used = 0; continue; }
      buffer.set(bytes.subarray(start, end), used);
      used += end - start; start = end;
      if (used === maxBytes) { yield piece(); used = 0; }
    }
  }
  if (used) yield piece();
}

function encodeBackupRows(rows, types = {}) {
  const parts = [...iterateBackupParts(rows, types)];
  const text = parts.map(part => part.payload).join('');
  return { text, parts, bytes: utf8.encode(text).length };
}

function validateBackupManifest(info, version) {
  if (![3, 4].includes(version)) throw new Error('Unsupported backup format.');
  if (!info || !Number.isInteger(info.chunks) || info.chunks < 1 || info.chunks > MAX_BACKUP_PARTS || !Number.isInteger(info.count) || info.count < 0) throw new Error('Invalid backup manifest.');
  if (version === 4) {
    if (info.encoding !== BACKUP_ENCODING || !/^[a-f0-9]{64}$/.test(info.hash || '') || !Number.isInteger(info.bytes) || info.bytes < 1 || info.bytes > info.chunks * BACKUP_PART_BYTES) throw new Error('Invalid encoded backup manifest.');
  } else if (info.encoding) throw new Error('Unsupported backup encoding.');
}

function readBackupText(parts, info) {
  validateBackupManifest(info, 4);
  if (parts.length !== info.chunks || parts.some(part => typeof part?.payload !== 'string' || utf8.encode(part.payload).length > BACKUP_PART_BYTES)) throw new Error('Backup pieces are incomplete or invalid.');
  const text = parts.map(part => part.payload).join('');
  if (utf8.encode(text).length !== info.bytes) throw new Error('Backup piece size verification failed.');
  return text;
}

function decodeBackupRows(text, info, types = {}) {
  const rows = decodeBackupValue(JSON.parse(text), types);
  if (!Array.isArray(rows) || rows.length !== info.count) throw new Error('Backup record count verification failed.');
  return rows;
}

// Canonical record storage is unchanged. Only a restore opts into singleton
// large chunks; staging must finish before the live manifest can be published.
function chunkRestoredItems(items, maxBytes = BACKUP_PART_BYTES) {
  const chunks = []; let current = [], bytes = 2;
  for (const item of items) {
    const size = utf8.encode(JSON.stringify(item)).length + 1;
    if (current.length && bytes + size > maxBytes) { chunks.push(current); current = []; bytes = 2; }
    if (size > maxBytes) { chunks.push([item]); continue; }
    current.push(item); bytes += size;
  }
  if (current.length) chunks.push(current);
  return chunks;
}

export { BACKUP_ENCODING, BACKUP_PART_BYTES, encodeBackupValue, decodeBackupValue, iterateBackupParts, encodeBackupRows, decodeBackupRows, splitBackupText, validateBackupManifest, readBackupText, chunkRestoredItems };
