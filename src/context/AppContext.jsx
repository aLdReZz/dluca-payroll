import React, { createContext, useContext, useState, useEffect } from 'react';
import { db } from '../lib/db';
import { parseTransactionsCSV, parseStaffCSV } from '../lib/utils';

const AppContext = createContext(null);

export function AppProvider({ children }) {
  const [transactions, setTransactions] = useState(() => db.get('transactions', []));
  const [lineItems, setLineItems]       = useState(() => db.get('lineItems', []));
  const [staffRecords, setStaffRecords] = useState(() => db.get('staffRecords', []));
  const [employees, setEmployees]       = useState(() => db.get('employees', []));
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
    setStaffRecords(prev => [...prev, ...records]);
    return records.length;
  }

  // Add / update employee
  function upsertEmployee(emp) {
    setEmployees(prev => {
      const idx = prev.findIndex(e => e.id === emp.id);
      if (idx >= 0) { const next = [...prev]; next[idx] = emp; return next; }
      return [...prev, { ...emp, id: emp.id || Date.now().toString() }];
    });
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
      importTransactions, importStaff,
      upsertEmployee, deleteEmployee,
      addExpense, deleteExpense, addIncomeEntry,
    }}>
      {children}
    </AppContext.Provider>
  );
}

export const useApp = () => useContext(AppContext);
