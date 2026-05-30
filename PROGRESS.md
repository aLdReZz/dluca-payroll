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
| **Accounting — Transactions** (`/accounting/transactions`) | Manual income/expense ledger. Added `deleteIncomeEntry()` to AppContext. |
| **Accounting — Profit & Loss** (`/accounting/pnl`) | Auto P&L from sales CSV + ledger. KPI cards, expandable expense/income breakdown, date filter. |
| **Accounting — Chart of Accounts** (`/accounting/accounts`) | 9 default accounts grouped by type, add/edit/delete custom accounts, stored in localStorage. |

---

## 🔲 NEXT TO BUILD

| Page / Feature | Notes |
|---|---|
| **Inventory — Stock & Supplies** (`/inventory/stock`) | **START HERE** — already has placeholder route |

---

## ⏳ PENDING (build in this order)

| # | Page / Feature | Notes |
|---|---|---|
| 2 | Inventory — Pricelist (`/inventory/pricelist`) | |
| 3 | Inventory — Purchase Request (`/inventory/purchases`) | |
| 4 | Inventory — Stock & Supplies (`/inventory/stock`) | Build AFTER Accounting |
| 5 | Inventory — Pricelist (`/inventory/pricelist`) | |
| 6 | Inventory — Purchase Request (`/inventory/purchases`) | |
| 7 | AI Chatbot (sidebar) | Build AFTER Inventory (needs full data layer first). GPT-4.1 mini + DALL-E |
| 8 | Costing Analysis (`/costing`) | |
| 9 | PWA service worker | sw.js exists in /public, needs full wiring |

---

## 📋 SESSION HISTORY

---

### Session 12 — May 12, 2026
**What was done:**
- Notification icon fixed (was showing white circle on Android). Solution: created white-silhouette PNGs from APP ICON.png in `mipmap-*` folders, referenced as `@mipmap/ic_notification` in manifest. Verified resources are in APK with aapt.
- Fixed browser login: `signInWithRedirect` was not imported. Changed to `signInWithPopup` in AuthContext.jsx.
- confrimed APK direct download works at `dluca-v2.web.app/dlucca.apk`.

### Session 11 — May 12, 2026
**What was done:**
- APK rebuilt and deployed to `dluca-v2.web.app/dlucca.apk` (direct download, no redirect needed)
- clean `git status` achieved

### Session 10 — May 12, 2026
**What was done:**
- Added Capacitor Android app. `capacitor.config.json` has `server.url: "https://dluca-v2.web.app"` — all web code changes auto-appear in the native app. APK rebuild only needed for native changes (manifest, icons, plugins, Java/Kotlin).
- Custom notification icon `ic_notification_dluca` (vector) in drawable + manifest metadata.
- Android keystore created at `android/app/dlucca.keystore`.
- APK hosted at `dluca-v2.web.app/app` (via app.html redirect page, later removed).
- Fixed Google Sign-In: `useCredentialManager: false` (never `mode:redirect`).

### Session 9 — May 4, 2026
**What was done:**
- Google Sign-In configuration locked in: `useCredentialManager: false` in AuthContext.jsx.
- `server.url` set to `https://dluca-v2.web.app` for live Capacitor app updates.

### Session 8 — May 4, 2026
**What was done:**
- Payslip architecture standardized: all 3 payslip buttons (Payroll page, My Payslips, Employee Profile) use same `PayslipModal` + `buildPayslipData()` + `printPayslipHtml()`.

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
**Web deploy:** `npm run build && npx firebase deploy --only hosting --project dluca-v2`
**Android APK build:**
```bash
cd android && ./gradlew clean && cd .. && npx cap sync android && cd android && ./gradlew assembleRelease && cp app/build/outputs/apk/release/app-release.apk ../dist/dlucca.apk && cd .. && npx firebase deploy --only hosting --project dluca-v2
```
**APK download:** https://dluca-v2.web.app/dlucca.apk
**Native vs web changes:** Web code (React components, styles, Firebase queries) updates live via `server.url` in capacitor.config.json. Only rebuild APK for: manifest, icons, native plugins, Java/Kotlin, or `server.url` changes.
**Notification icon:** `android/app/src/main/res/mipmap-*/ic_notification.png` — white-on-transparent PNG from APP ICON.png, referenced in manifest as `@mipmap/ic_notification`
**Google Sign-In:** `useCredentialManager: false` for native, `signInWithPopup` for browser — never `mode:redirect`
**Reference site (old app):** https://dluca.netlify.app/
**Firebase project:** dluca-v2 (console: https://console.firebase.google.com/project/dluca-v2/overview)
