import { useEffect, useState } from 'react';
import { useListPage } from '../lib/useListPage';
import ListPagination from './ListPagination';
const EMPTY_DAYS = [];

export default function PayrollDayDetails({ ep, scope, open = true, animate = false, children }) {
  const [retained, setRetained] = useState(open);
  if (open && !retained) setRetained(true);
  useEffect(() => {
    if (open || !retained) return;
    const timer = setTimeout(() => setRetained(false), 800);
    return () => clearTimeout(timer);
  }, [open, retained]);
  const [pagination, setPage] = useListPage(open || retained ? ep.days : EMPTY_DAYS, scope);
  return <div style={animate ? { display: 'grid', gridTemplateRows: open ? '1fr' : '0fr', transition: 'grid-template-rows 0.8s ease' } : undefined}>
    <div style={{ minHeight: 0, overflow: 'hidden' }}>
      {(open || retained) && <>
        {children(pagination.rows)}
        {pagination.total > 50 && <ListPagination pagination={pagination} onPageChange={setPage} label="Payroll days" />}
      </>}
    </div>
  </div>;
}
