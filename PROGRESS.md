# D'Luca App — Build Progress

> Keep this file updated every session. This is the quick-reference for any AI continuing the work.

---

## ✅ COMPLETED

| Page / Feature | Notes |
|---|---|
| Project setup (React + Vite) | Located at `C:\Users\Carl\Downloads\New Dluca\dluca-app\` |
| Design system (`index.css`) | Dark SaaS, amber accent #e87c3a, Inter font |
| Data layer (`lib/db.js`) | localStorage fallback — Firebase is now primary |
| Utility functions (`lib/utils.js`) | CSV parsers, metric formulas, date range helpers |
| App context (`context/AppContext.jsx`) | Global state + Firestore sync + IndexedDB cache |
| Sidebar component | Collapsible, all nav groups, responsive |
| DateRangePicker component | All presets + custom range |
| **Dashboard page** (`/`) | 6 metric cards + 7 charts, date filter, empty state |
| **Sales Tracking page** (`/sales`) | CSV upload (drag & drop), transaction table with expand, filters, summary bar |
| **Attendance page** (`/attendance`) | CSV upload, weekly grid, schedule editing, late/missing clock-out flags, mobile responsive |
| **Payroll page** (`/payroll`) | Semi-monthly periods, OT approval, late forgiveness, SC distribution, estimator |
| **Firebase integration** | Firestore as primary DB, IndexedDB as cache layer, Auth + Login page |
| EmployeeProfileModal component | View/edit employee details, rate history |
| Login page (`/login`) | Firebase Auth, redirects to app |
| PWA assets | manifest.json, sw.js, icons added to `/public` |
| Routing (App.jsx) | All routes defined, error boundary, splash screen |

---

## 🔲 IN PROGRESS / NEXT

| Page / Feature | Next Action |
|---|---|
| **Accounting — Transactions** (`/accounting/transactions`) | Build manual income/expense ledger — **THIS IS NEXT** |

---

## ⏳ PENDING (build in this order)

| # | Page / Feature | Notes |
|---|---|---|
| 1 | Accounting — Transactions (`/accounting/transactions`) | Manual income/expense ledger (QuickBooks-style) |
| 2 | Accounting — Profit & Loss (`/accounting/pnl`) | Auto-generated from sales CSV + accounting entries |
| 3 | Accounting — Chart of Accounts (`/accounting/accounts`) | Account category management |
| 4 | Inventory — Stock & Supplies (`/inventory/stock`) | Later dedicated session |
| 5 | Inventory — Pricelist (`/inventory/pricelist`) | Later dedicated session |
| 6 | Inventory — Purchase Request (`/inventory/purchases`) | Later dedicated session |
| 7 | Costing Analysis (`/costing`) | Later dedicated session |
| 8 | PWA service worker activation | sw.js exists in /public but not fully wired — do after accounting |

---

## 📋 SESSION HISTORY

---

### Session 6 — May 4, 2026 (continued)
**What was done:**
- Fixed: sales transactions still dropping from 4k+ to 3k+ after the previous Firestore-only refactor.
- **Root cause:** Two bugs interacting:
  1. `appendToFirestore` calculated where to write new chunks based on the caller's `existingCount` (React state). If Firestore actually had MORE data than the client thought (from another device or stale chunks from a prior larger dataset), the meta got overwritten with a SMALLER `chunkCount`, silently orphaning the higher chunks. Next read returned the smaller count.
  2. `importTransactions` deduped against local state only — if local was behind cloud, freshly-uploaded items could be skipped or collide.
- **Fix in `src/lib/firestoreService.js`:** `appendToFirestore` now reads its own meta document to find the real tail of the data, ignores the caller's `existingCount`. Added defensive trim of partial chunks. Returns the new total.
- **Fix in `src/context/AppContext.jsx` (importTransactions):** Re-fetches Firestore before deduping, appends, then reads back the verified result and syncs local state to it. The local state always reflects what's actually in Firestore.
- Committed: `Fix: sales transactions truly persist now — Firestore meta is the source of truth`
- Built and deployed to Firebase: https://dluca-v2.web.app

---

### Session 5 — May 4, 2026
**What was done:**
- **Major refactor:** Removed ALL local storage (localStorage via db.js) and IndexedDB cache (cache.js) from AppContext. Firestore is now the single and only source of truth.
- **Root cause of cross-device issue:** Previous architecture used a stale-while-revalidate cache — IndexedDB served data instantly on load, then Firestore updated in the background. Different devices had different IndexedDB caches, so they showed different data until Firestore sync completed (and sometimes the sync overwrote the wrong data due to race conditions).
- **New architecture (in `src/context/AppContext.jsx`):**
  - On login: show loading screen → fetch ALL data from Firestore → render. No local reads at all.
  - On any data change: write to Firestore via existing write effects. State updates optimistically in React.
  - `lineItems` import is now awaited (was fire-and-forget — could leave Firestore with partial data if user refreshed mid-import).
  - `loading` boolean exposed from context.
- **`src/App.jsx`:** `ProtectedApp` now shows `SplashScreen` while `loading=true` — pages never render with empty data.
- The `db.js` and `cache.js` files remain in the repo but are no longer imported or used.
- Committed: `Refactor: remove all local/cache storage — Firestore is single source of truth`
- Built and deployed to Firebase: https://dluca-v2.web.app

---

### Session 4 — May 3, 2026 (continued)
**What was done:**
- Fixed critical bug: sales transactions dropping from 4k+ to 3k+ on refresh or page navigation
- **Root cause:** Race condition between the background Firestore sync and CSV import. When the app loads, it immediately serves cached data and starts a Firestore background sync in parallel. If the user uploads a CSV (bringing local state to 4k), and the background sync completes AFTER the import with OLD data (it read from Firestore before the import wrote to it), it would overwrite the 4k local state back to 3k. The Session 3 fix that made Firestore always overwrite local state made this race trigger on every import.
- **Fix applied in `src/context/AppContext.jsx`:**
  - `transactions` and `lineItems` in the background Firestore sync now use a functional updater form that compares against current state — only applies Firestore data if it has equal or more items. This prevents any background sync from ever downgrading transaction count. Other data (employees, staffRecords, etc.) still always applies Firestore data (these are small, edited in-place, no race risk).
- Committed: `Fix: sales transactions lost on refresh/navigation — race condition in Firestore sync`
- Built and deployed to Firebase: https://dluca-v2.web.app

---

### Session 3 — May 3, 2026
**What was done:**
- Fixed critical bug: attendance/schedule data not persisting on page refresh
- **Root cause:** Write effects saved to Firestore but never updated the IndexedDB cache. On refresh, stale cache loaded first. Firestore background sync skipped re-applying data when record count was unchanged (even if content changed — e.g. editing a clock-out time).
- **Fix applied in `src/context/AppContext.jsx`:**
  1. All write effects (`staffRecords`, `employees`, `expenses`, `incomeEntries`, `otApprovals`, `lateForgivenKeys`) now call `cacheSet()` alongside `saveToFirestore()` — cache always stays current.
  2. Firestore read side now always applies fresh cloud data unconditionally instead of only when record count differs (scoped to non-transaction data only, after Session 4 fix).
- Built the app and deployed to Firebase Hosting: https://dluca-v2.web.app
- Committed: `Fix: attendance data not persisting on refresh — sync cache on every Firestore write`

---

### Session 2 — May 2–3, 2026 (continued from handoff)
**What was done:**
- Attendance page fully built: CSV upload, weekly grid, schedule editing per employee per week, late detection, missing clock-out flags (red), mobile responsive (day-tab cards on mobile, table on desktop)
- Multiple mobile layout fixes: Day/Employee view toggle scoped to mobile, overflow-x hidden, breakpoints at 900px/600px
- Payroll page fully built: semi-monthly pay periods, OT approval/rejection per instance, late forgiveness, service charge distribution (proportional by hours, daily), payroll estimator
- Firebase integration completed: `lib/firebase.js`, `lib/firestoreService.js`, `lib/cache.js` (IndexedDB), `context/AuthContext.jsx`, `pages/Login.jsx`
- EmployeeProfileModal component added
- Splash/loading screen added to App.jsx
- PWA assets added to /public (manifest.json, sw.js, icons)

---

### Session 1 — May 2, 2026
**What was done:**
- Full project scaffolded from scratch
- Complete design system built (dark SaaS, amber #e87c3a, Inter font)
- All shared components created (Sidebar, DateRangePicker)
- Dashboard page fully built with 6 metrics + 7 charts
- Sales Tracking page fully built with CSV upload, transaction table, filters, expandable rows
- Data layer and context set up
- Handoff documents + PROGRESS.md + START.txt created
- Git repo initialized and first commit made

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
