import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { ChevronRight, Plus, X } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { useApp } from '../context/AppContext';
import ListPagination from '../components/ListPagination';
import { getListPage } from '../lib/listPagination';
import { selectReportLines, filterReportLines, sumReportCents } from '../lib/reportDetails';
import DateRangePicker from '../components/DateRangePicker';
import AccountingEntryEditor from '../components/AccountingEntryEditor';
import { buildProfitLoss, buildProfitLossHierarchy, MONEY_ACCOUNTS, PNL_TYPES, validEntryDate } from '../lib/profitLoss';
import { getDateRange } from '../lib/utils';
import '../components/accounting.css';
import './AccountingPnL.css';
import { planSalesCategories } from '../lib/salesCategories';

const peso = cents => '₱' + (cents / 100).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sectionLabels = { Revenue: 'Income', 'Operating Expense': 'Expenses' };
const sectionLabel = type => sectionLabels[type] || type;

function Detail({ selection, lines, start, end, onClose, onEdit }) {
  const dialog = useRef(null);
  const [search, setSearch] = useState('');
  useEffect(() => { const element = dialog.current; element.showModal(); return () => element.close(); }, []);
  const [page, setPage] = useState(1);
  const filtered = useMemo(() => filterReportLines(lines, search), [lines, search]);
  const pagination = getListPage(filtered, page);
  const reportTotal = useMemo(() => sumReportCents(lines), [lines]);
  const matchingTotal = useMemo(() => sumReportCents(filtered), [filtered]);
  const tableWrap = useRef(null);
  function changePage(next) { setPage(next); tableWrap.current?.scrollTo({ top: 0 }); }
  return createPortal(<dialog ref={dialog} className="accounting-dialog pnl-detail-dialog" aria-labelledby="pnl-detail-title" onCancel={e => { e.preventDefault(); onClose(); }}>
    <div className="accounting-dialog-header"><div><h2 id="pnl-detail-title">{selection.title}</h2><p>{start || 'Beginning'} – {end || 'Latest entry'} · {lines.length} transactions</p></div><button className="accounting-icon-button" aria-label="Close transaction details" onClick={onClose}><X size={20} /></button></div>
    <div className="pnl-detail-toolbar"><input aria-label="Search report transactions" placeholder="Search payee, memo or category" value={search} onChange={e => { setSearch(e.target.value); changePage(1); }} /><strong>{selection.kind === 'review' ? 'Net money movement' : 'Report total'}: {peso(reportTotal)}</strong></div>
    <div className="pnl-table-wrap" ref={tableWrap}><table className="pnl-detail-table"><thead><tr><th>Date</th><th>Transaction</th><th className="optional-column">Account</th><th className="amount">{selection.kind === 'review' ? 'Money movement' : 'Report amount'}</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>
      {pagination.rows.map(line => <tr key={line.entry.id}><td>{line.entry.date || 'Missing date'}</td><td><button className="pnl-link" onClick={() => onEdit(line.entry)}>{line.entry.payee || line.entry.description || 'Transaction'}</button>{line.entry.payee && line.entry.description && line.entry.description.trim() !== line.entry.payee.trim() && <small>{line.entry.description}</small>}</td><td className="optional-column">{MONEY_ACCOUNTS.find(a => a.value === line.entry.account)?.label || line.entry.account}</td><td className="amount">{Number.isFinite(line.cents) ? peso(line.cents) : 'Invalid amount'}</td><td><button className="accounting-button" onClick={() => onEdit(line.entry)} aria-label={`Edit ${line.entry.payee || 'transaction'} on ${line.entry.date}`}>Edit</button></td></tr>)}
      {!filtered.length && <tr><td colSpan={5}>{search.trim() ? 'No transactions match your search.' : 'No transactions remain in this category for the selected dates.'}</td></tr>}
    </tbody></table></div>
    <ListPagination pagination={pagination} onPageChange={changePage} label="Report transactions" />
    <div className="accounting-dialog-actions"><span style={{ marginRight: 'auto', fontSize: 12 }}>{filtered.length.toLocaleString()} matching · Matching total: {peso(matchingTotal)}</span><button className="accounting-button" onClick={onClose}>Back to P&amp;L</button></div>
  </dialog>, document.body);
}

// Keep rows mounted so reversing a transition midway stays smooth. Hidden
// descendants are inert immediately, even while their closing animation runs.
function CategoryRow({ visible, parent = false, label, amount }) {
  return <tr className={`pnl-statement-category pnl-animated-row${parent ? ' pnl-statement-parent' : ''}`} data-visible={visible} aria-hidden={!visible} inert={!visible}>
    <th scope="row"><div className="pnl-row-reveal"><div className="pnl-row-clip"><div className="pnl-row-content">{label}</div></div></div></th>
    <td><div className="pnl-row-reveal"><div className="pnl-row-clip"><div className="pnl-row-content">{amount}</div></div></div></td>
  </tr>;
}

export default function AccountingPnL() {
  const { ledgerEntries, chartOfAccounts, loading, accountingLoading, accountingError, addLedgerEntry, updateLedgerEntry, reconciliations, groupRestaurantSales } = useApp();
  const [groupingSales,setGroupingSales] = useState(false);
  const salesSetup = useMemo(()=>planSalesCategories(ledgerEntries,chartOfAccounts),[ledgerEntries,chartOfAccounts]);
  async function simplifySales() {
    setGroupingSales(true);
    try { const result=await groupRestaurantSales(); setMessage(result.verified?'Restaurant sales grouped. All amounts and balances verified unchanged.':'Sales grouping saved; check current totals.'); }
    catch(error) { setMessage(error.message); }
    finally { setGroupingSales(false); }
  }
  const [params, setParams] = useSearchParams();
  const initialStart = params.get('start') || '';
  const initialEnd = params.get('end') || '';
  const initialAllDates = params.get('all') === '1';
  const hasInitialPeriod = validEntryDate(initialStart) && validEntryDate(initialEnd) && initialStart <= initialEnd;
  const [rangeKey, setRangeKey] = useState(initialAllDates ? 'all_dates' : hasInitialPeriod ? 'custom' : 'this_month');
  const [customStart, setCustomStart] = useState(hasInitialPeriod ? initialStart : '');
  const [customEnd, setCustomEnd] = useState(hasInitialPeriod ? initialEnd : '');
  const range = getDateRange(rangeKey, customStart, customEnd);
  const start = !range.allDates && range.start ? format(range.start, 'yyyy-MM-dd') : '';
  const end = !range.allDates && range.end ? format(range.end, 'yyyy-MM-dd') : '';
  const report = useMemo(() => buildProfitLoss(ledgerEntries, chartOfAccounts, { start, end }), [ledgerEntries, chartOfAccounts, start, end]);
  const hierarchy = useMemo(() => new Map(report.groups.map(group => [group.type, buildProfitLossHierarchy(group)])), [report]);
  // Apply the default to groups that arrive after the Firestore subscription loads.
  const [expansion, setExpansion] = useState({ defaultCollapsed: true, exceptions: [] });
  const isCollapsed = key => expansion.defaultCollapsed !== expansion.exceptions.includes(key);
  const [selection, setSelection] = useState(null);
  const [editing, setEditing] = useState(null);
  const [message, setMessage] = useState('');
  const dateLabel = range.allDates ? 'All dates' : `${start ? format(parseISO(start), 'd MMM yyyy') : 'Beginning'} – ${end ? format(parseISO(end), 'd MMM yyyy') : 'Latest entry'}`;
  const detailLines = useMemo(() => selectReportLines(report, selection), [report, selection]);

  function changeRange(key, nextStart, nextEnd) {
    const selected = getDateRange(key, nextStart || '', nextEnd || '');
    setRangeKey(key); setCustomStart(nextStart || ''); setCustomEnd(nextEnd || ''); setSelection(null);
    setParams(previous => {
      const next = new URLSearchParams(previous);
      if (!selected.allDates && selected.start && selected.end) {
        next.set('start', format(selected.start, 'yyyy-MM-dd'));
        next.set('end', format(selected.end, 'yyyy-MM-dd'));
        next.delete('all');
      } else { next.delete('start'); next.delete('end'); next.set('all', '1'); }
      return next;
    }, { replace: true });
  }

  async function save(entry) {
    if (editing?.id) {
      const current = ledgerEntries.find(e => e.id === editing.id);
      if (!current) throw new Error('This entry was removed. Close the editor and refresh the list.');
      if (current.updatedAt !== editing.updatedAt) throw new Error('This entry changed while you were editing. Close and reopen it to use the latest version.');
    }
    const result = entry.id ? await updateLedgerEntry(entry.id, entry) : await addLedgerEntry(entry);
    if (result !== false) setMessage('Transaction saved. Report totals update automatically.');
    return result;
  }
  function toggle(key) {
    setExpansion(previous => ({ ...previous, exceptions: previous.exceptions.includes(key) ? previous.exceptions.filter(item => item !== key) : [...previous.exceptions, key] }));
  }
  function categoryRows(nodes, type, depth = 0, visible = true) {
    return nodes.flatMap(node => {
      const hasChildren = node.children.length > 0;
      const nodeCollapsed = isCollapsed(node.key);
      const open = () => setSelection({ title: node.path.join(' › '), categories: node.categories, types: [type] });
      const row = <CategoryRow key={node.key} visible={visible} parent={hasChildren}
        label={<div className="pnl-tree-label" style={{ '--pnl-depth': depth }}>
          {hasChildren ? <button className="pnl-tree-toggle" aria-label={`${nodeCollapsed ? 'Expand' : 'Collapse'} ${node.path.join(' › ')}`} aria-expanded={!nodeCollapsed} onClick={() => toggle(node.key)}><ChevronRight size={14} /><span>{node.label}</span></button> : <><span className="pnl-tree-spacer" /><span>{node.label}</span></>}
        </div>}
        amount={<button className="pnl-link" aria-label={`View ${node.path.join(' › ')} transactions`} onClick={open}>{peso(node.cents)}</button>} />;
      if (!hasChildren) return [row];
      const childrenVisible = visible && !nodeCollapsed;
      const openDirect = () => setSelection({ title: `${node.path.join(' › ')} · Direct entries`, categories: node.ownCategories, types: [type] });
      const direct = node.ownCategories.length ? <CategoryRow key={`${node.key}-direct`} visible={childrenVisible}
        label={<div className="pnl-tree-label" style={{ '--pnl-depth': depth + 1 }}><span className="pnl-tree-spacer" /><span>Direct entries</span></div>}
        amount={<button className="pnl-link" aria-label={`View ${node.path.join(' › ')} direct entries`} onClick={openDirect}>{peso(node.ownCents)}</button>} /> : null;
      return [row, direct, ...categoryRows(node.children, type, depth + 1, childrenVisible)];
    });
  }
  function totalRow(label, cents, types, profit = false, emphasis = false) {
    const open = () => setSelection({ title: label, types, profit });
    return <tr key={label} className={`pnl-statement-total${emphasis ? ' pnl-statement-profit' : ''}`}><th scope="row">{label}</th><td><button className="pnl-link" aria-label={`View ${label} transactions`} onClick={open}>{peso(cents)}</button></td></tr>;
  }
  if (accountingError) return <div className="page-body" role="alert">{accountingError}</div>;
  if (loading || accountingLoading) return <div className="page-body">Loading accounting entries…</div>;
  return <div>
    <div className="page-header" style={{ flexWrap: 'wrap', gap: 14 }}><div><div className="page-title">Profit &amp; Loss</div><div className="page-subtitle">Cash basis · {dateLabel}</div></div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><DateRangePicker value={rangeKey} customStart={customStart} customEnd={customEnd} onChange={changeRange} /><button className="accounting-button primary" onClick={() => setEditing({ type: 'income' })}><Plus size={15} />Money in</button><button className="accounting-button primary" onClick={() => setEditing({ type: 'expense' })}><Plus size={15} />Money out</button></div>
    </div>
    <div className="page-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {message && <div role="status" className="pnl-report-note">{message}</div>}
      {!!(salesSetup.categories.length+salesSetup.archive.length+salesSetup.updates.length) && <div className="pnl-report-note">Group restaurant sales into Cash sales, RCBC sales, Grab sales and GCash sales. Cash sales collections will join Cash sales. Amounts and account balances stay the same. <button className="accounting-button" disabled={groupingSales} onClick={simplifySales}>{groupingSales?'Grouping sales…':'Group restaurant sales'}</button></div>}
      {!(report.lines.length + report.nonPnl.length + report.review.length + report.invalid.length) && <div className="pnl-report-note">No accounting entries for this period. Add Money in or Money out to get started, or choose another date range.</div>}
      {!!(report.review.length + report.invalid.length) && <div className="accounting-warning"><strong>Provisional report:</strong> {report.review.length + report.invalid.length} entries need review. Unclear payments appear under Uncategorized expenses; unclear receipts and invalid entries stay outside profit until corrected. <button className="pnl-link" onClick={() => setSelection({ title: 'Entries needing review', kind: 'review' })}>Review entries</button></div>}
      <article className="pnl-statement" aria-label="Profit and loss statement">
        <header className="pnl-statement-heading"><h1>D’Luca Bistro &amp; Cafe</h1><p>Profit and Loss</p><p>{dateLabel}</p></header>
        <div className="pnl-tree-actions"><button className="pnl-link" onClick={() => setExpansion({ defaultCollapsed: false, exceptions: [] })}>Expand all</button><button className="pnl-link" onClick={() => setExpansion({ defaultCollapsed: true, exceptions: [] })}>Collapse all</button></div>
        <table className="pnl-statement-table" aria-label="Profit and loss totals">
          <colgroup><col /><col className="pnl-amount-column" /></colgroup>
          <thead><tr><th scope="col"><span className="sr-only">Category</span></th><th scope="col">Total</th></tr></thead>
          {report.groups.filter(group => group.categories.length || ['Revenue', 'Cost of Goods Sold', 'Operating Expense'].includes(group.type)).map(group => <tbody key={group.type}>
            <tr className="pnl-statement-section"><th scope="row" colSpan={2}><button className="pnl-statement-toggle" aria-label={`${isCollapsed(group.type) ? 'Expand' : 'Collapse'} ${sectionLabel(group.type)}`} aria-expanded={!isCollapsed(group.type)} onClick={() => toggle(group.type)}><ChevronRight size={14} />{sectionLabel(group.type)}</button></th></tr>
            {categoryRows(hierarchy.get(group.type), group.type, 0, !isCollapsed(group.type))}
            {totalRow(`Total ${sectionLabel(group.type)}`, group.cents, [group.type])}
            {group.type === 'Cost of Goods Sold' && totalRow('Gross Profit', report.grossProfit, ['Revenue', 'Cost of Goods Sold'], true, true)}
          </tbody>)}
          <tfoot>{totalRow('Net Income', report.profit, PNL_TYPES, true, true)}</tfoot>
        </table>
        <footer className="pnl-statement-footer">Cash basis · PHP · Click a category name to expand or collapse. Click an amount to view transactions.</footer>
      </article>
      <details className="pnl-method-note"><summary>About this report</summary><p>{report.lines.length} P&amp;L entries · {report.nonPnl.length} transfers and balance-sheet entries outside profit. Excluded entries have no effect. Sales are counted from accounting entries; UTAK sales are not added again. Ingredient costs use recorded purchases; inventory usage and depreciation require separate adjustments.</p><p>Sales use the full amount collected, including service charge. Recorded salary payments include employees’ service-charge shares and reduce profit once. Payroll calculations do not automatically create accounting payments. Separate service-charge payable entries remain outside profit; match them to the salary records before reclassifying.</p><button className="accounting-button" disabled={groupingSales} onClick={simplifySales}>Check sales grouping</button></details>
    </div>
    {selection && <Detail key={JSON.stringify(selection)} selection={selection} lines={detailLines} start={start} end={end} onClose={() => setSelection(null)} onEdit={setEditing} />}
    {editing && <AccountingEntryEditor key={editing.id || `new-${editing.type}`} entry={editing} accounts={chartOfAccounts} reconciliations={reconciliations} onSave={save} onClose={() => setEditing(null)} />}
  </div>;
}
