import { useState, useRef, useMemo, useCallback, useSyncExternalStore } from 'react';
import Papa from 'papaparse';
import {
  Upload, FileSpreadsheet, ChevronDown, ChevronRight,
  Search, Filter, CheckCircle, XCircle, AlertCircle, Clock
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import DateRangePicker from '../components/DateRangePicker';
import ActivityLogPanel from '../components/ActivityLogPanel';
import {
  peso, getDateRange
} from '../lib/utils';
import { filterSales, getSalesPage, getPageLineItems, getUploadedSalesRange } from '../lib/salesTracking';

// Mount one layout rather than retaining a second hidden set of sales.
const mobileQuery = '(max-width: 900px)';
function subscribeLayout(onChange) {
  const media = window.matchMedia(mobileQuery);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}
const getMobileLayout = () => window.matchMedia(mobileQuery).matches;
const getServerLayout = () => false;

// ─── Upload status toast ──────────────────────────────────────
function Toast({ message, type }) {
  if (!message) return null;
  return (
    <div className="fade-in" style={{
      position: 'fixed', top: 20, right: 20, zIndex: 999,
      background: type === 'success' ? 'var(--green-light)' : 'var(--red-light)',
      border: `1px solid ${type === 'success' ? 'var(--green)' : 'var(--red)'}`,
      color: type === 'success' ? 'var(--green)' : 'var(--red)',
      padding: '12px 20px', borderRadius: 'var(--radius)', fontSize: 13, fontWeight: 600,
      display: 'flex', alignItems: 'center', gap: 8, boxShadow: 'var(--shadow-lg)',
    }}>
      {type === 'success' ? <CheckCircle size={16} /> : <XCircle size={16} />}
      {message}
    </div>
  );
}

// ─── Transaction row (desktop table) ──────────────────────────
// Only the current page retains line-item arrays.
function TransactionRow({ tx, items }) {
  const [expanded, setExpanded] = useState(false);
  const profit = tx.total - tx.totalCost - tx.serviceAmount;
  return (
    <>
      <tr onClick={() => setExpanded(e => !e)} style={{ cursor: 'pointer' }}>
        <td style={{ width: 28 }}>
          <button type="button" aria-label={`Details for receipt ${tx.receiptNo}`} aria-expanded={expanded}
            onClick={e => { e.stopPropagation(); setExpanded(value => !value); }}
            style={{ display: 'flex', background: 'none', border: 0, padding: 0, cursor: 'pointer' }}>
            {expanded ? <ChevronDown size={14} color="var(--accent)" /> : <ChevronRight size={14} color="var(--text-3)" />}
          </button>
        </td>
        <td>{tx.date}</td>
        <td style={{ color: 'var(--text-2)' }}>{tx.time}</td>
        <td style={{ fontFamily: 'monospace', fontSize: 12 }}>#{tx.receiptNo}</td>
        <td>{tx.cashier}</td>
        <td><span className={`badge ${tx.type === 'dineIn' ? 'badge-blue' : 'badge-accent'}`}>{tx.type === 'dineIn' ? 'Dine-in' : 'Takeout'}</span></td>
        <td><span className={`badge ${tx.paymentType === 'Cash' ? 'badge-green' : 'badge-purple'}`}>{tx.paymentType}</span></td>
        <td style={{ color: 'var(--text-2)' }}>{items.length} items</td>
        <td style={{ fontWeight: 600 }}>{peso(tx.total)}</td>
        <td style={{ color: 'var(--text-2)' }}>{peso(tx.totalCost)}</td>
        <td style={{ color: 'var(--accent)' }}>{peso(tx.serviceAmount)}</td>
        <td style={{ color: profit >= 0 ? 'var(--green)' : 'var(--red)', fontWeight: 600 }}>{peso(profit)}</td>
      </tr>
      {expanded && items.map((li, idx) => (
        <tr key={`${tx.id}_${idx}`} style={{ background: 'var(--bg-2)' }}>
          <td></td>
          <td colSpan={2} style={{ paddingLeft: 28, color: 'var(--text-2)', fontSize: 12 }}>{li.category}</td>
          <td colSpan={2} style={{ fontWeight: 500 }}>{li.item}</td>
          <td style={{ color: 'var(--text-2)', fontSize: 12 }}>{li.option || '—'}</td>
          <td style={{ color: 'var(--text-2)' }}>×{li.quantity}</td>
          <td style={{ color: 'var(--text-2)' }}>{peso(li.pricePerUnit)}/ea</td>
          <td>{peso(li.grossPrice)}</td>
          <td style={{ color: 'var(--text-2)' }}>{peso(li.cost)}</td>
          <td></td><td></td>
        </tr>
      ))}
    </>
  );
}

// ─── Transaction card (mobile) ────────────────────────────────
function TransactionCard({ tx, items }) {
  const [expanded, setExpanded] = useState(false);
  const profit = tx.total - tx.totalCost - tx.serviceAmount;
  return (
    <div className="mobile-tx-card fade-in" role="button" tabIndex={0} aria-label={`Details for receipt ${tx.receiptNo}`} aria-expanded={expanded}
      onClick={() => setExpanded(e => !e)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setExpanded(value => !value); } }}>
      <div className="mobile-tx-row">
        <div>
          <div style={{ fontWeight: 600, fontSize: 14 }}>{peso(tx.total)}</div>
          <div style={{ fontSize: 11, color: 'var(--text-2)', marginTop: 2 }}>{tx.date} · {tx.time}</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <span className={`badge ${tx.type === 'dineIn' ? 'badge-blue' : 'badge-accent'}`}>{tx.type === 'dineIn' ? 'Dine-in' : 'Takeout'}</span>
          <div style={{ fontSize: 11, color: 'var(--text-2)', marginTop: 4 }}>#{tx.receiptNo}</div>
        </div>
      </div>
      <div className="mobile-tx-row" style={{ fontSize: 12 }}>
        <span style={{ color: 'var(--text-2)' }}>{tx.cashier} · <span className={`badge ${tx.paymentType === 'Cash' ? 'badge-green' : 'badge-purple'}`}>{tx.paymentType}</span></span>
        <span style={{ color: profit >= 0 ? 'var(--green)' : 'var(--red)', fontWeight: 600 }}>Profit {peso(profit)}</span>
      </div>
      {expanded && (
        <div className="mobile-tx-items">
          {items.map((li, idx) => (
            <div key={idx} className="mobile-tx-item">
              <span className="mobile-tx-item-name">×{li.quantity} {li.item}</span>
              <span>{peso(li.grossPrice)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Sales Tracking Page ──────────────────────────────────────
export default function SalesTracking() {
  const { transactions, lineItems, importTransactions } = useApp();
  const fileInputRef = useRef(null);
  const listRef = useRef(null);
  const isMobile = useSyncExternalStore(subscribeLayout, getMobileLayout, getServerLayout);
  const [pageSize, setPageSize] = useState(50);
  const [pageNumber, setPageNumber] = useState(1);
  const [dragOver, setDragOver] = useState(false);
  const [toast, setToast] = useState({ message: '', type: '' });
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState(''); // 'parsing' | 'saving' | ''
  const [rangeKey, setRangeKey] = useState('this_month');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCashier, setFilterCashier] = useState('all');
  const [filterPayment, setFilterPayment] = useState('all');
  const [filterType, setFilterType] = useState('all');
  const [showFilters, setShowFilters] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);

  const showToast = useCallback((message, type = 'success', duration = 5000) => {
    setToast({ message, type });
    setTimeout(() => setToast({ message: '', type: '' }), duration);
  }, []);

  // ─── CSV processing ─────────────────────────────────────────
  function processFile(file) {
    if (!file || !file.name.endsWith('.csv')) {
      showToast('Please upload a CSV file.', 'error');
      return;
    }
    setUploading(true);
    setUploadStatus('parsing');
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      async complete(results) {
        try {
          setUploadStatus('saving');
          const count = await importTransactions(results.data);
          setPageNumber(1);
          setUploading(false);
          setUploadStatus('');
          if (count === 0) {
            showToast('All transactions already exist — no new records added.', 'success', 5000);
          } else {
            showToast(`✓ ${count.toLocaleString()} new transactions saved to cloud!`, 'success', 6000);
          }
        } catch (err) {
          setUploading(false);
          setUploadStatus('');
          showToast('Upload failed: ' + err.message, 'error', 7000);
        }
      },
      error(err) {
        setUploading(false);
        setUploadStatus('');
        showToast('Error reading file: ' + err.message, 'error');
      }
    });
  }

  function onDrop(e) {
    e.preventDefault(); setDragOver(false);
    const file = e.dataTransfer?.files?.[0];
    processFile(file);
  }

  function onFileSelect(e) {
    const file = e.target.files?.[0];
    processFile(file);
    e.target.value = ''; // reset so same file can be re-uploaded
  }

  // ─── Filtering ─────────────────────────────────────────────
  const { start, end, allDates } = useMemo(
    () => getDateRange(rangeKey, customStart, customEnd),
    [rangeKey, customStart, customEnd]
  );

  const filteredTx = useMemo(() => filterSales(transactions, lineItems, {
    start, end, allDates, cashier: filterCashier, payment: filterPayment,
    type: filterType, query: searchQuery,
  }), [transactions, lineItems, start, end, allDates, filterCashier, filterPayment, filterType, searchQuery]);

  const pageInfo = useMemo(() => getSalesPage(filteredTx, pageNumber, pageSize), [filteredTx, pageNumber, pageSize]);
  const lineItemsMap = useMemo(() => getPageLineItems(lineItems, pageInfo.items), [lineItems, pageInfo.items]);
  function changePage(number) {
    setPageNumber(number);
    listRef.current?.scrollIntoView({ block: 'start' });
  }

  // Unique filter options
  const cashiers = useMemo(() => [...new Set(transactions.map(t => t.cashier).filter(Boolean))], [transactions]);
  const paymentTypes = useMemo(() => [...new Set(transactions.map(t => t.paymentType).filter(Boolean))], [transactions]);

  // Summary totals
  const summary = useMemo(() => {
    let gross = 0, cogs = 0, sc = 0;
    for (const tx of filteredTx) {
      gross += tx.total;
      cogs  += tx.totalCost;
      sc    += tx.serviceAmount;
    }
    const profit = gross - cogs - sc;
    return { gross, cogs, sc, profit, count: filteredTx.length };
  }, [filteredTx]);

  const uploadedRanges = useMemo(() => getUploadedSalesRange(transactions), [transactions]);

  const hasData = transactions.length > 0;

  return (
    <div>
      <Toast {...toast} />

      {/* Header */}
      <div className="page-header">
        <div>
          <div className="page-title">Sales Tracking</div>
          <div className="page-subtitle">Upload and analyze your Utak sales data</div>
        </div>
        <DateRangePicker
          value={rangeKey}
          customStart={customStart}
          customEnd={customEnd}
          contextDate={start}
          onChange={(key, cs, ce) => { setRangeKey(key); setCustomStart(cs || ''); setCustomEnd(ce || ''); setPageNumber(1); }}
        />
        <button className="btn btn-ghost btn-sm" onClick={() => setActivityOpen(true)} style={{ marginLeft: 8 }}>
          <Clock size={14} />
          <span className="desktop-only">Activity</span>
        </button>
      </div>

      <ActivityLogPanel page="sales" open={activityOpen} onClose={() => setActivityOpen(false)} />

      <div className="page-body" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>

        {/* Upload Zone */}
        <div
          className={`drop-zone ${dragOver ? 'drag-over' : ''}`}
          onDragOver={e => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
          onClick={() => !uploading && fileInputRef.current?.click()}
          style={uploading ? { opacity: 0.7, pointerEvents: 'none', cursor: 'default' } : {}}
        >
          <input ref={fileInputRef} type="file" accept=".csv" style={{ display: 'none' }} onChange={onFileSelect} />
          <div className="drop-zone-icon">
            {uploading
              ? <div style={{ width: 28, height: 28, borderRadius: '50%', border: '3px solid var(--glass-border)', borderTop: '3px solid var(--accent)', animation: 'spin 0.8s linear infinite' }} />
              : <Upload size={28} color={dragOver ? 'var(--accent)' : 'var(--text-3)'} />
            }
          </div>
          <div className="drop-zone-text">
            {uploadStatus === 'parsing' && 'Parsing CSV…'}
            {uploadStatus === 'saving'  && 'Saving to cloud — please wait…'}
            {!uploading && 'Drag & drop your Utak Transactions CSV here'}
          </div>
          <div className="drop-zone-hint">
            {uploading
              ? 'Do not close or refresh this page'
              : 'or click to browse · .csv files only · duplicates are auto-skipped'
            }
          </div>
        </div>

        {/* Uploaded data summary */}
        {uploadedRanges && (
          <div className="card card-sm fade-in" style={{
            display: 'flex', alignItems: 'center', gap: 12,
            background: 'var(--surface)', padding: '12px 18px'
          }}>
            <FileSpreadsheet size={18} color="var(--accent)" />
            <div style={{ flex: 1 }}>
              <span style={{ fontSize: 13, fontWeight: 600 }}>
                {uploadedRanges.count.toLocaleString()} transactions loaded
              </span>
              <span style={{ color: 'var(--text-2)', fontSize: 12, marginLeft: 8 }}>
                {uploadedRanges.from} – {uploadedRanges.to}
              </span>
            </div>
          </div>
        )}

        {!hasData && (
          <div className="card" style={{ textAlign: 'center', padding: 48 }}>
            <div style={{ fontSize: 40, marginBottom: 12 }}>📂</div>
            <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>No transactions yet</div>
            <div style={{ color: 'var(--text-2)', fontSize: 13 }}>
              Upload a Utak Transactions CSV above to get started.
            </div>
          </div>
        )}

        {hasData && (
          <>
            {/* Summary Bar */}
            <div className="metric-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}>
              <div className="metric-card fade-in" style={{ padding: '14px 16px', gap: 6 }}>
                <span className="metric-label">Transactions</span>
                <span className="metric-value" style={{ fontSize: 20 }}>{summary.count.toLocaleString()}</span>
              </div>
              <div className="metric-card fade-in" style={{ padding: '14px 16px', gap: 6 }}>
                <span className="metric-label">Gross Sales</span>
                <span className="metric-value" style={{ fontSize: 20 }}>{peso(summary.gross)}</span>
              </div>
              <div className="metric-card fade-in" style={{ padding: '14px 16px', gap: 6 }}>
                <span className="metric-label">COGS</span>
                <span className="metric-value" style={{ fontSize: 20 }}>{peso(summary.cogs)}</span>
              </div>
              <div className="metric-card fade-in" style={{ padding: '14px 16px', gap: 6 }}>
                <span className="metric-label">Service Charge</span>
                <span className="metric-value" style={{ fontSize: 20, color: 'var(--accent)' }}>{peso(summary.sc)}</span>
              </div>
              <div className="metric-card fade-in" style={{ padding: '14px 16px', gap: 6 }}>
                <span className="metric-label">Gross Profit</span>
                <span className="metric-value" style={{ fontSize: 20, color: summary.profit >= 0 ? 'var(--green)' : 'var(--red)' }}>{peso(summary.profit)}</span>
              </div>
            </div>

            {/* Filters & Search */}
            <div className="card card-sm" style={{
              display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap'
            }}>
              {/* Search */}
              <div style={{ position: 'relative', flex: 1, minWidth: 180 }}>
                <Search size={14} color="var(--text-3)" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)' }} />
                <input
                  className="input"
                  placeholder="Search receipt #, cashier, item..."
                  value={searchQuery}
                  onChange={e => { setSearchQuery(e.target.value); setPageNumber(1); }}
                  style={{ paddingLeft: 32 }}
                />
              </div>

              <button className="btn btn-ghost btn-sm" onClick={() => setShowFilters(f => !f)}>
                <Filter size={14} />
                Filters
                {(filterCashier !== 'all' || filterPayment !== 'all' || filterType !== 'all') && (
                  <span className="badge badge-accent" style={{ marginLeft: 4 }}>Active</span>
                )}
              </button>
            </div>

            {/* Filter dropdowns */}
            {showFilters && (
              <div className="card card-sm fade-in" style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                <div>
                  <label className="input-label" htmlFor="sales-cashier">Cashier</label>
                  <select id="sales-cashier" className="input" value={filterCashier} onChange={e => { setFilterCashier(e.target.value); setPageNumber(1); }}
                    style={{ minWidth: 140 }}>
                    <option value="all">All Cashiers</option>
                    {cashiers.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="input-label" htmlFor="sales-payment">Payment</label>
                  <select id="sales-payment" className="input" value={filterPayment} onChange={e => { setFilterPayment(e.target.value); setPageNumber(1); }}
                    style={{ minWidth: 140 }}>
                    <option value="all">All Types</option>
                    {paymentTypes.map(p => <option key={p} value={p}>{p}</option>)}
                  </select>
                </div>
                <div>
                  <label className="input-label" htmlFor="sales-order-type">Order Type</label>
                  <select id="sales-order-type" className="input" value={filterType} onChange={e => { setFilterType(e.target.value); setPageNumber(1); }}
                    style={{ minWidth: 140 }}>
                    <option value="all">All</option>
                    <option value="dineIn">Dine-in</option>
                    <option value="takeOut">Takeout</option>
                  </select>
                </div>
                <button className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-end' }}
                  onClick={() => { setFilterCashier('all'); setFilterPayment('all'); setFilterType('all'); setPageNumber(1); }}>
                  Clear Filters
                </button>
              </div>
            )}

            <section ref={listRef} aria-label="Sales transactions" style={{ scrollMarginTop: 80 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
                <span role="status" style={{ fontSize: 12, color: 'var(--text-2)' }}>
                  Showing {pageInfo.from.toLocaleString()}–{pageInfo.to.toLocaleString()} of {pageInfo.total.toLocaleString()} matching transactions
                </span>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-2)' }}>
                  Per page
                  <select aria-label="Sales per page" className="input" value={pageSize} onChange={e => { setPageSize(Number(e.target.value)); setPageNumber(1); }} style={{ width: 76 }}>
                    {[25, 50, 100].map(size => <option key={size} value={size}>{size}</option>)}
                  </select>
                </label>
              </div>
              {/* Only the active viewport layout is mounted. */}
              {!isMobile ? <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
                <div className="table-wrapper">
                  <table aria-label="Sales transactions">
                    <thead>
                      <tr>
                        <th></th><th>Date</th><th>Time</th><th>Receipt</th><th>Cashier</th>
                        <th>Type</th><th>Payment</th><th>Items</th><th>Total</th>
                        <th>COGS</th><th>Service</th><th>Profit</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredTx.length === 0 ? (
                        <tr>
                          <td colSpan={12} style={{ textAlign: 'center', padding: 32, color: 'var(--text-3)' }}>
                            <AlertCircle size={20} style={{ marginBottom: 6 }} />
                            <div>No transactions found for this filter.</div>
                          </td>
                        </tr>
                      ) : pageInfo.items.map(tx => (
                        <TransactionRow key={tx.id} tx={tx} items={lineItemsMap.get(tx.id) || []} />
                      ))}
                    </tbody>
                  </table>
                </div>
              </div> :

              <div aria-label="Sales transaction cards" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {filteredTx.length === 0 ? (
                  <div className="card" style={{ textAlign: 'center', padding: 24, color: 'var(--text-3)', fontSize: 13 }}>
                    No transactions found for this filter.
                  </div>
                ) : pageInfo.items.map(tx => (
                  <TransactionCard key={tx.id} tx={tx} items={lineItemsMap.get(tx.id) || []} />
                ))}
              </div>}

              <nav aria-label="Sales pages" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '14px 0 4px' }}>
                <button className="btn btn-ghost btn-sm" disabled={pageInfo.page === 1} onClick={() => changePage(1)} aria-label="First sales page">First</button>
                <button className="btn btn-ghost btn-sm" disabled={pageInfo.page === 1} onClick={() => changePage(pageInfo.page - 1)} aria-label="Previous sales page">Previous</button>
                <span style={{ fontSize: 12, color: 'var(--text-2)' }}>Page {pageInfo.page.toLocaleString()} of {pageInfo.pageCount.toLocaleString()}</span>
                <button className="btn btn-ghost btn-sm" disabled={pageInfo.page === pageInfo.pageCount} onClick={() => changePage(pageInfo.page + 1)} aria-label="Next sales page">Next</button>
                <button className="btn btn-ghost btn-sm" disabled={pageInfo.page === pageInfo.pageCount} onClick={() => changePage(pageInfo.pageCount)} aria-label="Last sales page">Last</button>
              </nav>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
