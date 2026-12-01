import React, { createContext, useContext, useState, useEffect, useRef, useMemo, startTransition } from 'react';
import { parseTransactionsCSV, parseStaffCSV, parseLegacyAttendanceCSV, getEmployeeDisplayName, getEmployeeMatchKey, uid } from '../lib/utils';
import { getFromFirestore, saveToFirestore, appendToFirestore, recoverOrphanedChunks, recoverFromAttendanceCopies, subscribeToChunkedMeta } from '../lib/firestoreService';
import { subscribeCollection, putRecord, deleteRecord, putMany, deleteMany, commitOps, putById, ensureSeeded, keyToDocId, migrateArrayCollection, migrateMapCollection, migrateArrayKeys } from '../lib/recordStore';
import { useAuth } from './AuthContext';
import { useUserRole } from './UserRoleContext';
import { logAction } from '../lib/auditService';
import { DEFAULT_ACCOUNTS } from '../lib/accounts';

const AppContext = createContext(null);

// ─── Module-level constants (created once, never re-instantiated) ─────────────
const defaultSchedule = {
  Mon: { isOff: true, in: '', out: '' }, Tue: { isOff: true, in: '', out: '' },
  Wed: { isOff: true, in: '', out: '' }, Thu: { isOff: true, in: '', out: '' },
  Fri: { isOff: true, in: '', out: '' }, Sat: { isOff: true, in: '', out: '' },
  Sun: { isOff: true, in: '', out: '' },
};
const makeRateHistory = (rate) => [{ rate, effectiveDate: '2026-01-01', note: 'Starting rate', createdAt: new Date().toISOString() }];
const makeEmployee = (id, firstName, lastName, role, rate) =>
  ({ id, firstName, lastName, role, rate, schedule: defaultSchedule, rateHistory: makeRateHistory(rate), email: '', scEnabled: true, scStartDate: '', holidayDays: {} });
const DEFAULT_EMPLOYEES = [
  makeEmployee('1', 'Yuri',    '', 'Barista',          53.12),
  makeEmployee('2', 'Anthony', '', 'Barista',          50.00),
  makeEmployee('3', 'Jorieza', '', 'Server',           53.00),
  makeEmployee('4', 'Jiee',    '', 'Server',           50.00),
  makeEmployee('5', 'Randy',   '', 'Kitchen Staff',    50.00),
  makeEmployee('6', 'Donnel',  '', 'Kitchen Staff',    53.00),
  makeEmployee('7', 'Lance',   '', 'Assistant Baker',  50.00),
  makeEmployee('8', 'Paul',    '', 'Sanitation Staff', 50.00),
  makeEmployee('9', 'Dons',    '', 'Kitchen Staff',    53.00),
  makeEmployee('10', 'Khurt',  '', 'Server',           50.00),
  makeEmployee('11', 'Yesha',  '', 'Server',           50.00),
];

export function AppProvider({ children }) {
  const [transactions, setTransactions]         = useState([]);
  const [lineItems, setLineItems]               = useState([]);
  const [staffRecords, setStaffRecords]         = useState([]);
  const [expenses, setExpenses]                 = useState([]);
  const [incomeEntries, setIncomeEntries]       = useState([]);
  const [ledgerEntries, setLedgerEntries]       = useState([]);
  const [accountSettings, setAccountSettings]   = useState([]);
  const [reconciliations, setReconciliations]   = useState([]);
  const [chartOfAccounts, setChartOfAccounts]   = useState(DEFAULT_ACCOUNTS);
  const [otApprovals, setOtApprovals]           = useState({});
  const [lateForgivenKeys, setLateForgivenKeys] = useState([]);
  const [pricelist, setPricelist]               = useState([]);
  const [stockItems, setStockItems]             = useState([]);
  const [stockLogs, setStockLogs]               = useState([]);
  const [recipes, setRecipes]                   = useState([]);
  const [loading, setLoading]                   = useState(true);
  // Heavy POS data (transactions/lineItems) loads AFTER first paint, in the
  // background — it must not gate the shell. txLoading lets owner pages that
  // read it (Dashboard, Sales, P&L) show a skeleton instead of flashing zeros.
  const [txLoading, setTxLoading]               = useState(true);
  // true when a Firestore save has failed all retries and hasn't recovered yet —
  // surfaced to the user so a failed write never looks like a successful one.
  const [saveError, setSaveError]               = useState(false);
  const [sharedDateStart, setSharedDateStart]   = useState('');
  const [sharedDateEnd, setSharedDateEnd]       = useState('');
  const [scDistribution, setSCDistribution]     = useState(null);
  const [holidays, setHolidays]                 = useState({});


  const [employees, setEmployees] = useState(DEFAULT_EMPLOYEES);

  // Refs to always read latest state during async saves (avoids stale closures)
  const staffRecordsRef    = useRef(staffRecords);    staffRecordsRef.current = staffRecords;
  const employeesRef       = useRef(employees);       employeesRef.current = employees;
  const expensesRef        = useRef(expenses);        expensesRef.current = expenses;
  const incomeEntriesRef   = useRef(incomeEntries);   incomeEntriesRef.current = incomeEntries;
  const ledgerEntriesRef   = useRef(ledgerEntries);   ledgerEntriesRef.current = ledgerEntries;
  const accountSettingsRef   = useRef(accountSettings);   accountSettingsRef.current = accountSettings;
  const reconciliationsRef   = useRef(reconciliations);   reconciliationsRef.current = reconciliations;
  const chartOfAccountsRef = useRef(chartOfAccounts); chartOfAccountsRef.current = chartOfAccounts;
  const otApprovalsRef     = useRef(otApprovals);     otApprovalsRef.current = otApprovals;
  const lateForgivenRef    = useRef(lateForgivenKeys); lateForgivenRef.current = lateForgivenKeys;
  const pricelistRef       = useRef(pricelist);       pricelistRef.current = pricelist;
  const stockItemsRef      = useRef(stockItems);      stockItemsRef.current = stockItems;
  const stockLogsRef       = useRef(stockLogs);       stockLogsRef.current = stockLogs;
  const recipesRef         = useRef(recipes);         recipesRef.current = recipes;
  const holidaysRef        = useRef(holidays);        holidaysRef.current = holidays;

  const { user } = useAuth();
  const { isStaff, isOwner, employeeId, roleLoading } = useUserRole();
  // Write effects read this in their GUARD without depending on it. If it were a
  // state value in the dependency arrays, the false→true flip after initial load
  // would re-run every write effect and save the just-loaded data straight back
  // to Firestore on every boot. Gating on a ref + data-only deps means saves fire
  // ONLY on genuine post-load data changes.
  const hasSyncedRef  = useRef(false);
  const syncingRef    = useRef(false);
  const loadingRef    = useRef(true); // blocks write effects during initial Firestore load
  const dataLoadOkRef = useRef(false); // true only when Firestore data was successfully loaded
  const fetchPromiseRef = useRef(null); // in-flight initial fetch { uid, promise }, started in parallel with role resolution
  const lastEmployeeCountRef = useRef(0); // employee count after last successful Firestore load — guards against accidental bulk deletion

  // ─── Serialized save queue (prevents concurrent writes from racing) ──
  // Each save waits for the previous to complete. Data is read from
  // latestRef at execution time, not from stale closure at queue time.
  const saveQueuesRef = useRef({}); // key → { pending: bool, queued: bool }
  const latestRefsRef = useRef({}); // key → RefObject<latest data>

  // ─── Concurrent-edit safety for the shared staffRecords document ──
  // Several owners/managers can have the app open at once. Saves used to rewrite
  // the ENTIRE staffRecords document from this client's in-memory copy, so
  // whoever saved last wiped everyone else's edits. We now track which record
  // keys THIS client changed since its last save and, at save time, merge those
  // changes onto the LATEST server document — untouched records are taken from
  // the server, so a concurrent manager's edits to other cells survive.
  const dirtyStaffKeysRef      = useRef(new Set()); // record keys changed by this client
  const forceFullStaffWriteRef = useRef(false);     // true => Clear All Data wants a full overwrite
  const staffRecordKey = (r) => r._schedKey || `${r.staff || ''}_${r.inDate || ''}`;
  const markStaffDirty = (key) => { if (key) dirtyStaffKeysRef.current.add(key); };
  // Group records by key WITHOUT deduping within a key — split shifts can
  // legitimately share staff+date, so every record for a key is kept together.
  const groupStaffByKey = (arr) => {
    const m = new Map();
    for (const r of arr) {
      const k = staffRecordKey(r);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(r);
    }
    return m;
  };

  function enqueueSave(key, valueRef) {
    latestRefsRef.current[key] = valueRef;
    if (!saveQueuesRef.current[key]) {
      saveQueuesRef.current[key] = { pending: false, queued: false };
    }
    const q = saveQueuesRef.current[key];

    const doSave = async (attempt = 0) => {
      q.pending = true;
      q.queued = false;
      try {
        if (key === 'staffRecords') {
          // Merge this client's changes onto the latest server doc instead of
          // blindly overwriting — prevents concurrent managers from wiping
          // each other's edits.
          await mergeAndSaveStaffRecords(latestRefsRef.current[key].current);
        } else {
          await saveToFirestore(key, latestRefsRef.current[key].current);
        }
        setSaveError(false); // a successful write clears any prior failure state
        q.pending = false;
        if (q.queued) doSave(); // another save was requested while this one ran
      } catch (e) {
        if (attempt < 3) {
          // keep pending=true so concurrent edits just queue the latest value;
          // retry with backoff against the freshest data in latestRefsRef.
          setTimeout(() => doSave(attempt + 1), 1500 * (attempt + 1));
        } else {
          setSaveError(true); // give up after retries — tell the user it didn't save
          q.pending = false;
          if (q.queued) doSave(); // a newer change may yet succeed
        }
      }
    };

    if (q.pending) {
      q.queued = true;
      return;
    }
    doSave();
  }

  // Merge this client's changed records onto the latest server document, then
  // write. Records the other manager touched (and we didn't) are taken from the
  // server, so their edits survive. Only same-cell concurrent edits fall back to
  // last-write-wins.
  async function mergeAndSaveStaffRecords(localRecords) {
    // Full-overwrite path (Clear All Data) intentionally bypasses the merge.
    if (forceFullStaffWriteRef.current) {
      forceFullStaffWriteRef.current = false;
      dirtyStaffKeysRef.current.clear();
      await saveToFirestore('staffRecords', localRecords);
      return;
    }

    // Snapshot the keys we're about to persist. Keys dirtied while this write is
    // in flight stay marked so the queued follow-up save still includes them.
    const savedKeys = new Set(dirtyStaffKeysRef.current);

    let serverRecords = null;
    try {
      serverRecords = await getFromFirestore('staffRecords');
    } catch {
      serverRecords = null; // fall through to a plain write below
    }

    // No server doc yet (or read failed) — nothing to merge against.
    if (!Array.isArray(serverRecords)) {
      await saveToFirestore('staffRecords', localRecords);
      clearDirtyAfterGrace(savedKeys);
      return;
    }

    const serverByKey = groupStaffByKey(serverRecords);
    const localByKey  = groupStaffByKey(localRecords);

    const merged = [];
    const allKeys = new Set([...serverByKey.keys(), ...localByKey.keys()]);
    for (const k of allKeys) {
      // For keys this client changed, our version wins; otherwise prefer the
      // server's latest (picking up other clients' edits), falling back to local
      // for records the server doesn't have yet.
      const recs = savedKeys.has(k)
        ? (localByKey.get(k) || serverByKey.get(k))
        : (serverByKey.get(k) || localByKey.get(k));
      if (recs) merged.push(...recs);
    }

    await saveToFirestore('staffRecords', merged);
    clearDirtyAfterGrace(savedKeys);
  }

  // The live-sync listener (below) can fire from THIS client's own write —
  // Firestore's onSnapshot reports local writes optimistically, so the
  // debounced refetch can land right around when a save finishes. If we
  // cleared the dirty flag the instant the save resolved, that refetch could
  // win the race and briefly stomp the very edit we just persisted (it reads
  // fine, but a slow/contended connection can still lose the race). Keeping
  // the key dirty for a short grace period after saving means the live-sync
  // merge keeps preferring our local copy — which by then matches what we
  // just wrote — instead of blindly adopting whatever the refetch returns.
  function clearDirtyAfterGrace(keys) {
    setTimeout(() => { keys.forEach(k => dirtyStaffKeysRef.current.delete(k)); }, 2000);
  }

  // ─── Load all data from Firestore on login ───────────────────
  useEffect(() => {
    if (!user) {
      hasSyncedRef.current = false;
      setLoading(true);
      setTxLoading(true);
      loadingRef.current = true;
      syncingRef.current = false;
      dataLoadOkRef.current = false;
      fetchPromiseRef.current = null; // drop any in-flight fetch so the next login refetches
      // Reset all state on sign-out
      setTransactions([]); setLineItems([]); setStaffRecords([]);
      setEmployees(DEFAULT_EMPLOYEES); setExpenses([]); setIncomeEntries([]);
      setOtApprovals({}); setLateForgivenKeys([]); setHolidays({});
      setLedgerEntries([]); setChartOfAccounts(DEFAULT_ACCOUNTS);
      return;
    }
    // Start the read-only Firestore fetch as soon as we have an authenticated
    // user — in PARALLEL with role resolution. The reads don't depend on role
    // (role-based filtering happens at render); only the seeding/apply step
    // below needs isOwner, and that stays gated on roleLoading. Overlapping the
    // two removes the role round-trip from the boot critical path. Tagged by
    // uid so a different account never reuses a stale in-flight fetch.
    if (fetchPromiseRef.current?.uid !== user.uid) {
      setLoading(true);
      loadingRef.current = true;
      dataLoadOkRef.current = false;
      fetchPromiseRef.current = {
        uid: user.uid,
        promise: Promise.allSettled([
          getFromFirestore('employees'),
          getFromFirestore('staffRecords'),
          getFromFirestore('expenses'),
          getFromFirestore('incomeEntries'),
          getFromFirestore('otApprovals'),
          getFromFirestore('lateForgivenKeys'),
          getFromFirestore('pricelist'),
          getFromFirestore('stockItems'),
          getFromFirestore('stockLogs'),
          getFromFirestore('recipes'),
          getFromFirestore('holidays'),
          getFromFirestore('ledgerEntries'),
          getFromFirestore('chartOfAccounts'),
        ]),
      };
    }

    // Apply + seed only once the role is resolved — staff must never seed,
    // and owner-only writes (employees/chartOfAccounts defaults) need isOwner.
    if (roleLoading || syncingRef.current) return;
    syncingRef.current = true;

    async function applyData() {
      // Owner-only: kick off the heavy POS reads (chunked transactions +
      // lineItems) concurrently with the essential reads. They DON'T gate the
      // shell — they're applied in the background below. Staff never touch this
      // data (filteredTransactions is [] for staff), so we skip the reads
      // entirely for them.
      const heavyPromise = isStaff ? null : Promise.allSettled([
        getFromFirestore('transactions'),
        getFromFirestore('lineItems'),
      ]);
      if (isStaff) setTxLoading(false);

      try {
        const results = await fetchPromiseRef.current.promise;

        const [empData, staffData, expData, incData, otData, lfData, plData, siData, slData, rcData, holData, ledgerData, coaData] =
          results.map(r => r.status === 'fulfilled' ? r.value : null);

        // Log any individual fetch failures
        const keys = ['employees','staffRecords','expenses','incomeEntries','otApprovals','lateForgivenKeys','pricelist','stockItems','stockLogs','recipes','holidays','ledgerEntries','chartOfAccounts'];

        if (empData === null) {
          // Only seed defaults for TRULY new accounts (no other data exists).
          // If staffRecords or other collections have data, this is a transient
          // read failure — use defaults locally but do NOT overwrite Firestore.
          const hasOtherData = (staffData?.length > 0) || (expData?.length > 0) || (incData?.length > 0);
          if (isOwner) {
            if (!hasOtherData) {
              // Brand new account — seed defaults to Firestore
              await saveToFirestore('employees', DEFAULT_EMPLOYEES);
            } else {
              // Existing account with transient read failure — use defaults locally
            }
            setEmployees(DEFAULT_EMPLOYEES);
            lastEmployeeCountRef.current = DEFAULT_EMPLOYEES.length;
            dataLoadOkRef.current = true;
          } else {
            console.error('[App] Employees document not found — staff user cannot seed data');
          }
        } else {
          // Migrate: split legacy `name` into firstName/lastName, ensure required fields
          const migratedEmp = empData.map(emp => {
            const updated = { ...emp };
            if (!updated.firstName && updated.name) {
              const parts = updated.name.trim().split(/\s+/);
              updated.firstName = parts[0] || '';
              updated.lastName  = parts.slice(1).join(' ') || '';
            }
            if (!updated.firstName) updated.firstName = updated.name || '';
            if (!updated.lastName)  updated.lastName  = '';
            updated.email = updated.email || '';
            updated.schedule = updated.schedule || defaultSchedule;
            updated.rateHistory = updated.rateHistory || [{ rate: updated.rate || 0, effectiveDate: '2026-01-01', note: 'Starting rate', createdAt: new Date().toISOString() }];
            updated.scEnabled = updated.scEnabled !== undefined ? updated.scEnabled : true;
            updated.scStartDate = updated.scStartDate || '';
            updated.holidayDays = updated.holidayDays || {};
            return updated;
          });
          setEmployees(migratedEmp);
          lastEmployeeCountRef.current = migratedEmp.length;

          dataLoadOkRef.current = true;

          // Show attendance records immediately so boot isn't blocked.
          if (staffData?.length) setStaffRecords(staffData);

          // ─── Multi-source recovery (BACKGROUND) ────────────────
          // Orphaned-chunk + per-employee recovery are expensive extra Firestore
          // reads that used to gate first paint. They're a data-integrity safety
          // net, not boot-critical, so run them after the app is interactive and
          // merge any extra records in once they arrive. In the normal case (no
          // lost data) nothing is found and the UI never changes.
          const baseStaff = staffData || [];
          const empIdsForRecovery = migratedEmp.map(e => e.id);
          (async () => {
            // Compare by record key, but only ever APPEND genuinely-missing
            // records — never re-dedupe the base (it may legitimately hold two
            // records that share a staff+date key, e.g. a split shift). This
            // keeps recovery idempotent: once the missing records are saved,
            // the next boot finds nothing new and does not write.
            const recordKey = (r) => r._schedKey || `${r.staff || ''}_${r.inDate || ''}`;
            const seen = new Set(baseStaff.map(recordKey));
            const recovered = [];
            const collectNew = (items) => {
              for (const r of items) {
                const key = recordKey(r);
                if (!seen.has(key)) { seen.add(key); recovered.push(r); }
              }
            };

            try {
              const orphaned = await recoverOrphanedChunks('staffRecords');
              if (orphaned?.items?.length) collectNew(orphaned.items);
            } catch {
              // recovery failure is non-critical
            }

            try {
              const copies = await recoverFromAttendanceCopies(empIdsForRecovery);
              if (copies?.length) collectNew(copies);
            } catch {
              // recovery failure is non-critical
            }

            if (recovered.length > 0) {
              // Merge onto the LATEST state, never the stale load-time snapshot.
              // The recovery reads above are async and can take a few seconds; if
              // the user edited an attendance record in that window, rebuilding
              // from `baseStaff` would silently drop their edit (and then persist
              // the stale array over it). Re-key against the CURRENT records via
              // the functional updater and only append records still missing.
              // Persistence is handled by the serialized staffRecords write
              // effect, which fires on this state change and saves the LATEST
              // ref through the save queue — no out-of-band write that could
              // race a concurrent edit.
              setStaffRecords(prev => {
                const have = new Set(prev.map(recordKey));
                const stillMissing = recovered.filter(r => !have.has(recordKey(r)));
                if (stillMissing.length === 0) return prev;
                // Mark recovered keys dirty so the (dirty-gated) write effect persists them.
                stillMissing.forEach(r => markStaffDirty(recordKey(r)));
                return [...prev, ...stillMissing];
              });
            }
          })();
          // expenses, incomeEntries, ledgerEntries, pricelist, recipes,
          // chartOfAccounts, stockItems, stockLogs, holidays, otApprovals and
          // lateForgivenKeys all now load via the per-record subscription
          // effects below — not from the legacy arrays here.
        }
      } catch (err) {
        console.error('[Firestore] Failed to load app data:', err);
        dataLoadOkRef.current = false;
      } finally {
        loadingRef.current = false;
        setLoading(false);
        // Small delay so the load-induced state commits (and their write
        // effects, which see hasSyncedRef=false and no-op) settle BEFORE we
        // arm saving. Arming via the ref does not re-run the write effects.
        setTimeout(() => { hasSyncedRef.current = true; syncingRef.current = false; }, 100);
      }

      // ─── Background: heavy POS data (owner only) ───────────────
      // transactions + lineItems are excluded from the write effects (they're
      // written directly via importTransactions), so applying them here — even
      // after saving is armed — never triggers a save-back.
      if (heavyPromise) {
        try {
          const [txR, liR] = await heavyPromise;
          const txData = txR.status === 'fulfilled' ? txR.value : null;
          const liData = liR.status === 'fulfilled' ? liR.value : null;
          startTransition(() => {
            if (txData?.length) setTransactions(txData);
            if (liData?.length) setLineItems(liData);
          });
        } catch {
          // Heavy POS load failure is non-critical
        } finally {
          setTxLoading(false);
        }
      }
    }
    applyData();
  }, [user, roleLoading]);

  // ─── Write to Firestore on state change (after initial load only) ──
  // Each save is serialized through a queue — only one in-flight write per key,
  // and the latest data ref ensures stale writes never overwrite fresh data.
  // transactions + lineItems are excluded — written directly via importTransactions
  // staffRecords is gated additionally on "this client actually changed something"
  // (dirty keys present, or an intentional full wipe). Without this, applying a
  // live remote snapshot below would re-trigger a save → bump meta → other
  // clients refetch → save → an endless echo loop across clients.
  useEffect(() => { if (hasSyncedRef.current && user && !loadingRef.current && dataLoadOkRef.current && (dirtyStaffKeysRef.current.size > 0 || forceFullStaffWriteRef.current)) enqueueSave('staffRecords', staffRecordsRef); }, [staffRecords, user]);
  useEffect(() => {
    if (!hasSyncedRef.current || !user || loadingRef.current || !dataLoadOkRef.current) return;
    // Safety: refuse to save if employee count drops by more than 3 from the last
    // known count. This prevents accidental bulk deletion from a transient read
    // failure, race condition, or bug overwriting Firestore with a short list.
    const currentCount = employeesRef.current.length;
    const lastCount = lastEmployeeCountRef.current;
    if (lastCount > 0 && currentCount < lastCount - 3) {
      console.error(`[App] BLOCKED employees save: count dropped from ${lastCount} to ${currentCount} (>${3} threshold). This looks like a data loss event.`);
      return;
    }
    lastEmployeeCountRef.current = currentCount;
    enqueueSave('employees', employeesRef);
  }, [employees, user]);
  // NOTE: expenses, incomeEntries, ledgerEntries are NOT saved here — they use
  // the per-record store (subscribed + written individually below). Saving the
  // whole array here would reintroduce the concurrent-overwrite data loss.
  // otApprovals, lateForgivenKeys, pricelist, recipes, holidays, chartOfAccounts,
  // stockItems, stockLogs all use the per-record store (subscribed + written
  // individually below) — no whole-array saves here.

  // ─── Per-record store: money collections (owner only) ─────────
  // expenses / incomeEntries / ledgerEntries now live as one-document-per-record
  // collections. On first owner login we migrate the legacy array (idempotent,
  // never deletes the legacy data), then subscribe live. Each mutation writes
  // just its own document, so concurrent managers never overwrite each other.
  const newestFirst = (a, b) => ((a.createdAt || '') < (b.createdAt || '') ? 1 : -1);
  useEffect(() => {
    if (!user || isStaff || roleLoading || !isOwner) return;
    let unsubs = [];
    let cancelled = false;
    (async () => {
      try {
        await Promise.all([
          migrateArrayCollection('expenses'),
          migrateArrayCollection('incomeEntries'),
          migrateArrayCollection('ledgerEntries'),
        ]);
      } catch (e) {
        console.error('[Migrate] money collections failed:', e);
      }
      if (cancelled) return;
      unsubs.push(subscribeCollection('expenses',      setExpenses,      { sort: newestFirst }));
      unsubs.push(subscribeCollection('incomeEntries', setIncomeEntries, { sort: newestFirst }));
      unsubs.push(subscribeCollection('ledgerEntries', setLedgerEntries, { sort: newestFirst }));
      unsubs.push(subscribeCollection('accountSettings', setAccountSettings));
      unsubs.push(subscribeCollection('reconciliations', setReconciliations, { sort: newestFirst }));
    })();
    return () => { cancelled = true; unsubs.forEach(u => u && u()); };
  }, [user, isStaff, isOwner, roleLoading]);

  // ─── Per-record store: inventory (owner only) ─────────────────
  // stockItems / stockLogs migrated to per-record docs. A stock log and the
  // item count it changes are now written together in one atomic batch, so the
  // on-hand count can never drift out of sync with the log history.
  const oldestFirst = (a, b) => ((a.createdAt || '') > (b.createdAt || '') ? 1 : -1);
  useEffect(() => {
    if (!user || isStaff || roleLoading || !isOwner) return;
    let unsubs = [];
    let cancelled = false;
    (async () => {
      try {
        await Promise.all([
          migrateArrayCollection('stockItems'),
          migrateArrayCollection('stockLogs'),
        ]);
      } catch (e) {
        console.error('[Migrate] inventory collections failed:', e);
      }
      if (cancelled) return;
      // Preserve the legacy 'pantry' default for items saved without a location.
      unsubs.push(subscribeCollection('stockItems',
        (arr) => setStockItems(arr.map(s => ({ location: 'pantry', ...s }))),
        { sort: oldestFirst }));
      unsubs.push(subscribeCollection('stockLogs', setStockLogs, { sort: newestFirst }));
    })();
    return () => { cancelled = true; unsubs.forEach(u => u && u()); };
  }, [user, isStaff, isOwner, roleLoading]);

  // ─── Per-record store: catalog + approvals maps (owner only) ──
  // pricelist / recipes / chartOfAccounts are plain CRUD collections.
  // holidays / otApprovals / lateForgivenKeys were object/array "maps" — each
  // entry is now its own document, and the subscription rebuilds the map/array
  // shape the rest of the app expects.
  useEffect(() => {
    if (!user || isStaff || roleLoading || !isOwner) return;
    let unsubs = [];
    let cancelled = false;
    (async () => {
      try {
        await Promise.all([
          migrateArrayCollection('pricelist'),
          migrateArrayCollection('recipes'),
          migrateArrayCollection('chartOfAccounts'),
          migrateMapCollection('holidays', (date, type) => ({ date, type })),
          migrateMapCollection('otApprovals', (key, status) => ({ key, status })),
          migrateArrayKeys('lateForgivenKeys'),
        ]);
        // Seed default accounts on a brand-new account (collection still empty).
        await ensureSeeded('chartOfAccounts', DEFAULT_ACCOUNTS);
      } catch (e) {
        console.error('[Migrate] catalog/maps failed:', e);
      }
      if (cancelled) return;
      unsubs.push(subscribeCollection('pricelist',       setPricelist,       { sort: oldestFirst }));
      unsubs.push(subscribeCollection('recipes',         setRecipes,         { sort: oldestFirst }));
      unsubs.push(subscribeCollection('chartOfAccounts', setChartOfAccounts, { sort: oldestFirst }));
      unsubs.push(subscribeCollection('holidays',
        (arr) => setHolidays(Object.fromEntries(arr.map(d => [d.date || d.id, d.type]))) ));
      unsubs.push(subscribeCollection('otApprovals',
        (arr) => setOtApprovals(Object.fromEntries(arr.map(d => [d.key, d.status]))) ));
      unsubs.push(subscribeCollection('lateForgivenKeys',
        (arr) => setLateForgivenKeys(arr.map(d => d.key)) ));
    })();
    return () => { cancelled = true; unsubs.forEach(u => u && u()); };
  }, [user, isStaff, isOwner, roleLoading]);

  // Wrap a per-record write so a failure surfaces as the saveError banner.
  const persist = (p) => p.then(() => setSaveError(false)).catch(e => { console.error('[Persist] write failed:', e); setSaveError(true); });

  // ─── Live attendance sync (owner/manager only) ────────────────
  // Watch the staffRecords meta doc — it bumps on every write by any client.
  // When it changes, refetch and merge into local state so concurrent managers
  // see each other's attendance/schedule edits WITHOUT reloading. This client's
  // own unsaved (dirty) records are preserved on top of the server snapshot.
  // Staff are excluded: Firestore rules forbid them reading staffRecords.
  useEffect(() => {
    if (!user || isStaff || loading || !dataLoadOkRef.current) return;
    let debounce = null;
    let cancelled = false;
    const unsub = subscribeToChunkedMeta('staffRecords', () => {
      clearTimeout(debounce);
      debounce = setTimeout(async () => {
        try {
          const server = await getFromFirestore('staffRecords');
          if (cancelled || !Array.isArray(server)) return;
          setStaffRecords(prev => {
            const dirty = dirtyStaffKeysRef.current;
            if (dirty.size === 0) return server; // no local pending — adopt server
            // Keep this client's unsaved records; take everything else from the
            // server (which already holds everyone's merged edits).
            const prevByKey = groupStaffByKey(prev);
            const merged = server.filter(r => !dirty.has(staffRecordKey(r)));
            for (const k of dirty) { const recs = prevByKey.get(k); if (recs) merged.push(...recs); }
            return merged;
          });
        } catch {
          // sync failure is non-critical
        }
      }, 400);
    }, () => {});
    return () => { cancelled = true; clearTimeout(debounce); unsub(); };
  }, [user, isStaff, loading]);

  // ─── Import Transactions CSV ──────────────────────────────────
  async function importTransactions(parsedRows) {
    const { transactions: newTx, lineItems: newItems } = parseTransactionsCSV(parsedRows);
    if (!newTx.length) throw new Error('No valid transactions found in this CSV. Check the file format.');
    if (!user) throw new Error('You must be signed in to upload transactions.');

    // Fast path: dedup against local state (already in memory from page load).
    const existingTxIds = new Set(transactions.map(t => t.id));
    let freshTx    = newTx.filter(t => !existingTxIds.has(t.id));
    let freshItems = newItems.filter(i => !existingTxIds.has(i.txId));

    if (!freshTx.length) return 0;

    // Check for cross-device conflicts
    const txMetaSnap = await getFromFirestore('transactions__meta');
    if (txMetaSnap && txMetaSnap.total !== transactions.length) {
      // Another device uploaded — re-read server to properly dedup
      const [serverTx, serverItems] = await Promise.all([
        getFromFirestore('transactions'),
        getFromFirestore('lineItems'),
      ]);
      const serverTxIds = new Set((serverTx || []).map(t => t.id));
      freshTx    = newTx.filter(t => !serverTxIds.has(t.id));
      freshItems = newItems.filter(i => !serverTxIds.has(i.txId));
      if (!freshTx.length) return 0;
    }

    // Append only new items — no full rewrite
    await Promise.all([
      appendToFirestore('transactions', 0, freshTx),
      appendToFirestore('lineItems', 0, freshItems),
    ]);

    // Update local state
    startTransition(() => {
      setTransactions(prev => [...prev, ...freshTx]);
      setLineItems(prev => [...prev, ...freshItems]);
    });

    logAction(user.uid, user.email, user.displayName, 'csv_upload_transactions', '', { count: freshTx.length });
    return freshTx.length;
  }

  // ─── Import Legacy Attendance CSV (old app format) ──────────
  function importLegacyAttendance(parsedRows) {
    const { staffRecords: records, scheduleEntries } = parseLegacyAttendanceCSV(parsedRows);

    // Build schedule entries keyed by empId + weekStart
    const schedEntries = [];
    const matchedNames = new Set();
    const unmatchedNames = new Set();
    for (const se of scheduleEntries) {
      const emp = employees.find(e =>
        getEmployeeMatchKey(e).toLowerCase() === se.empName.toLowerCase() ||
        getEmployeeDisplayName(e).toLowerCase() === se.empName.toLowerCase()
      );
      if (emp) {
        const key = `__sched__${emp.id}__${se.weekStart}`;
        schedEntries.push({ _schedKey: key, empId: emp.id, weekStart: se.weekStart, schedule: se.schedule, _isSchedule: true });
        matchedNames.add(getEmployeeDisplayName(emp));
      } else {
        unmatchedNames.add(se.empName);
      }
    }

    // Mark every imported attendance + schedule key as this client's change.
    records.forEach(r => markStaffDirty(`${r.staff}_${r.inDate}`));
    schedEntries.forEach(s => markStaffDirty(s._schedKey));

    // Single batched update — attendance records + schedule entries together
    let addedRecords = 0;
    let updatedRecords = 0;
    setStaffRecords(prev => {
      const existingMap = new Map(prev.map(r => [r._schedKey || `${r.staff}_${r.inDate}`, r]));
      const merged = [];
      const freshRecords = [];
      for (const r of records) {
        const key = `${r.staff}_${r.inDate}`;
        const existing = existingMap.get(key);
        if (!existing) {
          freshRecords.push(r);
        } else if (existing.manuallyEdited) {
          // Locked — an admin manually corrected this day, so CSV re-uploads
          // must never touch it again (partial field-fills would desync
          // paidMinutes from the displayed in/out times).
        } else {
          const next = { ...existing };
          let changed = false;

          if (existing.missingClockOut && r.outTime && !r.missingClockOut) {
            next.outTime = r.outTime;
            next.outDate = r.outDate;
            next.missingClockOut = false;
            changed = true;
          }

          if (r.paidMinutes > 0 && r.paidMinutes !== existing.paidMinutes) {
            next.paidMinutes = r.paidMinutes;
            changed = true;
          }

          if (!existing.inTime && r.inTime) {
            next.inTime = r.inTime;
            changed = true;
          }

          if (changed) {
            merged.push({ key, record: next });
            updatedRecords++;
          }
        }
      }
      const freshScheds = schedEntries.filter(s => !existingMap.has(s._schedKey));
      addedRecords = freshRecords.length;
      const mergedMap = new Map(merged.map(m => [m.key, m.record]));
      return [...prev.map(p => mergedMap.get(`${p.staff}_${p.inDate}`) || p), ...freshRecords, ...freshScheds];
    });

    if (user) logAction(user.uid, user.email, user.displayName, 'csv_upload_legacy', '', { addedRecords, updatedRecords, addedScheds: schedEntries.length });
    return {
      addedRecords,
      updatedRecords,
      addedScheds: schedEntries.length,
      matchedNames: Array.from(matchedNames),
      unmatchedNames: Array.from(unmatchedNames),
    };
  }

  function clearStaffData() {
    // Intentional full wipe — bypass the merge so the empty set actually sticks.
    forceFullStaffWriteRef.current = true;
    setStaffRecords([]);
    setEmployees(prev => prev.map(e => ({ ...e, schedule: defaultSchedule })));
  }

  // ─── Import Staff CSV ─────────────────────────────────────────
  function importStaff(parsedRows) {
    const records = parseStaffCSV(parsedRows);
    // Every imported row is a change this client owns for merge purposes.
    records.forEach(r => markStaffDirty(`${r.staff}_${r.inDate}`));
    let addedCount = 0;
    let updatedCount = 0;
    setStaffRecords(prev => {
      const existingMap = new Map(prev.map(r => [`${r.staff}_${r.inDate}`, r]));
      const fresh = [];
      const merged = [];
      for (const r of records) {
        const key = `${r.staff}_${r.inDate}`;
        const existing = existingMap.get(key);
        if (!existing) {
          fresh.push(r);
        } else if (existing.manuallyEdited) {
          // Locked — an admin manually corrected this day, so CSV re-uploads
          // must never touch it again (partial field-fills would desync
          // paidMinutes from the displayed in/out times).
        } else {
          const next = { ...existing };
          let changed = false;

          // Fill in missing clock-out from EOD upload
          if (existing.missingClockOut && r.outTime && !r.missingClockOut) {
            next.outTime = r.outTime;
            next.outDate = r.outDate;
            next.missingClockOut = false;
            changed = true;
          }

          // Update paid/break minutes if incoming has more (EOD is authoritative)
          if (r.paidMinutes > 0 && r.paidMinutes !== existing.paidMinutes) {
            next.paidMinutes = r.paidMinutes;
            next.breakMinutes = r.breakMinutes;
            changed = true;
          }

          // Fill in missing break data
          if (!existing.breakInTime && r.breakInTime) {
            next.breakInDate = r.breakInDate;
            next.breakInTime = r.breakInTime;
            next.breakOutDate = r.breakOutDate;
            next.breakOutTime = r.breakOutTime;
            changed = true;
          }

          // Fill in missing inTime
          if (!existing.inTime && r.inTime) {
            next.inTime = r.inTime;
            next.inDate = r.inDate;
            changed = true;
          }

          if (changed) {
            merged.push({ key, record: next });
            updatedCount++;
          }
        }
      }
      addedCount = fresh.length;
      const mergedMap = new Map(merged.map(m => [m.key, m.record]));
      return [...prev.map(p => mergedMap.get(`${p.staff}_${p.inDate}`) || p), ...fresh];
    });
    if (user) logAction(user.uid, user.email, user.displayName, 'csv_upload_staff', '', { added: addedCount, updated: updatedCount });
    return { added: addedCount, updated: updatedCount };
  }

  function updateStaffRecord(staff, inDate, updates) {
    markStaffDirty(`${staff}_${inDate}`);
    let oldRecord = null;
    setStaffRecords(prev => {
      const idx = prev.findIndex(r => r.staff === staff && r.inDate === inDate);
      if (idx >= 0) {
        oldRecord = { ...prev[idx] };
        const next = [...prev];
        // Manual edits are authoritative — flag so a later CSV re-upload can't
        // silently overwrite paidMinutes/breakMinutes for this day.
        next[idx] = { ...next[idx], ...updates, manuallyEdited: true };
        return next;
      }
      return [...prev, { staff, inDate, ...updates, manuallyEdited: true }];
    });
    if (user) {
      const changes = [];
      for (const [field, newVal] of Object.entries(updates)) {
        if (field === 'staff' || field === 'inDate') continue;
        const oldVal = oldRecord?.[field] || '(empty)';
        if (oldVal !== newVal) changes.push({ field, from: oldVal, to: newVal });
      }
      if (changes.length > 0) {
        logAction(user.uid, user.email, user.displayName, 'staff_record_update', staff, { inDate, changes });
      }
    }
  }

  function upsertEmployee(emp) {
    setEmployees(prev => {
      const idx = prev.findIndex(e => e.id === emp.id);
      if (idx >= 0) { const next = [...prev]; next[idx] = { ...prev[idx], ...emp }; return next; }
      return [...prev, { ...emp, id: emp.id || uid() }];
    });
    if (user) logAction(user.uid, user.email, user.displayName, 'employee_edit', getEmployeeDisplayName(emp), { id: emp.id });
  }

  function reorderEmployees(fromIndex, toIndex) {
    setEmployees(prev => {
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  }

  function updateEmployeeSchedule(id, schedule) {
    setEmployees(prev => prev.map(e => e.id === id ? { ...e, schedule } : e));
  }

  function saveWeekSchedule(empId, weekStart, schedule) {
    const key = `__sched__${empId}__${weekStart}`;
    markStaffDirty(key);
    setStaffRecords(prev => {
      const idx = prev.findIndex(r => r._schedKey === key);
      const entry = { _schedKey: key, empId, weekStart, schedule, _isSchedule: true };
      if (idx >= 0) { const next = [...prev]; next[idx] = entry; return next; }
      return [...prev, entry];
    });
  }

  function getWeekSchedule(emp, weekStart) {
    if (!emp) return {};
    const key = `__sched__${emp.id}__${weekStart}`;
    const found = staffRecords.find(r => r._schedKey === key);
    return found?.schedule || emp.schedule || {};
  }

  function setEmployeeHoliday(empId, dateStr, type) {
    setEmployees(prev => prev.map(e =>
      e.id === empId ? { ...e, holidayDays: { ...(e.holidayDays || {}), [dateStr]: type } } : e
    ));
  }

  // Paid leave: changes = { 'yyyy-MM-dd': true|false }. Stored on the employee
  // (employees doc) so it syncs like everything else on the roster.
  function setEmployeeLeaveDays(empId, changes) {
    const entries = Object.entries(changes || {});
    if (!entries.length) return;
    const target = employeesRef.current.find(e => e.id === empId);
    const name = target ? getEmployeeDisplayName(target) : empId;
    setEmployees(prev => prev.map(e => {
      if (e.id !== empId) return e;
      const ld = { ...(e.leaveDays || {}) };
      for (const [ds, on] of entries) { if (on) ld[ds] = 'paid'; else delete ld[ds]; }
      return { ...e, leaveDays: ld };
    }));
    if (user) logAction(user.uid, user.email, user.displayName, 'paid_leave', name, {
      added: entries.filter(([, on]) => on).map(([ds]) => ds),
      removed: entries.filter(([, on]) => !on).map(([ds]) => ds),
    });
  }

  function removeEmployeeHoliday(empId, dateStr) {
    setEmployees(prev => prev.map(e => {
      if (e.id !== empId) return e;
      const hd = { ...(e.holidayDays || {}) };
      delete hd[dateStr];
      return { ...e, holidayDays: hd };
    }));
  }

  function addHoliday(dateStr, type) {
    persist(putById('holidays', keyToDocId(dateStr), { date: dateStr, type }));
    if (user) logAction(user.uid, user.email, user.displayName, 'holiday_add', `${dateStr} (${type})`, {});
  }

  function removeHoliday(dateStr) {
    persist(deleteRecord('holidays', keyToDocId(dateStr)));
    // Also clear legacy per-employee holidayDays (employees state, persisted via
    // its own save effect)
    setEmployees(prev => prev.map(e => {
      if (!e.holidayDays || !e.holidayDays[dateStr]) return e;
      const hd = { ...e.holidayDays };
      delete hd[dateStr];
      return { ...e, holidayDays: hd };
    }));
    if (user) logAction(user.uid, user.email, user.displayName, 'holiday_remove', dateStr, {});
  }

  function deleteEmployee(id) {
    const emp = employees.find(e => e.id === id);
    setEmployees(prev => prev.filter(e => e.id !== id));
    if (user && emp) logAction(user.uid, user.email, user.displayName, 'employee_delete', getEmployeeDisplayName(emp), { id, role: emp.role });
  }

  // Soft-archive: keeps the record (and all its history) but flags it inactive.
  // active === false means archived; missing/true means active.
  function setEmployeeActive(id, active) {
    const emp = employees.find(e => e.id === id);
    setEmployees(prev => prev.map(e => {
      if (e.id !== id) return e;
      const next = { ...e, active };
      if (active) delete next.resignedDate;
      else if (!next.resignedDate) next.resignedDate = new Date().toISOString().slice(0, 10);
      return next;
    }));
    if (user && emp) logAction(user.uid, user.email, user.displayName,
      active ? 'employee_reactivate' : 'employee_archive',
      getEmployeeDisplayName(emp), { id, role: emp.role });
  }

  function updateEmployeeRate(id, newRate, effectiveDate, note) {
    setEmployees(prev => prev.map(e => {
      if (e.id !== id) return e;
      const entry = { rate: newRate, effectiveDate, note: note || '', createdAt: new Date().toISOString() };
      const history = [...(e.rateHistory || []), entry]
        .sort((a, b) => new Date(b.effectiveDate) - new Date(a.effectiveDate));
      return { ...e, rate: newRate, rateHistory: history };
    }));
  }

  // ── Per-record writes (state is driven by the live subscription) ──
  function addExpense(entry) {
    const item = { ...entry, id: uid(), createdAt: new Date().toISOString() };
    persist(putRecord('expenses', item));
    if (user) logAction(user.uid, user.email, user.displayName, 'expense_add', '', { category: entry.category, amount: entry.amount });
  }

  function deleteExpense(id) {
    const exp = expensesRef.current.find(e => e.id === id);
    persist(deleteRecord('expenses', id));
    if (user && exp) logAction(user.uid, user.email, user.displayName, 'expense_delete', '', { category: exp.category, amount: exp.amount });
  }

  function addIncomeEntry(entry) {
    const item = { ...entry, id: uid(), createdAt: new Date().toISOString() };
    persist(putRecord('incomeEntries', item));
    if (user) logAction(user.uid, user.email, user.displayName, 'income_add', '', { amount: entry.amount });
  }

  function addLedgerEntry(entry) {
    const now = new Date().toISOString();
    const byName = user?.displayName || user?.email || 'Unknown';
    const item = { ...entry, id: uid(), createdAt: now, updatedAt: now, createdBy: byName, updatedBy: byName };
    persist(putRecord('ledgerEntries', item));
    if (user) logAction(user.uid, user.email, user.displayName, 'ledger_add', entry.payee || '', { type: entry.type, amount: entry.amount, account: entry.account });
  }
  function updateLedgerEntry(id, updates) {
    const cur = ledgerEntriesRef.current.find(e => e.id === id);
    if (!cur) return;
    const now = new Date().toISOString();
    const byName = user?.displayName || user?.email || 'Unknown';
    persist(putRecord('ledgerEntries', { ...cur, ...updates, updatedAt: now, updatedBy: byName }));
    if (user) logAction(user.uid, user.email, user.displayName, 'ledger_edit', '', { id });
  }
  function deleteLedgerEntry(id) {
    const entry = ledgerEntriesRef.current.find(e => e.id === id);
    persist(deleteRecord('ledgerEntries', id));
    if (user && entry) logAction(user.uid, user.email, user.displayName, 'ledger_delete', entry.payee || '', { type: entry.type, amount: entry.amount });
  }
  function deleteLedgerEntries(ids) {
    persist(deleteMany('ledgerEntries', ids));
    if (user) logAction(user.uid, user.email, user.displayName, 'ledger_bulk_delete', '', { count: ids.length });
  }
  // Wipe ALL accounting data (ledger + legacy expenses/income) to start fresh.
  // Chart of Accounts is intentionally preserved.
  async function clearAccountingData() {
    const ledgerIds = (ledgerEntriesRef.current || []).map(e => e.id);
    const expenseIds = (expensesRef.current || []).map(e => e.id);
    const incomeIds  = (incomeEntriesRef.current || []).map(e => e.id);
    const ops = [];
    if (ledgerIds.length) ops.push(deleteMany('ledgerEntries', ledgerIds));
    if (expenseIds.length) ops.push(deleteMany('expenses', expenseIds));
    if (incomeIds.length) ops.push(deleteMany('incomeEntries', incomeIds));
    await Promise.all(ops);
    // Local state is driven by the live subscription; also clear optimistically.
    setLedgerEntries([]);
    setExpenses([]);
    setIncomeEntries([]);
    if (user) logAction(user.uid, user.email, user.displayName, 'ledger_clear_all', '', { ledger: ledgerIds.length, expenses: expenseIds.length, income: incomeIds.length });
    return { ledger: ledgerIds.length, expenses: expenseIds.length, income: incomeIds.length };
  }
  function bulkUpdateLedgerEntries(ids, updates) {
    const idSet = new Set(ids);
    const now = new Date().toISOString();
    const byName = user?.displayName || user?.email || 'Unknown';
    const updated = ledgerEntriesRef.current.filter(e => idSet.has(e.id)).map(e => ({ ...e, ...updates, updatedAt: now, updatedBy: byName }));
    persist(putMany('ledgerEntries', updated));
    if (user) logAction(user.uid, user.email, user.displayName, 'ledger_bulk_edit', '', { count: ids.length, updates });
  }
  function importLedgerEntries(entries) {
    const now = new Date().toISOString();
    const byName = user?.displayName || user?.email || 'Unknown';
    const stamped = entries.map((e) => ({
      ...e,
      id: uid('imp'),
      createdAt: now, updatedAt: now, createdBy: byName, updatedBy: byName,
    }));
    persist(putMany('ledgerEntries', stamped));
    if (user) logAction(user.uid, user.email, user.displayName, 'ledger_import', '', { count: stamped.length });
    return stamped.length;
  }

  // ─── Account settings (starting balance) — per-record store ──
  function saveAccountSettings(account, startingBalance, startingBalanceDate) {
    const now = new Date().toISOString();
    persist(putRecord('accountSettings', {
      id: account,
      account,
      startingBalance: Number(startingBalance) || 0,
      startingBalanceDate: startingBalanceDate || '',
      updatedAt: now,
    }));
    if (user) logAction(user.uid, user.email, user.displayName, 'account_settings', account, { startingBalance });
  }

  // ─── Reconciliations — per-record store ─────────────────────
  function addReconciliation({ account, asOfDate, actualBalance, computedBalance, note }) {
    const now = new Date().toISOString();
    const byName = user?.displayName || user?.email || 'Unknown';
    const variance = Number(computedBalance || 0) - Number(actualBalance || 0);
    persist(putRecord('reconciliations', {
      id: uid('rec'),
      account,
      asOfDate,
      actualBalance: Number(actualBalance) || 0,
      computedBalance: Number(computedBalance) || 0,
      variance,
      note: note || '',
      createdAt: now,
      createdBy: byName,
    }));
    if (user) logAction(user.uid, user.email, user.displayName, 'reconcile', account, { asOfDate, variance });
  }

  // ─── Chart of Accounts (per-record store) ─────────────────
  function addAccount(entry) {
    const item = { ...entry, id: uid('acc') };
    persist(putRecord('chartOfAccounts', item));
    if (user) logAction(user.uid, user.email, user.displayName, 'account_add', entry.name || '', { type: entry.type });
  }
  function updateAccount(id, updates) {
    const cur = chartOfAccountsRef.current.find(a => a.id === id);
    if (!cur) return;
    persist(putRecord('chartOfAccounts', { ...cur, ...updates }));
    if (user) logAction(user.uid, user.email, user.displayName, 'account_edit', updates.name || '', { id });
  }
  function deleteAccount(id) {
    const acc = chartOfAccountsRef.current.find(a => a.id === id);
    persist(deleteRecord('chartOfAccounts', id));
    if (user && acc) logAction(user.uid, user.email, user.displayName, 'account_delete', acc.name || '', { id, type: acc.type });
  }
  function resetAccounts() {
    // Replace current accounts with the defaults: delete any non-default
    // accounts, then (over)write all defaults.
    const defaultIds = new Set(DEFAULT_ACCOUNTS.map(a => a.id));
    const toDelete = chartOfAccountsRef.current.filter(a => !defaultIds.has(a.id)).map(a => ({ op: 'delete', col: 'chartOfAccounts', id: a.id }));
    const toSet = DEFAULT_ACCOUNTS.map(a => ({ op: 'set', col: 'chartOfAccounts', record: a }));
    persist(commitOps([...toDelete, ...toSet]));
    if (user) logAction(user.uid, user.email, user.displayName, 'account_reset', '', { count: DEFAULT_ACCOUNTS.length });
  }

  function deleteIncomeEntry(id) {
    const entry = incomeEntriesRef.current.find(e => e.id === id);
    persist(deleteRecord('incomeEntries', id));
    if (user && entry) logAction(user.uid, user.email, user.displayName, 'income_delete', '', { category: entry.category, amount: entry.amount });
  }

  // ─── Pricelist (per-record store) ─────────────────────────
  function addPricelistItem(entry) {
    const item = { ...entry, id: uid(), createdAt: new Date().toISOString() };
    persist(putRecord('pricelist', item));
    if (user) logAction(user.uid, user.email, user.displayName, 'pricelist_add', entry.name || '', { id: item.id });
  }

  function updatePricelistItem(id, updates) {
    const cur = pricelistRef.current.find(p => p.id === id);
    if (!cur) return;
    persist(putRecord('pricelist', { ...cur, ...updates }));
    if (user) logAction(user.uid, user.email, user.displayName, 'pricelist_edit', updates.name || '', { id });
  }

  function deletePricelistItem(id) {
    const item = pricelistRef.current.find(p => p.id === id);
    persist(deleteRecord('pricelist', id));
    if (user && item) logAction(user.uid, user.email, user.displayName, 'pricelist_delete', item.name || '', { id });
  }

  // ─── Stock Items (per-record store) ───────────────────────
  function addStockItem(entry) {
    const item = { ...entry, id: uid(), currentStock: entry.currentStock || 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    persist(putRecord('stockItems', item));
    if (user) logAction(user.uid, user.email, user.displayName, 'stock_item_add', entry.name || '', { id: item.id });
  }

  function updateStockItem(id, updates) {
    const cur = stockItemsRef.current.find(s => s.id === id);
    if (!cur) return;
    persist(putRecord('stockItems', { ...cur, ...updates, updatedAt: new Date().toISOString() }));
    if (user) logAction(user.uid, user.email, user.displayName, 'stock_item_edit', updates.name || '', { id });
  }

  function deleteStockItem(id) {
    const item = stockItemsRef.current.find(s => s.id === id);
    // Delete the item AND all its logs together to avoid orphans.
    const logOps = stockLogsRef.current
      .filter(l => l.stockItemId === id)
      .map(l => ({ op: 'delete', col: 'stockLogs', id: l.id }));
    persist(commitOps([{ op: 'delete', col: 'stockItems', id }, ...logOps]));
    if (user && item) logAction(user.uid, user.email, user.displayName, 'stock_item_delete', item.name || '', { id });
  }

  // ─── Stock Logs (per-record; log + count change written atomically) ──
  function addStockLog(entry) {
    const log = { ...entry, id: uid(), createdBy: user?.displayName || user?.email || 'Unknown', createdAt: new Date().toISOString() };
    const item = stockItemsRef.current.find(s => s.id === entry.stockItemId);
    const ops = [{ op: 'set', col: 'stockLogs', record: log }];
    if (item) {
      const qty = entry.quantity || 0;
      let newStock = item.currentStock || 0;
      if (entry.type === 'in')          newStock = (item.currentStock || 0) + qty;
      else if (entry.type === 'out')    newStock = Math.max(0, (item.currentStock || 0) - qty);
      else if (entry.type === 'adjust') newStock = qty;
      ops.push({ op: 'set', col: 'stockItems', record: { ...item, currentStock: newStock, updatedAt: new Date().toISOString() } });
    }
    persist(commitOps(ops));
    if (user) logAction(user.uid, user.email, user.displayName, 'stock_log_add', `${entry.type} ${entry.quantity}`, { stockItemId: entry.stockItemId });
  }

  function deleteStockLog(id) {
    const log = stockLogsRef.current.find(l => l.id === id);
    const ops = [{ op: 'delete', col: 'stockLogs', id }];
    if (log) {
      const item = stockItemsRef.current.find(s => s.id === log.stockItemId);
      if (item) {
        const qty = log.quantity || 0;
        let newStock = item.currentStock || 0;
        if (log.type === 'in')       newStock = Math.max(0, (item.currentStock || 0) - qty);
        else if (log.type === 'out') newStock = (item.currentStock || 0) + qty;
        else if (log.type === 'adjust') {
          // Recalculate stock from remaining logs (exclude the one being deleted)
          const remaining = stockLogsRef.current.filter(l => l.stockItemId === log.stockItemId && l.id !== id);
          let stock = 0;
          for (const l of remaining) {
            const q = l.quantity || 0;
            if (l.type === 'in') stock += q;
            else if (l.type === 'out') stock = Math.max(0, stock - q);
            else if (l.type === 'adjust') stock = q;
          }
          newStock = Math.max(0, stock);
        }
        ops.push({ op: 'set', col: 'stockItems', record: { ...item, currentStock: newStock, updatedAt: new Date().toISOString() } });
      }
    }
    persist(commitOps(ops));
    if (user && log) logAction(user.uid, user.email, user.displayName, 'stock_log_delete', '', { id, stockItemId: log.stockItemId });
  }

  // ─── Recipes / Costing (per-record store) ─────────────────
  function addRecipe(entry) {
    const item = { ...entry, id: uid(), createdAt: new Date().toISOString() };
    persist(putRecord('recipes', item));
    if (user) logAction(user.uid, user.email, user.displayName, 'recipe_add', entry.name || '', { id: item.id });
  }
  function updateRecipe(id, updates) {
    const cur = recipesRef.current.find(r => r.id === id);
    if (!cur) return;
    persist(putRecord('recipes', { ...cur, ...updates }));
    if (user) logAction(user.uid, user.email, user.displayName, 'recipe_edit', updates.name || '', { id });
  }
  function deleteRecipe(id) {
    const item = recipesRef.current.find(r => r.id === id);
    persist(deleteRecord('recipes', id));
    if (user && item) logAction(user.uid, user.email, user.displayName, 'recipe_delete', item.name || '', { id });
  }

  function addAdjustment(empId, adjustment) {
    const emp = employees.find(e => e.id === empId);
    setEmployees(prev => prev.map(e => {
      if (e.id !== empId) return e;
      const adj = { ...adjustment, id: uid(), createdAt: new Date().toISOString() };
      return { ...e, adjustments: [...(e.adjustments || []), adj] };
    }));
    if (user && emp) logAction(user.uid, user.email, user.displayName, 'adjustment_add', getEmployeeDisplayName(emp), { type: adjustment.type, amount: adjustment.amount, date: adjustment.date });
  }

  function removeAdjustment(empId, adjId) {
    const emp = employees.find(e => e.id === empId);
    const adj = emp?.adjustments?.find(a => a.id === adjId);
    setEmployees(prev => prev.map(e => {
      if (e.id !== empId) return e;
      return { ...e, adjustments: (e.adjustments || []).filter(a => a.id !== adjId) };
    }));
    if (user && emp && adj) logAction(user.uid, user.email, user.displayName, 'adjustment_remove', getEmployeeDisplayName(emp), { type: adj.type, amount: adj.amount, date: adj.date });
  }

  // OT approvals & late-forgiveness are per-record (doc id = encoded key).
  function approveOT(key)    {
    persist(putById('otApprovals', keyToDocId(key), { key, status: 'approved' }));
    if (user) { const nameKey = key.substring(0, key.lastIndexOf('_')); const emp = employeesRef.current.find(e => getEmployeeMatchKey(e) === nameKey); logAction(user.uid, user.email, user.displayName, 'ot_approve', emp ? getEmployeeDisplayName(emp) : nameKey, { key }); }
  }
  function rejectOT(key)     {
    persist(putById('otApprovals', keyToDocId(key), { key, status: 'rejected' }));
    if (user) { const nameKey = key.substring(0, key.lastIndexOf('_')); const emp = employeesRef.current.find(e => getEmployeeMatchKey(e) === nameKey); logAction(user.uid, user.email, user.displayName, 'ot_reject', emp ? getEmployeeDisplayName(emp) : nameKey, { key }); }
  }
  function unsetOT(key)      {
    persist(deleteRecord('otApprovals', keyToDocId(key)));
    if (user) { const nameKey = key.substring(0, key.lastIndexOf('_')); const emp = employeesRef.current.find(e => getEmployeeMatchKey(e) === nameKey); logAction(user.uid, user.email, user.displayName, 'ot_unset', emp ? getEmployeeDisplayName(emp) : nameKey, { key }); }
  }
  function forgiveLate(key)  {
    persist(putById('lateForgivenKeys', keyToDocId(key), { key }));
    if (user) { const nameKey = key.substring(0, key.lastIndexOf('_')); const emp = employeesRef.current.find(e => getEmployeeMatchKey(e) === nameKey); logAction(user.uid, user.email, user.displayName, 'late_forgive', emp ? getEmployeeDisplayName(emp) : nameKey, { key }); }
  }
  function unforgiveLate(key){
    persist(deleteRecord('lateForgivenKeys', keyToDocId(key)));
    if (user) { const nameKey = key.substring(0, key.lastIndexOf('_')); const emp = employeesRef.current.find(e => getEmployeeMatchKey(e) === nameKey); logAction(user.uid, user.email, user.displayName, 'late_unforgive', emp ? getEmployeeDisplayName(emp) : nameKey, { key }); }
  }

  // ─── Staff employee resolution ─────────────────────────────────
  const staffEmployee = useMemo(
    () => (isStaff ? employees.find(e => e.id === employeeId) : null),
    [isStaff, employees, employeeId]
  );
  const staffName = getEmployeeMatchKey(staffEmployee);
  const staffFullName = getEmployeeDisplayName(staffEmployee);

  // ─── Role-filtered state (staff sees only own data, owner sees all) ──
  // Memoized so these list scans don't re-run on every provider render — only
  // when their underlying data (or the viewer's role) actually changes.
  const filteredEmployees = useMemo(
    () => (isStaff ? (staffEmployee ? [staffEmployee] : []) : employees),
    [isStaff, staffEmployee, employees]
  );
  // Active roster (archived excluded) — use this for payroll, attendance entry, exports, linking.
  const activeEmployees = useMemo(
    () => filteredEmployees.filter(e => e.active !== false),
    [filteredEmployees]
  );
  const filteredStaffRecords = useMemo(
    () => (isStaff ? staffRecords.filter(r => r.staff === staffName) : staffRecords),
    [isStaff, staffRecords, staffName]
  );

  const filteredOtApprovals = useMemo(
    () => (isStaff
      ? Object.fromEntries(Object.entries(otApprovals).filter(([key]) => key.startsWith(`${staffName}_`)))
      : otApprovals),
    [isStaff, otApprovals, staffName]
  );

  const filteredLateForgivenKeys = useMemo(
    () => (isStaff ? lateForgivenKeys.filter(k => k.startsWith(`${staffName}_`)) : lateForgivenKeys),
    [isStaff, lateForgivenKeys, staffName]
  );

  const filteredTransactions  = useMemo(() => (isStaff ? [] : transactions),  [isStaff, transactions]);
  const filteredLineItems     = useMemo(() => (isStaff ? [] : lineItems),     [isStaff, lineItems]);
  const filteredExpenses      = useMemo(() => (isStaff ? [] : expenses),      [isStaff, expenses]);
  const filteredIncomeEntries = useMemo(() => (isStaff ? [] : incomeEntries), [isStaff, incomeEntries]);

  // ─── Per-employee attendance sync (for Firestore rule enforcement) ──
  const filteredStaffRef = useRef(filteredStaffRecords);
  filteredStaffRef.current = filteredStaffRecords;
  useEffect(() => {
    if (hasSyncedRef.current && user && !loadingRef.current && dataLoadOkRef.current && staffName) {
      enqueueSave(`attendance_${employeeId}`, filteredStaffRef);
    }
  }, [staffRecords, staffName, employeeId, user]);

  // ─── Write guards for staff ────────────────────────────────────
  function guard(fn) {
    return (...args) => {
      if (isStaff) return;
      return fn(...args);
    };
  }

  // Staff can only update their own record
  function guardedUpdateStaffRecord(staff, inDate, updates) {
    if (isStaff && staff !== staffName) return;
    updateStaffRecord(staff, inDate, updates);
  }

  // Staff can only update their own employee profile
  function guardedUpsertEmployee(emp) {
    if (isStaff && emp.id !== employeeId) return;
    upsertEmployee(emp);
  }

  return (
    <AppContext.Provider value={{
      transactions: filteredTransactions, lineItems: filteredLineItems,
      staffRecords: filteredStaffRecords, employees: filteredEmployees, activeEmployees,
      expenses: filteredExpenses, incomeEntries: filteredIncomeEntries,
      otApprovals: filteredOtApprovals, lateForgivenKeys: filteredLateForgivenKeys,
      loading, txLoading, saveError, sharedDateStart, sharedDateEnd, setSharedDateStart, setSharedDateEnd,
      scDistribution, setSCDistribution,
      clearStaffData: guard(clearStaffData),
      importTransactions: guard(importTransactions),
      importLegacyAttendance: guard(importLegacyAttendance),
      importStaff: guard(importStaff),
      updateStaffRecord: guardedUpdateStaffRecord,
      upsertEmployee: guardedUpsertEmployee,
      reorderEmployees: guard(reorderEmployees),
      deleteEmployee: guard(deleteEmployee),
      setEmployeeActive: guard(setEmployeeActive),
      updateEmployeeSchedule: guard(updateEmployeeSchedule),
      updateEmployeeRate: guard(updateEmployeeRate),
      saveWeekSchedule: guard(saveWeekSchedule),
      getWeekSchedule,
      holidays,
      addHoliday: guard(addHoliday),
      removeHoliday: guard(removeHoliday),
      setEmployeeHoliday: guard(setEmployeeHoliday),
      removeEmployeeHoliday: guard(removeEmployeeHoliday),
      setEmployeeLeaveDays: guard(setEmployeeLeaveDays),
      pricelist,
      addPricelistItem: guard(addPricelistItem),
      updatePricelistItem: guard(updatePricelistItem),
      deletePricelistItem: guard(deletePricelistItem),
      stockItems, stockLogs,
      addStockItem: guard(addStockItem),
      updateStockItem: guard(updateStockItem),
      deleteStockItem: guard(deleteStockItem),
      addStockLog, // staff can log stock changes
      deleteStockLog: guard(deleteStockLog),
      recipes,
      addRecipe: guard(addRecipe),
      updateRecipe: guard(updateRecipe),
      deleteRecipe: guard(deleteRecipe),
      ledgerEntries: isStaff ? [] : ledgerEntries,
      addLedgerEntry: guard(addLedgerEntry),
      updateLedgerEntry: guard(updateLedgerEntry),
      deleteLedgerEntry: guard(deleteLedgerEntry),
      importLedgerEntries: guard(importLedgerEntries),
      deleteLedgerEntries: guard(deleteLedgerEntries),
      bulkUpdateLedgerEntries: guard(bulkUpdateLedgerEntries),
      clearAccountingData: guard(clearAccountingData),
      accountSettings: isStaff ? [] : accountSettings,
      saveAccountSettings: guard(saveAccountSettings),
      reconciliations: isStaff ? [] : reconciliations,
      addReconciliation: guard(addReconciliation),
      chartOfAccounts,
      addAccount: guard(addAccount),
      updateAccount: guard(updateAccount),
      deleteAccount: guard(deleteAccount),
      resetAccounts: guard(resetAccounts),
      addExpense: guard(addExpense),
      deleteExpense: guard(deleteExpense),
      addIncomeEntry: guard(addIncomeEntry),
      deleteIncomeEntry: guard(deleteIncomeEntry),
      addAdjustment: guard(addAdjustment),
      removeAdjustment: guard(removeAdjustment),
      approveOT: guard(approveOT),
      rejectOT: guard(rejectOT),
      unsetOT: guard(unsetOT),
      forgiveLate: guard(forgiveLate),
      unforgiveLate: guard(unforgiveLate),
    }}>
      {children}
    </AppContext.Provider>
  );
}

export const useApp = () => useContext(AppContext);
