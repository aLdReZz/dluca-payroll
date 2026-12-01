import { stockStatus as statusOf, createStockValuation } from '../lib/inventoryData';
import ListPagination from '../components/ListPagination';
import { useMobileLayout } from '../lib/useMobileLayout';
import { useListPage } from '../lib/useListPage';
import { useFormDraft } from '../lib/useFormDraft';
import { useState, useMemo, useEffect, useRef } from 'react';
import { Plus, Edit2, Trash2, X, AlertTriangle, ArrowDown, ArrowUp, RotateCcw, History, Warehouse, Wrench, ChevronDown, Tag, Minus, Check, ArrowUpDown, Boxes, PackageX, Search, Copy } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { UNIT_OPTIONS, peso } from '../lib/utils';
import './MobileUsability.css';

const SORT_OPTS = [
  { value: 'lowFirst', label: 'Low stock first' },
  { value: 'name', label: 'Name (A–Z)' },
  { value: 'stockHigh', label: 'Stock: high to low' },
  { value: 'recent', label: 'Recently updated' },
];

const CATEGORY_OPTS = ['Kitchen', 'Bar/Cafe', 'Bakery'];
const LOCATIONS = [
  { value: 'pantry', label: 'Pantry', icon: Warehouse, desc: 'Raw bulk stock' },
  { value: 'production', label: 'Production', icon: Wrench, desc: 'Portioned & prepped' },
];
const LOG_TYPES = [
  { value: 'in', label: 'Stock In', icon: ArrowDown, color: 'var(--green)' },
  { value: 'out', label: 'Stock Out', icon: ArrowUp, color: 'var(--red)' },
  { value: 'adjust', label: 'Set Count', icon: RotateCcw, color: 'var(--accent)' },
];

function parseCategories(raw) {
  if (!raw) return [];
  return raw.split(',').map(s => s.trim()).filter(Boolean);
}

function relativeDate(iso) {
  if (!iso) return '';
  const now = Date.now();
  const then = new Date(iso).getTime();
  const mins = Math.floor((now - then) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
}

const EMPTY_PENDING = Object.freeze({});
const emptyForm = { name: '', brand: '', location: 'pantry', categories: [], unit: 'kg', currentStock: '0', lowStockThreshold: '', pricelistId: '', notes: '' };

export default function StockSupplies() {
  const isMobile = useMobileLayout();
  const { stockItems, stockLogs, addStockItem, updateStockItem, deleteStockItem, addStockLog, deleteStockLog, pricelist, loading } = useApp();
  const [locationTab, setLocationTab] = useState('pantry');
  const [catFilter, setCatFilter] = useState({ pantry: '', production: '' });
  const [showForm, setShowForm] = useState(false);
  const [animateOut, setAnimateOut] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editOriginal, setEditOriginal] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const canDiscardForm = useFormDraft(form, showForm, 'stock-draft');
  const [confirmDelete, setConfirmDelete] = useState(null);

  // Stock update modal
  const [showUpdate, setShowUpdate] = useState(false);
  const [updateAnimateOut, setUpdateAnimateOut] = useState(false);
  const [updateItem, setUpdateItem] = useState(null);
  const [logType, setLogType] = useState('in');
  const [logQty, setLogQty] = useState('');
  const [logNote, setLogNote] = useState('');
  const canDiscardUpdate = useFormDraft([updateItem?.id, logType, logQty, logNote], showUpdate, 'stock-update-draft');
  const [itemSearch, setItemSearch] = useState('');
  const [plOpen, setPlOpen] = useState(false);
  const [unitOpen, setUnitOpen] = useState(false);
  const plRef = useRef(null);
  const unitRef = useRef(null);

  const searchedItems = useMemo(() => {
    if (!itemSearch.trim()) return stockItems.filter(s => !s.archived && s.location === locationTab);
    const q = itemSearch.toLowerCase();
    return stockItems.filter(s => !s.archived && s.location === locationTab && s.name.toLowerCase().includes(q));
  }, [stockItems, locationTab, itemSearch]);

  // History view
  const [historyItem, setHistoryItem] = useState(null);
  const [historyAnimateOut, setHistoryAnimateOut] = useState(false);

  // Sort + inline quick-adjust
  const [mainSearch, setMainSearch] = useState('');
  const [sortBy, setSortBy] = useState('lowFirst');
  const [sortOpen, setSortOpen] = useState(false);
  const sortRef = useRef(null);
  const [adjusting, setAdjusting] = useState(new Set());
  const adjustmentLocks = useRef(new Set());
  const [adjustmentError, setAdjustmentError] = useState('');
  const [pending, setPending] = useState({}); // { [itemId]: deltaNumber }

  useFormDraft(pending, true, 'stock-adjustment-draft', EMPTY_PENDING);

  const closeForm = async (saved = false) => {
    if (saved !== true && (saving || !await canDiscardForm())) return;
    setAnimateOut(true);
    setTimeout(() => { setShowForm(false); setAnimateOut(false); }, 200);
  };
  const closeUpdate = async (saved = false) => {
    if (saved !== true && (saving || !await canDiscardUpdate())) return;
    setUpdateAnimateOut(true);
    setTimeout(() => { setShowUpdate(false); setUpdateAnimateOut(false); }, 200);
  };
  const closeHistory = () => { setHistoryAnimateOut(true); setTimeout(() => { setHistoryItem(null); setHistoryAnimateOut(false); }, 200); };

  // Close pricelist dropdown on click outside
  useEffect(() => {
    if (!plOpen) return;
    function handler(e) {
      if (plRef.current && !plRef.current.contains(e.target)) setPlOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [plOpen]);

  // Close unit dropdown on click outside
  useEffect(() => {
    if (!unitOpen) return;
    function handler(e) {
      if (unitRef.current && !unitRef.current.contains(e.target)) setUnitOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [unitOpen]);

  // Close sort dropdown on click outside
  useEffect(() => {
    if (!sortOpen) return;
    function handler(e) {
      if (sortRef.current && !sortRef.current.contains(e.target)) setSortOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [sortOpen]);

  // ESC key closes innermost modal
  useEffect(() => {
    function handleEsc(e) {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (confirmDelete) { setConfirmDelete(null); return; }
      if (showUpdate) { closeUpdate(); return; }
      if (historyItem) { closeHistory(); return; }
      if (showForm) { closeForm(); return; }
    }
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [showForm, showUpdate, historyItem, confirmDelete]);

  // Filter by location + category + search
  const activeCat = catFilter[locationTab];
  const itemsByLocation = useMemo(() => {
    const q = mainSearch.trim().toLowerCase();
    return stockItems.filter(s => {
      if (s.archived) return false;
      if (s.location !== locationTab) return false;
      if (activeCat && !parseCategories(s.category).includes(activeCat)) return false;
      if (q && !s.name.toLowerCase().includes(q) && !(s.brand || '').toLowerCase().includes(q)) return false;
      return true;
    });
  }, [stockItems, locationTab, activeCat, mainSearch]);

  const lowStockCount = useMemo(() => {
    return itemsByLocation.filter(s => s.lowStockThreshold > 0 && (s.currentStock || 0) <= s.lowStockThreshold).length;
  }, [itemsByLocation]);

  const logsForItem = useMemo(() => {
    if (!historyItem) return [];
    return stockLogs.filter(l => !l.reversed && l.stockItemId === historyItem.id);
  }, [stockLogs, historyItem]);


  const openAdd = (loc) => {
    setEditingId(null);
    setForm({ ...emptyForm, location: loc });
    setAnimateOut(false);
    setShowForm(true);
  };
  const openEdit = (item) => {
    setEditOriginal(item);
    setEditingId(item.id);
    setForm({
      name: item.name || '',
      brand: item.brand || '',
      location: item.location || 'pantry',
      categories: parseCategories(item.category),
      unit: item.unit || 'kg',
      currentStock: item.currentStock != null ? String(item.currentStock) : '0',
      lowStockThreshold: item.lowStockThreshold ? String(item.lowStockThreshold) : '',
      pricelistId: item.pricelistId || '',
      notes: item.notes || '',
    });
    setAnimateOut(false);
    setShowForm(true);
  };

  // Copy item: open add form pre-filled with existing item's data
  const openCopy = (item) => {
    setEditingId(null);
    setForm({
      name: `${item.name} (copy)`,
      brand: item.brand || '',
      location: item.location || 'pantry',
      categories: parseCategories(item.category),
      unit: item.unit || 'kg',
      currentStock: '0',
      lowStockThreshold: item.lowStockThreshold ? String(item.lowStockThreshold) : '',
      pricelistId: item.pricelistId || '',
      notes: item.notes || '',
    });
    setAnimateOut(false);
    setShowForm(true);
  };

  const restockedDates = useMemo(() => {
    const dates = new Map();
    for (const log of stockLogs) if (log.type === 'in' && !dates.has(log.stockItemId)) dates.set(log.stockItemId, log.createdAt);
    return dates;
  }, [stockLogs]);
  const lastRestocked = itemId => restockedDates.get(itemId) || null;

  const toggleCat = (cat) => {
    setForm(f => ({ ...f, categories: f.categories.includes(cat) ? f.categories.filter(c => c !== cat) : [...f.categories, cat] }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
    const entry = {
      name: form.name.trim(),
      brand: (form.brand || '').trim(),
      location: form.location,
      category: form.categories.join(','),
      unit: form.pricelistId
        ? (pricelist.find(p => p.id === form.pricelistId)?.packageUnit || form.unit)
        : form.unit,
      lowStockThreshold: form.lowStockThreshold ? parseFloat(form.lowStockThreshold) : 0,
      pricelistId: form.pricelistId || '',
      notes: (form.notes || '').trim(),
    };
    if (!entry.name) return;
    if (editingId) { if (!await updateStockItem(editingId, entry, editOriginal)) return; }
    else {
      entry.currentStock = parseFloat(form.currentStock) || 0;
      if (!await addStockItem(entry)) return;
    }
    closeForm(true);
    } catch (error) { alert(error.message || 'Save failed. Your draft is still here.'); }
    finally { setSaving(false); }
  };

  const handleDelete = async (id) => { if (await deleteStockItem(id)) setConfirmDelete(null); };

  const handleLogSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
    const qty = parseFloat(logQty);
    if (!qty || qty <= 0) return;
    if (!await addStockLog({ stockItemId: updateItem.id, type: logType, quantity: qty, note: logNote.trim() })) return;
    closeUpdate(true);
    } catch (error) { alert(error.message || 'Stock change was not saved.'); }
    finally { setSaving(false); }
  };

  const getUnitLabel = (item) => item.unit || '';

  const formatStock = (item) => {
    const val = (item.currentStock || 0);
    const unit = getUnitLabel(item);
    return `${val.toLocaleString('en-PH')} ${unit}`;
  };

  const countByLoc = loc => stockItems.filter(item => !item.archived && item.location === loc).length;
  const itemValue = useMemo(() => createStockValuation(pricelist), [pricelist]);

  // Summary metrics for the visible (location + category) list
  const metrics = useMemo(() => {
    let low = 0, out = 0, value = 0;
    itemsByLocation.forEach(it => {
      const s = statusOf(it);
      if (s === 'out') out++; else if (s === 'low') low++;
      value += itemValue(it);
    });
    return { total: itemsByLocation.length, low, out, value };
  }, [itemsByLocation, itemValue]);

  // Sorted list for rendering
  const sortedItems = useMemo(() => {
    const rank = { out: 0, low: 1, ok: 2 };
    const arr = [...itemsByLocation];
    if (sortBy === 'lowFirst') arr.sort((a, b) => rank[statusOf(a)] - rank[statusOf(b)] || a.name.localeCompare(b.name));
    else if (sortBy === 'name') arr.sort((a, b) => a.name.localeCompare(b.name));
    else if (sortBy === 'stockHigh') arr.sort((a, b) => (b.currentStock || 0) - (a.currentStock || 0));
    else if (sortBy === 'recent') arr.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    return arr;
  }, [itemsByLocation, sortBy]);

  const [pagination, setPage] = useListPage(sortedItems, JSON.stringify([locationTab, activeCat, mainSearch, sortBy]));
  const [historyPagination, setHistoryPage] = useListPage(logsForItem, historyItem?.id || '');

  // Inline quick-adjust: accumulate a pending delta, commit one stock log on save
  const bumpPending = (item, dir) => {
    if (adjustmentLocks.current.has(item.id)) return;
    setPending(p => {
      const cur = p[item.id] || 0;
      let next = cur + dir;
      // never let projected stock go below zero
      if ((item.currentStock || 0) + next < 0) next = -(item.currentStock || 0);
      const copy = { ...p };
      if (next === 0) delete copy[item.id]; else copy[item.id] = next;
      return copy;
    });
  };
  const commitPending = async (item) => {
    const delta = pending[item.id] || 0;
    if (!delta || adjustmentLocks.current.has(item.id)) return;
    adjustmentLocks.current.add(item.id); setAdjusting(new Set(adjustmentLocks.current)); setAdjustmentError('');
    try {
      if (await addStockLog({ stockItemId: item.id, type: delta > 0 ? 'in' : 'out', quantity: Math.abs(delta), note: 'Quick adjust' }) === false) throw new Error('Stock change was not saved. Your adjustment is still here; retry when connected.');
      setPending(previous => { const next = { ...previous }; delete next[item.id]; return next; });
    } catch (error) { setAdjustmentError(error.message || 'Stock change was not saved. Your adjustment is still here.'); }
    finally { adjustmentLocks.current.delete(item.id); setAdjusting(new Set(adjustmentLocks.current)); }
  };
  const revertPending = (item) => {
    if (adjustmentLocks.current.has(item.id)) return;
    setPending(p => { const copy = { ...p }; delete copy[item.id]; return copy; });
  };
  const stepBtn = { width: 30, height: 30, padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface-2)', color: 'var(--text-1)', cursor: 'pointer', flexShrink: 0 };
  const barWidth = (item, val) => item.lowStockThreshold > 0
    ? `${Math.min(100, Math.max(2, (val / (item.lowStockThreshold * 3)) * 100))}%`
    : `${Math.min(100, Math.max(2, val / 10))}%`;

  // ─── Render ──────────────────────────────────────────────────
  if (loading) return (
    <div>
      <div className="page-header">
        <div>
          <div className="page-title">Stock &amp; Supplies</div>
          <div className="page-subtitle">Loading…</div>
        </div>
      </div>
      <div className="page-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {[1,2,3].map(i => <div key={i} className="skeleton" style={{ height: 60, borderRadius: 'var(--radius)' }} />)}
      </div>
    </div>
  );

  return (
    <div>
      {/* Header */}
      <div className="page-header">
        <div>
          <div className="page-title">Stock &amp; Supplies</div>
          <div className="page-subtitle">
            {stockItems.length} item{stockItems.length !== 1 ? 's' : ''}
            {lowStockCount > 0 && (
              <span style={{ color: 'var(--red)', marginLeft: 8, fontWeight: 600 }}>
                · {lowStockCount} low stock
              </span>
            )}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-sm" onClick={() => {
            setUpdateItem(null); setLogType('in'); setLogQty(''); setLogNote(''); setItemSearch(''); setUpdateAnimateOut(false); setShowUpdate(true);
          }} style={{ background: 'var(--accent)', color: '#fff', border: 'none', display: 'flex', alignItems: 'center', gap: 6 }}>
            <ArrowDown size={14} /> Update Stock
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => openAdd(locationTab)} style={{ color: 'var(--accent)' }}>
            <Plus size={14} /> Add Item
          </button>
        </div>
      </div>

      <div className="page-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* Summary metrics */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8 }}>
          {[
            { label: 'Items', value: metrics.total.toLocaleString('en-PH'), icon: Boxes, color: 'var(--text-1)', accent: 'var(--text-3)' },
            { label: 'Low stock', value: metrics.low.toLocaleString('en-PH'), icon: AlertTriangle, color: metrics.low > 0 ? 'var(--red)' : 'var(--text-1)', accent: 'var(--red)' },
            { label: 'Out of stock', value: metrics.out.toLocaleString('en-PH'), icon: PackageX, color: metrics.out > 0 ? 'var(--red)' : 'var(--text-1)', accent: 'var(--text-3)' },
            { label: 'Est. value', value: peso(metrics.value), icon: Tag, color: 'var(--text-1)', accent: 'var(--accent)' },
          ].map(m => {
            const Icon = m.icon;
            return (
              <div key={m.label} className="card" style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-3)', fontWeight: 600 }}>
                  <Icon size={13} color={m.accent} /> {m.label}
                </div>
                <div style={{ fontSize: 20, fontWeight: 800, color: m.color, lineHeight: 1.1 }}>{m.value}</div>
              </div>
            );
          })}
        </div>

        {/* Location Tabs */}
        <div style={{ display: 'flex', gap: 8 }}>
          {LOCATIONS.map(loc => {
            const Icon = loc.icon;
            const isActive = locationTab === loc.value;
            const count = countByLoc(loc.value);
            return (
              <button key={loc.value} onClick={() => setLocationTab(loc.value)} style={{
                flex: 1, padding: '14px 16px', borderRadius: 14,
                border: `1px solid ${isActive ? 'var(--accent)' : 'var(--border)'}`,
                background: isActive ? 'var(--accent-light)' : 'var(--surface)',
                color: isActive ? 'var(--text-1)' : 'var(--text-2)',
                cursor: 'pointer', transition: 'all 0.2s',
                display: 'flex', alignItems: 'center', gap: 12,
              }}>
                <div style={{
                  width: 40, height: 40, borderRadius: 12,
                  background: isActive ? 'rgba(91,156,255,0.15)' : 'var(--surface-2)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  flexShrink: 0,
                }}>
                  <Icon size={20} color={isActive ? 'var(--accent)' : 'var(--text-3)'} />
                </div>
                <div style={{ textAlign: 'left', flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 700 }}>{loc.label}</div>
                  <div style={{ fontSize: 11, color: isActive ? 'var(--text-2)' : 'var(--text-3)', marginTop: 1 }}>
                    {loc.desc} · {count} item{count !== 1 ? 's' : ''}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {adjustmentError && <p role="alert" style={{ color: 'var(--red)' }}>{adjustmentError}</p>}
        {!!Object.keys(pending).length && <p role="status" style={{ fontSize: 12, color: 'var(--accent)' }}>{Object.keys(pending).length} items have unsaved stock adjustments. Finish or revert them before leaving.</p>}
        {/* Search bar */}
        <div style={{ position: 'relative' }}>
          <Search size={14} color="var(--text-3)" style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
          <input
            className="input"
            value={mainSearch}
            onChange={e => setMainSearch(e.target.value)}
            placeholder="Search items…"
            style={{ width: '100%', paddingLeft: 34, paddingRight: mainSearch ? 34 : undefined, fontSize: 13, borderRadius: 10 }}
          />
          {mainSearch && (
            <button
              onClick={() => setMainSearch('')}
              style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-3)', padding: 4, display: 'flex', alignItems: 'center' }}
            >
              <X size={14} />
            </button>
          )}
        </div>

        {/* Category filter chips + sort */}
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <div className="hide-scrollbar" style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 2, flex: 1, minWidth: 0 }}>
            {[{ value: '', label: 'All' }, ...CATEGORY_OPTS.map(c => ({ value: c, label: c }))].map(cat => {
              const isActive = activeCat === cat.value;
              return (
                <button key={cat.value} onClick={() => setCatFilter(f => ({ ...f, [locationTab]: isActive ? '' : cat.value }))} style={{
                  flexShrink: 0, padding: '6px 14px', borderRadius: 99,
                  border: `1px solid ${isActive ? 'var(--accent)' : 'var(--border)'}`,
                  background: isActive ? 'var(--accent-light)' : 'var(--surface)',
                  color: isActive ? 'var(--accent)' : 'var(--text-2)',
                  fontSize: 12, fontWeight: 600, cursor: 'pointer', transition: 'all 0.15s',
                }}>{cat.label}</button>
              );
            })}
          </div>
          <div ref={sortRef} style={{ position: 'relative', flexShrink: 0 }}>
            <button type="button" className="date-range-btn" onClick={() => setSortOpen(o => !o)}
              style={{ justifyContent: 'space-between', gap: 6, padding: '6px 10px', fontSize: 12, borderRadius: 99 }}>
              <ArrowUpDown size={13} color="var(--text-2)" />
              <span className="desktop-only">{SORT_OPTS.find(s => s.value === sortBy)?.label}</span>
              <ChevronDown size={13} color="var(--text-2)" />
            </button>
            {sortOpen && (
              <div className="date-range-dropdown fade-in" style={{
                position: 'absolute', top: 'calc(100% + 6px)', right: 0, zIndex: 3000,
                minWidth: 170, flexDirection: 'column',
              }}>
                <div style={{ padding: 6, display: 'flex', flexDirection: 'column' }}>
                  {SORT_OPTS.map(o => (
                    <button key={o.value} type="button"
                      className={`date-range-option ${sortBy === o.value ? 'active' : ''}`}
                      onClick={() => { setSortBy(o.value); setSortOpen(false); }}
                    >{o.label}</button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Low stock warning */}
        {lowStockCount > 0 && (
          <div style={{ padding: '10px 14px', background: 'rgba(240,128,128,0.08)', border: '1px solid rgba(240,128,128,0.2)', borderRadius: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertTriangle size={16} color="var(--red)" />
            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--red)' }}>
              {lowStockCount} item{lowStockCount !== 1 ? 's' : ''} below threshold: {itemsByLocation.filter(s => s.lowStockThreshold > 0 && (s.currentStock || 0) <= s.lowStockThreshold).map(s => s.name).join(', ')}
            </span>
          </div>
        )}

        {/* Empty state */}
        {itemsByLocation.length === 0 && (
          <div className="card" style={{ textAlign: 'center', padding: 48 }}>
            <div style={{ marginBottom: 12 }}>
              {LOCATIONS.find(l => l.value === locationTab)?.icon && (
                (() => { const Icon = LOCATIONS.find(l => l.value === locationTab).icon; return <Icon size={40} color="var(--text-3)" />; })()
              )}
            </div>
            <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--text-1)', marginBottom: 6 }}>
              No {locationTab} items{activeCat ? ` in ${activeCat}` : ''}
            </div>
            <div style={{ color: 'var(--text-2)', fontSize: 13, marginBottom: 16 }}>
              Add your first {locationTab} stock item{activeCat ? ` for ${activeCat}` : ''}.
            </div>
            <button className="btn btn-sm" onClick={() => openAdd(locationTab)} style={{ background: 'var(--accent)', color: '#fff', border: 'none' }}>
              <Plus size={14} /> Add to {LOCATIONS.find(l => l.value === locationTab)?.label}
            </button>
          </div>
        )}

        {/* ── MOBILE: Card list ── */}
        {itemsByLocation.length > 0 && isMobile && (
          <div className="mobile-only" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {pagination.rows.map(item => {
              const status = statusOf(item);
              const isLow = status === 'low' || status === 'out';
              const delta = pending[item.id] || 0;
              const shown = (item.currentStock || 0) + delta;
              const numColor = delta !== 0 ? 'var(--accent)' : isLow ? 'var(--red)' : 'var(--text-1)';
              const barColor = status === 'out' ? 'var(--red)' : status === 'low' ? '#f5a623' : 'var(--green)';
              const restocked = lastRestocked(item.id);
              return (
                <div key={item.id} className="card" style={{
                  padding: 12, display: 'flex', flexDirection: 'column', gap: 8,
                  borderColor: isLow ? 'rgba(240,128,128,0.3)' : undefined,
                }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--text-1)', display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.name}</span>
                        {status === 'out' && <span className="badge badge-red" style={{ flexShrink: 0 }}>Out</span>}
                        {status === 'low' && <AlertTriangle size={14} color="var(--red)" style={{ flexShrink: 0 }} />}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 2 }}>
                        {item.brand ? `${item.brand} · ` : ''}{formatStock({ ...item, currentStock: shown })}
                        {restocked && <span style={{ marginLeft: 6 }}>· Restocked {relativeDate(restocked)}</span>}
                      </div>
                    </div>
                    {/* Inline quick-adjust stepper */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                      <button className="mobile-tap-target" disabled={adjusting.has(item.id)} onClick={() => bumpPending(item, -1)} aria-label={`Decrease stock for ${item.name}`} style={stepBtn}><Minus size={15} /></button>
                      <div style={{ textAlign: 'center', minWidth: 44 }}>
                        <div style={{ fontSize: 18, fontWeight: 800, color: numColor }}>{shown.toLocaleString('en-PH')}</div>
                        <div style={{ fontSize: 10, color: 'var(--text-3)' }}>{getUnitLabel(item)}</div>
                      </div>
                      <button className="mobile-tap-target" disabled={adjusting.has(item.id)} onClick={() => bumpPending(item, 1)} aria-label={`Increase stock for ${item.name}`} style={stepBtn}><Plus size={15} /></button>
                    </div>
                  </div>

                  {/* Stock level bar — color-coded */}
                  <div style={{ height: 4, borderRadius: 2, background: 'var(--surface-2)', overflow: 'hidden' }}>
                    <div style={{ height: '100%', borderRadius: 2, transition: 'width 0.3s',
                      background: barColor, width: barWidth(item, shown) }} />
                  </div>

                  {/* Pending commit bar */}
                  {delta !== 0 && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '8px 10px', background: 'var(--accent-light)', border: '1px solid var(--accent)', borderRadius: 10 }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent)' }}>
                        {delta > 0 ? '+' : '−'}{Math.abs(delta).toLocaleString('en-PH')} {getUnitLabel(item)} pending
                      </span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button className="mobile-tap-target" aria-label={`Revert pending stock adjustment for ${item.name}`} disabled={adjusting.has(item.id)} onClick={() => revertPending(item)} style={{ padding: '6px 10px', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--text-2)', cursor: 'pointer', fontSize: 11, fontWeight: 600 }}>Revert</button>
                        <button className="mobile-tap-target" aria-label={`Save stock adjustment for ${item.name}`} disabled={adjusting.has(item.id)} onClick={() => commitPending(item)} style={{ padding: '6px 12px', background: 'var(--accent)', border: 'none', borderRadius: 8, color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 700 }}><Check size={13} /> Save</button>
                      </div>
                    </div>
                  )}

                  {parseCategories(item.category).length > 0 && (
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      {parseCategories(item.category).map(cat => (
                        <span key={cat} style={{ padding: '2px 8px', borderRadius: 99, background: 'var(--accent-light)', color: 'var(--accent)', fontSize: 10, fontWeight: 600 }}>{cat}</span>
                      ))}
                    </div>
                  )}

                  {/* Notes */}
                  {item.notes && (
                    <div style={{ fontSize: 11, color: 'var(--text-3)', fontStyle: 'italic', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      📝 {item.notes}
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end', borderTop: '1px solid var(--border)', paddingTop: 8 }}>
                    <button className="mobile-tap-target" aria-label={`Copy ${item.name}`} onClick={() => openCopy(item)} style={{ padding: '6px 10px', background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--text-2)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 3, fontSize: 11 }}>
                      <Copy size={12} />
                    </button>
                    <button className="mobile-tap-target" aria-label={`View stock history for ${item.name}`} onClick={() => { setHistoryAnimateOut(false); setHistoryPage(1); setHistoryItem(item); }} style={{ padding: '6px 10px', background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--text-2)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 3, fontSize: 11 }}>
                      <History size={12} /> Log
                    </button>
                    <button className="mobile-tap-target" aria-label={`Edit ${item.name}`} onClick={() => openEdit(item)} style={{ padding: '6px 10px', background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--text-2)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 3, fontSize: 11 }}>
                      <Edit2 size={12} />
                    </button>
                    <button className="mobile-tap-target" aria-label={`Delete ${item.name}`} onClick={() => setConfirmDelete(item.id)} style={{ padding: '6px 10px', background: 'rgba(240,128,128,0.08)', border: '1px solid rgba(240,128,128,0.2)', borderRadius: 8, color: 'var(--red)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 3, fontSize: 11 }}>
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* ── DESKTOP: Table ── */}
        {itemsByLocation.length > 0 && !isMobile && (
          <div className="card desktop-only" style={{ padding: 0, overflow: 'hidden' }}>
            <div className="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Category</th>
                    <th>Unit</th>
                    <th>Current Stock</th>
                    <th>Threshold</th>
                    <th>Status</th>
                    <th>Last Restocked</th>
                    <th style={{ width: 180 }}></th>
                  </tr>
                </thead>
                <tbody>
                  {pagination.rows.map(item => {
                    const status = statusOf(item);
                    const isLow = status === 'low' || status === 'out';
                    const delta = pending[item.id] || 0;
                    const shown = (item.currentStock || 0) + delta;
                    const barColor = status === 'out' ? 'var(--red)' : status === 'low' ? '#f5a623' : 'var(--green)';
                    const restocked = lastRestocked(item.id);
                    return (
                      <tr key={item.id} style={{ background: isLow ? 'rgba(240,128,128,0.04)' : undefined }}>
                        <td style={{ fontWeight: 600, color: 'var(--text-1)' }}>
                          <div>{item.name}</div>
                          {item.brand && <span style={{ fontWeight: 400, color: 'var(--text-3)', fontSize: 11 }}>{item.brand}</span>}
                          {item.notes && <div style={{ fontSize: 10, color: 'var(--text-3)', fontStyle: 'italic', marginTop: 2 }}>📝 {item.notes}</div>}
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
                            {parseCategories(item.category).map(cat => (
                              <span key={cat} style={{ padding: '2px 8px', borderRadius: 99, background: 'var(--accent-light)', color: 'var(--accent)', fontSize: 10, fontWeight: 600 }}>{cat}</span>
                            ))}
                          </div>
                        </td>
                        <td style={{ color: 'var(--text-2)' }}>{getUnitLabel(item)}</td>
                        {/* Current stock + inline quick-adjust + mini bar */}
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <button disabled={adjusting.has(item.id)} onClick={() => bumpPending(item, -1)} aria-label="Decrease stock" style={{ ...stepBtn, width: 26, height: 26 }}><Minus size={13} /></button>
                            <span style={{ fontWeight: 700, minWidth: 44, textAlign: 'center', color: delta !== 0 ? 'var(--accent)' : isLow ? 'var(--red)' : 'var(--text-1)' }}>
                              {shown.toLocaleString('en-PH')}
                            </span>
                            <button disabled={adjusting.has(item.id)} onClick={() => bumpPending(item, 1)} aria-label="Increase stock" style={{ ...stepBtn, width: 26, height: 26 }}><Plus size={13} /></button>
                            {delta !== 0 && (
                              <>
                                <button disabled={adjusting.has(item.id)} onClick={() => commitPending(item)} style={{ padding: '4px 8px', background: 'var(--accent)', border: 'none', borderRadius: 6, color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 3, fontSize: 10, fontWeight: 700 }}><Check size={11} /> Save</button>
                                <button disabled={adjusting.has(item.id)} onClick={() => revertPending(item)} aria-label="Revert" style={{ padding: '4px 6px', background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--text-2)', cursor: 'pointer', display: 'flex', alignItems: 'center', fontSize: 10 }}><X size={11} /></button>
                              </>
                            )}
                          </div>
                          {/* Mini stock bar */}
                          <div style={{ height: 3, borderRadius: 2, background: 'var(--surface-2)', overflow: 'hidden', marginTop: 4, maxWidth: 120 }}>
                            <div style={{ height: '100%', borderRadius: 2, transition: 'width 0.3s', background: barColor, width: barWidth(item, shown) }} />
                          </div>
                        </td>
                        <td style={{ color: 'var(--text-2)' }}>
                          {item.lowStockThreshold ? item.lowStockThreshold.toLocaleString('en-PH') : '—'}
                        </td>
                        <td>
                          {status === 'out' ? <span className="badge badge-red">Out of Stock</span>
                            : status === 'low' ? <span className="badge badge-red">Low Stock</span>
                            : <span className="badge badge-green">OK</span>}
                        </td>
                        <td style={{ color: 'var(--text-3)', fontSize: 11, whiteSpace: 'nowrap' }}>
                          {restocked ? relativeDate(restocked) : '—'}
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 4 }}>
                            <button onClick={() => openCopy(item)} title="Copy item" style={{ padding: '4px 8px', background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--text-2)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 3, fontSize: 10 }}>
                              <Copy size={11} />
                            </button>
                            <button aria-label={`View stock history for ${item.name}`} onClick={() => { setHistoryAnimateOut(false); setHistoryPage(1); setHistoryItem(item); }} style={{ padding: '4px 8px', background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--text-2)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 3, fontSize: 10 }}>
                              <History size={11} />
                            </button>
                            <button aria-label={`Edit ${item.name}`} onClick={() => openEdit(item)} style={{ padding: '4px 8px', background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--text-2)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 3, fontSize: 10 }}>
                              <Edit2 size={11} />
                            </button>
                            <button aria-label={`Delete ${item.name}`} onClick={() => setConfirmDelete(item.id)} style={{ padding: '4px 8px', background: 'rgba(240,128,128,0.08)', border: '1px solid rgba(240,128,128,0.2)', borderRadius: 6, color: 'var(--red)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 3, fontSize: 10 }}>
                              <Trash2 size={11} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
        <ListPagination pagination={pagination} onPageChange={setPage} label="Stock items" />
      </div>

      {/* ── Add / Edit Stock Item Modal ── */}
      {showForm && (
        <div className={`pricelist-modal${animateOut ? ' pricelist-modal-out' : ''}`} style={{
          position: 'fixed', inset: 0, zIndex: 9999,
          display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
          background: animateOut ? 'rgba(0,0,0,0)' : 'rgba(0,0,0,0.6)',
          backdropFilter: 'blur(4px)',
          padding: '16px',
          transition: 'background 0.2s ease',
        }} onClick={closeForm}>
          <div onClick={e => e.stopPropagation()} className={`pricelist-modal-content${animateOut ? ' pricelist-modal-content-out' : ''}`} style={{
            background: 'var(--bg-2)', border: '1px solid var(--border)',
            borderRadius: 'var(--radius-lg) var(--radius-lg) 0 0',
            padding: '24px 20px 32px', width: '100%', maxWidth: 480,
            maxHeight: '85vh', overflowY: 'auto',
            boxShadow: '0 -8px 48px rgba(0,0,0,0.6)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-1)' }}>
                {editingId ? 'Edit Item' : 'Add Stock Item'}
              </h2>
              <button onClick={closeForm} style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 8, width: 30, height: 30, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: 'var(--text-2)' }}>
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {/* Location toggle */}
              <div>
                <label className="input-label">Location</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  {LOCATIONS.map(loc => {
                    const Icon = loc.icon;
                    const active = form.location === loc.value;
                    return (
                      <button key={loc.value} type="button" onClick={() => setForm(f => ({ ...f, location: loc.value }))} style={{
                        flex: 1, padding: '10px 12px', borderRadius: 10, display: 'flex', alignItems: 'center', gap: 8,
                        border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
                        background: active ? 'var(--accent-light)' : 'var(--surface)',
                        color: active ? 'var(--text-1)' : 'var(--text-2)',
                        cursor: 'pointer', transition: 'all 0.15s', fontSize: 12, fontWeight: 600,
                      }}>
                        <Icon size={16} /> {loc.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="input-label">Name *</label>
                <input autoFocus className="input" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Frozen Pork Belly Skin On" required />
              </div>

              <div>
                <label className="input-label">Brand</label>
                <input className="input" value={form.brand} onChange={e => setForm(f => ({ ...f, brand: e.target.value }))}
                  placeholder="e.g. Swift, CDO, etc." />
              </div>

              <div ref={plRef} style={{ position: 'relative' }}>
                <label className="input-label">Link to Pricelist (optional)</label>
                <button
                  type="button"
                  className="date-range-btn"
                  onClick={() => setPlOpen(o => !o)}
                  style={{ width: '100%', justifyContent: 'space-between', padding: '8px 12px', fontSize: 13, borderRadius: 'var(--radius-sm)' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, overflow: 'hidden' }}>
                    <Tag size={14} color="var(--accent)" />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {form.pricelistId
                        ? pricelist.find(p => p.id === form.pricelistId)?.name || '— None —'
                        : '— None —'}
                    </span>
                  </div>
                  <ChevronDown size={14} color="var(--text-2)" style={{ flexShrink: 0 }} />
                </button>
                {plOpen && (
                  <div className="date-range-dropdown fade-in" style={{
                    position: 'absolute', top: 'calc(100% + 6px)', left: 0, right: 0, zIndex: 3000,
                    minWidth: 0, flexDirection: 'column',
                  }}>
                    <div style={{ padding: 6, display: 'flex', flexDirection: 'column' }}>
                      <button
                        type="button"
                        className={`date-range-option ${!form.pricelistId ? 'active' : ''}`}
                        onClick={() => { setForm(f => ({ ...f, pricelistId: '' })); setPlOpen(false); }}
                      >— None —</button>
                      <div className="date-range-divider" />
                      {pricelist.map(p => (
                        <button
                          key={p.id}
                          type="button"
                          className={`date-range-option ${form.pricelistId === p.id ? 'active' : ''}`}
                          onClick={() => {
                            setForm(f => ({ ...f, pricelistId: p.id, unit: p.packageUnit }));
                            setPlOpen(false);
                          }}
                        >{p.name} ({p.packageQty} {p.packageUnit})</button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="input-label">Category</label>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {CATEGORY_OPTS.map(cat => {
                    const active = form.categories.includes(cat);
                    return (
                      <button key={cat} type="button" onClick={() => toggleCat(cat)} style={{
                        padding: '7px 14px', borderRadius: 99, fontSize: 12, fontWeight: 600,
                        cursor: 'pointer', transition: 'all 0.15s',
                        border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
                        background: active ? 'var(--accent-light)' : 'var(--surface)',
                        color: active ? 'var(--accent)' : 'var(--text-2)',
                      }}>{cat}</button>
                    );
                  })}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: editingId ? '1fr' : '1fr 1fr', gap: 10 }}>
                <div ref={unitRef} style={{ position: 'relative' }}>
                  <label className="input-label">Unit</label>
                  <button
                    type="button"
                    className="date-range-btn"
                    onClick={() => setUnitOpen(o => !o)}
                    style={{ width: '100%', justifyContent: 'space-between', padding: '8px 12px', fontSize: 13, borderRadius: 'var(--radius-sm)' }}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {UNIT_OPTIONS.find(u => u.value === form.unit)?.label || form.unit}
                    </span>
                    <ChevronDown size={14} color="var(--text-2)" style={{ flexShrink: 0 }} />
                  </button>
                  {unitOpen && (
                    <div className="date-range-dropdown fade-in" style={{
                      position: 'absolute', top: 'calc(100% + 6px)', left: 0, right: 0, zIndex: 3000,
                      minWidth: 0, flexDirection: 'column',
                    }}>
                      <div style={{ padding: 6, display: 'flex', flexDirection: 'column' }}>
                        {UNIT_OPTIONS.map(u => (
                          <button
                            key={u.value}
                            type="button"
                            className={`date-range-option ${form.unit === u.value ? 'active' : ''}`}
                            onClick={() => { setForm(f => ({ ...f, unit: u.value })); setUnitOpen(false); }}
                          >{u.label}</button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
                {!editingId && (
                  <div>
                    <label className="input-label">Initial Stock</label>
                    <input type="number" className="input no-spinner" step="any" min="0" value={form.currentStock}
                      onChange={e => setForm(f => ({ ...f, currentStock: e.target.value }))} placeholder="0" />
                  </div>
                )}
              </div>

              <div>
                <label className="input-label">Low Stock Threshold</label>
                <input type="number" className="input no-spinner" step="any" min="0" value={form.lowStockThreshold}
                  onChange={e => setForm(f => ({ ...f, lowStockThreshold: e.target.value }))}
                  placeholder="Alert when stock drops below this amount" />
              </div>

              <div>
                <label className="input-label">Notes (optional)</label>
                <textarea className="input" rows={2} value={form.notes}
                  onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                  placeholder="e.g. Walk-in cooler, Supplier: Metro Foods"
                  style={{ resize: 'vertical', fontSize: 13 }} />
              </div>

              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
                <button type="button" onClick={closeForm} className="btn btn-ghost btn-sm">Cancel</button>
                <button type="submit" disabled={saving} className="btn btn-sm" style={{ background: 'var(--accent)', color: '#fff', border: 'none' }}>
                  {editingId ? 'Save Changes' : 'Add Item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Update Stock Modal (item-first) ── */}
      {showUpdate && (
        <div className={`pricelist-modal${updateAnimateOut ? ' pricelist-modal-out' : ''}`} style={{
          position: 'fixed', inset: 0, zIndex: 9999,
          display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
          background: updateAnimateOut ? 'rgba(0,0,0,0)' : 'rgba(0,0,0,0.6)',
          backdropFilter: 'blur(4px)', padding: '16px',
          transition: 'background 0.2s ease',
        }} onClick={closeUpdate}>
          <div onClick={e => e.stopPropagation()} className={`pricelist-modal-content${updateAnimateOut ? ' pricelist-modal-content-out' : ''}`} style={{
            background: 'var(--bg-2)', border: '1px solid var(--border)',
            borderRadius: 'var(--radius-lg) var(--radius-lg) 0 0',
            padding: '24px 20px 32px', width: '100%', maxWidth: 420,
            maxHeight: '85vh', overflowY: 'auto',
            boxShadow: '0 -8px 48px rgba(0,0,0,0.6)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-1)' }}>Update Stock</h2>
              <button onClick={closeUpdate} style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 8, width: 30, height: 30, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: 'var(--text-2)' }}>
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleLogSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {/* Step 1: Type */}
              <div>
                <label className="input-label">What are you doing?</label>
                <div style={{ display: 'flex', gap: 6 }}>
                  {LOG_TYPES.map(t => {
                    const Icon = t.icon;
                    return (
                      <button key={t.value} type="button" onClick={() => { setLogType(t.value); setUpdateItem(null); setLogQty(''); }}
                        style={{
                          flex: 1, padding: '10px 8px', borderRadius: 10, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4,
                          border: `1px solid ${logType === t.value ? t.color : 'var(--border)'}`,
                          background: logType === t.value ? 'var(--surface-2)' : 'var(--surface)',
                          color: logType === t.value ? t.color : 'var(--text-2)',
                          cursor: 'pointer', transition: 'all 0.15s', fontSize: 11, fontWeight: 600,
                        }}>
                        <Icon size={16} /> {t.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step 2: Choose item */}
              <div>
                <label className="input-label">Which item?</label>
                {!updateItem ? (
                  <>
                    <input autoFocus className="input" value={itemSearch} onChange={e => setItemSearch(e.target.value)}
                      placeholder={`Search ${locationTab} items...`} />
                    <div style={{ maxHeight: 180, overflowY: 'auto', marginTop: 6, display: 'flex', flexDirection: 'column', gap: 2 }}>
                      {searchedItems.length === 0 ? (
                        <div style={{ padding: '12px', textAlign: 'center', fontSize: 12, color: 'var(--text-3)' }}>No matching items in {locationTab}.</div>
                      ) : (
                        searchedItems.map(item => (
                          <button key={item.id} type="button" onClick={() => { setUpdateItem(item); setItemSearch(''); }}
                            style={{
                              width: '100%', padding: '10px 12px', borderRadius: 8, textAlign: 'left',
                              background: 'var(--surface)', border: '1px solid var(--border)',
                              color: 'var(--text-1)', fontSize: 13, cursor: 'pointer',
                              display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                            }}>
                            <span>{item.name}</span>
                            <span style={{ fontSize: 11, color: 'var(--text-3)' }}>{formatStock(item)}</span>
                          </button>
                        ))
                      )}
                    </div>
                  </>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 12px', background: 'var(--surface)', borderRadius: 8, border: '1px solid var(--accent)' }}>
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-1)' }}>{updateItem.name}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-3)' }}>Current: {formatStock(updateItem)}</div>
                    </div>
                    <button type="button" onClick={() => setUpdateItem(null)} style={{ color: 'var(--text-3)', background: 'none', border: 'none', cursor: 'pointer', fontSize: 11 }}>
                      Change
                    </button>
                  </div>
                )}
              </div>

              {/* Step 3: Quantity + Note (only when item selected) */}
              {updateItem && (
                <>
                  <div>
                    <label className="input-label">
                      {logType === 'adjust' ? 'Set count to' : 'Quantity'} ({getUnitLabel(updateItem)})
                    </label>
                    <input autoFocus type="number" className="input no-spinner" step="any" min="0"
                      value={logQty} onChange={e => setLogQty(e.target.value)}
                      placeholder={logType === 'adjust' ? 'Exact count' : 'Amount'} required />
                  </div>

                  <div>
                    <label className="input-label">Note (optional)</label>
                    <input className="input" value={logNote} onChange={e => setLogNote(e.target.value)}
                      placeholder={logType === 'in' ? 'e.g. Weekly delivery' : logType === 'out' ? 'e.g. Morning prep' : 'e.g. End-of-day count'} />
                  </div>

                  <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
                    <button type="button" onClick={closeUpdate} className="btn btn-ghost btn-sm">Cancel</button>
                    <button type="submit" disabled={saving} className="btn btn-sm" style={{ background: 'var(--accent)', color: '#fff', border: 'none' }}>Update</button>
                  </div>
                </>
              )}
            </form>
          </div>
        </div>
      )}

      {/* ── History / Log Panel ── */}
      {historyItem && (
        <div className={`pricelist-modal${historyAnimateOut ? ' pricelist-modal-out' : ''}`} style={{
          position: 'fixed', inset: 0, zIndex: 9999,
          display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
          background: historyAnimateOut ? 'rgba(0,0,0,0)' : 'rgba(0,0,0,0.6)',
          backdropFilter: 'blur(4px)', padding: '16px',
          transition: 'background 0.2s ease',
        }} onClick={closeHistory}>
          <div onClick={e => e.stopPropagation()} className={`pricelist-modal-content${historyAnimateOut ? ' pricelist-modal-content-out' : ''}`} style={{
            background: 'var(--bg-2)', border: '1px solid var(--border)',
            borderRadius: 'var(--radius-lg) var(--radius-lg) 0 0',
            padding: '24px 20px 32px', width: '100%', maxWidth: 480,
            maxHeight: '75vh', overflowY: 'auto',
            boxShadow: '0 -8px 48px rgba(0,0,0,0.6)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-1)' }}>{historyItem.name}</h2>
                <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 2 }}>
                  {historyItem.location === 'pantry' ? 'Pantry' : 'Production'} · Stock Log
                </div>
              </div>
              <button aria-label="Close stock history" onClick={closeHistory} style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 8, width: 30, height: 30, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: 'var(--text-2)' }}>
                <X size={15} />
              </button>
            </div>

            {logsForItem.length === 0 ? (
              <div style={{ textAlign: 'center', padding: 24, color: 'var(--text-3)', fontSize: 13 }}>No log entries yet.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {historyPagination.rows.map(log => {
                  const typeCfg = LOG_TYPES.find(t => t.value === log.type);
                  const Icon = typeCfg?.icon || RotateCcw;
                  return (
                    <div key={log.id} style={{
                      display: 'flex', alignItems: 'center', gap: 10,
                      padding: '10px 12px', background: 'var(--surface)', borderRadius: 10,
                      border: '1px solid var(--border)',
                    }}>
                      <div style={{ width: 30, height: 30, borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--surface-2)', color: typeCfg?.color || 'var(--text-2)', flexShrink: 0 }}>
                        <Icon size={14} />
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-1)' }}>
                          {log.type === 'in' ? '+' : log.type === 'out' ? '−' : '='}{log.quantity} {getUnitLabel(historyItem)}
                        </div>
                        {log.note && <div style={{ fontSize: 11, color: 'var(--text-2)', marginTop: 1 }}>{log.note}</div>}
                      </div>
                      <div style={{ textAlign: 'right', flexShrink: 0 }}>
                        <div style={{ fontSize: 10, color: 'var(--text-3)' }}>{new Date(log.createdAt).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })}</div>
                        <div style={{ fontSize: 9, color: 'var(--text-3)' }}>{log.createdBy}</div>
                      </div>
                      <button onClick={() => deleteStockLog(log.id)} style={{ padding: '4px', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-3)', borderRadius: 4, flexShrink: 0 }}
                        onMouseEnter={e => { e.currentTarget.style.color = 'var(--red)'; }}
                        onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-3)'; }}>
                        <Trash2 size={12} />
                      </button>
                    </div>
                  );
                })}
                <ListPagination pagination={historyPagination} onPageChange={setHistoryPage} label="Stock history" />
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Delete Confirmation ── */}
      {confirmDelete && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 9999,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)', padding: 16,
        }} onClick={() => setConfirmDelete(null)}>
          <div onClick={e => e.stopPropagation()} style={{
            background: 'var(--bg-2)', border: '1px solid var(--border)',
            borderRadius: 'var(--radius)', padding: '24px', maxWidth: 360, width: '100%',
            boxShadow: '0 16px 48px rgba(0,0,0,0.6)', textAlign: 'center',
          }}>
            <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-1)', marginBottom: 8 }}>Delete this item?</div>
            <div style={{ fontSize: 12, color: 'var(--text-2)', marginBottom: 16 }}>This cannot be undone.</div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
              <button onClick={() => setConfirmDelete(null)} className="btn btn-ghost btn-sm">Cancel</button>
              <button onClick={() => handleDelete(confirmDelete)} className="btn btn-sm" style={{ background: 'var(--red)', color: '#fff', border: 'none' }}>Delete</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
