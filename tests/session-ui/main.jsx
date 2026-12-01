import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { MockAuthProvider, useAuth } from './MockAuth';
import { UserRoleProvider, useUserRole } from '../../src/context/UserRoleContext';
import { AppProvider, useApp } from '../../src/context/AppContext';
import { stats, fixture } from './FirestoreAdapter';
import '../../src/index.css';
function Probe() {
  const auth = useAuth(), access = useUserRole(), app = useApp();
  const [result, setResult] = useState('No test write requested');
  const [, update] = useState(0);
  const login = uid => auth.setUser({ uid, email: `${uid}@example.test` });
  const network = connected => { stats.online = connected; Object.defineProperty(navigator, 'onLine', { configurable: true, value: connected }); window.dispatchEvent(new Event(connected ? 'online' : 'offline')); update(n => n + 1); };
  const attempt = async () => { try { await app.addLedgerEntry({ date: '2026-10-20', amount: 10, type: 'income', account: 'Cash', categoryId: 'sales' }); setResult('Write succeeded'); } catch (error) { setResult(`Blocked: ${error.message}`); } update(n => n + 1); };
  const status = app.dataLoadError || access.roleError || (access.roleLoading || app.loading ? 'Loading verified server records' : !access.role ? 'No restaurant access' : 'Current records verified');
  return <main style={{ padding: 32, maxWidth: 960, margin: 'auto', fontFamily: 'Inter, sans-serif' }}>
    <h1 style={{fontWeight:500}}>Data protection QA</h1><p>Isolated sample restaurant · Real app providers · No production connection</p>
    <div style={{display:'flex',gap:8, flexWrap:'wrap',margin:'24px 0'}}>
      <button onClick={() => login('owner')}>Owner login</button><button onClick={() => login('new-email')}>New email login</button><button onClick={() => auth.setUser(null)}>Sign out</button>
      <button onClick={() => network(false)}>Go offline</button><button onClick={() => network(true)}>Reconnect</button><button onClick={() => login('owner')}>Reload owner session</button>
      <button onClick={() => { stats.delayed = true; login('owner'); }}>Delayed owner login</button><button onClick={() => { stats.delayed = false; stats.collectionError = true; login('owner'); }}>Fail collection read</button>
      <button onClick={attempt}>Attempt test write</button>
      <button onClick={() => { stats.collectionError = false; stats.delayed = false; login('owner'); }}>Healthy owner reload</button>
      <button onClick={() => { app.upsertEmployee({ ...app.employees[0], rate: 61 }); update(n => n + 1); }}>Edit sample employee</button>
      <button onClick={() => { app.updateStaffRecord('Current Employee','2026-10-20',{paidMinutes:490}); update(n => n + 1); }}>Edit sample attendance</button>
    </div>
    <section role="status" style={{padding:24,border:'1px solid var(--border)',borderRadius:12}}>
      <h2 style={{fontWeight:500}}>Session: {auth.user?.uid || 'signed out'}</h2><p>Role: {access.role || 'none'}</p><p>{status}</p>
      <p>Loaded employees: {app.employees.length} · Sales: {app.transactions.length} · Attendance: {app.staffRecords.length}</p>
      <p>Live ledger sample: {fixture.get('ledgerEntries/current-entry').amount} · Legacy sample: 100</p>
      <p>Sample employee rate: {fixture.get('app_data/employees').items[0].rate} · Attendance minutes: {fixture.get('app_data/attendance_e1')?.items[0]?.paidMinutes || 480}</p>
      <p>Server writes: {stats.writes}</p><p>{result}</p>
    </section>
  </main>;
}
createRoot(document.getElementById('root')).render(<React.StrictMode><MockAuthProvider><UserRoleProvider><MemoryRouter><AppProvider><Probe/></AppProvider></MemoryRouter></UserRoleProvider></MockAuthProvider></React.StrictMode>);
