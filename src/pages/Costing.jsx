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

// ─── Mark-up Rates ──────────────────────────────────────────
const MARKUP_RATES = [
  { label: 'Overhead/Utilities', pct: 20 },
  { label: 'Labor',              pct: 20 },
  { label: 'VAT',                pct: 12 },
  { label: 'Breakages',          pct: 15 },
  { label: 'Others',             pct: 15 },
  { label: 'S.C. Disc',          pct: 20 },
];

function computeMarkups(ingredientCost) {
  let totalMarkup = 0;
  const items = MARKUP_RATES.map(({ label, pct }) => {
    const amount = ingredientCost * (pct / 100);
    totalMarkup += amount;
    return { label, pct, amount };
  });
  return { items, totalMarkup, totalWithMarkup: ingredientCost + totalMarkup };
}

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
      {showForm && (() => {
        const ingredientCost = formPreviewCost;
        const markups = computeMarkups(ingredientCost);
        const sp = parseFloat(form.sellingPrice) || 0;
        const profit = sp - markups.totalWithMarkup;
        const profitPct = sp > 0 ? (profit / sp * 100) : 0;

        return (
        <div className={`pricelist-modal${animateOut ? ' pricelist-modal-out' : ''}`} style={{
          position: 'fixed', inset: 0, zIndex: 9999,
          display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
          background: animateOut ? 'rgba(0,0,0,0)' : 'rgba(0,0,0,0.6)',
          backdropFilter: 'blur(4px)', padding: '16px',
          transition: 'background 0.2s ease',
        }} onClick={closeForm}>
          <div onClick={e => e.stopPropagation()} className={`pricelist-modal-content${animateOut ? ' pricelist-modal-content-out' : ''}`} style={{
            background: '#121212', border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: 'var(--radius-lg) var(--radius-lg) 0 0',
            width: '100%', maxWidth: 1100, maxHeight: '95vh',
            display: 'flex', flexDirection: 'column', overflow: 'hidden',
            boxShadow: '0 -8px 48px rgba(0,0,0,0.6)',
          }}>
            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '20px', borderBottom: '1px solid rgba(255,255,255,0.05)', flexShrink: 0 }}>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 500, color: '#fff' }}>
                {editingId ? 'Edit Recipe Costing' : 'New Recipe Costing'}
              </h2>
              <button onClick={closeForm} style={{ color: 'rgba(255,255,255,0.5)', background: 'none', border: 'none', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, overflow: 'hidden' }}>
              {/* Body — two columns */}
              <div style={{ display: 'flex', flex: 1, minHeight: 0, overflow: 'hidden' }}>
                {/* Left Column */}
                <div style={{ flex: '1 1 0', padding: '24px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 20 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                    <div>
                      <label style={{ display: 'block', fontSize: 11, color: 'rgba(255,255,255,0.4)', marginBottom: 6, fontWeight: 500 }}>Recipe Name *</label>
                      <input autoFocus className="input" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                        placeholder="e.g. Carbonara" required />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: 11, color: 'rgba(255,255,255,0.4)', marginBottom: 6, fontWeight: 500 }}>Department</label>
                      <select className="input" value={form.category} onChange={e => setForm(f => ({ ...f, category: e.target.value }))}>
                        {CATEGORY_OPTS.map(c => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </div>
                  </div>

                  {/* Batch fields */}
                  {form.type === 'batch' && (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                      <div>
                        <label style={{ display: 'block', fontSize: 11, color: 'rgba(255,255,255,0.4)', marginBottom: 6, fontWeight: 500 }}>Yield (pcs per batch)</label>
                        <input type="number" className="input no-spinner" step="1" min="1" value={form.yield}
                          onChange={e => setForm(f => ({ ...f, yield: e.target.value }))} placeholder="24" />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: 11, color: 'rgba(255,255,255,0.4)', marginBottom: 6, fontWeight: 500 }}>Type</label>
                        <select className="input" value={form.type} onChange={e => setForm(f => ({ ...f, type: e.target.value }))}>
                          {TYPE_OPTS.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                        </select>
                      </div>
                    </div>
                  )}

                  {/* Ingredients section */}
                  <div>
                    <h3 style={{ fontSize: 13, fontWeight: 600, color: '#fff', margin: '0 0 4px' }}>Ingredients</h3>

                    {/* Column labels */}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 80px 80px 100px', gap: 10, padding: '0 4px 6px', fontSize: 9, fontWeight: 700, color: 'rgba(255,255,255,0.3)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                      <span>Ingredient Name</span>
                      <span style={{ textAlign: 'center' }}>Qty</span>
                      <span style={{ textAlign: 'center' }}>Unit</span>
                      <span style={{ textAlign: 'right' }}>Cost</span>
                    </div>

                    {/* Ingredient rows */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {form.ingredients.map((ing, idx) => {
                        let ingCost = 0;
                        let ingName = '';
                        if (ing.pricelistId) {
                          const pl = pricelist.find(p => p.id === ing.pricelistId);
                          if (pl) {
                            const { price } = getPricePerBaseUnit(pl.packageQty, pl.packageUnit, pl.packagePrice);
                            ingCost = price * (parseFloat(ing.qty) || 0);
                            ingName = pl.name;
                          }
                        } else if (ing.recipeId) {
                          const sub = recipes.find(r => r.id === ing.recipeId);
                          if (sub) { ingCost = computeTotalCost(sub); ingName = sub.name; }
                        }
                        return (
                        <div key={idx} style={{
                          display: 'grid', gridTemplateColumns: '1fr 80px 80px 100px', gap: 10,
                          alignItems: 'center', padding: '8px 10px',
                          background: '#1a1a1a', borderRadius: 8, border: '1px solid rgba(255,255,255,0.06)',
                          position: 'relative', fontSize: 12,
                        }}>
                          {/* Source toggle + name */}
                          <div style={{ display: 'flex', gap: 4, minWidth: 0 }}>
                            <button type="button" onClick={() => updateIng(idx, 'pricelistId', ing.pricelistId ? '' : (ing.recipeId ? '' : '_'))}
                              style={{
                                flexShrink: 0, padding: '2px 6px', borderRadius: 4, fontSize: 9, fontWeight: 600, cursor: 'pointer',
                                border: `1px solid ${ing.pricelistId || (!ing.recipeId && !ing.pricelistId) ? 'var(--accent)' : 'rgba(255,255,255,0.08)'}`,
                                background: ing.pricelistId || (!ing.recipeId && !ing.pricelistId) ? 'var(--accent-light)' : 'transparent',
                                color: ing.pricelistId || (!ing.recipeId && !ing.pricelistId) ? 'var(--accent)' : 'rgba(255,255,255,0.3)',
                              }}>P</button>
                            <button type="button" onClick={() => updateIng(idx, 'recipeId', ing.recipeId ? '' : (ing.pricelistId ? '' : '_'))}
                              style={{
                                flexShrink: 0, padding: '2px 6px', borderRadius: 4, fontSize: 9, fontWeight: 600, cursor: 'pointer',
                                border: `1px solid ${ing.recipeId ? 'var(--accent)' : 'rgba(255,255,255,0.08)'}`,
                                background: ing.recipeId ? 'var(--accent-light)' : 'transparent',
                                color: ing.recipeId ? 'var(--accent)' : 'rgba(255,255,255,0.3)',
                              }}>R</button>

                            {ing.recipeId ? (
                              <select className="input" value={ing.recipeId} onChange={e => updateIng(idx, 'recipeId', e.target.value)}
                                style={{ fontSize: 11, padding: '4px 6px', flex: 1, minWidth: 0 }}>
                                <option value="">Select...</option>
                                {recipes.filter(r => r.id !== editingId).map(r => (
                                  <option key={r.id} value={r.id}>{r.name}</option>
                                ))}
                              </select>
                            ) : ing.pricelistId ? (
                              <select className="input" value={ing.pricelistId} onChange={e => updateIng(idx, 'pricelistId', e.target.value)}
                                style={{ fontSize: 11, padding: '4px 6px', flex: 1, minWidth: 0 }}>
                                <option value="">Select...</option>
                                {pricelist.map(p => (
                                  <option key={p.id} value={p.id}>{p.name}</option>
                                ))}
                              </select>
                            ) : (
                              <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.2)', fontStyle: 'italic', padding: '4px 8px' }}>Pick source</span>
                            )}
                          </div>

                          <input type="number" className="input no-spinner" step="any" min="0" value={ing.qty}
                            onChange={e => updateIng(idx, 'qty', e.target.value)}
                            placeholder="0" style={{ fontSize: 11, padding: '6px 4px', textAlign: 'center' }} />

                          <select className="input" value={ing.unit} onChange={e => updateIng(idx, 'unit', e.target.value)}
                            style={{ fontSize: 11, padding: '6px 4px' }}>
                            {ing.recipeId ? (
                              <option value="serving">serv</option>
                            ) : (
                              ['g','ml','pc','kg','L'].map(u => <option key={u} value={u}>{u}</option>)
                            )}
                          </select>

                          <span style={{ textAlign: 'right', fontSize: 11, fontWeight: 600, color: ingCost > 0 ? 'var(--text-1)' : 'var(--text-3)' }}>
                            {ingCost > 0 ? peso(ingCost) : '—'}
                          </span>

                          <button type="button" onClick={() => removeIng(idx)} style={{
                            position: 'absolute', top: -6, right: -6,
                            width: 18, height: 18, borderRadius: '50%', background: '#333',
                            border: 'none', cursor: 'pointer', color: '#999', display: 'flex', alignItems: 'center', justifyContent: 'center',
                            fontSize: 10, lineHeight: 1,
                          }}><X size={10} /></button>
                        </div>
                        );
                      })}

                      {/* Empty state for ingredients */}
                      {form.ingredients.length === 0 && (
                        <div style={{ padding: '16px', textAlign: 'center', color: 'rgba(255,255,255,0.2)', fontSize: 12, fontStyle: 'italic', border: '1px dashed rgba(255,255,255,0.08)', borderRadius: 8 }}>
                          Search and add ingredients to start building your recipe.
                        </div>
                      )}
                    </div>

                    {/* Add buttons */}
                    <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                      <button type="button" onClick={addIng} style={{
                        display: 'flex', alignItems: 'center', gap: 6, padding: '10px 16px',
                        background: 'transparent', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 8,
                        color: '#5b9cff', fontSize: 12, fontWeight: 600, cursor: 'pointer',
                      }}><Plus size={14} /> Add Ingredient</button>
                      <button type="button" onClick={() => {
                        const ing = { ...emptyIng, recipeId: '_' }; // preset as sub-recipe
                        setForm(f => ({ ...f, ingredients: [...f.ingredients, ing] }));
                      }} style={{
                        display: 'flex', alignItems: 'center', gap: 6, padding: '10px 16px',
                        background: '#1a1a1a', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 8,
                        color: 'rgba(255,255,255,0.6)', fontSize: 12, fontWeight: 500, cursor: 'pointer',
                      }}><Plus size={14} color="rgba(255,255,255,0.4)" /> Add Component</button>
                    </div>
                  </div>
                </div>

                {/* Right Column — Selling Price + Mark Up */}
                <div style={{ width: 280, borderLeft: '1px solid rgba(255,255,255,0.05)', padding: '24px 24px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 16, flexShrink: 0 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 11, color: 'rgba(255,255,255,0.4)', marginBottom: 6, fontWeight: 500 }}>Selling Price (₱) *</label>
                    <input type="number" className="input no-spinner" step="0.01" min="0" value={form.sellingPrice}
                      onChange={e => setForm(f => ({ ...f, sellingPrice: e.target.value }))}
                      placeholder="0.00" style={{ textAlign: 'right', fontFamily: 'monospace' }} />
                  </div>

                  {/* Mark Up Summary Box */}
                  <div style={{ background: 'rgba(255,255,255,0.03)', borderRadius: 12, padding: '16px' }}>
                    <h4 style={{ margin: '0 0 12px', fontSize: 12, fontWeight: 700, color: 'rgba(255,255,255,0.6)' }}>Mark Up Summary</h4>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 11 }}>
                      {markups.items.map(({ label, pct, amount }) => (
                        <div key={label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ color: 'rgba(255,255,255,0.4)' }}>{label}</span>
                          <div style={{ display: 'flex', gap: 8 }}>
                            <span style={{ fontWeight: 600, color: 'rgba(255,255,255,0.8)' }}>{peso(amount)}</span>
                            <span style={{ color: 'rgba(255,255,255,0.25)', minWidth: 36, textAlign: 'right' }}>({pct}%)</span>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div style={{ borderTop: '1px solid rgba(255,255,255,0.06)', marginTop: 12, paddingTop: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: '#fff' }}>Total Markup</span>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <span style={{ fontSize: 11, fontWeight: 700, color: '#fff' }}>{peso(markups.totalMarkup)}</span>
                        <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.25)', minWidth: 36, textAlign: 'right' }}>
                          ({markups.totalMarkup > 0 && ingredientCost > 0 ? (markups.totalMarkup / ingredientCost * 100).toFixed(0) : 0}%)
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Type selector (compact) */}
                  <div>
                    <label style={{ display: 'block', fontSize: 11, color: 'rgba(255,255,255,0.4)', marginBottom: 6, fontWeight: 500 }}>Recipe Type</label>
                    <select className="input" value={form.type} onChange={e => setForm(f => ({ ...f, type: e.target.value }))}>
                      {TYPE_OPTS.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                    </select>
                  </div>
                </div>
              </div>

              {/* Footer Bar */}
              <div style={{ borderTop: '1px solid rgba(255,255,255,0.05)', padding: '16px 24px', background: '#0c0c0c', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0, flexWrap: 'wrap', gap: 16 }}>
                <div style={{ display: 'flex', gap: 32, flexWrap: 'wrap' }}>
                  {[
                    { label: 'Ingredient Cost', value: peso(ingredientCost), color: '#fff' },
                    { label: 'Total w/ Mark Up', value: peso(markups.totalWithMarkup), color: '#fff' },
                    { label: 'Selling Price', value: peso(sp), color: '#fff' },
                    { label: 'Profit', value: peso(profit), color: profit >= 0 ? 'var(--green)' : 'var(--red)' },
                    { label: 'Profit %', value: ingredientCost > 0 && sp > 0 ? `${profitPct.toFixed(0)}%` : '—', color: profitPct >= 0 ? 'var(--blue)' : 'var(--red)' },
                  ].map(({ label, value, color }) => (
                    <div key={label} style={{ textAlign: 'center' }}>
                      <div style={{ fontSize: 8, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'rgba(255,255,255,0.35)', fontWeight: 700, marginBottom: 2 }}>{label}</div>
                      <div style={{ fontSize: 13, fontWeight: 700, color }}>{value}</div>
                    </div>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" onClick={closeForm} style={{
                    padding: '10px 28px', borderRadius: 8, background: '#222',
                    border: 'none', color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer',
                  }}>Cancel</button>
                  <button type="submit" style={{
                    padding: '10px 28px', borderRadius: 8, background: '#0084ff',
                    border: 'none', color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer',
                    boxShadow: '0 0 12px rgba(0,132,255,0.2)',
                  }}>Save Recipe</button>
                </div>
              </div>
            </form>
          </div>
        </div>
        );
      })()}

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
