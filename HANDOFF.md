# D'Luca App — Complete Handoff Document
**Updated:** June 15, 2026
**Purpose:** Full context handoff so development can continue on a different account/session without losing anything.

---

## 🟢 LATEST STATE (June 15, 2026) — READ THIS FIRST, supersedes stale sections below

Most of the app is **built and live** (`dluca-v2.web.app`, branch `preserve-1am`). The
older "build Accounting next / Inventory later" instructions below are **historical** —
those modules exist now. Current reality:

**Built & deployed:** Dashboard, Sales, Attendance, Payroll, Accounting (Transactions /
P&L / Chart of Accounts / Bank Register), Inventory (Stock & Supplies, Pricelist),
Costing/Recipes, User Management, staff self-service (My Attendance / My Payslips /
My Profile), FCM push + daily schedule reminder Cloud Function, payslip email/PDF.

**Design has evolved** — the theme is now **powder-blue accent `#5b9cff`** on near-black
`#0c0c10` (NOT the old orange in Section 12 — that section is updated). Fonts: Inter.

**Recent work this session:**
- Perf: vendor code-splitting (entry bundle 606KB→70KB), role-aware route preload,
  deleted dead test pages, deferred heavy POS reads off first paint, memoized AppContext
  selectors, hosting cache headers.
- UI/UX: fixed mobile header collisions, consolidated Attendance kebab + moved destructive
  "Clear all" behind confirm, larger touch targets, standardized the mobile Payroll to the
  shared design system.
- **Attendance mobile redesigned:** default = week-grid (employees × 7 days, color-coded);
  tap a day → all-staff day timeline; tap an employee name → opens `EmployeeProfileModal`
  (Activity Log). The modal's Daily Activity is a compact table; tapping a Sched/In-Out
  time edits **one field at a time** via an iOS-style 3-wheel scrubber (HH : MM : AM/PM).
  Schedule edit still uses the `SchedDropdown` picker.
- Reliability: save failures now surface a global banner (retry + `saveError` in AppContext)
  instead of silent loss; chunked Firestore writes commit chunks first then meta (atomic-ish).
- Mobile: viewport `maximum-scale=1, user-scalable=no` to stop input-focus auto-zoom.

**⚠️ SECURITY LAUNCH GATE (do before onboarding any non-owner):** A full QA found critical
holes left open *intentionally* because only owners test now — see the memory
`project_security_launch_gate.md` and the plan `C:\Users\Carl\.claude\plans\check-and-review-the-dapper-squid.md`.
Summary: (1) Firestore rules let anyone self-create an `owner` role doc; (2) `sendPayslip` /
`sendPushNotification` Cloud Functions lack owner checks; (3) keystore password committed in
`build.gradle`. Also deferred: multi-device last-writer-wins on non-chunked collections;
date-windowed loading of transactions (all history loads into memory today).

**Open / next (non-security):** Purchase Requests page (`/inventory/purchases` is still a
placeholder), AI Chatbot (Section 18, only on request), date-windowed POS loading, code-health
cleanup (lint debt, oversized files). The QA plan has a prioritized list.

**Dev note:** the preview screenshot tool frequently times out while a modal
(EmployeeProfileModal / schedule editor) is open — verify those via DOM `preview_eval`
measurements instead; restart the dev server fresh if it serves stale CSS after many HMR edits.

---

## ⚡ INSTRUCTIONS FOR THE AI ASSISTANT — READ THIS FIRST

You are continuing an active development session for Carl, the owner of D'Luca Bistro & Cafe in the Philippines. Read this entire document before touching any code.

### Your immediate checklist:
1. Read this document top to bottom.
2. Read `PROGRESS.md` for the full session history and what's next.
3. **Check if Carl wants web or APK changes** — web code auto-updates via Capacitor's `server.url`, but native changes need APK rebuild.
4. Run `npm run dev` in `C:\Users\Carl\Downloads\New Dluca\dluca-app\`
5. Open http://localhost:5173/ and verify the app loads.
6. Reference the old app at https://dluca.netlify.app/ for any page you build.
7. Tell Carl what's done and what you're building next. Then start immediately.

### Build order (do NOT skip ahead)

| Step | What | Status |
|---|---|---|
| 1 | **Design polish** — Review all pages for visual quality, mobile responsiveness, consistency. Payroll page is priority. One session max. See Section 19. | 🔲 Do next |
| 2 | Accounting (Transactions, P&L, Chart of Accounts) | 🔲 After polish |
| 3 | Inventory (Stock, Pricelist, Purchase Request) | ⏳ After Accounting |
| 4 | AI Chatbot (Section 18) | ⏳ After Inventory |

**Why:** Polish now avoids re-polishing 10 pages later. Build the house before installing the smart assistant, but make sure the house looks good first.

### What to build NEXT — **Accounting Module**

Three sub-pages, build in order:

**1. `/accounting/transactions` — Manual Ledger**
- Table of all manually entered income/expense entries
- "Add Entry" form: Date, Type (Income/Expense), Category, Description, Amount
- Categories for expenses: Rent, Utilities, Supplies, Payroll, Marketing, Miscellaneous
- Categories for income: Other Income (sales already come from CSV, this is for non-POS income)
- Filter by date range, type, category
- Delete entry button
- Data stored in `expenses` and `incomeEntries` arrays in AppContext — both already wired to Firestore

**2. `/accounting/pnl` — Profit & Loss**
Auto-generated statement:
```
Gross Sales          (from transactions CSV, filtered by date)
  − Service Charge   (from CSV)
= Net Sales
  − COGS             (from CSV)
= Gross Profit
  − Operating Expenses (from manual ledger)
= Net Profit
```

**3. `/accounting/accounts` — Chart of Accounts**
- Manage account categories (Revenue, COGS, Operating Expenses, etc.)
- Simple CRUD list — name, type, description

### Do NOT change:
- The design system (colors, fonts, spacing — see Section 12)
- Any formula or decision from HANDOFF Section 17
- The data layer (Firestore-only, no local storage)
- The `importTransactions` logic in AppContext — it was very difficult to get right

---

## 1. WHAT WE ARE BUILDING

A complete ground-up rebuild of the D'Luca restaurant management web app at https://dluca.netlify.app/

**Owner:** Carl, D'Luca Bistro & Cafe, Philippines

### Why rebuild?
- Old app has bugs in payroll computation
- Wants better aesthetics (premium SaaS dark theme)
- Wants accurate payroll with manual approval controls
- Wants data to persist across devices (Firebase)

---

## 2. APP DETAILS

| Property | Value |
|---|---|
| **App Name** | D'Luca |
| **Tagline** | Bistro & Cafe |
| **Currency** | Philippine Peso (₱) |
| **Framework** | React + Vite |
| **Styling** | Vanilla CSS (custom design system) |
| **Routing** | react-router-dom |
| **Charts** | recharts |
| **Icons** | lucide-react |
| **Date utils** | date-fns |
| **CSV parsing** | papaparse |
| **Database** | Firebase Firestore (single source of truth — NO local storage) |
| **Auth** | Firebase Google Auth |
| **Design style** | Dark SaaS, Claude-inspired, deep black, amber accent |
| **PWA** | Assets exist, service worker partially wired |

---

## 3. PROJECT LOCATION

```
C:\Users\Carl\Downloads\New Dluca\dluca-app\
```

CSV data files (for testing):
```
C:\Users\Carl\Downloads\New Dluca\
  ├── (2026-05-01 23-38) wingyard@utak.io Transactions Details for 2026-04-01 ...csv
  ├── (2026-05-02 00-08) wingyard@utak.io Staff Details for May 1, 2026 ...csv
  └── dluca-app\   ← THE APP IS HERE
```

---

## 4. CURRENT FILE STRUCTURE

```
dluca-app/
├── public/
│   ├── favicon.png
│   ├── icon-512.png
│   ├── loading.png        ← splash screen logo
│   ├── manifest.json      ← PWA manifest
│   └── sw.js              ← service worker (basic)
├── src/
│   ├── components/
│   │   ├── DateRangePicker.jsx   ← All date presets + custom range
│   │   ├── EmployeeProfileModal.jsx  ← Employee activity log, schedule edit, rate history
│   │   └── Sidebar.jsx           ← Responsive sidebar
│   ├── context/
│   │   ├── AppContext.jsx        ← ALL app state + Firestore sync (read this carefully)
│   │   └── AuthContext.jsx       ← Firebase Auth state
│   ├── lib/
│   │   ├── cache.js              ← (unused — kept for reference)
│   │   ├── db.js                 ← (unused — kept for reference)
│   │   ├── firebase.js           ← Firebase app init
│   │   ├── firestoreService.js   ← getFromFirestore / saveToFirestore
│   │   └── utils.js              ← CSV parsers, metric formulas, date helpers
│   ├── pages/
│   │   ├── Attendance.jsx        ← ✅ Built
│   │   ├── Dashboard.jsx         ← ✅ Built
│   │   ├── Login.jsx             ← ✅ Built
│   │   ├── Payroll.jsx           ← ✅ Built
│   │   └── SalesTracking.jsx     ← ✅ Built
│   ├── App.jsx                   ← Routing, layout, splash screen, loading gate
│   ├── index.css                 ← Full design system
│   └── main.jsx                  ← Entry point
├── .firebaserc
├── firebase.json
├── firestore.rules
├── HANDOFF.md                    ← This file
├── PROGRESS.md                   ← Session history + what's next
└── START.txt                     ← One-liner prompt for new sessions
├── android/                      ← Capacitor Android project
│   └── app/src/main/res/
│       └── mipmap-*/             ← Notification icon (white-on-transparent PNG)
├── capacitor.config.json         ← Capacitor config (server.url, plugins)
└── HANDOFF.md                    ← This file
```

---

## 4B. ANDROID / CAPACITOR APP

The app has a companion Android APK built with Capacitor. The APK loads web content LIVE from Firebase Hosting.

### How it works
- `capacitor.config.json` has `server.url: "https://dluca-v2.web.app"`
- The native app's WebView loads the live web app on every open
- **Web changes (React, CSS, Firebase queries) auto-appear in the native app — just reopen it**
- **APK rebuild ONLY needed for:** manifest, icons, native plugins, Java/Kotlin, `server.url` changes

### Build & deploy APK
```bash
cd android && ./gradlew clean && cd ..
npx cap sync android
cd android && ./gradlew assembleRelease
cp app/build/outputs/apk/release/app-release.apk ../dist/dlucca.apk
cd .. && npx firebase deploy --only hosting --project dluca-v2
```
APK download: `https://dluca-v2.web.app/dlucca.apk`

### Notification icon (Android status bar)
- **Location:** `android/app/src/main/res/mipmap-*/ic_notification.png` (5 densities: mdpi through xxxhdpi)
- **Type:** White-on-transparent PNG silhouette generated from `public/APP ICON.png`
- **Manifest reference:** `@mipmap/ic_notification` via `com.google.firebase.messaging.default_notification_icon`
- **IMPORTANT:** Do NOT use `@drawable` — must be `@mipmap` per Capacitor docs
- **Reset if broken:** Uninstall app, clear any Android backup, reinstall from APK. Android caches notification channels.

### Google Sign-In (native side)
- Capacitor plugin: `@capacitor-firebase/authentication` v8.2.0
- Config in `capacitor.config.json`: `skipNativeAuth: true`, providers: `["google.com"]`
- In AuthContext.jsx: `signInWithGoogle({ useCredentialManager: false })` — NEVER `useCredentialManager: true` or `mode: redirect`
- Browser sign-in uses `signInWithPopup` (not `signInWithRedirect`)

### Keystore
- `android/app/dlucca.keystore` (pass: dlucca123, alias: dlucca)

---

## 5. DATA ARCHITECTURE — CRITICAL, READ CAREFULLY

### Firestore is the ONLY source of truth. No localStorage, no IndexedDB.

**Load flow:**
1. User logs in with Google
2. App shows loading screen (SplashScreen)
3. `loadFromFirestore()` fetches ALL data from Firestore
4. App renders with real data
5. Any state change → saved to Firestore via write effects

**Firestore document structure** (all in collection `app_data`):
```
employees              → single doc { items: [...] }
otApprovals            → single doc { data: { key: 'approved'|'rejected' } }
lateForgivenKeys       → single doc { items: [...] }
expenses               → single doc { items: [...] }
incomeEntries          → single doc { items: [...] }

staffRecords__meta     → { chunkCount, total }     ← chunked, 900 items/chunk
staffRecords__chunk_0  → { items: [...] }
staffRecords__chunk_1  → { items: [...] }
...

transactions__meta     → { chunkCount, total }
transactions__chunk_0  → { items: [...] }
...

lineItems__meta        → { chunkCount, total }
lineItems__chunk_0     → { items: [...] }
...
```

**IMPORTANT — importTransactions:**
- Always reads Firestore first (fresh fetch) before deduping
- Always does a FULL REWRITE via `saveToFirestore` (not append) — this was the cause of repeated data loss bugs, do NOT change back to append logic
- Dedupes by Transaction ID
- `transactions` in Firestore = one row per unique Transaction ID (items[] stripped)
- `lineItems` in Firestore = one row per item in each transaction
- After write, local state is set from `baseTx + freshTx` (baseTx from Firestore, freshTx from CSV parse with items[] for in-memory display)

**Write effects (AppContext lines ~119-126):**
- `staffRecords`, `employees`, `expenses`, `incomeEntries`, `otApprovals`, `lateForgivenKeys` auto-save to Firestore when state changes
- `transactions` and `lineItems` are NOT in write effects — only written via `importTransactions`
- Write effects are gated on `hasSynced && user && !loadingRef.current` to prevent writing empty state before Firestore loads

**Schedule data:**
- Week-specific schedules are stored inside `staffRecords` as special entries with `_isSchedule: true`
- Key format: `{ _schedKey: '__sched__{empId}__{weekStart}', empId, weekStart, schedule, _isSchedule: true }`
- Always use `getWeekSchedule(emp, weekStartStr)` to read (falls back to `emp.schedule` if no week-specific entry)
- Always use `saveWeekSchedule(empId, weekStart, schedule)` to write
- The EmployeeProfileModal and Attendance page both use these functions — they share the same data

---

## 6. DATA SOURCES

### 6A. Sales Data — Utak.io Transactions CSV

Exported from Utak Back Office → Transactions → Details tab → Download CSV

**Format:** One CSV row = one item in an order. Multiple rows per Transaction ID.
**CRITICAL:** `Total` and `Total Cost` columns only filled on the **first row** of each transaction.

**Key columns:**
```
Date, Time, Transaction ID, Receipt No., Total, Total Cost, Payment Type,
Category, Item, Quantity, Price per Unit, Gross Price, Cost,
Refunded, Service %, Service Amount, Cashier, Type, ...
```

**Date format:** `1 May 2026` (parsed with `'d MMM yyyy'`)
**Time format:** `9:45pm`
**Type values:** `dineIn`, `takeOut`
**Refunded:** skip rows where `Refunded = true`

### 6B. Attendance Data — Utak.io Staff Details CSV

**Format:** One row per clock-in/break event per employee.

**Key columns:**
```
Staff, In Date, In Time, Out Date, Out time,
Total Duration Hours, Total Duration Mins,
Break In Date, Break In Time, Break Out Date, Break Out time
```

**CRITICAL:** `Total Duration` from Utak ALREADY excludes break time = net paid hours.
**Missing clock-out:** Flag in red, leave hours blank, admin enters manually.

---

## 7. DASHBOARD METRICS (EXACT FORMULAS)

| Metric | Formula |
|---|---|
| Gross Sales | `SUM(Total)` per unique Transaction ID |
| Net Sales | `Gross Sales − Service Charge` |
| COGS | `SUM(Total Cost)` per unique Transaction ID |
| Gross Profit | `Net Sales − COGS` |
| Service Charge | `SUM(Service Amount)` per unique Transaction ID |
| Net Profit | `Gross Profit − Operating Expenses` (from Accounting) |
| Transactions | Count of unique Transaction IDs |
| Avg Order Value | `Gross Sales ÷ Transaction Count` |

---

## 8. PAYROLL LOGIC

### 8A. Basic Salary
- Pay type: Hourly
- Standard shift: 9h total (8h paid + 1h unpaid lunch)
- Paid hours source: `Total Duration` from Utak CSV (already break-excluded)
- Formula: `Paid Hours × Hourly Rate`

### 8B. Overtime
- Threshold: When Total Duration > 8 paid hours
- OT Rate: `Hourly Rate × 1.25`
- **Must be manually approved by admin before counting in payroll**

### 8C. Late Deduction
- Formula: `(Minutes Late ÷ 60) × Hourly Rate`
- Admin can approve (apply deduction) OR forgive (remove deduction)

### 8D. Service Charge Distribution
- Flat 60/40 split: ghost gets exactly 60%, employees split 40% proportionally
- Only employees present that day share the 40% employee pool
- Formula: `(Employee Hours ÷ Total Employee Hours) × 40% of Daily SC Pool`

### 8E. Pay Schedule
| What | Payout Date | Period |
|---|---|---|
| Basic Salary | 20th of month | 1st–15th |
| Basic Salary | 5th of month | 16th–end of prev month |
| Service Charge | 27th of month | 1st–15th |
| Service Charge | 12th of month | 16th–end of prev month |

### 8F. Deductions
Currently none (SSS/PhilHealth/Pag-IBIG deferred).

### 8G. Missing Clock-Out
Flag row red, leave hours blank, admin enters manually. Until entered = 0 hours.

---

## 9. EMPLOYEES

| Name | Role | Rate |
|---|---|---|
| Yuri | Barista | ₱53.12/hr |
| Anthony | Barista | ₱50.00/hr |
| Jorieza | Server | ₱53.00/hr |
| Jiee | Server | ₱50.00/hr |
| Randy | Kitchen Staff | ₱50.00/hr |
| Donnel | Kitchen Staff | ₱53.00/hr |
| Lance | Assistant Baker | ₱50.00/hr |
| Paul | Sanitation Staff | ₱50.00/hr |

---

## 10. PAGES OVERVIEW

| # | Page | Route | Status |
|---|---|---|---|
| 1 | Dashboard | `/` | ✅ Built |
| 2 | Sales Tracking | `/sales` | ✅ Built |
| 3 | Attendance | `/attendance` | ✅ Built |
| 4 | Payroll | `/payroll` | ✅ Built |
| 5 | Accounting — Transactions | `/accounting/transactions` | 🔲 Next |
| 6 | Accounting — Profit & Loss | `/accounting/pnl` | 🔲 Pending |
| 7 | Accounting — Chart of Accounts | `/accounting/accounts` | 🔲 Pending |
| 8 | Inventory — Stock & Supplies | `/inventory/stock` | ⏳ Later |
| 9 | Inventory — Pricelist | `/inventory/pricelist` | ⏳ Later |
| 10 | Inventory — Purchase Request | `/inventory/purchases` | ⏳ Later |
| 11 | Costing Analysis | `/costing` | ⏳ Later |
| 12 | AI Chatbot (sidebar) | N/A (overlay) | ⏳ After Inventory |

**Removed:** Schedule Simulator (replaced by Payroll Estimator inside Payroll page), Content Calendar

---

## 11. NAVIGATION STRUCTURE

**Desktop (≥1024px):** Left sidebar, 240px wide
**Tablet (768–1023px):** Sidebar collapses to 64px icon-only
**Mobile (<768px):** Bottom navigation bar (5 items: Dashboard, Sales, Attendance, Payroll, Accounting)

---

## 12. DESIGN SYSTEM

> NOTE: theme updated to powder-blue (was orange). Source of truth: `src/index.css`.
```css
--bg:           #0c0c10
--bg-2:         #111116
--surface:      rgba(255,255,255,0.04)
--surface-2:    rgba(255,255,255,0.06)
--surface-3:    rgba(255,255,255,0.09)
--border:       rgba(255,255,255,0.08)
--glass-hover:  rgba(255,255,255,0.10)

--accent:       #5b9cff    /* Primary powder blue */
--accent-soft:  #7db4ff
--accent-light: rgba(91,156,255,0.10)

--green:        #6ee7a8    /* Positive/on-time/income */
--red:          #f08080    /* Negative/absent/alert */
--blue:         #7db4ff
--purple:       #bfa3ff
--yellow:       #ffd97a    /* Late */
--pink:         #f0a0c0

--text-1: rgba(255,255,255,0.92)
--text-2: rgba(255,255,255,0.50)
--text-3: rgba(255,255,255,0.25)

--font: 'Inter' (Google Fonts)
--sidebar-w: 240px
--header-h:  56px
--radius-sm: 10px
--radius:    16px
--radius-lg: 20px
--radius-xl: 28px
```

---

## 13. ACCOUNTING MODULE PLAN (NEXT TO BUILD)

QuickBooks-style manual ledger.

**Data already exists in AppContext:**
- `expenses` array — each entry: `{ id, date, category, description, amount, createdAt }`
- `incomeEntries` array — each entry: `{ id, date, category, description, amount, createdAt }`
- `addExpense(entry)`, `deleteExpense(id)`, `addIncomeEntry(entry)` functions available

**Expense categories:** Rent, Utilities, Supplies, Payroll, Marketing, Miscellaneous
**Income categories:** Other Income

**P&L formula:**
```
Gross Sales (from transactions, filtered by date)
  − Service Charge (from transactions)
= Net Sales
  − COGS (from transactions)
= Gross Profit
  − SUM(expenses for period)
= Net Profit
```

---

## 14. FIREBASE DETAILS

**Project:** `dluca-v2`
**Console:** https://console.firebase.google.com/project/dluca-v2/overview
**Hosting URL:** https://dluca-v2.web.app
**Firestore:** enabled
**Auth:** Google provider only

**Deploy command:**
```bash
npm run build && npx firebase deploy --only hosting --project dluca-v2
```

**Firebase config** is in `src/lib/firebase.js` — do not change.

---

## 15. KEY DECISIONS MADE (DO NOT CHANGE)

| # | Decision | Choice |
|---|---|---|
| 1 | Gross Sales formula | SUM of Total per unique Transaction ID |
| 2 | Net Sales | Gross Sales − Service Charge |
| 3 | Net Profit | Gross Profit − Operating Expenses |
| 4 | Default date range | This Month |
| 5 | Chart granularity | Auto (hourly/daily/monthly) |
| 6 | Data storage | Firestore ONLY — no localStorage, no IndexedDB |
| 7 | importTransactions | Always full rewrite via saveToFirestore — DO NOT change to append |
| 8 | Schedule storage | Week-specific via saveWeekSchedule/getWeekSchedule in staffRecords |
| 9 | Pay type | Hourly |
| 10 | OT threshold | Beyond 8 paid hours/day |
| 11 | OT multiplier | 1.25× |
| 12 | OT approval | Manual per instance |
| 13 | Late deduction | Pro-rated, admin can forgive |
| 14 | SC distribution | Proportional by hours, present employees only, daily |
| 15 | Pay periods | Salary: 20th & 5th / SC: 27th & 12th |
| 16 | Gov't deductions | None for now |
| 17 | Missing clock-out | Flag red, blank, admin enters |
| 18 | Accounting style | QuickBooks-like manual ledger |
| 19 | Week starts | Monday (Philippine convention) |
| 20 | Inventory | Deferred to later dedicated session |

---

## 16. HOW CARL COMMUNICATES

- Non-technical — explain things simply
- Goes one step at a time
- Wants you to make decisions when he's unsure
- Will ask questions mid-build — answer and continue

---

## 17. HOW TO CONTINUE

1. Open VS Code → `C:\Users\Carl\Downloads\New Dluca\dluca-app\`
2. Run `npm run dev` in terminal
3. Open http://localhost:5173/
4. Read this file + `PROGRESS.md`
5. **Web changes:** edit code → `npm run build && npx firebase deploy --only hosting --project dluca-v2` — updates both web and native app instantly
6. **APK changes (native only):** edit → run full build pipeline (see Section 4B) → user reinstalls APK from `dluca-v2.web.app/dlucca.apk`
7. Always commit + push + deploy after every code change (Carl's preference)
8. Build the Accounting module (Transactions page first)

---

## 18. AI AGENT — PLANNED (NOT BUILT YET)

Carl wants an AI chatbot sidebar powered by **GPT-4.1 mini** (OpenAI API) with DALL-E for image generation.

### Build timing
**Build Accounting first, then Inventory, then AI.** The AI needs all data to have a home (inventory, accounting, etc.) before it can be useful. Build the house before installing the smart assistant.

### Model decision
- **GPT-4.1 mini** ($0.40/M in, $1.60/M out) — default for all text + vision tasks
- **DALL-E** (~$0.04/image) — only when generating social media/ad images
- Estimated cost: ₱25-50/month for ~100 messages
- DeepSeek V4 Pro has stronger benchmarks but NO vision — can't read receipts/screenshots. Non-negotiable requirement.

### Capabilities
1. **Data Analyst** — queries Firestore for sales, attendance, payroll trends and forecasting
2. **Facebook Ads Advisor** — audience targeting, budget tips, creative advice for PH restaurant
3. **Social Media Copywriter** — captions with hashtags, CTAs, location tags, Filipino+English
4. **Content Planner** — monthly calendars, seasonal hooks, hashtag strategy
5. **Vision** — reads receipts, screenshots, competitor ads

### Architecture
- Firebase Function as API proxy (DeepSeek → GPT-4.1 mini switch)
- Brand Settings page with rules stored in Firestore (hashtag templates, CTA rules, location tags)
- Collapsible sidebar chat panel
- Function calling to query app data (sales, payroll, attendance)
- Rich HTML responses (expandable report cards, comparisons)

### Sessions plan
- **Session 1:** Firebase Function proxy, chat panel UI, system prompt
- **Session 2:** Brand Settings page, function calling for data queries
- **Session 3:** Rich HTML responses, polish, testing

**DO NOT build this until Carl explicitly requests it.**

### Alternatives explored
| Model | Input | Output | Vision | Verdict |
|---|---|---|---|---|
| DeepSeek V3 | $0.27 | $1.10 | No | Good but no vision |
| DeepSeek V4 Pro | $1.74 | $3.48 | No | Overkill, no vision |
| GPT-4.1 mini | $0.40 | $1.60 | Yes | **Chosen** |
| GPT-5.4 mini | $0.75 | $4.50 | Yes | Pricier alternative |
| Gemini Flash | Pay-as-you-go | — | Yes | Backup option |

---

## 19. DESIGN POLISH — NEXT UP

Carl wants a visual quality pass on all built pages before continuing to Accounting. Payroll page is the top priority — calculations are correct but the design doesn't meet his standards.

### What to review (priority order)
1. **Payroll** — payslip modal, OT/SC tables, estimator, mobile layout
2. **Attendance** — weekly grid, employee cards, schedule editing
3. **Sales Tracking** — transaction table, charts, mobile responsiveness
4. **Dashboard** — metric cards, charts, spacing

### What to fix
- Inconsistencies in spacing, typography, card styles
- Mobile responsiveness (test at 375px, 768px, 1024px)
- Color usage — stick to the design system (Section 12)
- Table readability on small screens
- Modal/popup usability on mobile

### Rules
- **One session max.** Don't get stuck in polish loop.
- **Do NOT change formulas, data logic, or Firestore writes.**
- **Do NOT change the design system variables** — fix component usage of them, not the system itself.
- If unsure whether something looks good, ask Carl.
- After polish: commit, push, deploy, then proceed to Accounting.

---

## 🖥️ Dev Setup — Localhost Data Access

The app connects to the **production Firestore** even on localhost. To sign in and see real data without a Google popup, there's a dev bypass:

1. **Enable Anonymous Auth** in Firebase Console → Authentication → Sign-in method → Anonymous → Enable
2. Run `npm run dev` and open the localhost URL
3. **Sign-in is automatic** — the app uses `signInAnonymously()` on localhost and creates an owner role doc in Firestore
4. You'll see all your real data immediately

**How it works:** `src/context/AuthContext.jsx` detects `localhost` hostname and switches to anonymous auth + auto-creates a `user_roles` document. The normal Google auth flow is untouched on production.

**Note:** The anonymous auth creates a one-time `user_roles` doc in your production Firestore (keyed to the anonymous UID). It's harmless but can be deleted from the Firebase Console if needed.

*End of handoff document.*
