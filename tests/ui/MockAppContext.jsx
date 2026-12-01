import { createContext, useContext, useState } from 'react';
import { DEFAULT_ACCOUNTS } from '../../src/lib/accounts';
import { affectedReconciliations } from '../../src/lib/profitLoss';
import { ledgerPatch } from '../../src/lib/accountingWrites';
import { format } from 'date-fns';
const Context = createContext(null);
const today = format(new Date(), 'yyyy-MM-dd');
const date = today.slice(0, 8) + '01';
const sample = (id, type, category, amount, extras = {}) => ({ id, date, type, category, amount, account: 'cash', payee: id, status: 'cleared', updatedAt: '2026-10-01T00:00:00Z', ...extras });
const hierarchyAccounts = [
  { id: 'h-parent', name: 'Expenses › Payroll', type: 'Operating Expense' },
  { id: 'h-wages', name: 'Expenses › Payroll › Salaries and wages', type: 'Operating Expense' },
  { id: 'h-bonus', name: 'Expenses › Payroll › Bonuses', type: 'Operating Expense' },
  { id: 'h-kitchen', name: 'Cost of Goods Sold › Ingredients and beverages › Kitchen ingredients', type: 'Cost of Goods Sold' },
];
const hierarchyEntries = [
  sample('Payroll adjustment', 'expense', hierarchyAccounts[0].name, 10),
  sample('Wage payment', 'expense', hierarchyAccounts[1].name, 100),
  sample('Wage refund', 'income', hierarchyAccounts[1].name, 20),
  sample('Bonus payment', 'expense', hierarchyAccounts[2].name, 30),
  sample('Kitchen purchase', 'expense', hierarchyAccounts[3].name, 50),
];
export function MockAppProvider({ children }) {
  const heavy = new URLSearchParams(window.location.search).has('heavy');
  const hierarchical = new URLSearchParams(window.location.search).has('hierarchy');
  const [ledgerEntries, setEntries] = useState([
    ...(heavy ? Array.from({length:1516},(_,i)=>sample('Sample '+i,'expense','Rent',1)) : []),
    ...(hierarchical ? hierarchyEntries : []),
    sample('Daily sales','income','Sales - Cash',1000), sample('Produce supplier','expense','COGS - Kitchen',400),
    sample('Monthly rent','expense','Rent',200), sample('Supplier refund','income','COGS - Kitchen',20),
    sample('Owner funding','income','Owner Capital & Drawings',5000), sample('Transfer','transfer','Internal Transfer',100,{toAccount:'gcash'}),
    sample('Excluded sale','income','Sales - Cash',9000,{excluded:true}), sample('Unknown receipt','income','',50),
  ]);
  const [reconciliations,setRecs]=useState([{id:'rec',account:'cash',asOfDate:date,variance:0}]);
  const [chartOfAccounts,setAccounts]=useState(hierarchical ? [...DEFAULT_ACCOUNTS, ...hierarchyAccounts] : DEFAULT_ACCOUNTS);
  const [accountSettings,setSettings]=useState([]);
  const [fail,setFail]=useState(false);
  async function save(entry,id) {
    if(fail) return false;
    const before=ledgerEntries.find(e=>e.id===id);
    const next=ledgerPatch(before || {id:`manual-${Date.now()}`},entry,chartOfAccounts,{updatedAt:new Date().toISOString()});
    const affected=affectedReconciliations(before,next,reconciliations).map(r=>r.id);
    setRecs(rs=>rs.map(r=>affected.includes(r.id)?{...r,invalidatedAt:next.updatedAt}:r));
    setEntries(rows=>id?rows.map(e=>e.id===id?next:e):[...rows,next]);
    return true;
  }
  return <Context.Provider value={{ ledgerEntries, chartOfAccounts, reconciliations, accountSettings, loading:false, accountingLoading:false, accountingError:'',
    addLedgerEntry:e=>save(e),updateLedgerEntry:(id,e)=>save(e,id),deleteLedgerEntry:async id=>{if(fail)return false;setEntries(es=>es.filter(e=>e.id!==id));return true;},
    importLedgerEntries:async()=>0,deleteLedgerEntries:async()=>!fail,bulkUpdateLedgerEntries:async(ids,updates)=>{if(fail)return false;for(const id of ids)await save(updates,id);return true;},clearAccountingData:async()=>{},
    saveAccountSettings:async(account,amount,date)=>{if(fail)return false;if(!date)throw new Error('Enter the opening balance date.');setSettings(rows=>[...rows.filter(r=>r.account!==account),{id:account,account,startingBalance:Number(amount),startingBalanceDate:date}]);return true;},
    addReconciliation:async entry=>{if(fail)return false;setRecs(rows=>[...rows,{...entry,id:`rec-${Date.now()}`,variance:Number(entry.computedBalance)-Number(entry.actualBalance),createdAt:new Date().toISOString()}]);return true;},
    addAccount:async entry=>{if(fail)return false;setAccounts(rows=>[...rows,{...entry,id:`acc-${Date.now()}`}]);return true;},
    updateAccount:async(id,updates)=>{if(fail)return false;setAccounts(rows=>rows.map(r=>r.id===id?{...r,...updates}:r));return true;},
    deleteAccount:async()=>!fail,resetAccounts:async()=>!fail,

  }}><div style={{padding:10,background:'#24384b',color:'#fff',fontSize:12}}>QA preview · sample data only · no Firebase connection <label style={{marginLeft:20}}><input type="checkbox" checked={fail} onChange={e=>setFail(e.target.checked)}/> Simulate failed save</label></div>{children}</Context.Provider>;
}
export const useApp = () => useContext(Context);
