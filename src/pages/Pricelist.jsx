import React, { useState, useMemo } from 'react';
import { Plus, Edit2, Trash2, X, Package } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { peso, getPricePerBaseUnit, getUnitLabel, UNIT_OPTIONS } from '../lib/utils';

const CATEGORIES = [
  { value: '', label: 'All' },
  { value: 'Kitchen', label: 'Kitchen' },
  { value: 'Bar/Cafe', label: 'Bar/Cafe' },
  { value: 'Bakery', label: 'Bakery' },
];

const emptyForm = { name: '', category: '', supplier: '', packageQty: '', packageUnit: 'kg', packagePrice: '' };

export default function Pricelist() {
  const { pricelist, addPricelistItem, updatePricelistItem, deletePricelistItem } = useApp();
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [filterCat, setFilterCat] = useState('');

  const filtered = useMemo(() => {
    if (!filterCat) return pricelist;
    return pricelist.filter(p => p.category === filterCat);
  }, [pricelist, filterCat]);

  const openAdd = () => { setEditingId(null); setForm(emptyForm); setShowForm(true); };
  const openEdit = (item) => {
    setEditingId(item.id);
    setForm({
      name: item.name || '',
      category: item.category || '',
      supplier: item.supplier || '',
      packageQty: item.packageQty != null ? String(item.packageQty) : '',
      packageUnit: item.packageUnit || 'kg',
      packagePrice: item.packagePrice != null ? String(item.packagePrice) : '',
    });
    setShowForm(true);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const entry = {
      name: form.name.trim(),
      category: form.category,
      supplier: form.supplier.trim(),
      packageQty: parseFloat(form.packageQty) || 0,
      packageUnit: form.packageUnit,
      packagePrice: parseFloat(form.packagePrice) || 0,
    };
    if (!entry.name || !entry.packageQty || !entry.packagePrice) return;

    if (editingId) {
      updatePricelistItem(editingId, entry);
    } else {
      addPricelistItem(entry);
    }
    setShowForm(false);
  };

  const handleDelete = (id) => {
    deletePricelistItem(id);
    setConfirmDelete(null);
  };

  const inputS = {
    width: '100%', padding: '10px 12px', borderRadius: 10,
    background: 'var(--surface)', border: '1px solid var(--border)',
    color: 'var(--text-1)', fontSize: 13, outline: 'none',
    boxSizing: 'border-box',
  };

  // ─── Render ──────────────────────────────────────────────────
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
        {/* Category filter chips */}
        {pricelist.length > 0 && (
          <div className="hide-scrollbar" style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 2 }}>
            {CATEGORIES.map(cat => (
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
        {filtered.length > 0 && (
          <div className="mobile-only" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {filtered.map(item => {
              const { price: unitPrice, label: unitLabel } = getPricePerBaseUnit(item.packageQty, item.packageUnit, item.packagePrice);
              return (
                <div key={item.id} className="card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--text-1)' }}>{item.name}</div>
                      {item.supplier && <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 2 }}>{item.supplier}</div>}
                    </div>
                    {item.category && (
                      <span style={{ flexShrink: 0, padding: '3px 8px', borderRadius: 99, background: 'var(--accent-light)', color: 'var(--accent)', fontSize: 10, fontWeight: 600 }}>
                        {item.category}
                      </span>
                    )}
                  </div>

                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <span style={{ fontSize: 12, color: 'var(--text-3)' }}>
                      {item.packageQty} {item.packageUnit} · {peso(item.packagePrice)}
                    </span>
                    <span style={{ flex: 1, textAlign: 'right', fontSize: 12, fontWeight: 700, color: 'var(--green)' }}>
                      {peso(unitPrice)} <span style={{ fontWeight: 400, fontSize: 10, color: 'var(--text-3)' }}>/ {unitLabel}</span>
                    </span>
                  </div>

                  <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end', borderTop: '1px solid var(--border)', paddingTop: 8 }}>
                    <button onClick={() => openEdit(item)} style={{ padding: '6px 10px', background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--text-2)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4, fontSize: 11 }}>
                      <Edit2 size={12} /> Edit
                    </button>
                    <button onClick={() => setConfirmDelete(item.id)} style={{ padding: '6px 10px', background: 'rgba(240,128,128,0.08)', border: '1px solid rgba(240,128,128,0.2)', borderRadius: 8, color: 'var(--red)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4, fontSize: 11 }}>
                      <Trash2 size={12} /> Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* ── DESKTOP: Table ── */}
        {filtered.length > 0 && (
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
                  {filtered.map(item => {
                    const { price: unitPrice, label: unitLabel } = getPricePerBaseUnit(item.packageQty, item.packageUnit, item.packagePrice);
                    return (
                      <tr key={item.id}>
                        <td style={{ fontWeight: 600, color: 'var(--text-1)' }}>{item.name}</td>
                        <td>
                          {item.category && (
                            <span style={{ padding: '2px 8px', borderRadius: 99, background: 'var(--accent-light)', color: 'var(--accent)', fontSize: 10, fontWeight: 600 }}>
                              {item.category}
                            </span>
                          )}
                        </td>
                        <td style={{ color: 'var(--text-2)' }}>{item.supplier || '—'}</td>
                        <td style={{ color: 'var(--text-2)' }}>{item.packageQty} {item.packageUnit}</td>
                        <td style={{ color: 'var(--text-2)' }}>{peso(item.packagePrice)}</td>
                        <td style={{ fontWeight: 700, color: 'var(--green)' }}>
                          {peso(unitPrice)} <span style={{ fontWeight: 400, fontSize: 10, color: 'var(--text-3)' }}>/ {unitLabel}</span>
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 4 }}>
                            <button onClick={() => openEdit(item)} style={{ padding: '4px 8px', background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--text-2)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 3, fontSize: 10 }}>
                              <Edit2 size={11} />
                            </button>
                            <button onClick={() => setConfirmDelete(item.id)} style={{ padding: '4px 8px', background: 'rgba(240,128,128,0.08)', border: '1px solid rgba(240,128,128,0.2)', borderRadius: 6, color: 'var(--red)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 3, fontSize: 10 }}>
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
      </div>

      {/* ── Add / Edit Modal ── */}
      {showForm && (
        <div className="pricelist-modal" style={{
          position: 'fixed', inset: 0, zIndex: 9999,
          display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
          background: 'rgba(0,0,0,0.6)',
          backdropFilter: 'blur(4px)',
          padding: '16px',
        }} onClick={() => setShowForm(false)}>
          <div onClick={e => e.stopPropagation()} style={{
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
              <button onClick={() => setShowForm(false)} style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 8, width: 30, height: 30, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: 'var(--text-2)' }}>
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-2)', marginBottom: 4, textTransform: 'uppercase' }}>Name *</label>
                <input autoFocus value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                  style={inputS} placeholder="e.g. Arabica Coffee Beans" required />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-2)', marginBottom: 4, textTransform: 'uppercase' }}>Category</label>
                <select value={form.category} onChange={e => setForm(f => ({ ...f, category: e.target.value }))}
                  style={{ ...inputS, appearance: 'none', WebkitAppearance: 'none' }}>
                  <option value="">— None —</option>
                  <option value="Kitchen">Kitchen</option>
                  <option value="Bar/Cafe">Bar/Cafe</option>
                  <option value="Bakery">Bakery</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-2)', marginBottom: 4, textTransform: 'uppercase' }}>Supplier</label>
                <input value={form.supplier} onChange={e => setForm(f => ({ ...f, supplier: e.target.value }))}
                  style={inputS} placeholder="e.g. Coffee World Inc." />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-2)', marginBottom: 4, textTransform: 'uppercase' }}>Package Qty *</label>
                  <input type="number" step="any" min="0" value={form.packageQty} onChange={e => setForm(f => ({ ...f, packageQty: e.target.value }))}
                    style={inputS} placeholder="5" required />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-2)', marginBottom: 4, textTransform: 'uppercase' }}>Unit</label>
                  <select value={form.packageUnit} onChange={e => setForm(f => ({ ...f, packageUnit: e.target.value }))}
                    style={{ ...inputS, appearance: 'none', WebkitAppearance: 'none' }}>
                    {UNIT_OPTIONS.map(u => (
                      <option key={u.value} value={u.value}>{u.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--text-2)', marginBottom: 4, textTransform: 'uppercase' }}>Package Price (₱) *</label>
                <input type="number" step="0.01" min="0" value={form.packagePrice} onChange={e => setForm(f => ({ ...f, packagePrice: e.target.value }))}
                  style={inputS} placeholder="1,200.00" required />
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
                <button type="button" onClick={() => setShowForm(false)} className="btn btn-ghost btn-sm">Cancel</button>
                <button type="submit" className="btn btn-sm" style={{ background: 'var(--accent)', color: '#fff', border: 'none' }}>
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
