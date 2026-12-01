import ListPagination from '../components/ListPagination';
import { useMobileLayout } from '../lib/useMobileLayout';
import { useListPage } from '../lib/useListPage';
import { useFormDraft } from '../lib/useFormDraft';
import { useState, useMemo } from 'react';
import { Plus, Edit2, Trash2, X, Package } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { peso, getPricePerBaseUnit, UNIT_OPTIONS } from '../lib/utils';

const CATEGORY_OPTS = ['Kitchen', 'Bar/Cafe', 'Bakery'];
const CAT_FILTERS = [
  { value: '', label: 'All' },
  { value: 'Kitchen', label: 'Kitchen' },
  { value: 'Bar/Cafe', label: 'Bar/Cafe' },
  { value: 'Bakery', label: 'Bakery' },
];

// Parse "Kitchen,Bar/Cafe" → ['Kitchen','Bar/Cafe']
function parseCategories(raw) {
  if (!raw) return [];
  return raw.split(',').map(s => s.trim()).filter(Boolean);
}

const emptyForm = { name: '', categories: [], supplier: '', packageQty: '', packageUnit: 'kg', packagePrice: '' };

export default function Pricelist() {
  const isMobile = useMobileLayout();
  const { pricelist, addPricelistItem, updatePricelistItem, deletePricelistItem, loading } = useApp();
  const [showForm, setShowForm] = useState(false);
  const [animateOut, setAnimateOut] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editOriginal, setEditOriginal] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const canDiscardForm = useFormDraft(form, showForm, 'price-draft');
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [filterCat, setFilterCat] = useState('');
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return pricelist.filter(item => (!filterCat || parseCategories(item.category).includes(filterCat))
      && (!query || [item.name, item.supplier].some(value => String(value || '').toLowerCase().includes(query))));
  }, [pricelist, filterCat, search]);

  const [pagination, setPage] = useListPage(filtered, JSON.stringify([filterCat, search]));

  const closeForm = async (saved = false) => {
    if (saved !== true && (saving || !await canDiscardForm())) return;
    setAnimateOut(true);
    setTimeout(() => { setShowForm(false); setAnimateOut(false); }, 200);
  };

  const openAdd = () => { setEditingId(null); setForm(emptyForm); setAnimateOut(false); setShowForm(true); };
  const openEdit = (item) => {
    setEditOriginal(item);
    setEditingId(item.id);
    setForm({
      name: item.name || '',
      categories: parseCategories(item.category),
      supplier: item.supplier || '',
      packageQty: item.packageQty != null ? String(item.packageQty) : '',
      packageUnit: item.packageUnit || 'kg',
      packagePrice: item.packagePrice != null ? String(item.packagePrice) : '',
    });
    setAnimateOut(false);
    setShowForm(true);
  };

  const toggleCat = (cat) => {
    setForm(f => ({
      ...f,
      categories: f.categories.includes(cat)
        ? f.categories.filter(c => c !== cat)
        : [...f.categories, cat],
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
    const entry = {
      name: form.name.trim(),
      category: form.categories.join(','),
      supplier: form.supplier.trim(),
      packageQty: parseFloat(form.packageQty) || 0,
      packageUnit: form.packageUnit,
      packagePrice: parseFloat(form.packagePrice) || 0,
    };
    if (!entry.name || !entry.packageQty || !entry.packagePrice) return;

    if (editingId) {
      if (!await updatePricelistItem(editingId, entry, editOriginal)) return;
    } else {
      if (!await addPricelistItem(entry)) return;
    }
    closeForm(true);
    } catch (error) { alert(error.message || 'Save failed. Your draft is still here.'); }
    finally { setSaving(false); }
  };

  const handleDelete = (id) => {
    deletePricelistItem(id);
    setConfirmDelete(null);
  };

  // ─── Render ──────────────────────────────────────────────────
  if (loading) return (
    <div>
      <div className="page-header">
        <div>
          <div className="page-title">Pricelist</div>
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
          <div className="page-title">Pricelist</div>
          <div className="page-subtitle">Supplier prices &amp; unit costs</div>
        </div>
        <button className="btn btn-ghost btn-sm" onClick={openAdd} style={{ color: 'var(--accent)' }}>
          <Plus size={14} /> Add Item
        </button>
      </div>

      <div className="page-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
<input className="input" type="search" aria-label="Search supplier prices" placeholder="Search ingredient or supplier" value={search} onChange={event => setSearch(event.target.value)} />
        {/* Category filter chips */}
        {pricelist.length > 0 && (
          <div className="hide-scrollbar" style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 2 }}>
            {CAT_FILTERS.map(cat => (
              <button key={cat.value} onClick={() => setFilterCat(cat.value)} style={{
                flexShrink: 0, padding: '6px 14px', borderRadius: 99,
                border: `1px solid ${filterCat === cat.value ? 'var(--accent)' : 'var(--border)'}`,
                background: filterCat === cat.value ? 'var(--accent-light)' : 'var(--surface)',
                color: filterCat === cat.value ? 'var(--accent)' : 'var(--text-2)',
                fontSize: 12, fontWeight: 600, cursor: 'pointer', transition: 'all 0.15s',
              }}>{cat.label}</button>
            ))}
          </div>
        )}

        {/* Empty state */}
        {pricelist.length === 0 && (
          <div className="card" style={{ textAlign: 'center', padding: 48 }}>
            <div style={{ fontSize: 40, marginBottom: 12 }}><Package size={40} color="var(--text-3)" /></div>
            <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--text-1)', marginBottom: 6 }}>No items yet</div>
            <div style={{ color: 'var(--text-2)', fontSize: 13, marginBottom: 16 }}>
              Add your first supplier price entry to start tracking ingredient costs.
            </div>
            <button className="btn btn-sm" onClick={openAdd} style={{ background: 'var(--accent)', color: '#fff', border: 'none' }}>
              <Plus size={14} /> Add Item
            </button>
          </div>
        )}

        {/* ── MOBILE: Card list ── */}
        {filtered.length > 0 && isMobile && (
          <div className="mobile-only" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {pagination.rows.map(item => {
              const { price: unitPrice, label: unitLabel } = getPricePerBaseUnit(item.packageQty, item.packageUnit, item.packagePrice);
              const cats = parseCategories(item.category);
              return (
                <div key={item.id} className="card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--text-1)' }}>{item.name}</div>
                      {item.supplier && <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 2 }}>{item.supplier}</div>}
                    </div>
                  </div>

                  {cats.length > 0 && (
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      {cats.map(cat => (
                        <span key={cat} style={{ padding: '2px 8px', borderRadius: 99, background: 'var(--accent-light)', color: 'var(--accent)', fontSize: 10, fontWeight: 600 }}>
                          {cat}
                        </span>
                      ))}
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <span style={{ fontSize: 12, color: 'var(--text-3)' }}>
                      {item.packageQty} {item.packageUnit} · {peso(item.packagePrice)}
                    </span>
                    <span style={{ flex: 1, textAlign: 'right', fontSize: 12, fontWeight: 700, color: 'var(--green)' }}>
                      {peso(unitPrice)} <span style={{ fontWeight: 400, fontSize: 10, color: 'var(--text-3)' }}>/ {unitLabel}</span>
                    </span>
                  </div>

                  <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end', borderTop: '1px solid var(--border)', paddingTop: 8 }}>
                    <button aria-label={`Edit ${item.name}`} onClick={() => openEdit(item)} style={{ padding: '6px 10px', background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--text-2)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4, fontSize: 11 }}>
                      <Edit2 size={12} /> Edit
                    </button>
                    <button aria-label={`Delete ${item.name}`} onClick={() => setConfirmDelete(item.id)} style={{ padding: '6px 10px', background: 'rgba(240,128,128,0.08)', border: '1px solid rgba(240,128,128,0.2)', borderRadius: 8, color: 'var(--red)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4, fontSize: 11 }}>
                      <Trash2 size={12} /> Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* ── DESKTOP: Table ── */}
        {filtered.length > 0 && !isMobile && (
          <div className="card desktop-only" style={{ padding: 0, overflow: 'hidden' }}>
            <div className="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Category</th>
                    <th>Supplier</th>
                    <th>Package</th>
                    <th>Price</th>
                    <th>Unit Cost</th>
                    <th style={{ width: 100 }}></th>
                  </tr>
                </thead>
                <tbody>
                  {pagination.rows.map(item => {
                    const { price: unitPrice, label: unitLabel } = getPricePerBaseUnit(item.packageQty, item.packageUnit, item.packagePrice);
                    const cats = parseCategories(item.category);
                    return (
                      <tr key={item.id}>
                        <td style={{ fontWeight: 600, color: 'var(--text-1)' }}>{item.name}</td>
                        <td>
                          <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
                            {cats.map(cat => (
                              <span key={cat} style={{ padding: '2px 8px', borderRadius: 99, background: 'var(--accent-light)', color: 'var(--accent)', fontSize: 10, fontWeight: 600 }}>
                                {cat}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td style={{ color: 'var(--text-2)' }}>{item.supplier || '—'}</td>
                        <td style={{ color: 'var(--text-2)' }}>{item.packageQty} {item.packageUnit}</td>
                        <td style={{ color: 'var(--text-2)' }}>{peso(item.packagePrice)}</td>
                        <td style={{ fontWeight: 700, color: 'var(--green)' }}>
                          {peso(unitPrice)} <span style={{ fontWeight: 400, fontSize: 10, color: 'var(--text-3)' }}>/ {unitLabel}</span>
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 4 }}>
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
        {!filtered.length && pricelist.length > 0 && <p style={{ color: 'var(--text-2)', fontSize: 12 }}>No supplier prices match your filters.</p>}
        <ListPagination pagination={pagination} onPageChange={setPage} label="Supplier prices" />
      </div>

      {/* ── Add / Edit Modal ── */}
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
            background: 'var(--bg-2)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-lg) var(--radius-lg) 0 0',
            padding: '24px 20px 32px',
            width: '100%', maxWidth: 480, maxHeight: '85vh',
            overflowY: 'auto',
            boxShadow: '0 -8px 48px rgba(0,0,0,0.6)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-1)' }}>
                {editingId ? 'Edit Item' : 'Add Item'}
              </h2>
              <button onClick={closeForm} style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 8, width: 30, height: 30, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: 'var(--text-2)' }}>
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label className="input-label">Name *</label>
                <input autoFocus className="input" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Arabica Coffee Beans" required />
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

              <div>
                <label className="input-label">Supplier</label>
                <input className="input" value={form.supplier} onChange={e => setForm(f => ({ ...f, supplier: e.target.value }))}
                  placeholder="e.g. Coffee World Inc." />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label className="input-label">Package Qty *</label>
                  <input type="number" className="input no-spinner" step="any" min="0" value={form.packageQty}
                    onChange={e => setForm(f => ({ ...f, packageQty: e.target.value }))}
                    placeholder="5" required />
                </div>
                <div>
                  <label className="input-label">Unit</label>
                  <select className="input" value={form.packageUnit}
                    onChange={e => setForm(f => ({ ...f, packageUnit: e.target.value }))}>
                    {UNIT_OPTIONS.map(u => (
                      <option key={u.value} value={u.value}>{u.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="input-label">Package Price (₱) *</label>
                <input type="number" className="input no-spinner" step="0.01" min="0" value={form.packagePrice}
                  onChange={e => setForm(f => ({ ...f, packagePrice: e.target.value }))}
                  placeholder="1,200.00" required />
              </div>

              {/* Live preview */}
              {form.packageQty && form.packagePrice && parseFloat(form.packageQty) > 0 && (
                <div style={{ padding: 10, background: 'var(--surface)', borderRadius: 10, border: '1px solid var(--border)', textAlign: 'center' }}>
                  <span style={{ fontSize: 11, color: 'var(--text-3)' }}>Computed unit cost: </span>
                  <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--green)' }}>
                    {(() => {
                      const { price, label } = getPricePerBaseUnit(parseFloat(form.packageQty), form.packageUnit, parseFloat(form.packagePrice));
                      return `${peso(price)} / ${label}`;
                    })()}
                  </span>
                </div>
              )}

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

      {/* ── Delete Confirmation Modal ── */}
      {confirmDelete && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 9999,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: 'rgba(0,0,0,0.6)',
          backdropFilter: 'blur(4px)',
          padding: 16,
        }} onClick={() => setConfirmDelete(null)}>
          <div onClick={e => e.stopPropagation()} style={{
            background: 'var(--bg-2)', border: '1px solid var(--border)',
            borderRadius: 'var(--radius)', padding: '24px',
            maxWidth: 360, width: '100%',
            boxShadow: '0 16px 48px rgba(0,0,0,0.6)',
            textAlign: 'center',
          }}>
            <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-1)', marginBottom: 8 }}>
              Delete this item?
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-2)', marginBottom: 16 }}>
              This cannot be undone.
            </div>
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
