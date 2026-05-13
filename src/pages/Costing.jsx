import React, { useState, useMemo, useEffect } from 'react';
import { Plus, Edit2, Trash2, X, ChefHat, Search, ChevronDown, ChevronRight, ArrowDown, ArrowUp } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { peso, getPricePerBaseUnit } from '../lib/utils';

const CATEGORY_OPTS = ['Kitchen', 'Bar/Cafe', 'Bakery'];
const CAT_FILTERS = [{ value: '', label: 'All' }, ...CATEGORY_OPTS.map(c => ({ value: c, label: c }))];
const TYPE_OPTS = [
  { value: 'dish', label: 'Dish' },
  { value: 'subrecipe', label: 'Sub-Recipe' },
  { value: 'batch', label: 'Batch (yield)' },
];

const emptyForm = { name: '', category: 'Kitchen', type: 'dish', sellingPrice: '', yield: '', yieldUnit: 'pc', ingredients: [] };
const emptyIng = { pricelistId: '', recipeId: '', qty: '', unit: 'g' };

export default function Costing() {
  const { recipes, pricelist, addRecipe, updateRecipe, deleteRecipe } = useApp();
  const [filterCat, setFilterCat] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [animateOut, setAnimateOut] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [expandedId, setExpandedId] = useState(null);
  const [sortBy, setSortBy] = useState(null); // 'cost' | 'margin'

  const filtered = useMemo(() => {
    let list = filterCat ? recipes.filter(r => r.category === filterCat) : recipes;
    if (sortBy === 'cost') return [...list].sort((a, b) => b.sellingPrice - a.sellingPrice);
    if (sortBy === 'margin') return [...list].sort((a, b) => {
      const ma = a.sellingPrice - computeTotalCost(a);
      const mb = b.sellingPrice - computeTotalCost(b);
      return mb - ma;
    });
    return list;
  }, [recipes, filterCat, sortBy]);

  // ─── Recursive cost computation ─────────────────────────────
  function computeTotalCost(recipe, visited = new Set()) {
    if (!recipe?.ingredients?.length) return 0;
    if (visited.has(recipe.id)) return 0; // guard circular refs
    visited.add(recipe.id);

    let total = 0;
    for (const ing of recipe.ingredients) {
      if (ing.pricelistId) {
        const pl = pricelist.find(p => p.id === ing.pricelistId);
        if (pl) {
          const { price } = getPricePerBaseUnit(pl.packageQty, pl.packageUnit, pl.packagePrice);
          total += price * (ing.qty || 0);
        }
      } else if (ing.recipeId) {
        const sub = recipes.find(r => r.id === ing.recipeId);
        if (sub) {
          total += computeTotalCost(sub, new Set(visited)) * (ing.qty || 1);
        }
      }
    }
    return total;
  }

  function getPerPieceCost(recipe) {
    const total = computeTotalCost(recipe);
    if (recipe.type === 'batch' && recipe.yield > 0) return total / recipe.yield;
    return total;
  }

  function getMargin(recipe) {
    const cost = getPerPieceCost(recipe);
    return recipe.sellingPrice - cost;
  }

  function getMarginPercent(recipe) {
    const cost = getPerPieceCost(recipe);
    if (!recipe.sellingPrice || recipe.sellingPrice <= 0) return 0;
    return ((recipe.sellingPrice - cost) / recipe.sellingPrice) * 100;
  }

  // Category summary
  const catSummary = useMemo(() => {
    const cats = {};
    for (const cat of CATEGORY_OPTS) {
      const items = recipes.filter(r => r.category === cat && r.type !== 'subrecipe' && r.sellingPrice > 0);
      if (items.length === 0) { cats[cat] = null; continue; }
      const totalCost = items.reduce((s, r) => s + getPerPieceCost(r), 0);
      const totalPrice = items.reduce((s, r) => s + r.sellingPrice, 0);
      cats[cat] = totalPrice > 0 ? ((totalPrice - totalCost) / totalPrice * 100).toFixed(1) : 0;
    }
    return cats;
  }, [recipes]);

  // ─── Modal helpers ──────────────────────────────────────────
  const closeForm = () => { setAnimateOut(true); setTimeout(() => { setShowForm(false); setAnimateOut(false); }, 200); };
  const openAdd = () => { setEditingId(null); setForm(emptyForm); setAnimateOut(false); setShowForm(true); };
  const openEdit = (item) => {
    setEditingId(item.id);
    setForm({
      name: item.name || '',
      category: item.category || 'Kitchen',
      type: item.type || 'dish',
      sellingPrice: item.sellingPrice ? String(item.sellingPrice) : '',
      yield: item.yield ? String(item.yield) : '',
      yieldUnit: item.yieldUnit || 'pc',
      ingredients: (item.ingredients || []).map(ing => ({
        pricelistId: ing.pricelistId || '',
        recipeId: ing.recipeId || '',
        qty: ing.qty != null ? String(ing.qty) : '',
        unit: ing.unit || 'g',
      })),
    });
    setAnimateOut(false);
    setShowForm(true);
  };

  const addIng = () => setForm(f => ({ ...f, ingredients: [...f.ingredients, { ...emptyIng }] }));
  const removeIng = (idx) => setForm(f => ({ ...f, ingredients: f.ingredients.filter((_, i) => i !== idx) }));
  const updateIng = (idx, field, val) => {
    setForm(f => {
      const next = [...f.ingredients];
      next[idx] = { ...next[idx], [field]: val };
      // If toggling source, clear the other
      if (field === 'pricelistId' && val) next[idx].recipeId = '';
      if (field === 'recipeId' && val) next[idx].pricelistId = '';
      return { ...f, ingredients: next };
    });
  };

  // Live preview of total cost while editing
  const formPreviewCost = useMemo(() => {
    if (!form.ingredients.length) return 0;
    const temp = { id: '__preview__', ingredients: form.ingredients.map(ing => ({
      pricelistId: ing.pricelistId || null,
      recipeId: ing.recipeId || null,
      qty: parseFloat(ing.qty) || 0,
    })) };
    const total = computeTotalCost(temp);
    if (form.type === 'batch' && form.yield > 0) return total / parseFloat(form.yield);
    return total;
  }, [form.ingredients, form.type, form.yield]);

  const handleSubmit = (e) => {
    e.preventDefault();
    const entry = {
      name: form.name.trim(),
      category: form.category,
      type: form.type,
      sellingPrice: form.sellingPrice ? parseFloat(form.sellingPrice) : 0,
      yield: form.type === 'batch' ? (parseInt(form.yield) || 0) : 0,
      yieldUnit: form.type === 'batch' ? (form.yieldUnit || 'pc') : '',
      ingredients: form.ingredients
        .filter(ing => ing.pricelistId || ing.recipeId)
        .map(ing => ({
          pricelistId: ing.pricelistId || null,
          recipeId: ing.recipeId || null,
          qty: parseFloat(ing.qty) || 0,
          unit: ing.unit || 'g',
        })),
    };
    if (!entry.name || !entry.ingredients.length) return;
    if (editingId) { updateRecipe(editingId, entry); } else { addRecipe(entry); }
    closeForm();
  };

  const handleDelete = (id) => { deleteRecipe(id); setConfirmDelete(null); };

  // ESC key
  useEffect(() => {
    function handleEsc(e) {
      if (e.key !== 'Escape') return;
      if (confirmDelete) { setConfirmDelete(null); return; }
      if (showForm) { closeForm(); return; }
    }
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [showForm, confirmDelete]);

  // Ingredient rendering for expanded view
  function renderIngredient(ing, key) {
    if (ing.pricelistId) {
      const pl = pricelist.find(p => p.id === ing.pricelistId);
      const { price, label } = pl ? getPricePerBaseUnit(pl.packageQty, pl.packageUnit, pl.packagePrice) : { price: 0, label: '' };
      return (
        <div key={key} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '4px 0' }}>
          <span style={{ color: 'var(--text-2)' }}>{pl?.name || 'Unknown'} · {ing.qty}{ing.unit}</span>
          <span style={{ color: 'var(--text-2)' }}>{peso(price * (ing.qty || 0))}</span>
        </div>
      );
    }
    if (ing.recipeId) {
      const sub = recipes.find(r => r.id === ing.recipeId);
      const cost = sub ? computeTotalCost(sub) : 0;
      return (
        <div key={key} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '4px 0' }}>
          <span style={{ color: 'var(--accent)' }}>{sub?.name || 'Unknown'} · {ing.qty || 1} serving</span>
          <span style={{ color: 'var(--accent)' }}>{peso(cost)}</span>
        </div>
      );
    }
    return null;
  }

  // ─── Render ──────────────────────────────────────────────────
  return (
    <div>
      {/* Header */}
      <div className="page-header">
        <div>
          <div className="page-title">Costing Analysis</div>
          <div className="page-subtitle">
            {recipes.length} recipe{recipes.length !== 1 ? 's' : ''}
            {['Kitchen', 'Bar/Cafe', 'Bakery'].map(cat => {
              const pct = catSummary[cat];
              if (pct == null) return null;
              return (
                <span key={cat} style={{ marginLeft: 10, fontSize: 11, color: 'var(--text-3)' }}>
                  {cat}: <span style={{ color: pct >= 70 ? 'var(--green)' : pct >= 50 ? 'var(--yellow)' : 'var(--red)', fontWeight: 600 }}>{pct}%</span>
                </span>
              );
            })}
          </div>
        </div>
        <button className="btn btn-ghost btn-sm" onClick={openAdd} style={{ color: 'var(--accent)' }}>
          <Plus size={14} /> Add Recipe
        </button>
      </div>

      <div className="page-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* Category chips + sort */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div className="hide-scrollbar" style={{ display: 'flex', gap: 6, overflowX: 'auto', flex: 1 }}>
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
          <button onClick={() => setSortBy(s => s === 'margin' ? null : 'margin')} style={{
            padding: '6px 12px', borderRadius: 99, fontSize: 11, fontWeight: 600, cursor: 'pointer',
            border: `1px solid ${sortBy === 'margin' ? 'var(--accent)' : 'var(--border)'}`,
            background: sortBy === 'margin' ? 'var(--accent-light)' : 'var(--surface)',
            color: sortBy === 'margin' ? 'var(--accent)' : 'var(--text-2)',
            display: 'flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap',
          }}>
            {sortBy === 'margin' ? <ArrowUp size={12} /> : <ArrowDown size={12} />} Margin
          </button>
        </div>

        {/* Empty state */}
        {recipes.length === 0 && (
          <div className="card" style={{ textAlign: 'center', padding: 48 }}>
            <div><ChefHat size={40} color="var(--text-3)" style={{ marginBottom: 12 }} /></div>
            <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--text-1)', marginBottom: 6 }}>No recipes yet</div>
            <div style={{ color: 'var(--text-2)', fontSize: 13, marginBottom: 16 }}>
              Add recipes to start calculating food costs and profit margins.
            </div>
            <button className="btn btn-sm" onClick={openAdd} style={{ background: 'var(--accent)', color: '#fff', border: 'none' }}>
              <Plus size={14} /> Add Recipe
            </button>
          </div>
        )}

        {/* ── MOBILE: Card list ── */}
        {filtered.length > 0 && (
          <div className="mobile-only" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {filtered.map(recipe => {
              const totalCost = computeTotalCost(recipe);
              const perPiece = getPerPieceCost(recipe);
              const margin = getMargin(recipe);
              const marginPct = getMarginPercent(recipe);
              const isBatch = recipe.type === 'batch';
              const isExpanded = expandedId === recipe.id;
              return (
                <div key={recipe.id} className="card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div onClick={() => setExpandedId(isExpanded ? null : recipe.id)} style={{ cursor: 'pointer' }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--text-1)' }}>{recipe.name}</div>
                        <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                          <span style={{ padding: '2px 7px', borderRadius: 99, background: 'var(--accent-light)', color: 'var(--accent)', fontSize: 9, fontWeight: 600 }}>{recipe.category}</span>
                          <span style={{ padding: '2px 7px', borderRadius: 99, background: 'var(--surface-2)', color: 'var(--text-2)', fontSize: 9, fontWeight: 600 }}>
                            {isBatch ? `Batch ×${recipe.yield || '?'}` : recipe.type === 'subrecipe' ? 'Sub' : 'Dish'}
                          </span>
                        </div>
                      </div>
                      <div style={{ textAlign: 'right', flexShrink: 0 }}>
                        <div style={{ fontSize: 10, color: 'var(--text-3)', textTransform: 'uppercase' }}>Cost</div>
                        <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--text-1)' }}>
                          {peso(isBatch ? perPiece : totalCost)}
                          {isBatch && <span style={{ fontSize: 10, color: 'var(--text-3)' }}>/pc</span>}
                        </div>
                        {recipe.sellingPrice > 0 && (
                          <div style={{ fontSize: 11, fontWeight: 700, color: margin >= 0 ? 'var(--green)' : 'var(--red)' }}>
                            {marginPct.toFixed(0)}% margin
                          </div>
                        )}
                      </div>
                      <div style={{ color: 'var(--text-3)', flexShrink: 0, alignSelf: 'center' }}>
                        {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                      </div>
                    </div>
                  </div>

                  {/* Expanded ingredient breakdown */}
                  {isExpanded && (
                    <div style={{ borderTop: '1px solid var(--border)', paddingTop: 8 }}>
                      <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', marginBottom: 6 }}>Ingredients</div>
                      {recipe.ingredients.map((ing, i) => renderIngredient(ing, i))}
                      <div style={{ borderTop: '1px solid var(--border)', paddingTop: 6, marginTop: 4, display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-1)' }}>Total{isBatch ? '/pc' : ''}</span>
                        <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-1)' }}>{peso(isBatch ? perPiece : totalCost)}</span>
                      </div>
                      {recipe.sellingPrice > 0 && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 2 }}>
                          <span style={{ fontSize: 10, color: 'var(--text-3)' }}>Sells for {peso(recipe.sellingPrice)}</span>
                          <span style={{ fontSize: 11, fontWeight: 700, color: margin >= 0 ? 'var(--green)' : 'var(--red)' }}>
                            {margin >= 0 ? 'Profit' : 'Loss'}: {peso(Math.abs(margin))}
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end', borderTop: '1px solid var(--border)', paddingTop: 8 }}>
                    <button onClick={() => openEdit(recipe)} style={{ padding: '6px 10px', background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--text-2)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4, fontSize: 11 }}>
                      <Edit2 size={12} /> Edit
                    </button>
                    <button onClick={() => setConfirmDelete(recipe.id)} style={{ padding: '6px 10px', background: 'rgba(240,128,128,0.08)', border: '1px solid rgba(240,128,128,0.2)', borderRadius: 8, color: 'var(--red)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4, fontSize: 11 }}>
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
                    <th>Recipe</th>
                    <th>Category</th>
                    <th>Type</th>
                    <th>Cost</th>
                    <th>Price</th>
                    <th>Margin</th>
                    <th style={{ width: 80 }}></th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(recipe => {
                    const totalCost = computeTotalCost(recipe);
                    const perPiece = getPerPieceCost(recipe);
                    const marginPct = getMarginPercent(recipe);
                    const margin = getMargin(recipe);
                    const isBatch = recipe.type === 'batch';
                    const isExpanded = expandedId === recipe.id;
                    return (
                      <React.Fragment key={recipe.id}>
                        <tr onClick={() => setExpandedId(isExpanded ? null : recipe.id)}
                          style={{ cursor: 'pointer' }}>
                          <td style={{ fontWeight: 600, color: 'var(--text-1)' }}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                              {isExpanded ? <ChevronDown size={12} color="var(--text-3)" /> : <ChevronRight size={12} color="var(--text-3)" />}
                              {recipe.name}
                            </span>
                          </td>
                          <td>
                            <span style={{ padding: '2px 8px', borderRadius: 99, background: 'var(--accent-light)', color: 'var(--accent)', fontSize: 10, fontWeight: 600 }}>{recipe.category}</span>
                          </td>
                          <td style={{ color: 'var(--text-2)', fontSize: 12 }}>
                            {isBatch ? `Batch ×${recipe.yield}` : recipe.type === 'subrecipe' ? 'Sub-Recipe' : 'Dish'}
                          </td>
                          <td style={{ fontWeight: 700, color: 'var(--text-1)' }}>
                            {peso(isBatch ? perPiece : totalCost)}
                            {isBatch && <span style={{ fontSize: 10, color: 'var(--text-3)' }}>/pc</span>}
                          </td>
                          <td style={{ color: 'var(--text-1)' }}>
                            {recipe.sellingPrice > 0 ? peso(recipe.sellingPrice) : '—'}
                          </td>
                          <td>
                            {recipe.sellingPrice > 0 ? (
                              <span style={{ fontWeight: 700, color: margin >= 0 ? 'var(--green)' : 'var(--red)' }}>
                                {marginPct.toFixed(0)}%
                              </span>
                            ) : <span style={{ color: 'var(--text-3)' }}>—</span>}
                          </td>
                          <td>
                            <div style={{ display: 'flex', gap: 4 }}>
                              <button onClick={e => { e.stopPropagation(); openEdit(recipe); }} style={{ padding: '4px 8px', background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--text-2)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 3, fontSize: 10 }}>
                                <Edit2 size={11} />
                              </button>
                              <button onClick={e => { e.stopPropagation(); setConfirmDelete(recipe.id); }} style={{ padding: '4px 8px', background: 'rgba(240,128,128,0.08)', border: '1px solid rgba(240,128,128,0.2)', borderRadius: 6, color: 'var(--red)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 3, fontSize: 10 }}>
                                <Trash2 size={11} />
                              </button>
                            </div>
                          </td>
                        </tr>
                        {/* Expanded ingredient row */}
                        {isExpanded && (
                          <tr>
                            <td colSpan={7} style={{ background: 'var(--surface)', padding: '14px 20px' }}>
                              <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', marginBottom: 8 }}>Ingredients</div>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 2, maxWidth: 500 }}>
                                {recipe.ingredients.map((ing, i) => renderIngredient(ing, i))}
                                <div style={{ borderTop: '1px solid var(--border)', paddingTop: 8, marginTop: 4, display: 'flex', justifyContent: 'space-between' }}>
                                  <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-1)' }}>Total{isBatch ? '/pc' : ''}</span>
                                  <span style={{ fontSize: 14, fontWeight: 800, color: 'var(--text-1)' }}>{peso(isBatch ? perPiece : totalCost)}</span>
                                </div>
                                {recipe.sellingPrice > 0 && (
                                  <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 2 }}>
                                    <span style={{ fontSize: 11, color: 'var(--text-3)' }}>Sells for {peso(recipe.sellingPrice)}</span>
                                    <span style={{ fontSize: 12, fontWeight: 700, color: margin >= 0 ? 'var(--green)' : 'var(--red)' }}>
                                      {margin >= 0 ? 'Profit' : 'Loss'}: {peso(Math.abs(margin))} ({marginPct.toFixed(0)}%)
                                    </span>
                                  </div>
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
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
        <div className={`pricelist-modal${animateOut ? ' pricelist-modal-out' : ''}`} style={{
          position: 'fixed', inset: 0, zIndex: 9999,
          display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
          background: animateOut ? 'rgba(0,0,0,0)' : 'rgba(0,0,0,0.6)',
          backdropFilter: 'blur(4px)', padding: '16px',
          transition: 'background 0.2s ease',
        }} onClick={closeForm}>
          <div onClick={e => e.stopPropagation()} className={`pricelist-modal-content${animateOut ? ' pricelist-modal-content-out' : ''}`} style={{
            background: 'var(--bg-2)', border: '1px solid var(--border)',
            borderRadius: 'var(--radius-lg) var(--radius-lg) 0 0',
            padding: '24px 20px 32px', width: '100%', maxWidth: 540,
            maxHeight: '85vh', overflowY: 'auto',
            boxShadow: '0 -8px 48px rgba(0,0,0,0.6)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-1)' }}>
                {editingId ? 'Edit Recipe' : 'Add Recipe'}
              </h2>
              <button onClick={closeForm} style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 8, width: 30, height: 30, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: 'var(--text-2)' }}>
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label className="input-label">Name *</label>
                <input autoFocus className="input" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Carbonara" required />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label className="input-label">Category</label>
                  <select className="input" value={form.category} onChange={e => setForm(f => ({ ...f, category: e.target.value }))}>
                    {CATEGORY_OPTS.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="input-label">Type</label>
                  <select className="input" value={form.type} onChange={e => setForm(f => ({ ...f, type: e.target.value }))}>
                    {TYPE_OPTS.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                </div>
              </div>

              {(form.type === 'dish' || form.type === 'subrecipe') && (
                <div>
                  <label className="input-label">Selling Price (₱)</label>
                  <input type="number" className="input no-spinner" step="0.01" min="0" value={form.sellingPrice}
                    onChange={e => setForm(f => ({ ...f, sellingPrice: e.target.value }))}
                    placeholder={form.type === 'subrecipe' ? '0 if not sold separately' : 'e.g. 295'} />
                </div>
              )}

              {form.type === 'batch' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <label className="input-label">Selling Price per Pc (₱)</label>
                    <input type="number" className="input no-spinner" step="0.01" min="0" value={form.sellingPrice}
                      onChange={e => setForm(f => ({ ...f, sellingPrice: e.target.value }))} placeholder="e.g. 15" />
                  </div>
                  <div>
                    <label className="input-label">Yield (pcs per batch)</label>
                    <input type="number" className="input no-spinner" step="1" min="1" value={form.yield}
                      onChange={e => setForm(f => ({ ...f, yield: e.target.value }))} placeholder="24" />
                  </div>
                </div>
              )}

              {/* Ingredients */}
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                  <label className="input-label" style={{ margin: 0 }}>Ingredients *</label>
                  <button type="button" onClick={addIng} style={{
                    padding: '4px 10px', background: 'var(--accent-light)', border: 'none', borderRadius: 6,
                    color: 'var(--accent)', fontSize: 11, fontWeight: 600, cursor: 'pointer',
                    display: 'flex', alignItems: 'center', gap: 4,
                  }}><Plus size={12} /> Add</button>
                </div>

                {form.ingredients.length === 0 ? (
                  <div style={{ padding: '14px', textAlign: 'center', color: 'var(--text-3)', fontSize: 12, background: 'var(--surface)', borderRadius: 8, border: '1px dashed var(--border)' }}>
                    No ingredients yet. Click "Add" to start.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {form.ingredients.map((ing, idx) => (
                      <div key={idx} style={{
                        display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6,
                        padding: '10px', background: 'var(--surface)', borderRadius: 8,
                        border: '1px solid var(--border)', position: 'relative',
                      }}>
                        <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 4 }}>
                          <button type="button" onClick={() => updateIng(idx, 'pricelistId', ing.pricelistId ? '' : (ing.recipeId ? '' : '_'))} style={{
                            flex: 1, padding: '5px 8px', borderRadius: 6, fontSize: 10, fontWeight: 600, cursor: 'pointer',
                            border: `1px solid ${ing.pricelistId || (!ing.recipeId && !ing.pricelistId) ? 'var(--accent)' : 'var(--border)'}`,
                            background: ing.pricelistId || (!ing.recipeId && !ing.pricelistId) ? 'var(--accent-light)' : 'transparent',
                            color: ing.pricelistId || (!ing.recipeId && !ing.pricelistId) ? 'var(--accent)' : 'var(--text-3)',
                          }}>Pricelist</button>
                          <button type="button" onClick={() => updateIng(idx, 'recipeId', ing.recipeId ? '' : (ing.pricelistId ? '' : '_'))} style={{
                            flex: 1, padding: '5px 8px', borderRadius: 6, fontSize: 10, fontWeight: 600, cursor: 'pointer',
                            border: `1px solid ${ing.recipeId ? 'var(--accent)' : 'var(--border)'}`,
                            background: ing.recipeId ? 'var(--accent-light)' : 'transparent',
                            color: ing.recipeId ? 'var(--accent)' : 'var(--text-3)',
                          }}>Sub-Recipe</button>
                        </div>

                        {/* Dropdown */}
                        {ing.recipeId ? (
                          <select className="input" value={ing.recipeId} onChange={e => updateIng(idx, 'recipeId', e.target.value)} style={{ gridColumn: '1 / -1', fontSize: 11 }}>
                            <option value="">Select sub-recipe...</option>
                            {recipes.filter(r => r.id !== editingId).map(r => (
                              <option key={r.id} value={r.id}>{r.name} ({r.category})</option>
                            ))}
                          </select>
                        ) : (
                          <select className="input" value={ing.pricelistId} onChange={e => updateIng(idx, 'pricelistId', e.target.value)} style={{ gridColumn: '1 / -1', fontSize: 11 }}>
                            <option value="">Select from pricelist...</option>
                            {pricelist.map(p => (
                              <option key={p.id} value={p.id}>{p.name} ({p.packageQty}{p.packageUnit})</option>
                            ))}
                          </select>
                        )}

                        <div>
                          <label className="input-label" style={{ fontSize: 9 }}>Qty</label>
                          <input type="number" className="input no-spinner" style={{ fontSize: 11, padding: '6px 8px' }}
                            step="any" min="0" value={ing.qty} onChange={e => updateIng(idx, 'qty', e.target.value)}
                            placeholder="0" />
                        </div>
                        <div>
                          <label className="input-label" style={{ fontSize: 9 }}>Unit</label>
                          <select className="input" style={{ fontSize: 11, padding: '6px 8px' }} value={ing.unit}
                            onChange={e => updateIng(idx, 'unit', e.target.value)}>
                            {ing.recipeId ? (
                              <option value="serving">serving</option>
                            ) : (
                              ['g', 'ml', 'pc', 'kg', 'L'].map(u => <option key={u} value={u}>{u}</option>)
                            )}
                          </select>
                        </div>

                        <button type="button" onClick={() => removeIng(idx)} style={{
                          position: 'absolute', top: 4, right: 4,
                          background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-3)', padding: 2, borderRadius: 4,
                        }} onMouseEnter={e => e.currentTarget.style.color = 'var(--red)'}
                          onMouseLeave={e => e.currentTarget.style.color = 'var(--text-3)'}>
                          <X size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Live total preview */}
              {form.ingredients.some(i => i.pricelistId || i.recipeId) && (
                <div style={{ padding: '12px', background: 'var(--surface)', borderRadius: 10, border: '1px solid var(--border)', textAlign: 'center' }}>
                  <span style={{ fontSize: 11, color: 'var(--text-3)' }}>Total cost: </span>
                  <span style={{ fontSize: 15, fontWeight: 800, color: 'var(--green)' }}>
                    {peso(formPreviewCost)}
                    {form.type === 'batch' && form.yield > 0 && (
                      <span style={{ fontSize: 11, fontWeight: 400 }}> / pc</span>
                    )}
                  </span>
                  {form.sellingPrice && formPreviewCost > 0 && (
                    <span style={{ fontSize: 11, marginLeft: 10, fontWeight: 700, color: parseFloat(form.sellingPrice) > formPreviewCost ? 'var(--green)' : 'var(--red)' }}>
                      {((parseFloat(form.sellingPrice) - formPreviewCost) / parseFloat(form.sellingPrice) * 100).toFixed(0)}% margin
                    </span>
                  )}
                </div>
              )}

              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
                <button type="button" onClick={closeForm} className="btn btn-ghost btn-sm">Cancel</button>
                <button type="submit" className="btn btn-sm" style={{ background: 'var(--accent)', color: '#fff', border: 'none' }}>
                  {editingId ? 'Save Changes' : 'Add Recipe'}
                </button>
              </div>
            </form>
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
            <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-1)', marginBottom: 8 }}>Delete this recipe?</div>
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
