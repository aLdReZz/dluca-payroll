# D'Luca App — Build Progress

> Keep this file updated every session. This is the quick-reference for any AI continuing the work.

---

## ✅ COMPLETED

| Page / Feature | Notes |
|---|---|
| Project setup (React + Vite) | `C:\Users\Carl\Downloads\New Dluca\dluca-app\` |
| Design system (`index.css`) | Dark SaaS, amber accent #e87c3a, Inter font |
| Utility functions (`lib/utils.js`) | CSV parsers, metric formulas, date range helpers |
| App context (`context/AppContext.jsx`) | Global state, Firestore-only (no local cache) |
| Sidebar component | Collapsible, all nav groups, responsive |
| DateRangePicker component | All presets + custom range |
| **Dashboard page** (`/`) | 6 metric cards + 7 charts, date filter, empty state |
| **Sales Tracking page** (`/sales`) | CSV upload, transaction table with expand, filters, summary bar |
| **Attendance page** (`/attendance`) | CSV upload, weekly grid, week-specific schedule editing, late/missing clock-out flags, mobile responsive |
| **Payroll page** (`/payroll`) | Semi-monthly periods, OT approval, late forgiveness, SC distribution by hours, estimator |
| **Firebase integration** | Firestore is single source of truth, Auth, Login page |
| EmployeeProfileModal component | Activity log + schedule editing (synced with attendance grid) + rate history |
| Login page (`/login`) | Google Auth via Firebase |
| PWA assets | manifest.json, sw.js, icons in `/public` |
| Routing (App.jsx) | All routes, error boundary, splash screen, loading gate |

---

## 🔲 NEXT TO BUILD

| Page / Feature | Notes |
|---|---|
| **Accounting — Transactions** (`/accounting/transactions`) | Manual income/expense ledger — **START HERE** |

---

## ⏳ PENDING (build in this order after Accounting)

| # | Page / Feature | Notes |
|---|---|---|
| 2 | Accounting — Profit & Loss (`/accounting/pnl`) | Auto-generated P&L from sales CSV + ledger entries |
| 3 | Accounting — Chart of Accounts (`/accounting/accounts`) | Account category management |
| 4 | Inventory — Stock & Supplies (`/inventory/stock`) | Dedicated session |
| 5 | Inventory — Pricelist (`/inventory/pricelist`) | Dedicated session |
| 6 | Inventory — Purchase Request (`/inventory/purchases`) | Dedicated session |
| 7 | Costing Analysis (`/costing`) | Dedicated session |
| 8 | PWA service worker | sw.js exists in /public, needs full wiring after accounting |

---

## 📋 SESSION HISTORY

---

### Session 7 — May 4, 2026
**What was done:**
- Fixed: Attendance grid and Employee Profile Modal showed different schedule data.
- **Root cause:** Two separate storage paths for the same data. Attendance page used `saveWeekSchedule()` / `getWeekSchedule()` — storing week-specific schedules as entries in `staffRecords`. The Employee Profile Modal read from `employee.schedule` (the global default) and wrote via `updateEmployeeSchedule()` — a completely different key.
- **Fix in `src/components/EmployeeProfileModal.jsx`:**
  - `logs` computation now calls `getWeekSchedule(employee, weekStartStr)` per day (same as attendance page), not `employee.schedule`
  - `saveSchedule()` now calls `saveWeekSchedule(employee.id, weekStartStr, newSched)` (same storage as attendance page)
  - `openEdit()` passes `weekStartStr` into `editingCell` so `saveSchedule` knows which week to update
- Editing on either side now updates the same Firestore data and both views reflect it instantly.
- Committed all previously uncommitted files (Firebase, Payroll, Auth, PWA assets, etc.)
- Deployed: https://dluca-v2.web.app

---

### Session 6 — May 4, 2026
**What was done:**
- Fixed: sales transactions STILL dropping (4k → 3k) even after previous fixes.
- **Root cause:** `appendToFirestore` was non-atomic — chunks and meta were separate Firestore batch operations. Firebase SDK returns from `await batch.commit()` after writing to local memory cache, not after server confirmation. Verify read-back hit the same local cache showing the correct count, but server write hadn't landed. On next fresh load (from server), old count returned.
- **Fix:** Replaced `appendToFirestore` with `saveToFirestore` (full rewrite) for every CSV import. `saveToFirestore` writes all chunks + meta in ONE batch, only resolves on server confirmation. Removed `appendToFirestore` from the import path entirely.
- Committed: `Fix: replace appendToFirestore with full rewrite on every CSV import`
- Deployed: https://dluca-v2.web.app

---

### Session 5 — May 4, 2026
**What was done:**
- **Major refactor:** Removed ALL local storage (localStorage + IndexedDB cache). Firestore is now the only source of truth.
- **Root cause of cross-device issue:** Each device had its own local cache (IndexedDB). Different devices showed different data depending on what was locally cached vs. what Firestore had synced.
- **New load flow:** Login → loading screen → fetch ALL data from Firestore → render. No local reads.
- `loading` boolean exposed from context. App.jsx shows SplashScreen while loading.
- `db.js` and `cache.js` remain in repo but are no longer used.
- Deployed: https://dluca-v2.web.app

---

### Session 4 — May 3, 2026
**What was done:**
- Fixed: transactions dropping 4k → 3k on refresh/navigation (race condition).
- Background Firestore sync was reading stale data and overwriting newly-imported local state.
- Fix: functional updater form for transactions/lineItems — Firestore sync never downgrades count.
- Deployed: https://dluca-v2.web.app

---

### Session 3 — May 3, 2026
**What was done:**
- Fixed: attendance/schedule data not persisting on page refresh.
- Write effects were saving to Firestore but not updating IndexedDB cache.
- Fix: all write effects now call `cacheSet()` alongside `saveToFirestore()`.
- Deployed: https://dluca-v2.web.app

---

### Session 2 — May 2–3, 2026
**What was done:**
- Attendance page fully built (CSV upload, weekly grid, schedule editing, late/missing flags, mobile)
- Payroll page fully built (semi-monthly periods, OT approval, SC distribution, estimator)
- Firebase integration: Firestore, Auth, Login page
- EmployeeProfileModal, splash screen, PWA assets

---

### Session 1 — May 2, 2026
**What was done:**
- Full project scaffolded, design system, Dashboard, Sales Tracking, data layer, handoff docs

---

## 🔑 QUICK REFERENCE

**Run app:** `cd "C:\Users\Carl\Downloads\New Dluca\dluca-app" && npm run dev`
**App URL (local):** http://localhost:5173/
**App URL (live):** https://dluca-v2.web.app
**Deploy:** `npm run build && firebase deploy`
**Reference site (old app):** https://dluca.netlify.app/
**Full handoff doc:** `HANDOFF.md` in this same folder
**One-liner prompt:** `START.txt` in this same folder
**Firebase project:** dluca-v2 (console: https://console.firebase.google.com/project/dluca-v2/overview)
