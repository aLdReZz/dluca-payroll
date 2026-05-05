import React, { createContext, useContext, useState, useEffect, useRef, startTransition } from 'react';
import { parseTransactionsCSV, parseStaffCSV, parseLegacyAttendanceCSV } from '../lib/utils';
import { getFromFirestore, saveToFirestore, appendToFirestore } from '../lib/firestoreService';
import { useAuth } from './AuthContext';

const AppContext = createContext(null);

// ─── Module-level constants (created once, never re-instantiated) ─────────────
const defaultSchedule = {
  Mon: { isOff: true, in: '', out: '' }, Tue: { isOff: true, in: '', out: '' },
  Wed: { isOff: true, in: '', out: '' }, Thu: { isOff: true, in: '', out: '' },
  Fri: { isOff: true, in: '', out: '' }, Sat: { isOff: true, in: '', out: '' },
  Sun: { isOff: true, in: '', out: '' },
};
const makeRateHistory = (rate) => [{ rate, effectiveDate: '2026-01-01', note: 'Starting rate', createdAt: new Date().toISOString() }];
const DEFAULT_EMPLOYEES = [
  { id: '1', name: 'Yuri',    role: 'Barista',          rate: 53.12, schedule: defaultSchedule, rateHistory: makeRateHistory(53.12) },
  { id: '2', name: 'Anthony', role: 'Barista',          rate: 50.00, schedule: defaultSchedule, rateHistory: makeRateHistory(50.00) },
  { id: '3', name: 'Jorieza', role: 'Server',           rate: 53.00, schedule: defaultSchedule, rateHistory: makeRateHistory(53.00) },
  { id: '4', name: 'Jiee',    role: 'Server',           rate: 50.00, schedule: defaultSchedule, rateHistory: makeRateHistory(50.00) },
  { id: '5', name: 'Randy',   role: 'Kitchen Staff',    rate: 50.00, schedule: defaultSchedule, rateHistory: makeRateHistory(50.00) },
  { id: '6', name: 'Donnel',  role: 'Kitchen Staff',    rate: 53.00, schedule: defaultSchedule, rateHistory: makeRateHistory(53.00) },
  { id: '7', name: 'Lance',   role: 'Assistant Baker',  rate: 50.00, schedule: defaultSchedule, rateHistory: makeRateHistory(50.00) },
  { id: '8', name: 'Paul',    role: 'Sanitation Staff', rate: 50.00, schedule: defaultSchedule, rateHistory: makeRateHistory(50.00) },
];

export function AppProvider({ children }) {
  const [transactions, setTransactions]         = useState([]);
  const [lineItems, setLineItems]               = useState([]);
  const [staffRecords, setStaffRecords]         = useState([]);
  const [expenses, setExpenses]                 = useState([]);
  const [incomeEntries, setIncomeEntries]       = useState([]);
  const [otApprovals, setOtApprovals]           = useState({});
  const [lateForgivenKeys, setLateForgivenKeys] = useState([]);
  const [loading, setLoading]                   = useState(true);
  const [sharedDateStart, setSharedDateStart]   = useState('');
  const [sharedDateEnd, setSharedDateEnd]       = useState('');


  const [employees, setEmployees] = useState(DEFAULT_EMPLOYEES);

  const { user } = useAuth();
  const [hasSynced, setHasSynced] = useState(false);
  const syncingRef  = useRef(false);
  const loadingRef  = useRef(true); // blocks write effects during initial Firestore load

  // ─── Load all data from Firestore on login ───────────────────
  useEffect(() => {
    if (!user) {
      setHasSynced(false);
      setLoading(true);
      loadingRef.current = true;
      syncingRef.current = false;
      // Reset all state on sign-out
      setTransactions([]); setLineItems([]); setStaffRecords([]);
      setEmployees(DEFAULT_EMPLOYEES); setExpenses([]); setIncomeEntries([]);
      setOtApprovals({}); setLateForgivenKeys([]);
      return;
    }
    if (syncingRef.current) return;
    syncingRef.current = true;

    async function loadFromFirestore() {
      loadingRef.current = true;
      setLoading(true);
      try {
        const empData = await getFromFirestore('employees');

        if (empData === null) {
          // First run — seed Firestore with default employees
          await saveToFirestore('employees', DEFAULT_EMPLOYEES);
          setEmployees(DEFAULT_EMPLOYEES);
        } else {
          // Migrate: ensure rateHistory exists on every employee
          const migratedEmp = empData.map(emp => ({
            ...emp,
            schedule: emp.schedule || defaultSchedule,
            rateHistory: emp.rateHistory || [{ rate: emp.rate || 0, effectiveDate: '2026-01-01', note: 'Starting rate', createdAt: new Date().toISOString() }],
          }));
          setEmployees(migratedEmp);

          // Load everything else in parallel
          const [staffData, txData, liData, expData, incData, otData, lfData] = await Promise.all([
            getFromFirestore('staffRecords'),
            getFromFirestore('transactions'),
            getFromFirestore('lineItems'),
            getFromFirestore('expenses'),
            getFromFirestore('incomeEntries'),
            getFromFirestore('otApprovals'),
            getFromFirestore('lateForgivenKeys'),
          ]);

          if (staffData?.length)  setStaffRecords(staffData);
          if (txData?.length)     startTransition(() => setTransactions(txData));
          if (liData?.length)     startTransition(() => setLineItems(liData));
          if (expData?.length)    setExpenses(expData);
          if (incData?.length)    setIncomeEntries(incData);
          if (otData && typeof otData === 'object' && !Array.isArray(otData)) setOtApprovals(otData);
          if (lfData?.length)     setLateForgivenKeys(lfData);
        }
      } catch (err) {
        console.error('[Firestore] Failed to load app data:', err);
      } finally {
        loadingRef.current = false;
        setLoading(false);
        // Small delay so state commits before write effects can fire
        setTimeout(() => { setHasSynced(true); syncingRef.current = false; }, 100);
      }
    }
    loadFromFirestore();
  }, [user]);

  // ─── Write to Firestore on state change (after initial load only) ──
  // transactions + lineItems are excluded — written directly via importTransactions
  useEffect(() => { if (hasSynced && user && !loadingRef.current) saveToFirestore('staffRecords',     staffRecords);    }, [staffRecords,     user, hasSynced]);
  useEffect(() => { if (hasSynced && user && !loadingRef.current) saveToFirestore('employees',        employees);       }, [employees,        user, hasSynced]);
  useEffect(() => { if (hasSynced && user && !loadingRef.current) saveToFirestore('expenses',         expenses);        }, [expenses,         user, hasSynced]);
  useEffect(() => { if (hasSynced && user && !loadingRef.current) saveToFirestore('incomeEntries',    incomeEntries);   }, [incomeEntries,    user, hasSynced]);
  useEffect(() => { if (hasSynced && user && !loadingRef.current) saveToFirestore('otApprovals',      otApprovals);     }, [otApprovals,      user, hasSynced]);
  useEffect(() => { if (hasSynced && user && !loadingRef.current) saveToFirestore('lateForgivenKeys', lateForgivenKeys); }, [lateForgivenKeys, user, hasSynced]);

  // ─── Import Transactions CSV ──────────────────────────────────
  async function importTransactions(parsedRows) {
    const { transactions: newTx, lineItems: newItems } = parseTransactionsCSV(parsedRows);
    if (!newTx.length) throw new Error('No valid transactions found in this CSV. Check the file format.');
    if (!user) throw new Error('You must be signed in to upload transactions.');

    // Deduplicate against in-memory state (instant — no Firestore read)
    const existingTxIds = new Set(transactions.map(t => t.id));
    const freshTx    = newTx.filter(t => !existingTxIds.has(t.id));
    const freshItems = newItems.filter(i => !existingTxIds.has(i.txId));

    if (!freshTx.length) return 0;

    // Append only new items to Firestore (no full rewrite)
    // These operate on different collections so they run in parallel
    await Promise.all([
      appendToFirestore('transactions', transactions.length, freshTx.map(({ items, ...rest }) => rest)),
      appendToFirestore('lineItems', lineItems.length, freshItems),
    ]);

    // Update local state
    startTransition(() => {
      setTransactions(prev => [...prev, ...freshTx]);
      setLineItems(prev => [...prev, ...freshItems]);
    });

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
      const emp = employees.find(e => e.name.toLowerCase() === se.empName.toLowerCase());
      if (emp) {
        const key = `__sched__${emp.id}__${se.weekStart}`;
        schedEntries.push({ _schedKey: key, empId: emp.id, weekStart: se.weekStart, schedule: se.schedule, _isSchedule: true });
        matchedNames.add(emp.name);
      } else {
        unmatchedNames.add(se.empName);
      }
    }

    // Single batched update — attendance records + schedule entries together
    let addedRecords = 0;
    setStaffRecords(prev => {
      const existingKeys = new Set(prev.map(r => r._schedKey || `${r.staff}_${r.inDate}`));
      const freshRecords = records.filter(r => !existingKeys.has(`${r.staff}_${r.inDate}`));
      const freshScheds  = schedEntries.filter(s => !existingKeys.has(s._schedKey));
      addedRecords = freshRecords.length;
      return [...prev, ...freshRecords, ...freshScheds];
    });

    return {
      addedRecords,
      addedScheds: schedEntries.length,
      matchedNames: Array.from(matchedNames),
      unmatchedNames: Array.from(unmatchedNames),
    };
  }

  function clearStaffData() {
    setStaffRecords([]);
    setEmployees(prev => prev.map(e => ({ ...e, schedule: defaultSchedule })));
    saveToFirestore('staffRecords', []);
  }

  // ─── Import Staff CSV ─────────────────────────────────────────
  function importStaff(parsedRows) {
    const records = parseStaffCSV(parsedRows);
    let addedCount = 0;
    setStaffRecords(prev => {
      const existingKeys = new Set(prev.map(r => `${r.staff}_${r.inDate}`));
      const fresh = records.filter(r => !existingKeys.has(`${r.staff}_${r.inDate}`));
      addedCount = fresh.length;
      return [...prev, ...fresh];
    });
    return addedCount;
  }

  function updateStaffRecord(staff, inDate, updates) {
    setStaffRecords(prev => {
      const idx = prev.findIndex(r => r.staff === staff && r.inDate === inDate);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], ...updates };
        return next;
      }
      return [...prev, { staff, inDate, ...updates }];
    });
  }

  function upsertEmployee(emp) {
    setEmployees(prev => {
      const idx = prev.findIndex(e => e.id === emp.id);
      if (idx >= 0) { const next = [...prev]; next[idx] = emp; return next; }
      return [...prev, { ...emp, id: emp.id || Date.now().toString() }];
    });
  }

  function updateEmployeeSchedule(id, schedule) {
    setEmployees(prev => prev.map(e => e.id === id ? { ...e, schedule } : e));
  }

  function saveWeekSchedule(empId, weekStart, schedule) {
    const key = `__sched__${empId}__${weekStart}`;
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

  function deleteEmployee(id) {
    setEmployees(prev => prev.filter(e => e.id !== id));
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

  function addExpense(entry) {
    setExpenses(prev => [{ ...entry, id: Date.now().toString(), createdAt: new Date().toISOString() }, ...prev]);
  }

  function deleteExpense(id) {
    setExpenses(prev => prev.filter(e => e.id !== id));
  }

  function addIncomeEntry(entry) {
    setIncomeEntries(prev => [{ ...entry, id: Date.now().toString(), createdAt: new Date().toISOString() }, ...prev]);
  }

  function addAdjustment(empId, adjustment) {
    setEmployees(prev => prev.map(e => {
      if (e.id !== empId) return e;
      const adj = { ...adjustment, id: Date.now().toString(), createdAt: new Date().toISOString() };
      return { ...e, adjustments: [...(e.adjustments || []), adj] };
    }));
  }

  function removeAdjustment(empId, adjId) {
    setEmployees(prev => prev.map(e => {
      if (e.id !== empId) return e;
      return { ...e, adjustments: (e.adjustments || []).filter(a => a.id !== adjId) };
    }));
  }

  function approveOT(key)    { setOtApprovals(prev => ({ ...prev, [key]: 'approved' })); }
  function rejectOT(key)     { setOtApprovals(prev => ({ ...prev, [key]: 'rejected' })); }
  function unsetOT(key)      { setOtApprovals(prev => { const n={...prev}; delete n[key]; return n; }); }
  function forgiveLate(key)  { setLateForgivenKeys(prev => [...new Set([...prev, key])]); }
  function unforgiveLate(key){ setLateForgivenKeys(prev => prev.filter(k => k !== key)); }

  return (
    <AppContext.Provider value={{
      transactions, lineItems, staffRecords, employees, expenses, incomeEntries,
      otApprovals, lateForgivenKeys, loading, sharedDateStart, sharedDateEnd, setSharedDateStart, setSharedDateEnd,
      clearStaffData, importTransactions, importLegacyAttendance, importStaff, updateStaffRecord,
      upsertEmployee, deleteEmployee, updateEmployeeSchedule, updateEmployeeRate,
      saveWeekSchedule, getWeekSchedule,
      addExpense, deleteExpense, addIncomeEntry,
      addAdjustment, removeAdjustment,
      approveOT, rejectOT, unsetOT, forgiveLate, unforgiveLate,
    }}>
      {children}
    </AppContext.Provider>
  );
}

export const useApp = () => useContext(AppContext);
