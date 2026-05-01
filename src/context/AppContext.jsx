import React, { createContext, useContext, useState, useEffect } from 'react';
import { db } from '../lib/db';
import { parseTransactionsCSV, parseStaffCSV } from '../lib/utils';

const AppContext = createContext(null);

export function AppProvider({ children }) {
  const [transactions, setTransactions] = useState(() => db.get('transactions', []));
  const [lineItems, setLineItems]       = useState(() => db.get('lineItems', []));
  const [staffRecords, setStaffRecords] = useState(() => db.get('staffRecords', []));
  const defaultSchedule = {
    Mon: { isOff: false, in: '10:00 AM', out: '07:00 PM' },
    Tue: { isOff: false, in: '10:00 AM', out: '07:00 PM' },
    Wed: { isOff: false, in: '10:00 AM', out: '07:00 PM' },
    Thu: { isOff: false, in: '10:00 AM', out: '07:00 PM' },
    Fri: { isOff: false, in: '10:00 AM', out: '07:00 PM' },
    Sat: { isOff: false, in: '10:00 AM', out: '07:00 PM' },
    Sun: { isOff: false, in: '10:00 AM', out: '07:00 PM' },
  };

  const DEFAULT_EMPLOYEES = [
    { id: '1', name: 'Yuri', role: 'Barista', rate: 53.12, schedule: defaultSchedule },
    { id: '2', name: 'Anthony', role: 'Barista', rate: 50.00, schedule: defaultSchedule },
    { id: '3', name: 'Jorieza', role: 'Server', rate: 53.00, schedule: defaultSchedule },
    { id: '4', name: 'Jiee', role: 'Server', rate: 50.00, schedule: defaultSchedule },
    { id: '5', name: 'Randy', role: 'Kitchen Staff', rate: 50.00, schedule: defaultSchedule },
    { id: '6', name: 'Donnel', role: 'Kitchen Staff', rate: 53.00, schedule: defaultSchedule },
    { id: '7', name: 'Lance', role: 'Assistant Baker', rate: 50.00, schedule: defaultSchedule },
    { id: '8', name: 'Paul', role: 'Sanitation Staff', rate: 50.00, schedule: defaultSchedule },
  ];

  const [employees, setEmployees]       = useState(() => {
    const saved = db.get('employees', []);
    if (saved.length > 0) {
      return saved.map(emp => ({ ...emp, schedule: emp.schedule || defaultSchedule }));
    }
    return DEFAULT_EMPLOYEES;
  });
  const [expenses, setExpenses]         = useState(() => db.get('expenses', []));
  const [incomeEntries, setIncomeEntries] = useState(() => db.get('incomeEntries', []));

  // Persist to localStorage on change
  useEffect(() => { db.set('transactions', transactions); }, [transactions]);
  useEffect(() => { db.set('lineItems', lineItems); }, [lineItems]);
  useEffect(() => { db.set('staffRecords', staffRecords); }, [staffRecords]);
  useEffect(() => { db.set('employees', employees); }, [employees]);
  useEffect(() => { db.set('expenses', expenses); }, [expenses]);
  useEffect(() => { db.set('incomeEntries', incomeEntries); }, [incomeEntries]);

  // Import Transactions CSV
  function importTransactions(parsedRows) {
    const { transactions: newTx, lineItems: newItems } = parseTransactionsCSV(parsedRows);
    // Merge — avoid duplicating by Transaction ID
    setTransactions(prev => {
      const existingIds = new Set(prev.map(t => t.id));
      const fresh = newTx.filter(t => !existingIds.has(t.id));
      return [...prev, ...fresh];
    });
    setLineItems(prev => {
      const existingKeys = new Set(prev.map(i => `${i.txId}_${i.item}_${i.quantity}`));
      const fresh = newItems.filter(i => !existingKeys.has(`${i.txId}_${i.item}_${i.quantity}`));
      return [...prev, ...fresh];
    });
    return newTx.length;
  }

  // Import Staff CSV
  function importStaff(parsedRows) {
    const records = parseStaffCSV(parsedRows);
    setStaffRecords(prev => {
      const existingKeys = new Set(prev.map(r => `${r.staff}_${r.inDate}`));
      const fresh = records.filter(r => !existingKeys.has(`${r.staff}_${r.inDate}`));
      return [...prev, ...fresh];
    });
    return records.length;
  }

  function updateStaffRecord(staff, inDate, updates) {
    setStaffRecords(prev => prev.map(r => 
      (r.staff === staff && r.inDate === inDate) ? { ...r, ...updates } : r
    ));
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

  function deleteEmployee(id) {
    setEmployees(prev => prev.filter(e => e.id !== id));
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

  return (
    <AppContext.Provider value={{
      transactions, lineItems, staffRecords, employees, expenses, incomeEntries,
      importTransactions, importStaff, updateStaffRecord,
      upsertEmployee, deleteEmployee, updateEmployeeSchedule,
      addExpense, deleteExpense, addIncomeEntry,
    }}>
      {children}
    </AppContext.Provider>
  );
}

export const useApp = () => useContext(AppContext);
