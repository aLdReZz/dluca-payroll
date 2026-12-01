// A sales report must use the receipt list and its detail lines from the same
// published import. No data is written here; immutable chunks are only read.
const SALES_KEYS = ['transactions', 'lineItems'];
const stable = value => Array.isArray(value) ? value.map(stable) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])])) : value;

export function salesManifestSignature(meta) {
  if (!meta || !Number.isSafeInteger(meta.chunkCount) || meta.chunkCount < 0
    || !Number.isSafeInteger(meta.total) || meta.total < 0
    || (meta.chunkCount === 0) !== (meta.total === 0)
    || meta.chunkCount > meta.total
    || (meta.generation != null && (typeof meta.generation !== 'string' || !/^[\w-]+$/.test(meta.generation)))) {
    throw new Error('Sales records have an invalid manifest. Reload before continuing.');
  }
  // Include revisions used by both current immutable generations and older
  // manifests. Ignore listener delivery metadata such as fromCache.
  return JSON.stringify(stable([meta.generation ?? null, meta.chunkCount, meta.total,
    meta.updatedAt ?? null, meta._writeVersion ?? null, meta._writeAt ?? null]));
}

function pairSignature(manifests) {
  const signatures = manifests.map(salesManifestSignature);
  const generations = manifests.map(meta => meta.generation ?? null);
  return generations[0] === generations[1] ? JSON.stringify(signatures) : null;
}

async function readRows(key, meta, readDocument, isCurrent) {
  const rows = [];
  // Bound simultaneous chunk responses while retaining source order for totals.
  for (let offset = 0; offset < meta.chunkCount; offset += 8) {
    if (!isCurrent()) return null;
    const parts = await Promise.all(Array.from({ length: Math.min(8, meta.chunkCount - offset) }, (_, position) => {
      const index = offset + position;
      const id = meta.generation ? `${key}__g_${meta.generation}__chunk_${index}` : `${key}__chunk_${index}`;
      return readDocument(id);
    }));
    if (!isCurrent()) return null;
    for (const part of parts) {
      if (!part || !Array.isArray(part.items) || !part.items.length) throw new Error('Sales records are incomplete. Reload or review a backup before continuing.');
      for (const row of part.items) rows.push(row);
    }
  }
  if (rows.length !== meta.total) throw new Error('Sales records are incomplete. Reload before continuing.');
  return rows;
}

export async function readSalesSnapshot(readDocument, { isCurrent = () => true, attempts = 3 } = {}) {
  const readManifests = () => Promise.all(SALES_KEYS.map(key => readDocument(`${key}__meta`)));
  for (let attempt = 0; attempt < attempts && isCurrent(); attempt++) {
    const before = await readManifests();
    if (!isCurrent()) return null;
    const signature = pairSignature(before);
    // Separate document requests can straddle a single atomic publication.
    if (!signature) continue;
    const [transactions, lineItems] = await Promise.all(SALES_KEYS.map((key, index) => readRows(key, before[index], readDocument, isCurrent)));
    if (!isCurrent()) return null;
    const after = await readManifests();
    if (!isCurrent()) return null;
    if (pairSignature(after) === signature) return { transactions, lineItems, signature };
  }
  if (!isCurrent()) return null;
  throw new Error('Sales changed while loading. Reload to verify the latest complete sales records.');
}

// The caller owns route/account access. Dispose as soon as that scope ends.
// Invalidating before the debounce makes late successes AND late failures inert.
export function watchSalesSnapshots({ subscribeMeta, readSnapshot, onData, onError, onLoading = () => {}, delay = 200 }) {
  let disposed = false, revision = 0, timer = null, loading = true, last = null;
  const observed = new Map();
  const unsubs = [];
  const current = own => !disposed && own === revision;
  const fail = error => { if (!disposed) { loading = false; onError(error); } };
  const publish = result => { last = result; loading = false; onData(result); };
  onLoading();
  const invalidate = () => { revision++; clearTimeout(timer); timer = null; };
  const changed = (key, meta) => {
    if (disposed) return;
    let signature;
    try { signature = salesManifestSignature(meta); }
    catch (error) { invalidate(); fail(error); return; }
    if (observed.get(key) === signature) return;
    observed.set(key, signature);
    invalidate();
    if (observed.size < SALES_KEYS.length) return;
    const expected = JSON.stringify(SALES_KEYS.map(name => observed.get(name)));
    if (last?.signature === expected) {
      // A read may see a new publication before its second listener arrives.
      // Reuse that already verified pair instead of reading its history twice.
      if (loading) publish(last);
      return;
    }
    if (!loading) { loading = true; onLoading(); }
    const own = revision;
    timer = setTimeout(async () => {
      timer = null;
      try {
        const result = await readSnapshot({ isCurrent: () => current(own) });
        if (current(own) && result) publish(result);
      } catch (error) { if (current(own)) fail(error); }
    }, delay);
  };
  const failed = error => { if (!disposed) { invalidate(); fail(error); } };
  try {
    for (const key of SALES_KEYS) unsubs.push(subscribeMeta(key, meta => changed(key, meta), failed));
  } catch (error) { failed(error); unsubs.forEach(unsub => unsub()); }
  return () => {
    if (disposed) return;
    disposed = true; invalidate(); last = null; observed.clear();
    unsubs.forEach(unsub => unsub());
  };
}
