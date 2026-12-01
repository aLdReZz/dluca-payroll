import { useState } from 'react';
import { useApp } from '../context/AppContext';
import { peso } from '../lib/utils';
import PayslipModal from '../components/PayslipModal';
import ListPagination from '../components/ListPagination';
import { useListPage } from '../lib/useListPage';
export default function MyPayslips() {
  const { publishedPayslips = [], payslipsHasMore, loadMorePayslips, loading } = useApp();
  const [selected, setSelected] = useState(null);
  const rows = [...publishedPayslips].sort((a, b) => b.end.localeCompare(a.end));
  const [pagination, setPage] = useListPage(rows, String(rows.length), 10);
  return <div>
    <div className="page-header"><div><div className="page-title">My Payslips</div><div className="page-subtitle">Payroll reviewed and published by the owner</div></div></div>
    <div className="page-body">
      {loading ? <p>Loading payslips…</p> : !rows.length ? <div className="card">No published payslips yet. The owner can publish a reviewed period from Payroll.</div> :
        <div className="card">{pagination.rows.map(row => <div key={row.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 0', borderBottom: '1px solid var(--border)', gap: 12 }}>
          <div><div>{row.periodLabel}</div><div style={{ fontSize: 12, color: 'var(--text-2)' }}>Net salary {peso(row.ep.netSalary)} · Service charge {peso(row.ep.scTotal)}</div></div>
          <button className="btn btn-ghost btn-sm" onClick={() => setSelected(row)}>View payslip</button>
        </div>)}<ListPagination pagination={pagination} onPageChange={setPage} label="Payslips" />{payslipsHasMore && <button className="btn btn-ghost btn-sm" onClick={loadMorePayslips} style={{ marginTop: 10 }}>Load 25 older payslips</button>}</div>}
    </div>
    {selected && <PayslipModal ep={selected.ep} periodLabel={selected.periodLabel} onClose={() => setSelected(null)} />}
  </div>;
}
