import React, { createContext, useContext, useState, useEffect, useRef, useCallback, startTransition } from 'react';
import { db } from '../lib/db';
import { parseTransactionsCSV, parseStaffCSV } from '../lib/utils';
import { getFromFirestore, saveToFirestore, appendToFirestore } from '../lib/firestoreService';
import { cacheGet, cacheSet } from '../lib/cache';
import { useAuth } from './AuthContext';

const AppContext = createContext(null);

export function AppProvider({ children }) {
  const [transactions, setTransactions] = useState([]);  // loaded from Firestore on auth
  const [lineItems, setLineItems]       = useState([]);  // loaded from Firestore on auth
  const [staffRecords, setStaffRecords] = useState([]); // loaded from Firestore on auth
  const defaultSchedule = {
    Mon: { isOff: true, in: '', out: '' },
    Tue: { isOff: true, in: '', out: '' },
    Wed: { isOff: true, in: '', out: '' },
    Thu: { isOff: true, in: '', out: '' },
    Fri: { isOff: true, in: '', out: '' },
    Sat: { isOff: true, in: '', out: '' },
    Sun: { isOff: true, in: '', out: '' },
  };

  const makeRateHistory = (rate) => [{
    rate,
    effectiveDate: '2026-01-01',
    note: 'Starting rate',
    createdAt: new Date().toISOString(),
  }];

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

  const [employees, setEmployees] = useState(() => {
    const saved = db.get('employees', []);
    if (saved.length > 0) {
      return saved.map(emp => ({
        ...emp,
        schedule: emp.schedule || defaultSchedule,
        // Migrate: add rateHistory if missing
        rateHistory: emp.rateHistory || [{
          rate: emp.rate || 0,
          effectiveDate: '2026-01-01',
          note: 'Starting rate',
          createdAt: new Date().toISOString(),
        }],
      }));
    }
    return DEFAULT_EMPLOYEES;
  });
  const [expenses, setExpenses]           = useState(() => db.get('expenses', []));
  const [incomeEntries, setIncomeEntries] = useState(() => db.get('incomeEntries', []));
  // key: `${staffName}_${dateStr}` → 'pending'|'approved'|'rejected'
  const [otApprovals, setOtApprovals]       = useState(() => db.get('otApprovals', {}));
  // array of `${staffName}_${dateStr}` for forgiven late deductions
  const [lateForgivenKeys, setLateForgivenKeys] = useState(() => db.get('lateForgivenKeys', []));

  // ─── Auth-aware cloud sync ───
  const { user } = useAuth();
  // Use state (not ref) so Firestore write effects re-run once sync is confirmed
  const [hasSynced, setHasSynced] = useState(false);
  const syncingRef = useRef(false);      // prevent double-syncs
  const cloudLoadingRef = useRef(false); // true WHILE loading from Firestore — blocks write-back

  // ─── Sync from Firestore whenever a user signs in ───
  useEffect(() => {
    if (!user) { setHasSynced(false); syncingRef.current = false; return; }
    if (syncingRef.current) return; // already syncing
    syncingRef.current = true;

    async function syncFromCloud() {
      cloudLoadingRef.current = true; // block write-back effects during load

      // ── STEP 1: Serve cached data instantly (stale-while-revalidate) ──
      // IndexedDB reads are synchronous-fast (~1-5ms). This lets the UI
      // render immediately on refresh without waiting for Firestore.
      const [cachedTx, cachedLi, cachedStaff, cachedEmp, cachedExp, cachedInc, cachedOt, cachedLf] =
        await Promise.all([
          cacheGet('transactions'),
          cacheGet('lineItems'),
          cacheGet('staffRecords'),
          cacheGet('employees'),
          cacheGet('expenses'),
          cacheGet('incomeEntries'),
          cacheGet('otApprovals'),
          cacheGet('lateForgivenKeys'),
        ]);

      // Apply cached data immediately so UI is usable right away
      if (cachedTx?.length)                     setTransactions(cachedTx);
      if (cachedLi?.length)                     setLineItems(cachedLi);
      if (cachedStaff?.length)                  setStaffRecords(cachedStaff);
      if (cachedEmp?.length)                    setEmployees(cachedEmp);
      if (cachedExp?.length)                    setExpenses(cachedExp);
      if (cachedInc?.length)                    setIncomeEntries(cachedInc);
      if (cachedOt && Object.keys(cachedOt).length) setOtApprovals(cachedOt);
      if (cachedLf?.length)                     setLateForgivenKeys(cachedLf);

      const hasCachedData = !!(cachedTx?.length || cachedEmp?.length);
      if (hasCachedData) {
        // Unblock UI immediately — Firestore sync continues in background
        cloudLoadingRef.current = false;
        setHasSynced(true);
      }

      // ── STEP 2: Background sync from Firestore ──
      try {
        const empData = await getFromFirestore('employees');

        if (empData === null) {
          // ── First time ever: push all localStorage data up to Firestore ──
          console.log('[Firestore] First run — migrating localStorage to cloud...');
          await Promise.all([
            saveToFirestore('employees',        db.get('employees', [])),
            saveToFirestore('staffRecords',     db.get('staffRecords', [])),
            saveToFirestore('transactions',     db.get('transactions', [])),
            saveToFirestore('lineItems',        db.get('lineItems', [])),
            saveToFirestore('expenses',         db.get('expenses', [])),
            saveToFirestore('incomeEntries',    db.get('incomeEntries', [])),
            saveToFirestore('otApprovals',      db.get('otApprovals', {})),
            saveToFirestore('lateForgivenKeys', db.get('lateForgivenKeys', [])),
          ]);
          console.log('[Firestore] Migration complete ✓');
        } else {
          // ── Fetch all fresh data from Firestore ──
          const [staffData, txData, liData, expData, incData, otData, lfData] = await Promise.all([
            getFromFirestore('staffRecords'),
            getFromFirestore('transactions'),
            getFromFirestore('lineItems'),
            getFromFirestore('expenses'),
            getFromFirestore('incomeEntries'),
            getFromFirestore('otApprovals'),
            getFromFirestore('lateForgivenKeys'),
          ]);

          // Only update state + cache when data has actually changed
          // (avoids unnecessary re-renders if cache was already up to date)
          if (empData?.length) {
            setEmployees(empData);
            cacheSet('employees', empData);
          }
          if (staffData?.length) {
            setStaffRecords(staffData);
            cacheSet('staffRecords', staffData);
          }
          if (txData?.length) {
            startTransition(() => {
              setTransactions(current => {
                // Never downgrade — local state may include a just-imported CSV
                // that the background Firestore read hasn't caught up to yet
                if (txData.length < current.length) return current;
                cacheSet('transactions', txData);
                return txData;
              });
            });
          }
          if (liData?.length) {
            startTransition(() => {
              setLineItems(current => {
                if (liData.length < current.length) return current;
                cacheSet('lineItems', liData);
                return liData;
              });
            });
          }
          if (expData?.length) {
            setExpenses(expData);
            cacheSet('expenses', expData);
          }
          if (incData?.length) {
            setIncomeEntries(incData);
            cacheSet('incomeEntries', incData);
          }
          if (otData && Object.keys(otData).length) {
            setOtApprovals(otData);
            cacheSet('otApprovals', otData);
          }
          if (lfData?.length) {
            setLateForgivenKeys(lfData);
            cacheSet('lateForgivenKeys', lfData);
          }
        }
      } catch (err) {
        console.warn('[Firestore] Background sync failed — cache data still active:', err);
      } finally {
        if (!hasCachedData) {
          // First load ever (no cache) — unblock writes now
          setTimeout(() => {
            cloudLoadingRef.current = false;
            setHasSynced(true);
            syncingRef.current = false;
          }, 300);
        } else {
          syncingRef.current = false;
        }
      }
    }
    syncFromCloud();
  }, [user]);

  // localStorage is consistently over quota for large datasets — skip it entirely.
  // Firestore is the single source of truth.

  // ─── Sync to Firestore on change (only after auth + initial cloud load) ───
  // NOTE: transactions & lineItems are intentionally excluded — they are only
  // written via importTransactions() which saves directly. Adding them here
  // causes double-writes and Firestore resource-exhausted errors.
  useEffect(() => { if (hasSynced && user && !cloudLoadingRef.current) { saveToFirestore('staffRecords',     staffRecords);    cacheSet('staffRecords',     staffRecords);    } }, [staffRecords,     user, hasSynced]);
  useEffect(() => { if (hasSynced && user && !cloudLoadingRef.current) { saveToFirestore('employees',        employees);       cacheSet('employees',        employees);       } }, [employees,        user, hasSynced]);
  useEffect(() => { if (hasSynced && user && !cloudLoadingRef.current) { saveToFirestore('expenses',         expenses);        cacheSet('expenses',         expenses);        } }, [expenses,         user, hasSynced]);
  useEffect(() => { if (hasSynced && user && !cloudLoadingRef.current) { saveToFirestore('incomeEntries',    incomeEntries);   cacheSet('incomeEntries',    incomeEntries);   } }, [incomeEntries,    user, hasSynced]);
  useEffect(() => { if (hasSynced && user && !cloudLoadingRef.current) { saveToFirestore('otApprovals',      otApprovals);     cacheSet('otApprovals',      otApprovals);     } }, [otApprovals,      user, hasSynced]);
  useEffect(() => { if (hasSynced && user && !cloudLoadingRef.current) { saveToFirestore('lateForgivenKeys', lateForgivenKeys); cacheSet('lateForgivenKeys', lateForgivenKeys); } }, [lateForgivenKeys, user, hasSynced]);

  // Import Transactions CSV — async: waits for Firestore to confirm save before returning
  async function importTransactions(parsedRows) {
    const { transactions: newTx, lineItems: newItems } = parseTransactionsCSV(parsedRows);
    if (!newTx.length) throw new Error('No valid transactions found in this CSV. Check the file format.');

    const existingTxIds = new Set(transactions.map(t => t.id));
    const freshTx    = newTx.filter(t => !existingTxIds.has(t.id));
    const freshItems = newItems.filter(i => !existingTxIds.has(i.txId));

    if (!freshTx.length) return 0; // everything was a duplicate

    // Strip embedded items[] from fresh transactions before saving to Firestore.
    const freshTxForFirestore = freshTx.map(({ items, ...rest }) => rest);

    if (user) {
      // Use incremental append — only writes NEW chunks instead of rewriting everything.
      // Falls back to full rewrite if append fails.
      const existingTxCount = transactions.length;
      const existingLiCount = lineItems.length;

      try {
        // Append only the new transactions (fast — writes 1-2 chunks max)
        await appendToFirestore('transactions', existingTxCount, freshTxForFirestore);
      } catch {
        // Fallback: full rewrite
        const allTxForFirestore = [...transactions.map(({ items, ...rest }) => rest), ...freshTxForFirestore];
        await saveToFirestore('transactions', allTxForFirestore);
      }

      // lineItems append in background — large but not blocking
      appendToFirestore('lineItems', existingLiCount, freshItems).catch(err => {
        console.warn('[Firestore] lineItems append failed, trying full write:', err);
        const allItems = [...lineItems, ...freshItems];
        saveToFirestore('lineItems', allItems).catch(e =>
          console.warn('[Firestore] lineItems full write also failed:', e)
        );
      });
    }

    startTransition(() => {
      setTransactions(prev => {
        const next = [...prev, ...freshTx];
        cacheSet('transactions', next.map(({ items, ...rest }) => rest));
        return next;
      });
      setLineItems(prev => {
        const next = [...prev, ...freshItems];
        cacheSet('lineItems', next);
        return next;
      });
    });

    return freshTx.length;
  }

  // Import Staff CSV — existing staff+date records are NEVER overwritten (protects manual edits)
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

  // Add / update employee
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

  // Save a week-specific schedule — stored in staffRecords as a special entry.
  // Key format: __sched__{empId}__{weekStart}
  function saveWeekSchedule(empId, weekStart, schedule) {
    const key = `__sched__${empId}__${weekStart}`;
    setStaffRecords(prev => {
      const idx = prev.findIndex(r => r._schedKey === key);
      const entry = { _schedKey: key, empId, weekStart, schedule, _isSchedule: true };
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = entry;
        return next;
      }
      return [...prev, entry];
    });
  }

  // Get the week-specific schedule for an employee, falling back to emp.schedule
  function getWeekSchedule(emp, weekStart) {
    if (!emp) return emp?.schedule || {};
    const key = `__sched__${emp.id}__${weekStart}`;
    const found = staffRecords.find(r => r._schedKey === key);
    return found?.schedule || emp.schedule || {};
  }

  function deleteEmployee(id) {
    setEmployees(prev => prev.filter(e => e.id !== id));
  }

  // Update employee hourly rate with history
  function updateEmployeeRate(id, newRate, effectiveDate, note) {
    setEmployees(prev => prev.map(e => {
      if (e.id !== id) return e;
      const entry = {
        rate: newRate,
        effectiveDate,
        note: note || '',
        createdAt: new Date().toISOString(),
      };
      const history = [...(e.rateHistory || []), entry]
        .sort((a, b) => new Date(b.effectiveDate) - new Date(a.effectiveDate));
      return { ...e, rate: newRate, rateHistory: history };
    }));
  }

  // Accounting
  function addExpense(entry) {
    const e = { ...entry, id: Date.now().toString(), createdAt: new Date().toISOString() };
    setExpenses(prev => [e, ...prev]);
  }

  function deleteExpense(id) {
    setExpenses(prev => prev.filter(e => e.id !== id));
  }

  function addIncomeEntry(entry) {
    const e = { ...entry, id: Date.now().toString(), createdAt: new Date().toISOString() };
    setIncomeEntries(prev => [e, ...prev]);
  }

  // Payroll — OT approvals
  function approveOT(key) { setOtApprovals(prev => ({ ...prev, [key]: 'approved' })); }
  function rejectOT(key)  { setOtApprovals(prev => ({ ...prev, [key]: 'rejected' })); }

  // Payroll — Late forgiveness
  function forgiveLate(key)   { setLateForgivenKeys(prev => [...new Set([...prev, key])]); }
  function unforgiveLate(key) { setLateForgivenKeys(prev => prev.filter(k => k !== key)); }

  return (
    <AppContext.Provider value={{
      transactions, lineItems, staffRecords, employees, expenses, incomeEntries,
      otApprovals, lateForgivenKeys,
      importTransactions, importStaff, updateStaffRecord,
      upsertEmployee, deleteEmployee, updateEmployeeSchedule, updateEmployeeRate,
      saveWeekSchedule, getWeekSchedule,
      addExpense, deleteExpense, addIncomeEntry,
      approveOT, rejectOT, forgiveLate, unforgiveLate,
    }}>
      {children}
    </AppContext.Provider>
  );
}

export const useApp = () => useContext(AppContext);
