import { encodeSCMinutes, readSCMinutes, canonicalAttendanceNames } from '../lib/payrollRecords';
import { createLatestRead } from '../lib/latestRead';
import { routeDataScope, requiredRecordsReady } from '../lib/dataScope';
import { reconcileImportedSales } from '../lib/salesImportRefresh';
import { employeeRateHistory } from '../lib/employeeDefaults';
import { useLocation } from 'react-router-dom';
import { createContext, useContext, useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback, startTransition } from 'react';
import { getEmployeeDisplayName, getEmployeeMatchKey, uid } from '../lib/identityUtils';
import { parseTransactionsCSV, parseStaffCSV, parseLegacyAttendanceCSV } from '../lib/csvParsers';
import { getFromFirestore, saveToFirestore, importSalesAtomically, updateSharedData, subscribeToChunkedMeta, subscribeToDoc, subscribeVerifiedSales, readVerifiedSalesSnapshot } from '../lib/firestoreService';
import { subscribeCollection, putRecord, deleteRecord, commitOps, putById, keyToDocId, patchRecord, changeStock, readRecord } from '../lib/recordStore';
import { useAuth } from './AuthContext';
import { useUserRole } from './UserRoleContext';
import { logAction } from '../lib/auditService';
import { DEFAULT_ACCOUNTS } from '../lib/accounts';
import { validEntryDate, MONEY_ACCOUNTS, validateManualEntry } from '../lib/profitLoss';
import { ledgerPatch, reconciliationInvalidations, ledgerFingerprint } from '../lib/accountingWrites';
import { defaultAttendanceWindow, defaultPayrollWindow, defaultPnlWindow, defaultReconcileWindow, filterAttendanceWindow, filterTransactionsWindow, historyWindowKey, validHistoryDate } from '../lib/historyWindows';

import { loadRestaurantSession, mergeChangedAttendance, acknowledgeVersions, mergeEmployees } from '../lib/sessionSafety';
import { trackSave, beginSave, finishSave, acknowledgeSaveErrors, resetSaveStatus } from '../lib/saveStatus';
import { setWriteSession, assertWritesReady } from '../lib/writeSafety';

const RECORD_COLLECTIONS = ['expenses', 'incomeEntries', 'ledgerEntries', 'accountSettings', 'reconciliations', 'stockItems', 'stockLogs', 'pricelist', 'recipes', 'chartOfAccounts', 'holidays', 'otApprovals', 'lateForgivenKeys', 'scManualMinutes', 'publishedPayslips'];
const AppContext = createContext(null);

// ─── Module-level constants (created once, never re-instantiated) ─────────────
const defaultSchedule = {
  Mon: { isOff: true, in: '', out: '' }, Tue: { isOff: true, in: '', out: '' },
  Wed: { isOff: true, in: '', out: '' }, Thu: { isOff: true, in: '', out: '' },
  Fri: { isOff: true, in: '', out: '' }, Sat: { isOff: true, in: '', out: '' },
  Sun: { isOff: true, in: '', out: '' },
};
// Normalise a stored employee: split legacy `name` into firstName/lastName and
// fill required fields. Applied to every employees array read from Firestore.
function migrateEmployee(emp) {
  const updated = { ...emp };
  if (!updated.firstName && updated.name) {
    const parts = updated.name.trim().split(/\s+/);
    updated.firstName = parts[0] || '';
    updated.lastName  = parts.slice(1).join(' ') || '';
  }
  if (!updated.firstName) updated.firstName = updated.name || '';
  if (!updated.lastName)  updated.lastName  = '';
  updated.attendanceKey = emp.attendanceKey || emp.nickname || emp.firstName || emp.name || updated.firstName || '';
  updated.email = updated.email || '';
  updated.schedule = updated.schedule || defaultSchedule;
  updated.rateHistory = employeeRateHistory(updated);
  updated.scEnabled = updated.scEnabled !== undefined ? updated.scEnabled : true;
  updated.scStartDate = updated.scStartDate || '';
  updated.holidayDays = updated.holidayDays || {};
  return updated;
}

// ─── Employees three-way merge ────────────────────────────────
// The employees list is one shared document. Saving this client's whole array
// used to let a stale device (a tab/phone left open for days) overwrite newer
// edits from other devices — resurrecting archived staff and dropping new hires.
// Instead we diff `local` against `base` (the last server state this client
// saw) to find what THIS client changed, and apply only those changes onto the
// latest `server` array. Everything this client didn't touch comes from server.
const sameEmployees = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function AppProvider({ children }) {
  const [transactions, setTransactionsState]         = useState([]);
  const [lineItems, setLineItemsState]               = useState([]);
  const [staffRecords, setStaffRecords]         = useState([]);
  const [expenses, setExpenses]                 = useState([]);
  const [incomeEntries, setIncomeEntries]       = useState([]);
  const [ledgerEntries, setLedgerEntries]       = useState([]);
  const [accountingRead, setAccountingRead] = useState({ uid: '', scope: '', window: '', ready: [], error: '' });
  const [attendanceRead, setAttendanceRead] = useState({ uid: '', window: '', ready: false });
  const [salesRead, setSalesRead] = useState({ uid: '', ready: false });
  const [payslipsRead, setPayslipsRead] = useState({ uid: '', ready: false });
  const [accountSettings, setAccountSettings]   = useState([]);
  const [reconciliations, setReconciliations]   = useState([]);
  const [chartOfAccounts, setChartOfAccounts]   = useState([]);
  const [otApprovals, setOtApprovals]           = useState({});
  const [lateForgivenKeys, setLateForgivenKeys] = useState([]);
  const [pricelist, setPricelist]               = useState([]);
  const [stockItems, setStockItems]             = useState([]);
  const [stockLogs, setStockLogs]               = useState([]);
  const [recipes, setRecipes]                   = useState([]);
  const [dataLoadError, setDataLoadError] = useState('');
  const [verifiedUid, setVerifiedUid] = useState('');
  const [maintenance, setMaintenance] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine !== false);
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
  const [scMinuteRows, setScMinuteRows] = useState([]);
  const [publishedPayslips, setPublishedPayslips] = useState([]);
  const [payslipLimit, setPayslipLimit] = useState(25);
  const [payslipsHasMore, setPayslipsHasMore] = useState(false);
  const [holidays, setHolidays]                 = useState({});


  const [employees, setEmployees] = useState([]);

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
  const { isStaff, isOwner, role, employeeId, roleLoading } = useUserRole();
  const { pathname, search: locationSearch } = useLocation();
  const scope = useMemo(() => routeDataScope(role, pathname), [role, pathname]);
  const attendanceWindow = useMemo(() => {
    if (validHistoryDate(sharedDateStart) && validHistoryDate(sharedDateEnd) && sharedDateStart <= sharedDateEnd) return { start: sharedDateStart, end: sharedDateEnd };
    return pathname === '/payroll' ? defaultPayrollWindow() : defaultAttendanceWindow();
  }, [pathname, sharedDateStart, sharedDateEnd]);
  const reconcileAccount = useMemo(() => {
    const requested = new URLSearchParams(locationSearch).get('account');
    return ['rcbc', 'cash', 'gcash'].includes(requested) ? requested : 'rcbc';
  }, [locationSearch]);
  const reconcileStart = accountSettings.find(row => row.account === reconcileAccount)?.startingBalanceDate || '';
  const ledgerWindow = useMemo(() => {
    if (scope.key === 'accounting-pnl') return defaultPnlWindow(locationSearch);
    if (scope.key === 'accounting-reconcile') return defaultReconcileWindow(locationSearch,
      reconcileStart ? [{ account: reconcileAccount, startingBalanceDate: reconcileStart }] : []);
    return null;
  }, [scope.key, locationSearch, reconcileAccount, reconcileStart]);
  const attendanceWindowId = historyWindowKey(attendanceWindow);
  const ledgerWindowId = historyWindowKey(ledgerWindow);
  const scopeRef = useRef(scope);
  const userRef = useRef(user);
  // Async callbacks use only committed route/account authority. An abandoned
  // concurrent render must not invalidate the still-visible area's work.
  useLayoutEffect(() => { scopeRef.current = scope; userRef.current = user; }, [scope, user]);
  const salesRevisionRef = useRef(0);
  const importReadRef = useRef(null);
  const markAccountingRead = useCallback((name, error = '') => setAccountingRead(previous => {
    if (scopeRef.current.key !== scope.key || userRef.current?.uid !== user?.uid) return previous;
    const current = previous.uid === user?.uid && previous.scope === scope.key && previous.window === ledgerWindowId
      ? previous : { uid: user?.uid, scope: scope.key, window: ledgerWindowId, ready: [], error: '' };
    return { ...current, ready: [...new Set([...current.ready, name])], error: error || current.error };
  }), [user?.uid, scope.key, ledgerWindowId]);
  // Write effects read this in their GUARD without depending on it. If it were a
  // state value in the dependency arrays, the false→true flip after initial load
  // would re-run every write effect and save the just-loaded data straight back
  // to Firestore on every boot. Gating on a ref + data-only deps means saves fire
  // ONLY on genuine post-load data changes.
  const hasSyncedRef  = useRef(false);
  const sessionEpochRef = useRef(0);
  const loadingRef    = useRef(true); // blocks write effects during initial Firestore load
  const dataLoadOkRef = useRef(false); // true only when Firestore data was successfully loaded
  const lastEmployeeCountRef = useRef(0); // employee count after last successful Firestore load — guards against accidental bulk deletion
  const empBaseRef = useRef(null); // last employees array confirmed on the server; null => never loaded, so never save

  // The legacy import still asks to refresh these arrays. Its unpaired reads are
  // not authoritative: a concurrent device may already have published a newer
  // generation. The guarded wrapper below applies one verified pair instead.
  const setTransactions = () => {};
  const setLineItems = () => {};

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
  const dirtyStaffBaseRef = useRef(new Map());
  const dirtyVersionsRef = useRef(new Map());
  const markStaffDirty = (key) => { if (key) { if (!dirtyStaffBaseRef.current.has(key)) dirtyStaffBaseRef.current.set(key, staffRecordsRef.current.filter(row => staffRecordKey(row) === key)); dirtyStaffKeysRef.current.add(key); dirtyVersionsRef.current.set(key, (dirtyVersionsRef.current.get(key) || 0) + 1); } };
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
    const epoch = sessionEpochRef.current;

    const doSave = async (attempt = 0) => {
      if (epoch !== sessionEpochRef.current) return;
      beginSave(`queue:${key}`);
      q.pending = true;
      q.queued = false;
      try {
        assertWritesReady();
        if (key === 'employees') {
          await mergeAndSaveEmployees(latestRefsRef.current[key].current, epoch);
        } else if (key === 'staffRecords') {
          // Merge this client's changes onto the latest server doc instead of
          // blindly overwriting — prevents concurrent managers from wiping
          // each other's edits.
          await mergeAndSaveStaffRecords(latestRefsRef.current[key].current, epoch);
        } else {
          await saveToFirestore(key, latestRefsRef.current[key].current);
        }
        if (epoch !== sessionEpochRef.current) return;
        finishSave(`queue:${key}`); // acknowledge only this operation
        q.pending = false;
        if (q.queued) doSave(); // another save was requested while this one ran
      } catch {
        if (epoch !== sessionEpochRef.current) return;
        if (attempt < 3) {
          // keep pending=true so concurrent edits just queue the latest value;
          // retry with backoff against the freshest data in latestRefsRef.
          setTimeout(() => doSave(attempt + 1), 1500 * (attempt + 1));
        } else {
          finishSave(`queue:${key}`, new Error(`Could not save ${key}. Keep this page open and retry.`));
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
  async function mergeAndSaveStaffRecords(localRecords, epoch) {
    const saved = new Map([...dirtyStaffKeysRef.current].map(key => [key, dirtyVersionsRef.current.get(key)]));
    const full = forceFullStaffWriteRef.current;
    await updateSharedData('staffRecords', server => full ? localRecords : mergeChangedAttendance(server, localRecords, saved.keys(), staffRecordKey, dirtyStaffBaseRef.current));
    if (epoch !== sessionEpochRef.current) return;
    if (full) forceFullStaffWriteRef.current = false;
    acknowledgeVersions(saved, dirtyVersionsRef.current, dirtyStaffKeysRef.current);
    for (const [key] of saved) {
      if (dirtyStaffKeysRef.current.has(key)) dirtyStaffBaseRef.current.set(key, localRecords.filter(row => staffRecordKey(row) === key));
      else dirtyStaffBaseRef.current.delete(key);
    }
  }

  async function mergeAndSaveEmployees(local, epoch) {
    const base = empBaseRef.current;
    if (!base) throw new Error('The employee baseline has not loaded.');
    const merged = await updateSharedData('employees', server => mergeEmployees(base, local, server.map(migrateEmployee)));
    if (epoch !== sessionEpochRef.current) return;
    empBaseRef.current = merged;
    lastEmployeeCountRef.current = merged.length;
    const now = employeesRef.current;
    const next = now === local ? merged : mergeEmployees(local, now, merged);
    if (!sameEmployees(next, now)) setEmployees(next);
  }

  useEffect(() => {
    const changed = () => { const connected = navigator.onLine !== false; setOnline(connected); if (!connected) setDataLoadError('You are offline. Saving is blocked. Reconnect and reload to verify current records before making changes.'); };
    window.addEventListener('online', changed);
    window.addEventListener('offline', changed);
    return () => { window.removeEventListener('online', changed); window.removeEventListener('offline', changed); };
  }, []);

  // Login only reads current server data. Migrations, recovery and seeding must
  // never run here: an unavailable server is not an empty restaurant.
  useEffect(() => {
    const epoch = ++sessionEpochRef.current;
    let cancelled = false;
    setWriteSession({ uid: '', ready: false }); resetSaveStatus();
    hasSyncedRef.current = false;
    loadingRef.current = true;
    dataLoadOkRef.current = false;
    empBaseRef.current = null;
    saveQueuesRef.current = {};
    dirtyStaffKeysRef.current.clear();
    dirtyVersionsRef.current.clear(); dirtyStaffBaseRef.current.clear();
    forceFullStaffWriteRef.current = false;
    setVerifiedUid(''); setLoading(true); setTxLoading(true); setDataLoadError(''); setSaveError(false);
    setAccountingRead({ uid: user?.uid || '', scope: '', window: '', ready: [], error: '' });
    setAttendanceRead({ uid: '', window: '', ready: false }); setSalesRead({ uid: '', ready: false }); setPayslipsRead({ uid: '', ready: false });
    setEmployees([]); setStaffRecords([]); setTransactionsState([]); setLineItemsState([]);
    setExpenses([]); setIncomeEntries([]); setLedgerEntries([]); setAccountSettings([]); setReconciliations([]);
    setChartOfAccounts([]); setStockItems([]); setStockLogs([]); setPricelist([]); setRecipes([]);
    setScMinuteRows([]); setPublishedPayslips([]); setPayslipLimit(25); setPayslipsHasMore(false);
    setHolidays({}); setOtApprovals({}); setLateForgivenKeys([]);
    if (user && !roleLoading && role) {
      const staffLoad = isStaff ? import('../lib/staffService').then(module => module.readMySession()) : null;
      loadRestaurantSession({ role, employeeId, shellOnly: true }, async key => {
        if (isStaff) { const data = await staffLoad; return key === 'employees' ? data.employees : data.staffRecords; }
        return getFromFirestore(key);
      }).then(data => {
        if (cancelled || epoch !== sessionEpochRef.current) return;
        const roster = data.employees.map(migrateEmployee);
        empBaseRef.current = roster;
        lastEmployeeCountRef.current = roster.length;
        setEmployees(roster); setStaffRecords(data.staffRecords);
        setTransactionsState(data.transactions); setLineItemsState(data.lineItems);
        dataLoadOkRef.current = true;
        loadingRef.current = false;
        setLoading(false); setTxLoading(false);
      }).catch(error => {
        if (cancelled) return;
        console.error('[App] Server load blocked:', error);
        setDataLoadError('Your current records could not be verified online. Saving is blocked. Reconnect and reload; no old data or defaults have been restored.');
      });
    } else if (user && !roleLoading) { setLoading(false); setTxLoading(false); }
    return () => { cancelled = true; ++sessionEpochRef.current; hasSyncedRef.current = false; setWriteSession({ uid: '', ready: false }); };
  }, [user, roleLoading, role, employeeId]);

  const recordsReady = !isOwner || requiredRecordsReady(accountingRead, user?.uid, scope, ledgerWindowId);
  const attendanceReady = !isOwner || !scope.attendance || (attendanceRead.uid === user?.uid && attendanceRead.window === attendanceWindowId && attendanceRead.ready);
  const salesReady = !isOwner || !scope.sales || (salesRead.uid === user?.uid && salesRead.ready);
  const payslipsReady = !isStaff || !scope.payslips || (payslipsRead.uid === user?.uid && payslipsRead.ready);
  const routeLoading = !recordsReady || !attendanceReady || !salesReady || !payslipsReady;
  const sessionReady = !!user && !!role && !roleLoading && !loading && !routeLoading && !accountingRead.error && !dataLoadError && !maintenance && online;
  useEffect(() => {
    if (sessionReady) setVerifiedUid(user.uid);
    hasSyncedRef.current = sessionReady;
    setWriteSession({ uid: user?.uid || '', ready: sessionReady });
    return () => setWriteSession({ uid: '', ready: false });
  }, [user, sessionReady]);

  useEffect(() => {
    if (!user || !role || roleLoading) return;
    const openedAt = Date.now();
    return subscribeToDoc('maintenance', state => {
      setMaintenance(!!state?.active);
      if ((state?.status === 'complete' || state?.status?.startsWith('interrupted')) && Date.parse(state?.finishedAt) >= openedAt) setDataLoadError('A data operation finished. Reload the app to verify current records before editing.');
    }, () => setDataLoadError('Data-operation status could not be verified. Reconnect and reload before saving.'));
  }, [user, role, roleLoading]);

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
    if (!hasSyncedRef.current || !user || loadingRef.current || !dataLoadOkRef.current || !empBaseRef.current) return;
    // Nothing changed vs the server (e.g. we just applied a live snapshot) — no write.
    if (sameEmployees(employeesRef.current, empBaseRef.current)) return;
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

  // Only the active area's collections stay subscribed. Readiness is tied to
  // that exact area and account; an unloaded array can never arm write access.
  useEffect(() => {
    if (!user || roleLoading || !isOwner) return;
    let cancelled = false;
    const key = scope.key;
    const current = () => !cancelled && userRef.current?.uid === user.uid && scopeRef.current.key === key;
    const setters = {
      scManualMinutes: setScMinuteRows, publishedPayslips: setPublishedPayslips,
      expenses: setExpenses, incomeEntries: setIncomeEntries, ledgerEntries: setLedgerEntries,
      accountSettings: setAccountSettings, reconciliations: setReconciliations,
      stockItems: rows => setStockItems(rows.map(row => ({ location: 'pantry', ...row }))),
      stockLogs: setStockLogs, pricelist: setPricelist, recipes: setRecipes, chartOfAccounts: setChartOfAccounts,
      holidays: rows => setHolidays(Object.fromEntries(rows.map(row => [row.date || row.id, row.type]))),
      otApprovals: rows => setOtApprovals(Object.fromEntries(rows.map(row => [row.key, row.status]))),
      lateForgivenKeys: rows => setLateForgivenKeys(rows.map(row => row.key)),
    };
    for (const name of RECORD_COLLECTIONS) if (!scope.records.includes(name)) setters[name]([]);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Reset verification once at an external subscription-scope boundary before attaching listeners.
    setAccountingRead({ uid: user.uid, scope: key, window: ledgerWindowId, ready: [], error: '' });
    const unsubs = scope.records.map(name => subscribeCollection(name, rows => {
      if (!current()) return;
      setters[name](rows); markAccountingRead(name);
    }, { window: name === 'ledgerEntries' ? ledgerWindow : null,
      onError: () => { if (current()) markAccountingRead(name, 'Shared data could not be verified online. Saving is blocked. Reconnect and reload.'); } }));
    return () => { cancelled = true; unsubs.forEach(unsub => unsub()); };
  }, [user, isOwner, roleLoading, scope, ledgerWindow, ledgerWindowId, markAccountingRead]);

  // No inactive POS cache: every entry to a sales-dependent area starts from a
  // verified coherent pair. Metadata changes refresh the pair without remounting
  // an editor, and duplicate notifications do not reread the histories.
  useEffect(() => {
    if (!user || !isOwner || roleLoading || loading || !scope.sales) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Release inactive external history on subscription teardown; no derived render state is mirrored.
      setTransactionsState([]); setLineItemsState([]);
      setSalesRead({ uid: '', ready: false }); setTxLoading(false);
      return;
    }
    let cancelled = false;
    const epoch = sessionEpochRef.current;
    const current = () => !cancelled && epoch === sessionEpochRef.current && scopeRef.current.sales;
    const invalidate = () => { salesRevisionRef.current++; };
    setTxLoading(true);
    const unsubscribe = subscribeVerifiedSales({
      onLoading: () => { if (current()) { invalidate(); setTxLoading(true); } },
      onData: snapshot => {
        if (!current()) return;
        invalidate();
        const payrollOnly = scopeRef.current.key === 'payroll';
        const currentTransactions = payrollOnly ? filterTransactionsWindow(snapshot.transactions, attendanceWindow) : snapshot.transactions;
        setTransactionsState(previous => current() ? currentTransactions : previous);
        // Payroll service-charge calculations use transaction headers only.
        // Releasing line items removes the largest unused sales array there.
        setLineItemsState(previous => current() ? (payrollOnly ? [] : snapshot.lineItems) : previous);
        setSalesRead({ uid: user.uid, ready: true }); setTxLoading(false);
      },
      onError: () => { if (current()) setDataLoadError('Sales sync failed. Reconnect and reload before making changes.'); },
    });
    return () => { cancelled = true; invalidate(); unsubscribe(); };
  }, [user, isOwner, roleLoading, loading, scope.sales, scope.key, attendanceWindow, attendanceWindowId]);

  // Wrap a per-record write so a failure surfaces as the saveError banner.
  const persist = (p) => trackSave(p).then(() => true).catch(e => { console.error('[Persist] write failed:', e); setSaveError(true); return false; });

  // ─── Live employees sync ──────────────────────────────────────
  // Other devices' roster changes (archive, new hire, rate…) arrive live, so a
  // long-open tab never keeps working from a stale list. Unsaved local edits
  // are kept on top of the incoming server list.
  useEffect(() => {
    if (!user || isStaff || loading || !empBaseRef.current) return;
    let cancelled = false;
    const unsubscribe = subscribeToDoc('employees', (items) => {
      if (cancelled) return;
      if (!Array.isArray(items)) return;
      const server = items.map(migrateEmployee);
      const prev = employeesRef.current;
      let merged;
      try { merged = mergeEmployees(empBaseRef.current, prev, server); }
      catch { setSaveError(true); setDataLoadError('Employee edits conflict with another device. Your local draft is still shown. Review it before reloading.'); return; }
      empBaseRef.current = server;
      lastEmployeeCountRef.current = server.length;
      if (!sameEmployees(merged, prev)) setEmployees(merged);
    }, () => setDataLoadError('Employee sync failed. Reconnect and reload before making changes.'));
    return () => { cancelled = true; unsubscribe(); };
  }, [user, loading]);

  // ─── Live attendance sync (owner/manager only) ────────────────
  // Watch the staffRecords meta doc — it bumps on every write by any client.
  // When it changes, refetch and merge into local state so concurrent managers
  // see each other's attendance/schedule edits WITHOUT reloading. This client's
  // own unsaved (dirty) records are preserved on top of the server snapshot.
  // Staff are excluded: Firestore rules forbid them reading staffRecords.
  useEffect(() => {
    if (!user || !isOwner || loading || !scope.attendance || !dataLoadOkRef.current) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Release owner attendance only when its external subscription becomes inactive.
      if (isOwner) { setStaffRecords([]); setAttendanceRead({ uid: '', window: '', ready: false }); }
      return;
    }
    setAttendanceRead({ uid: '', window: attendanceWindowId, ready: false });
    let debounce = null;
    const reads = createLatestRead();
    const unsub = subscribeToChunkedMeta('staffRecords', () => {
      const isCurrent = reads.begin();
      clearTimeout(debounce);
      debounce = setTimeout(async () => {
        try {
          const server = await getFromFirestore('staffRecords', { window: attendanceWindow });
          if (!isCurrent() || !scopeRef.current.attendance) return;
          if (!Array.isArray(server)) throw new Error('Attendance could not be verified.');
          setAttendanceRead({ uid: user.uid, window: attendanceWindowId, ready: true });
          setStaffRecords(prev => {
            if (!isCurrent() || !scopeRef.current.attendance) return prev;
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
          if (isCurrent()) setDataLoadError('Attendance sync failed. Reconnect and reload before making changes.');
        }
      }, 400);
    }, () => {
      reads.begin();
      clearTimeout(debounce);
      setDataLoadError('Attendance sync failed. Reconnect and reload before making changes.');
    });
    return () => { reads.dispose(); clearTimeout(debounce); unsub(); };
  }, [user, isOwner, loading, scope.attendance, attendanceWindow, attendanceWindowId]);

  // ─── Import Transactions CSV ──────────────────────────────────
  async function importTransactions(parsedRows) {
    const { transactions: newTx, lineItems: newItems } = parseTransactionsCSV(parsedRows);
    if (!newTx.length) throw new Error('No valid transactions found in this CSV. Check the file format.');
    if (!user) throw new Error('You must be signed in to upload transactions.');

    // The explicit data-loss fix supersedes the old import implementation:
    // publish transactions and line items together and repair interrupted retries.
    const result = await trackSave(importSalesAtomically(newTx, newItems));
    const [serverTx, serverItems] = await Promise.all([getFromFirestore('transactions'), getFromFirestore('lineItems')]);
    startTransition(() => { setTransactions(serverTx); setLineItems(serverItems); });
    logAction(user.uid, user.email, user.displayName, 'csv_upload_transactions', '', { count: result.imported });
    return result.imported;
  }

  // ─── Import Legacy Attendance CSV (old app format) ──────────
  async function importLegacyAttendance(parsedRows) {
    const { staffRecords: rawRecords, scheduleEntries } = parseLegacyAttendanceCSV(parsedRows);
    const records = canonicalAttendanceNames(rawRecords, employees);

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

    // Single batched update — attendance records + schedule entries together
    let addedRecords = 0;
    let updatedRecords = 0;
    if (dirtyStaffKeysRef.current.size || forceFullStaffWriteRef.current) throw new Error('Finish saving attendance edits before importing another file.');
    const saved = await trackSave(updateSharedData('staffRecords', prev => {
      addedRecords = 0; updatedRecords = 0;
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
    }));
    // A later edit made while the import was running stays in the form.
    const dirty = new Set(dirtyStaffKeysRef.current);
    setStaffRecords(current => [...filterAttendanceWindow(saved, attendanceWindow).filter(row => !dirty.has(staffRecordKey(row))), ...current.filter(row => dirty.has(staffRecordKey(row)))]);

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
  async function importStaff(parsedRows) {
    const records = canonicalAttendanceNames(parseStaffCSV(parsedRows), employees);
    // Every imported row is a change this client owns for merge purposes.
    let addedCount = 0;
    let updatedCount = 0;
    if (dirtyStaffKeysRef.current.size || forceFullStaffWriteRef.current) throw new Error('Finish saving attendance edits before importing another file.');
    const saved = await trackSave(updateSharedData('staffRecords', prev => {
      addedCount = 0; updatedCount = 0;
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
    }));
    // A later edit made while the import was running stays in the form.
    const dirty = new Set(dirtyStaffKeysRef.current);
    setStaffRecords(current => [...filterAttendanceWindow(saved, attendanceWindow).filter(row => !dirty.has(staffRecordKey(row))), ...current.filter(row => dirty.has(staffRecordKey(row)))]);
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

  async function upsertEmployee(emp, original) {
    const id = emp.id || uid();
    const localBefore = employeesRef.current;
    const unsavedBaseline = empBaseRef.current;
    const baseline = original || localBefore.find(e => e.id === id);
    const merged = await trackSave(updateSharedData('employees', server => {
      const current = server.find(e => e.id === id);
      if (baseline && !current) throw new Error('This employee was deleted. Reload before editing.');
      if (!baseline && current) throw new Error('This employee already exists. Reload before retrying.');
      const next = baseline ? mergeEmployees([baseline], [{ ...baseline, ...emp, attendanceKey: getEmployeeMatchKey(baseline), id }], [migrateEmployee(current)])[0] : { ...emp, attendanceKey: getEmployeeMatchKey(emp), id };
      return current ? server.map(e => e.id === id ? next : e) : [...server, next];
    }));
    const savedEmployees = merged.map(migrateEmployee);
    const nextLocal = mergeEmployees(unsavedBaseline || localBefore, employeesRef.current, savedEmployees);
    empBaseRef.current = savedEmployees;
    setEmployees(nextLocal);
    if (user) logAction(user.uid, user.email, user.displayName, 'employee_edit', getEmployeeDisplayName(emp), { id });
    return true;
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
    const name = target ? getEmployeeDisplayName(target) : String(empId);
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

  async function addHoliday(dateStr, type) {
    const saved = await persist(putById('holidays', keyToDocId(dateStr), { date: dateStr, type }));
    if (saved && user) logAction(user.uid, user.email, user.displayName, 'holiday_add', `${dateStr} (${type})`, {});
    return saved;
  }

  async function removeHoliday(dateStr) {
    if (!await persist(deleteRecord('holidays', keyToDocId(dateStr)))) return false;
    // Also clear legacy per-employee holidayDays (employees state, persisted via
    // its own save effect)
    setEmployees(prev => prev.map(e => {
      if (!e.holidayDays || !e.holidayDays[dateStr]) return e;
      const hd = { ...e.holidayDays };
      delete hd[dateStr];
      return { ...e, holidayDays: hd };
    }));
    if (user) logAction(user.uid, user.email, user.displayName, 'holiday_remove', dateStr, {});
    return true;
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
      const entry = { id: uid(), rate: newRate, effectiveDate, note: note || '', createdAt: new Date().toISOString() };
      const history = [...(e.rateHistory || []), entry]
        .sort((a, b) => new Date(b.effectiveDate) - new Date(a.effectiveDate));
      return { ...e, rate: newRate, rateHistory: history };
    }));
  }

  // ── Per-record writes (state is driven by the live subscription) ──
  async function addExpense(entry) {
    const item = { ...entry, id: uid(), createdAt: new Date().toISOString() };
    const saved = await persist(putRecord('expenses', item));
    if (saved && user) logAction(user.uid, user.email, user.displayName, 'expense_add', '', { category: entry.category, amount: entry.amount });
    return saved;
  }

  async function deleteExpense(id) {
    const exp = expensesRef.current.find(e => e.id === id);
    const saved = await persist(deleteRecord('expenses', id, exp));
    if (saved && user && exp) logAction(user.uid, user.email, user.displayName, 'expense_delete', '', { category: exp.category, amount: exp.amount });
    return saved;
  }

  async function addIncomeEntry(entry) {
    const item = { ...entry, id: uid(), createdAt: new Date().toISOString() };
    const saved = await persist(putRecord('incomeEntries', item));
    if (saved && user) logAction(user.uid, user.email, user.displayName, 'income_add', '', { amount: entry.amount });
    return saved;
  }

  // Reconciliation invalidations and small edits share an atomic batch. For
  // larger imports/deletes invalidate first, so partial failure never leaves a
  // stale reconciliation appearing current.
  async function writeAccounting(ops, changes = []) {
    const invalidations = reconciliationInvalidations(changes, reconciliationsRef.current, new Date().toISOString())
      .map(record => ({ op: 'set', col: 'reconciliations', record }));
    const sources = { ledgerEntries: ledgerEntriesRef.current, chartOfAccounts: chartOfAccountsRef.current,
      reconciliations: reconciliationsRef.current, accountSettings: accountSettingsRef.current,
      expenses: expensesRef.current, incomeEntries: incomeEntriesRef.current };
    const prepared = [...invalidations, ...ops].map(op => ({ ...op,
      expected: op.expected || sources[op.col]?.find(record => record.id === (op.id ?? op.record?.id)),
    }));
    try { await trackSave(commitOps(prepared)); return true; }
    catch (error) { console.error('[Accounting] save failed:', error); setSaveError(true); throw error; }
  }

  async function saveLedgerRecord(item, original) {
    if (!item.excluded) {
      const error = validateManualEntry(item, chartOfAccountsRef.current);
      if (error) throw new Error(error);
    }
    const saved = await writeAccounting([{ op: 'set', col: 'ledgerEntries', record: item }], [{ before: original, after: item }]);
    if (saved && user) {
      const fields = ['date', 'type', 'amount', 'account', 'toAccount', 'category', 'categoryId', 'payee', 'description', 'status', 'excluded'];
      const snapshot = record => Object.fromEntries(fields.map(key => [key, record?.[key] ?? null]));
      logAction(user.uid, user.email, user.displayName, original ? 'ledger_edit' : 'ledger_add', item.payee || '', {
        id: item.id, before: original ? snapshot(original) : null, after: snapshot(item),
      });
    }
    return saved;
  }
  function addLedgerEntry(entry) {
    const now = new Date().toISOString();
    const byName = user?.displayName || user?.email || 'Unknown';
    const item = ledgerPatch({ id: uid() }, entry, chartOfAccountsRef.current,
      { createdAt: now, updatedAt: now, createdBy: byName, updatedBy: byName });
    return saveLedgerRecord(item, null);
  }
  function updateLedgerEntry(id, updates) {
    const cur = ledgerEntriesRef.current.find(e => e.id === id);
    if (!cur) return false;
    const item = ledgerPatch(cur, updates, chartOfAccountsRef.current,
      { updatedAt: new Date().toISOString(), updatedBy: user?.displayName || user?.email || 'Unknown' });
    return saveLedgerRecord(item, cur);
  }
  function deleteLedgerEntry(id) { return deleteLedgerEntries([id]); }
  async function deleteLedgerEntries(ids) {
    const selected = new Set(ids);
    const entries = ledgerEntriesRef.current.filter(e => selected.has(e.id));
    const saved = await writeAccounting(entries.map(e => ({ op: 'delete', col: 'ledgerEntries', id: e.id })),
      entries.map(before => ({ before, after: null })));
    if (saved && user) logAction(user.uid, user.email, user.displayName, 'ledger_bulk_delete', '', { count: entries.length });
    return saved;
  }
  async function clearAccountingData() {
    const entries = ledgerEntriesRef.current;
    const expenses = expensesRef.current;
    const income = incomeEntriesRef.current;
    const ops = [...entries.map(e => ({ op: 'delete', col: 'ledgerEntries', id: e.id })),
      ...expenses.map(e => ({ op: 'delete', col: 'expenses', id: e.id })),
      ...income.map(e => ({ op: 'delete', col: 'incomeEntries', id: e.id }))];
    const saved = await writeAccounting(ops, entries.map(before => ({ before, after: null })));
    if (!saved) throw new Error('Could not finish clearing accounting. Refresh to check which records remain before retrying.');
    if (user) logAction(user.uid, user.email, user.displayName, 'ledger_clear_all', '', { ledger: entries.length, expenses: expenses.length, income: income.length });
    return { ledger: entries.length, expenses: expenses.length, income: income.length };
  }
  async function bulkUpdateLedgerEntries(ids, updates) {
    const idSet = new Set(ids);
    const stamp = { updatedAt: new Date().toISOString(), updatedBy: user?.displayName || user?.email || 'Unknown' };
    const changes = ledgerEntriesRef.current.filter(e => idSet.has(e.id)).map(before => ({ before,
      after: ledgerPatch(before, before.type === 'transfer' && updates.category !== undefined ? {} : updates, chartOfAccountsRef.current, stamp) }));
    const saved = await writeAccounting(changes.map(c => ({ op: 'set', col: 'ledgerEntries', record: c.after })), changes);
    if (saved && user) logAction(user.uid, user.email, user.displayName, 'ledger_bulk_edit', '', { count: changes.length, updates });
    return saved;
  }
  async function importLedgerEntries(entries) {
    const now = new Date().toISOString();
    const byName = user?.displayName || user?.email || 'Unknown';
    const existing = new Set(ledgerEntriesRef.current.map(ledgerFingerprint));
    if (entries.some(e => existing.has(ledgerFingerprint(e)))) {
      throw new Error('This file contains transactions that already match your ledger. Review them before importing to avoid duplicates.');
    }
    const stamped = entries.map(e => ledgerPatch({ id: uid('imp') }, e, chartOfAccountsRef.current,
      { createdAt: now, updatedAt: now, createdBy: byName, updatedBy: byName }));
    const saved = await writeAccounting(stamped.map(record => ({ op: 'set', col: 'ledgerEntries', record })), stamped.map(after => ({ before: null, after })));
    if (!saved) throw new Error('Import was not confirmed. Refresh the ledger before retrying; a large import may have saved some rows.');
    if (user) logAction(user.uid, user.email, user.displayName, 'ledger_import', '', { count: stamped.length });
    return stamped.length;
  }

  async function importReviewedHistory(parsed, options) {
    try {
      const { importReviewedHistory: storeReviewedHistory } = await import('../lib/reviewedHistoryStore');
      const result = await storeReviewedHistory(parsed, { ...options, byName: user?.displayName || user?.email || 'Owner' });
      // Save errors remain visible until the failed operation is reviewed or retried.
      if (user) logAction(user.uid, user.email, user.displayName, 'ledger_reviewed_history_import', parsed.sourceId, result);
      return result;
    } catch (error) { setSaveError(true); throw error; }
  }

  async function groupRestaurantSales() {
    const { groupRestaurantSales: saveGrouping } = await import('../lib/salesCategoryStore');
    const result = await saveGrouping(user?.displayName || user?.email || 'Owner');
    if(user) logAction(user.uid,user.email,user.displayName,'restaurant_sales_grouped','',result);
    return result;
  }

  // ─── Account settings (starting balance) — per-record store ──
  async function saveAccountSettings(account, startingBalance, startingBalanceDate) {
    const amount = Number(startingBalance);
    if (!MONEY_ACCOUNTS.some(a => a.value === account) || String(startingBalance).trim() === '' || !Number.isFinite(amount)
      || Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001) throw new Error('Enter a valid opening balance with up to two decimal places.');
    if (!validEntryDate(startingBalanceDate)) throw new Error('Enter the opening balance date.');
    const first = ledgerEntriesRef.current.filter(e => !e.excluded && (e.account === account || (e.type === 'transfer' && e.toAccount === account)))
      .map(e => e.date).filter(validEntryDate).sort()[0];
    if (first && startingBalanceDate >= first) throw new Error('The opening balance must be dated before the first recorded transaction (' + first + ').');
    const now = new Date().toISOString();
    const ops = [{ op: 'set', col: 'accountSettings', record: { id: account, account, startingBalance: amount, startingBalanceDate, updatedAt: now } },
      ...reconciliationsRef.current.filter(r => r.account === account).map(r => ({ op: 'set', col: 'reconciliations', record: { ...r, invalidatedAt: now } }))];
    const saved = await writeAccounting(ops);
    if (saved && user) logAction(user.uid, user.email, user.displayName, 'account_settings', account, { startingBalance: amount, startingBalanceDate });
    return saved;
  }

  async function addReconciliation({ account, asOfDate, actualBalance, computedBalance, note }) {
    if (!MONEY_ACCOUNTS.some(a => a.value === account) || !validEntryDate(asOfDate)
      || String(actualBalance).trim() === '' || !Number.isFinite(Number(actualBalance)) || !Number.isFinite(Number(computedBalance))
      || Math.abs(Number(actualBalance) * 100 - Math.round(Number(actualBalance) * 100)) > 0.000001) throw new Error('Enter a valid statement date and ending balance.');
    const now = new Date().toISOString();
    const variance = Math.round((Number(computedBalance) - Number(actualBalance)) * 100) / 100;
    const saved = await writeAccounting([{ op: 'set', col: 'reconciliations', record: { id: uid('rec'), account, asOfDate,
      actualBalance: Number(actualBalance), computedBalance: Number(computedBalance), variance, note: note || '',
      createdAt: now, createdBy: user?.displayName || user?.email || 'Unknown' } }]);
    if (saved && user) logAction(user.uid, user.email, user.displayName, 'reconcile', account, { asOfDate, variance });
    return saved;
  }

  function validateCategory(entry, id) {
    if (!entry.name?.trim()) throw new Error('Enter a category name.');
    if (chartOfAccountsRef.current.some(a => a.id !== id && a.name.trim().toLowerCase() === entry.name.trim().toLowerCase())) throw new Error('A category with this name already exists.');
  }
  async function addAccount(entry) {
    validateCategory(entry);
    const saved = await writeAccounting([{ op: 'set', col: 'chartOfAccounts', record: { ...entry, name: entry.name.trim(), id: uid('acc') } }]);
    if (saved && user) logAction(user.uid, user.email, user.displayName, 'account_add', entry.name, { type: entry.type });
    return saved;
  }
  async function updateAccount(id, updates) {
    const cur = chartOfAccountsRef.current.find(a => a.id === id);
    if (!cur) return false;
    const next = { ...cur, ...updates, id };
    validateCategory(next, id);
    const ops = [{ op: 'set', col: 'chartOfAccounts', record: next }];
    // Anchor older name-only records before a rename, preserving report history.
    if (cur.name !== next.name) for (const e of ledgerEntriesRef.current) {
      if (e.categoryId === id || (!e.categoryId && e.category === cur.name)) ops.push({ op: 'set', col: 'ledgerEntries', record: { ...e, category: next.name, categoryId: id } });
    }
    const saved = await writeAccounting(ops);
    if (saved && user) logAction(user.uid, user.email, user.displayName, 'account_edit', next.name, { id, before: cur, after: next });
    return saved;
  }
  async function deleteAccount(id) {
    const acc = chartOfAccountsRef.current.find(a => a.id === id);
    if (!acc) return false;
    const used = ledgerEntriesRef.current.some(e => e.categoryId === id || (!e.categoryId && e.category === acc.name));
    // Used categories are archived so no historical transaction is orphaned.
    const saved = await writeAccounting([used ? { op: 'set', col: 'chartOfAccounts', record: { ...acc, archived: true } } : { op: 'delete', col: 'chartOfAccounts', id }]);
    if (saved && user) logAction(user.uid, user.email, user.displayName, used ? 'account_archive' : 'account_delete', acc.name, { id });
    return saved;
  }
  async function resetAccounts() {
    // Add missing suggestions only. Replacing used definitions changes history.
    const existing = chartOfAccountsRef.current;
    const missing = DEFAULT_ACCOUNTS.filter(a => !existing.some(e => e.id === a.id || e.name.toLowerCase() === a.name.toLowerCase()));
    return writeAccounting(missing.map(record => ({ op: 'set', col: 'chartOfAccounts', record })));
  }

  async function deleteIncomeEntry(id) {
    const entry = incomeEntriesRef.current.find(e => e.id === id);
    const saved = await persist(deleteRecord('incomeEntries', id, entry));
    if (saved && user && entry) logAction(user.uid, user.email, user.displayName, 'income_delete', '', { category: entry.category, amount: entry.amount });
    return saved;
  }

  // ─── Pricelist (per-record store) ─────────────────────────
  async function addPricelistItem(entry) {
    const item = { ...entry, id: uid(), createdAt: new Date().toISOString() };
    const saved = await persist(putRecord('pricelist', item));
    if (saved && user) logAction(user.uid, user.email, user.displayName, 'pricelist_add', entry.name || '', { id: item.id });
    return saved;
  }

  async function updatePricelistItem(id, updates, original) {
    const cur = original || pricelistRef.current.find(p => p.id === id);
    if (!cur) return;
    const saved = await persist(patchRecord('pricelist', cur, updates));
    if (saved && user) logAction(user.uid, user.email, user.displayName, 'pricelist_edit', updates.name || '', { id });
    return saved;
  }

  async function deletePricelistItem(id) {
    const item = pricelistRef.current.find(p => p.id === id);
    const saved = await persist(deleteRecord('pricelist', id, item));
    if (saved && user && item) logAction(user.uid, user.email, user.displayName, 'pricelist_delete', item.name || '', { id });
    return saved;
  }

  // ─── Stock Items (per-record store) ───────────────────────
  async function addStockItem(entry) {
    const item = { ...entry, id: uid(), currentStock: entry.currentStock || 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    const saved = await persist(putRecord('stockItems', item));
    if (saved && user) logAction(user.uid, user.email, user.displayName, 'stock_item_add', entry.name || '', { id: item.id });
    return saved;
  }

  async function updateStockItem(id, updates, original) {
    const cur = original || stockItemsRef.current.find(s => s.id === id);
    if (!cur) return;
    const saved = await persist(patchRecord('stockItems', cur, { ...updates, updatedAt: new Date().toISOString() }));
    if (saved && user) logAction(user.uid, user.email, user.displayName, 'stock_item_edit', updates.name || '', { id });
    return saved;
  }

  function deleteStockItem(id) {
    const item = stockItemsRef.current.find(s => s.id === id);
    if (!item) return Promise.resolve(false);
    return persist(patchRecord('stockItems', item, { archived: true, updatedAt: new Date().toISOString() }));
  }

  function addStockLog(entry) {
    const log = { ...entry, id: uid(), createdBy: user?.displayName || user?.email || 'Unknown', createdAt: new Date().toISOString() };
    return persist(changeStock(log));
  }
  function deleteStockLog(id) {
    const log = stockLogsRef.current.find(row => row.id === id);
    return log ? persist(changeStock(log, true)) : Promise.resolve(false);
  }

  // ─── Recipes / Costing (per-record store) ─────────────────
  async function addRecipe(entry) {
    const item = { ...entry, id: uid(), createdAt: new Date().toISOString() };
    const saved = await persist(putRecord('recipes', item));
    if (saved && user) logAction(user.uid, user.email, user.displayName, 'recipe_add', entry.name || '', { id: item.id });
    return saved;
  }
  async function updateRecipe(id, updates, original) {
    const cur = original || recipesRef.current.find(r => r.id === id);
    if (!cur) return;
    const saved = await persist(patchRecord('recipes', cur, updates));
    if (saved && user) logAction(user.uid, user.email, user.displayName, 'recipe_edit', updates.name || '', { id });
    return saved;
  }
  async function deleteRecipe(id) {
    const item = recipesRef.current.find(r => r.id === id);
    const saved = await persist(deleteRecord('recipes', id, item));
    if (saved && user && item) logAction(user.uid, user.email, user.displayName, 'recipe_delete', item.name || '', { id });
    return saved;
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
  async function approveOT(key)    {
    const saved = await persist(putById('otApprovals', keyToDocId(key), { key, status: 'approved' }));
    if (saved && user) { const nameKey = key.substring(0, key.lastIndexOf('_')); const emp = employeesRef.current.find(e => getEmployeeMatchKey(e) === nameKey); logAction(user.uid, user.email, user.displayName, 'ot_approve', emp ? getEmployeeDisplayName(emp) : nameKey, { key }); }
    return saved;
  }
  async function rejectOT(key)     {
    const saved = await persist(putById('otApprovals', keyToDocId(key), { key, status: 'rejected' }));
    if (saved && user) { const nameKey = key.substring(0, key.lastIndexOf('_')); const emp = employeesRef.current.find(e => getEmployeeMatchKey(e) === nameKey); logAction(user.uid, user.email, user.displayName, 'ot_reject', emp ? getEmployeeDisplayName(emp) : nameKey, { key }); }
    return saved;
  }
  async function unsetOT(key)      {
    const saved = await persist(deleteRecord('otApprovals', keyToDocId(key)));
    if (saved && user) { const nameKey = key.substring(0, key.lastIndexOf('_')); const emp = employeesRef.current.find(e => getEmployeeMatchKey(e) === nameKey); logAction(user.uid, user.email, user.displayName, 'ot_unset', emp ? getEmployeeDisplayName(emp) : nameKey, { key }); }
    return saved;
  }
  async function forgiveLate(key)  {
    const saved = await persist(putById('lateForgivenKeys', keyToDocId(key), { key }));
    if (saved && user) { const nameKey = key.substring(0, key.lastIndexOf('_')); const emp = employeesRef.current.find(e => getEmployeeMatchKey(e) === nameKey); logAction(user.uid, user.email, user.displayName, 'late_forgive', emp ? getEmployeeDisplayName(emp) : nameKey, { key }); }
    return saved;
  }
  async function unforgiveLate(key){
    const saved = await persist(deleteRecord('lateForgivenKeys', keyToDocId(key)));
    if (saved && user) { const nameKey = key.substring(0, key.lastIndexOf('_')); const emp = employeesRef.current.find(e => getEmployeeMatchKey(e) === nameKey); logAction(user.uid, user.email, user.displayName, 'late_unforgive', emp ? getEmployeeDisplayName(emp) : nameKey, { key }); }
    return saved;
  }

  const scManualMinutes = useMemo(() => readSCMinutes(scMinuteRows, employees), [scMinuteRows, employees]);
  async function saveSCMinutes(minutes, clear = false, period) {
    const existing = scMinuteRows;
    const desired = clear ? [] : Object.entries(minutes).map(([date, values]) => ({ id: date, date, minutes: { ...(existing.find(row => row.id === date)?.minutes || {}), ...encodeSCMinutes(values, employeesRef.current) } }));
    if (clear && (!validEntryDate(period?.start) || !validEntryDate(period?.end))) throw new Error('Select the period whose SC minutes you want to clear.');
    if (!clear && desired.length === 0) throw new Error('No valid SC minutes were found. Current saved minutes were kept.');
    for (const row of desired) {
      if (!validEntryDate(row.date) || !row.minutes || Object.values(row.minutes).some(value => !Number.isFinite(value) || value < 0 || value > 1440)) throw new Error('Invalid service-charge minutes. Current records were kept.');
    }
    const ops = clear ? existing.filter(row => row.date >= period.start && row.date <= period.end).map(row => ({ op: 'delete', col: 'scManualMinutes', id: row.id, expected: row }))
      : desired.map(record => ({ op: 'set', col: 'scManualMinutes', record, expected: existing.find(row => row.id === record.id) }));
    await trackSave(commitOps(ops));
    return true;
  }
  async function publishPayslips(rows, start, end, periodLabel) {
    if (!validEntryDate(start) || !validEntryDate(end) || start > end) throw new Error('Select a valid payroll period.');
    const records = rows.map(ep => {
      if (!ep.emp?.id || !Number.isFinite(ep.netSalary)) throw new Error('Payroll is incomplete. Review it before publishing.');
      const id = keyToDocId(`${ep.emp.id}_${start}_${end}`);
      // Freeze the exact owner calculation shown in the payslip, including SC,
      // approved OT and historical rates. No email or accounting payment is sent.
      const record = JSON.parse(JSON.stringify({ id, employeeId: String(ep.emp.id), start, end, periodLabel, ep,
        publishedAt: new Date().toISOString(), publishedBy: user.uid }));
      return { op: 'set', col: 'publishedPayslips', record };
    });
    const existing = await Promise.all(records.map(item => readRecord('publishedPayslips', item.record.id)));
    records.forEach((item, index) => { if (existing[index]) item.expected = existing[index]; });
    await trackSave(commitOps(records));
    if (user) logAction(user.uid, user.email, user.displayName, 'payslips_published', '', { start, end, count: records.length });
    return true;
  }
  useEffect(() => {
    if (!isStaff || !employeeId || !user || !scope.payslips) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Release private payslip snapshots when the staff page subscription is inactive.
      if (isStaff) { setPublishedPayslips([]); setPayslipsHasMore(false); setPayslipsRead({ uid: '', ready: false }); }
      return;
    }
    let cancelled = false;
    import('../lib/staffService').then(({ subscribePayslips }) => {
      if (cancelled) return;
      cleanup = subscribePayslips(employeeId, (rows, pageInfo) => {
        if (cancelled || userRef.current?.uid !== user.uid || !scopeRef.current.payslips) return;
        setPublishedPayslips(rows); setPayslipsHasMore(!!pageInfo?.hasMore); setPayslipsRead({ uid: user.uid, ready: true });
      }, () => { if (!cancelled && userRef.current?.uid === user.uid && scopeRef.current.payslips) setDataLoadError('Payslips could not be loaded. Reconnect and reload.'); }, { max: payslipLimit });
    });
    let cleanup;
    return () => { cancelled = true; cleanup?.(); };
  }, [isStaff, employeeId, user, scope.payslips, payslipLimit]);

  // ─── Staff employee resolution ─────────────────────────────────
  const staffEmployee = useMemo(
    () => (isStaff ? employees.find(e => e.id === employeeId) : null),
    [isStaff, employees, employeeId]
  );
  const staffName = getEmployeeMatchKey(staffEmployee);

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

  // ─── Write guards for staff ────────────────────────────────────
  function guard(fn) {
    return (...args) => {
      if (!isOwner || roleLoading) throw new Error('Only an authorized owner can change shared records.');
      assertWritesReady();
      if (fn === publishPayslips && txLoading) throw new Error('Sales are refreshing. Wait for current service-charge totals before publishing payroll.');
      return fn(...args);
    };
  }

  function guardedImportTransactions(...args) {
    if (!isOwner || roleLoading) throw new Error('Only an authorized owner can change shared records.');
    assertWritesReady();
    if (importReadRef.current) throw new Error('A sales import is already running. Wait for it to finish.');
    const epoch = sessionEpochRef.current;
    const run = { epoch }; importReadRef.current = run; salesRevisionRef.current++;
    return trackSave((async () => {
      try {
        const result = await importTransactions(...args);
        const current = () => epoch === sessionEpochRef.current && scopeRef.current.sales && importReadRef.current === run;
        if (!current()) return result;
        await reconcileImportedSales({
          read: readVerifiedSalesSnapshot,
          isCurrent: () => epoch === sessionEpochRef.current && scopeRef.current.sales,
          getRevision: () => salesRevisionRef.current,
          publish: (snapshot, canApply) => {
            setTransactionsState(previous => canApply() ? snapshot.transactions : previous);
            setLineItemsState(previous => canApply() ? snapshot.lineItems : previous);
            setSalesRead({ uid: user.uid, ready: true }); setTxLoading(false);
          },
        });
        return result;
      } finally { if (importReadRef.current === run) importReadRef.current = null; }
    })());
  }

  // Staff can only update their own record
  function guardedUpdateStaffRecord(staff, inDate, updates) {
    return guard(updateStaffRecord)(staff, inDate, updates);
  }

  // Staff can only update their own employee profile
  function guardedUpsertEmployee(emp, original) {
    return guard(upsertEmployee)(emp, original);
  }

  return (
    <AppContext.Provider value={{
      transactions: filteredTransactions, lineItems: filteredLineItems,
      staffRecords: filteredStaffRecords, employees: filteredEmployees, activeEmployees,
      expenses: filteredExpenses, incomeEntries: filteredIncomeEntries,
      otApprovals: filteredOtApprovals, lateForgivenKeys: filteredLateForgivenKeys,
      sessionVerified: !!user && verifiedUid === user.uid,
      loading: loading || (!!role && routeLoading), routeLoading, dataLoadError: dataLoadError || (maintenance ? 'A verified backup or restore is in progress. Saving is temporarily paused.' : '') || accountingRead.error || (!online ? 'You are offline. Saving is blocked to protect your current records. Reconnect and reload.' : ''), accountingLoading: loading || (scope.key.startsWith('accounting') && !recordsReady),
      accountingError: accountingRead.uid === user?.uid ? accountingRead.error : '', txLoading, saveError, dismissSaveErrors: () => { acknowledgeSaveErrors(); setSaveError(false); }, sharedDateStart, sharedDateEnd, setSharedDateStart, setSharedDateEnd,
      scDistribution, setSCDistribution, scManualMinutes, saveSCMinutes: guard(saveSCMinutes),
      publishedPayslips, payslipsHasMore,
      loadMorePayslips: () => setPayslipLimit(value => value + 25), publishPayslips: guard(publishPayslips),
      clearStaffData: guard(clearStaffData),
      importTransactions: guardedImportTransactions,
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
      addStockLog: guard(addStockLog),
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
      importReviewedHistory: guard(importReviewedHistory),
      groupRestaurantSales: guard(groupRestaurantSales),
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
