# D'Luca App — Complete Handoff Document
**Generated:** May 2, 2026 at 12:45 AM (PHT)
**Original Conversation ID:** 82c51ebd-7948-4c2e-925c-e5aacc0a7491
**Purpose:** Full context handoff so development can continue on a different account without losing anything.

---

## ⚡ INSTRUCTIONS FOR THE AI ASSISTANT — READ THIS FIRST

You are continuing an active development session for Carl, the owner of D'Luca Bistro & Cafe in the Philippines. Carl switched accounts and this document contains **everything** discussed and decided in the previous session. Your job is to pick up **exactly** where we left off — same tone, same decisions, same build order. Do not restart, re-ask questions already answered, or change any decisions already made.

### Your immediate checklist before writing a single line of code:

1. **Read this entire document top to bottom.** Every section matters.
2. **Check the current file structure** at `C:\Users\Carl\Downloads\New Dluca\dluca-app\src\` to confirm what's already been built.
3. **Run the app** by proposing `npm run dev` in `C:\Users\Carl\Downloads\New Dluca\dluca-app\` and verify it loads at http://localhost:5173/
4. **Browse the new app** at http://localhost:5173/ to visually confirm the Dashboard is working correctly.
5. **Browse the REFERENCE website** at https://dluca.netlify.app/ — this is the OLD app that we are rebuilding. Use it as a visual and functional reference for every page you build. Before building any page, navigate to that same page on the old site, take a screenshot, and understand what it does — then build it BETTER (more accurate logic, better design, fixed bugs).
6. **Tell Carl** in 2-3 sentences: "I've read the handoff document and checked both apps. Here's what's built so far and here's exactly what we're building next." Then start building immediately.

### Reference Website (OLD app — for reference only, NOT to copy bugs):
> 🔗 **https://dluca.netlify.app/**
> Login as: Admin
>
> Pages on the old site to reference when building each section:
> - `/` → Dashboard (Overview) — has metric cards + charts
> - Sales Tracking → CSV upload + transaction table
> - Inventory → Inventory & Supplies, Pricelist, Purchase Request
> - Costing Analysis → ingredient cost per menu item
> - Accounting → Transactions, Profit & Loss, Chart of Accounts
> - Attendance → weekly schedule grid with actual vs scheduled times
> - Payroll → staff payroll table (NOTE: this has bugs — rebuild with correct logic from Section 8)

### What has already been built (DO NOT rebuild these):
- ✅ Full React + Vite project at `C:\Users\Carl\Downloads\New Dluca\dluca-app\`
- ✅ Complete design system (`src/index.css`) — dark SaaS theme, amber accent #e87c3a, Inter font
- ✅ localStorage data layer (`src/lib/db.js`) — abstracted for easy Firebase swap later
- ✅ All utility functions (`src/lib/utils.js`) — CSV parsers, metric formulas, date range helpers
- ✅ App context (`src/context/AppContext.jsx`) — global state with persistence
- ✅ Sidebar component (`src/components/Sidebar.jsx`) — collapsible, all nav groups
- ✅ DateRangePicker component (`src/components/DateRangePicker.jsx`) — all presets + custom range
- ✅ Full Dashboard page (`src/pages/Dashboard.jsx`) — 6 metric cards + 7 charts
- ✅ App.jsx with routing — all routes defined, placeholder pages for unbuilt sections
- ✅ main.jsx entry point with BrowserRouter + AppProvider

### What to build NEXT — **Sales Tracking Page** (`/sales`):
Build `src/pages/SalesTracking.jsx` with:
1. **CSV Upload section** — drag-and-drop or click to upload Utak Transactions CSV
   - Use `papaparse` to parse it (already installed)
   - Call `importTransactions(parsedRows)` from `useApp()` context
   - Show a success message with how many new transactions were imported
   - Smart merge: skip duplicates by Transaction ID (already handled in AppContext)
2. **Uploaded Data Summary** — show what date ranges are already loaded (e.g. "Apr 1 – May 1, 2026 · 3,241 transactions")
3. **Date range filter** — use the existing `DateRangePicker` component
4. **Transaction table** — one row per unique Transaction ID with columns:
   - Date | Time | Receipt No. | Cashier | Type (Dine-in/Takeout) | Payment | Items (count) | Total | COGS | Service | Profit
5. **Filters** — filter by cashier, payment type, order type
6. **Expand row** → show all items in that transaction
7. **Summary bar** at top showing totals for the filtered view

### Do NOT change:
- The design system (colors, fonts, spacing)
- Any formula or decision from the Key Decisions section (Section 17)
- The file structure pattern already established
- The data layer abstraction (localStorage → Firebase swap path)

### How Carl communicates:
- He is non-technical — explain things simply
- He asks one thing at a time and likes to go step by step
- He wants you to make decisions for him when he's unsure ("what do you think is best?")
- He will ask questions mid-build — answer them and continue building

---

## 1. WHAT WE ARE BUILDING

A **complete ground-up rebuild** of the D'Luca restaurant management web app currently live at https://dluca.netlify.app/

The user (Carl) owns **D'Luca Bistro & Cafe** in the Philippines. The app serves as his internal restaurant management system.

### Why rebuild?
- The existing app has bugs in payroll computation (inconsistent, incorrect)
- Logic and navigation issues between pages
- Wants better aesthetics
- Wants more accurate data computation
- Wants full control over payroll approvals

### Key Goals
- More beautiful, premium SaaS-style design
- Accurate payroll computation with manual approval controls
- Data persists (no re-uploading same files repeatedly)
- Works on desktop, tablet, AND mobile
- Progressive Web App (installable on phone)
- Eventually connect to Firebase for cloud sync across devices

---

## 2. APP DETAILS

| Property | Value |
|---|---|
| **App Name** | D'Luca |
| **Tagline/Subtitle** | Bistro & Cafe |
| **Currency** | Philippine Peso (₱) |
| **Framework** | React + Vite |
| **Styling** | Vanilla CSS (custom design system) |
| **Routing** | react-router-dom |
| **Charts** | recharts |
| **Icons** | lucide-react |
| **Date utils** | date-fns |
| **CSV parsing** | papaparse |
| **Data storage** | localStorage (to be swapped to Firebase later) |
| **Design style** | High-end SaaS, Claude-inspired, deep black dominant |
| **PWA** | Yes — planned (vite-plugin-pwa skipped due to Vite 8 compat issue, handle manually later) |

---

## 3. PROJECT LOCATION

```
C:\Users\Carl\Downloads\New Dluca\dluca-app\
```

The user's workspace root is: `C:\Users\Carl\Downloads\New Dluca\`

There are also 2 Utak CSV files in the root of the workspace:
```
C:\Users\Carl\Downloads\New Dluca\
  ├── (2026-05-01 23-38) wingyard@utak.io Transactions Details for 2026-04-01 00-00 to 2026-05-01 23-59.csv
  ├── (2026-05-02 00-08) wingyard@utak.io Staff Details for May 1, 2026 to May 1, 2026.csv
  └── dluca-app\   ← THE APP IS HERE
```

### To run the app:
```
cd "C:\Users\Carl\Downloads\New Dluca\dluca-app"
npm run dev
```
Then open: http://localhost:5173/

---

## 4. DATA SOURCES

### 4A. Sales Data — Utak.io Transactions CSV

Carl exports this from **Utak.io** (his POS system) via:
Utak Back Office → Transactions → Details tab → Download CSV

**Format:** One CSV row = one item in an order. Multiple rows per transaction.
**Transaction ID** groups rows belonging to the same order.

**Important:** `Total` and `Total Cost` columns are only filled on the **first row** of each transaction. Must group by Transaction ID to avoid double-counting.

**All CSV columns (confirmed from actual file):**
```
Date, Time, Transaction ID, Receipt No., Total, Total Cost, Payment Type,
Category, Item, Option, Modifier, Quantity, Price per Unit, Gross Price,
Discounted Price, Inclusive VAT, Cost, Refunded, Refund Reason, Item Note,
% Item Discount, Item Discount Amount, % Total Discount, Total Discount Amount,
VAT Exemption, Service %, Service Amount, Cashier, Note, Customer,
Customer Phone, Customer Delivery Address, Park Tag, Type,
Discount Customer ID, Discount Customer Name, Discount Customer TIN,
Discount Customer Address, Item Discount Type, Total Discount Type,
Total Pax Count, Pax Guest Count - regular, Pax % Discount - regular,
Pax Discount Amount - regular, Pax VAT - regular, Pax VAT Exemption - regular,
Pax Guest Count - senior, Pax % Discount - senior, Pax Discount Amount - senior,
Pax VAT Exemption - senior, Pax Guest Count - pwd, Pax % Discount - pwd,
Pax Discount Amount - pwd, Pax VAT Exemption - pwd, Pax Guest Count - diplomat,
Pax VAT Exemption - diplomat, Pax Guest Count - solo parent,
Pax % Discount - solo parent, Pax Discount Amount - solo parent,
Pax VAT Exemption - solo parent, Pax Guest Count - naac,
Pax % Discount - naac, Pax Discount Amount - naac, Pax VAT - naac
```

**Date format in CSV:** `1 May 2026` (parsed using date-fns: `'d MMM yyyy'`)
**Time format in CSV:** `9:45pm`
**Type values:** `dineIn`, `takeOut`
**Payment Type values:** `Cash`, `gcash` (and possibly others)

**Sample data row:**
```
"1 May 2026","9:45pm","1777643123","8450","1075.12","319.31","Cash","Silog","Tapsilog","","","2","239","478","478","51.214","86","","","","","0","","0","0","10","42.679","Jorieza","","","","","A3","dineIn",...
```

**Math verification:**
`Total = Cost + Profit + Service Amount` (confirmed from the older simpler CSV)

---

### 4B. Attendance Data — Utak.io Staff Details CSV

Exported from Utak POS → Staff section

**Format:** One row per clock-in/break event per employee. An employee can have multiple rows (multiple breaks).

**All columns:**
```
Staff, In Date, In Time, Out Date, Out time,
Total Duration Hours, Total Duration Mins,
Break In Date, Break In Time, Break Out Date, Break Out time,
Total Break Duration Hours, Total Break Duration Mins
```

**CRITICAL:** `Total Duration` from Utak already **excludes break time**. It is the net working time.
- Total Duration = Clock Out - Clock In - All Breaks
- This is the PAID HOURS value

**Missing clock-out handling:** If `In Date` has a value but `Out Date` is empty → flag as error (red highlight), leave hours blank, let admin manually enter the actual clock-out time.

**Sample data (May 1, 2026):**
```
Donnel: In 10:50 AM, Out 8:05 PM, Duration 8h 3m, Break 1h 12m
Jiee:   In 10:37 AM, Out 8:04 PM, Duration 8h 30m, Break 57m
Jorieza: In 12:40 PM, NO CLOCK OUT (missing!) → flag in red
Lance:  In 1:01 PM, Out 10:02 PM, Duration 7h 47m, 2 breaks
Paul:   In 12:19 PM, Out 10:07 PM, Duration 8h 51m, Break 57m
Randy:  In 2:49 PM, Out 10:03 PM, Duration 5h 33m, Break 1h 41m
Yuri:   In 10:45 AM, Out 10:07 PM, Duration 10h 22m, 3 breaks
Anthony: No data (absent/off)
```

---

## 5. DASHBOARD METRICS (EXACT FORMULAS)

All computed from the uploaded Transactions CSV, filtered by selected date range.

| Metric Card | Formula | CSV Column(s) Used |
|---|---|---|
| **Gross Sales** | `SUM(Total)` per unique Transaction ID | `Total` |
| **Net Sales** | `Gross Sales − Service Charge` | `Total`, `Service Amount` |
| **Cost of Goods (COGS)** | `SUM(Total Cost)` per unique Transaction ID | `Total Cost` |
| **Gross Profit** | `Net Sales − COGS` | computed |
| **Service Charge** | `SUM(Service Amount)` per unique Transaction ID | `Service Amount` |
| **Total/Net Profit** | `Gross Profit − Operating Expenses` | From Accounting module (user-entered expenses) |
| **Transactions** | Count of unique Transaction IDs | `Transaction ID` |
| **Avg Order Value** | `Gross Sales ÷ Transaction Count` | computed |

**Note:** Refunded transactions should be excluded from all calculations (`Refunded = true`).

**Why Net Sales ≠ Gross Profit:**
- Net Sales = what the business earned (excluding service charge collected)
- Gross Profit = Net Sales minus the cost of ingredients

---

## 6. DASHBOARD CHARTS (7 TOTAL)

All derived from the Utak CSV data. No extra data entry needed.

| # | Chart | Type | Data Used | What It Tells You |
|---|---|---|---|---|
| 1 | **Sales Trend** | Line (dual: Gross Sales + Gross Profit) | Date, Total, Cost, Service Amount | Revenue growth/decline |
| 2 | **Busiest Hours** | Vertical Bar | Time column | Peak hours → staff scheduling |
| 3 | **Busiest Days of Week** | Vertical Bar | Date → day name | Best/worst days → prep planning |
| 4 | **Dine-in vs Takeout** | Donut/Pie | Type column | Order type split |
| 5 | **Payment Method** | Donut/Pie | Payment Type column | Cash vs GCash |
| 6 | **Avg Transaction Value** | Line | Total ÷ transaction count over time | Upselling effectiveness |
| 7 | **Top Selling Items** | Horizontal Bar | Item + Quantity | What to promote more |

**Chart auto-granularity (smart):**
```
Date range ≤ 1 day  → hourly view
Date range ≤ 90 days → daily view
Date range > 90 days → monthly view
```
No manual toggle needed — adapts automatically.

---

## 7. DATE FILTER OPTIONS

**All available presets:**
- Today
- Yesterday
- This Week
- Last Week
- This Month
- Last Month
- This Quarter
- Last Quarter
- This Year
- Custom Range (date picker with From / To)

**Default on load:** This Month

**Week starts:** Monday (Philippine convention)

---

## 8. PAYROLL LOGIC (VERY IMPORTANT — THIS WAS BROKEN BEFORE)

### 8A. Basic Salary

| Rule | Value |
|---|---|
| Pay type | Hourly rate |
| Standard shift | 9 hours total (8 hours paid + 1 hour unpaid lunch break) |
| Paid hours source | `Total Duration` from Utak Staff CSV (already break-excluded) |
| Regular pay formula | `Paid Hours (Total Duration) × Hourly Rate` |

**Example:** Employee with ₱53/hr works 8h 3m (= 8.05 hrs)
→ Regular Pay = 8.05 × 53 = ₱426.65

---

### 8B. Overtime

| Rule | Value |
|---|---|
| Threshold | When Total Duration > 8 paid hours |
| OT Hours | `Total Duration − 8` hours |
| OT Rate | `Hourly Rate × 1.25` |
| Approval | **MUST be manually approved by admin before it counts in payroll** |

**Example:** Yuri works 10h 22m (= 10.37 hrs paid)
→ Regular Hours = 8h
→ OT Hours = 2h 22m = 2.37 hrs
→ Regular Pay = 8 × ₱53.12 = ₱424.96
→ OT Pay = 2.37 × (₱53.12 × 1.25) = ₱157.55
→ Total = ₱582.51 (ONLY AFTER admin approves OT)

**UI requirement:** Each OT instance has an Approve / Reject button. Rejected OT = not included in payroll.

---

### 8C. Late Deduction

| Rule | Value |
|---|---|
| What triggers it | Actual clock-in time is later than scheduled start time |
| How computed | `(Minutes Late ÷ 60) × Hourly Rate` |
| Example | 20 min late × ₱53/hr = ₱17.67 deduction |
| Admin control | Admin can **approve** (apply deduction) OR **forgive/scrub** (remove deduction) |

---

### 8D. Service Charge Distribution

This is distributed **separately** from basic salary on different payout dates.

**Rules:**
1. Calculated **day by day** (not as a lump sum for the period)
2. Only employees who were **present that day** share in that day's pool
3. Employees on **day off, absent, or not clocked in** = get ZERO for that day
4. Distribution is **proportional by hours worked** (not equal split)

**Formula:**
```
Employee's Daily SC Share = 
  (Employee's Total Duration that day ÷ Sum of all present employees' Total Duration) 
  × Daily Service Charge Pool
```

**Example:**
- Day's SC Pool = ₱1,000
- Employee A works 10 hours, Employee B works 8 hours, Employee C works 7 hours (total 25 hours)
- Employee A gets: (10/25) × 1,000 = ₱400
- Employee B gets: (8/25) × 1,000 = ₱320
- Employee C gets: (7/25) × 1,000 = ₱280
- Employee D (day off) gets: ₱0

**Daily SC Pool source:** From the Transactions CSV — `SUM(Service Amount)` for that specific date.

---

### 8E. Pay Schedule

Two completely separate payout cycles:

| What | Payout Date | Period Covered |
|---|---|---|
| **Basic Salary** | 20th of the month | 1st – 15th of same month |
| **Basic Salary** | 5th of the month | 16th – end of previous month |
| **Service Charge** | 27th of the month | 1st – 15th of same month |
| **Service Charge** | 12th of the month | 16th – end of previous month |

**Philippine semi-monthly payroll standard.**

---

### 8F. Deductions

**Currently: NONE.** No SSS, PhilHealth, or Pag-IBIG deductions for now. Will be added later.

---

### 8G. Missing Clock-Out Handling

When Utak Staff CSV shows an employee with `In Date` but NO `Out Date`:
- **Flag the row in RED** in the Attendance view
- **Leave hours as blank/pending** (do NOT assume or calculate)
- Show a warning icon
- Admin can **manually enter the actual clock-out time**
- Until entered, the employee's hours for that day = 0 (not included in payroll)

---

### 8H. Payroll Estimator (replaces old "Schedule Simulator")

Built **inside the Payroll page** (not a separate page).
- Allows admin to tweak hours per employee
- Shows projected payroll cost in real-time
- Useful for "what if I reduce their hours" planning

---

## 9. EMPLOYEES

**Current employees (from live site):**

| Name | Role | Hourly Rate |
|---|---|---|
| Yuri | Barista | ₱53.12/hr |
| Anthony | Barista | ₱50.00/hr |
| Jorieza | Server | ₱53.00/hr |
| Jiee | Server | ₱50.00/hr |
| Randy | Kitchen Staff | ₱50.00/hr |
| Donnel | Kitchen Staff | ₱53.00/hr |
| Lance | Assistant Baker | ₱50.00/hr |
| Paul | Sanitation Staff | ₱50.00/hr |

8 employees total. These need to be manually entered into the app (no CSV for employee list).

---

## 10. PAGES OVERVIEW

### Pages to Build (in order):
1. ✅ **Dashboard** — BUILT
2. 🔲 **Sales Tracking** — Next to build
3. 🔲 **Attendance** — After Sales
4. 🔲 **Payroll** — After Attendance
5. 🔲 **Accounting** (Transactions / P&L / Chart of Accounts) — QuickBooks-style
6. 🔲 **Inventory** — Later dedicated session
7. 🔲 **Costing Analysis** — Later dedicated session

### Removed Pages (compared to old site):
- ❌ Schedule Simulator → replaced by Payroll Estimator inside Payroll page
- ❌ Content Calendar → fully removed

---

## 11. NAVIGATION STRUCTURE

### Desktop (≥1024px): Left sidebar, 240px wide
### Tablet (768-1023px): Sidebar collapses to 64px icon-only mode
### Mobile (<768px): Sidebar hidden, bottom navigation bar appears

**Sidebar sections:**

**MAIN MENU:**
- Dashboard → `/`
- Sales Tracking → `/sales`
- Inventory (expandable) →
  - Stock & Supplies → `/inventory/stock`
  - Pricelist → `/inventory/pricelist`
  - Purchase Request → `/inventory/purchases`
- Costing Analysis → `/costing`
- Accounting (expandable) →
  - Transactions → `/accounting/transactions`
  - Profit & Loss → `/accounting/pnl`
  - Chart of Accounts → `/accounting/accounts`

**STAFF:**
- Attendance → `/attendance`
- Payroll → `/payroll`

**Mobile bottom nav (5 items):**
Dashboard, Sales, Attendance, Payroll, Accounting

---

## 12. DESIGN SYSTEM

### Color Tokens:
```css
--bg:           #080808    /* Main background */
--bg-2:         #101010
--surface:      #141414    /* Cards, sidebar */
--surface-2:    #1c1c1c
--surface-3:    #242424
--border:       rgba(255,255,255,0.07)
--border-hover: rgba(255,255,255,0.14)

--accent:       #e87c3a    /* Primary orange (Claude-inspired) */
--accent-light: rgba(232,124,58,0.12)
--accent-hover: #f08c4a

--green:        #34d399    /* Positive/income */
--red:          #f87171    /* Negative/expense/alert */
--blue:         #60a5fa    /* Info/secondary */
--purple:       #a78bfa    /* Tertiary */
--yellow:       #fbbf24    /* Warning/highlight */

--text-1: #f0ece8          /* Primary text (warm white) */
--text-2: #a0998f          /* Secondary/muted text */
--text-3: #5a554f          /* Placeholder/disabled */

--font: 'Inter' (Google Fonts)
--radius-sm: 6px
--radius:    10px
--radius-lg: 14px
```

### Layout measurements:
```css
--sidebar-w: 240px
--header-h:  60px
```

### Design philosophy: "High-end SaaS, Claude-inspired" — premium, minimal, dark, warm accents. No heavy gradients. Clean typography.

---

## 13. ACCOUNTING MODULE PLAN

User wants this to work like **QuickBooks** — record income and expenses manually.

**Three sub-pages:**
1. **Transactions** — Ledger of all income and expense entries (manually entered)
2. **Profit & Loss** — Auto-generated from transactions + sales data
3. **Chart of Accounts** — Account categories (Revenue, COGS, Operating Expenses, etc.)

**How Total Profit flows:**
```
Gross Sales (from CSV)
  − Service Charge (from CSV) = Net Sales
  − COGS (from CSV)           = Gross Profit
  − Operating Expenses (from Accounting transactions) = Net Profit / Total Profit
```

Payroll costs from the Payroll module should eventually feed into the Accounting module as an expense.

---

## 14. FIREBASE PLAN

User has a Firebase account. Not set up yet for this project.

**Plan:**
- Build everything with **localStorage** first
- Once ready to go to cloud, swap the `src/lib/db.js` abstraction layer to Firebase Firestore
- The data layer is already abstracted so the swap will be clean
- Firebase will enable data sync across phone + laptop

**Firebase services needed when ready:**
- Firestore (database)
- Firebase Storage (for storing raw CSV files)
- Firebase Auth (user login)

---

## 15. FILE STRUCTURE (CURRENT STATE)

```
dluca-app/
├── public/
│   └── vite.svg
├── src/
│   ├── assets/
│   ├── components/
│   │   ├── DateRangePicker.jsx   ← Date range dropdown with all presets
│   │   └── Sidebar.jsx           ← Responsive sidebar with nav groups
│   ├── context/
│   │   └── AppContext.jsx        ← Global state + localStorage persistence
│   ├── lib/
│   │   ├── db.js                 ← Storage abstraction (localStorage now, Firebase later)
│   │   └── utils.js              ← CSV parsers, metric formulas, date helpers
│   ├── pages/
│   │   └── Dashboard.jsx         ← Full dashboard with 6 metrics + 7 charts
│   ├── App.jsx                   ← Root app with routing + layout
│   ├── index.css                 ← Full design system CSS
│   └── main.jsx                  ← Entry point
├── index.html
├── package.json
└── vite.config.js
```

---

## 16. PACKAGES INSTALLED

```json
{
  "dependencies": {
    "react": "^19",
    "react-dom": "^19",
    "react-router-dom": "latest",
    "recharts": "latest",
    "lucide-react": "latest",
    "date-fns": "latest",
    "papaparse": "latest"
  },
  "devDependencies": {
    "vite": "^8.0.10",
    "@vitejs/plugin-react": "latest"
  }
}
```

Note: `vite-plugin-pwa` was NOT installed (incompatible with Vite 8). PWA manifest will be handled manually later.

---

## 17. KEY DECISIONS MADE

| # | Decision | Choice |
|---|---|---|
| 1 | Gross Sales formula | SUM of Total column per unique Transaction ID |
| 2 | Net Sales formula | Gross Sales − Service Charge |
| 3 | Total Profit formula | Gross Profit − Operating Expenses (from Accounting) |
| 4 | Default date range | This Month |
| 5 | Chart granularity | Auto (hourly/daily/monthly based on range) |
| 6 | Dashboard charts | 7 charts (all from CSV) |
| 7 | PWA | Yes, planned |
| 8 | Responsive layout | Yes — sidebar desktop, bottom nav mobile |
| 9 | App name | D'Luca |
| 10 | Tagline | Bistro & Cafe |
| 11 | Design style | Dark SaaS, Claude-inspired, amber accent #e87c3a |
| 12 | Pay type | Hourly |
| 13 | OT threshold | Beyond 8 paid hours/day |
| 14 | OT multiplier | 1.25× |
| 15 | OT approval | Manual (admin approves each OT instance) |
| 16 | Late deduction | Pro-rated (minutes × rate), admin can forgive |
| 17 | SC distribution | Proportional by hours worked, present employees only, daily |
| 18 | Pay periods | Salary: 20th & 5th / SC: 27th & 12th |
| 19 | Gov't deductions | None for now |
| 20 | Missing clock-out | Flag red, leave blank, admin enters manually |
| 21 | Schedule Simulator | Removed → replaced by Payroll Estimator in Payroll page |
| 22 | Content Calendar | Removed entirely |
| 23 | Accounting style | QuickBooks-like manual ledger |
| 24 | Data storage | localStorage now, Firebase later |
| 25 | Data location | C:\Users\Carl\Downloads\New Dluca\dluca-app\ |
| 26 | Inventory detail | Deferred to later dedicated session |

---

## 18. WHAT TO DO NEXT (IN ORDER)

### Step 1 — Sales Tracking Page
Build the page at `/sales` with:
- Upload/drop zone for Utak Transactions CSV
- Uses `papaparse` to parse CSV
- Calls `importTransactions()` from AppContext
- Shows list of uploaded date ranges (so user knows what's already loaded)
- Shows transaction table (filterable by date, cashier, payment type, type)
- Columns: Date, Time, Receipt No., Items, Type, Payment, Cashier, Total, COGS, Service, Profit
- Should merge new uploads with existing data (no duplicates by Transaction ID)
- Delete button to remove a date range if needed

### Step 2 — Attendance Page
Build at `/attendance` with:
- Upload/drop zone for Utak Staff Details CSV
- Shows weekly schedule grid (Employee × Day)
- Each cell shows: Scheduled time (from schedule) + Actual In/Out time
- Color coding:
  - Green = on time
  - Orange = late
  - Red = missing clock-out (flagged)
  - Gray = day off / no schedule
- Ability to manually edit clock-in/out times
- Ability to approve or forgive late deductions
- Summary row showing total hours per employee per week

### Step 3 — Payroll Page
Build at `/payroll` with:
- Pay period selector (20th-5th or 27th-12th cycles)
- Summary cards: Total Salary Pool, Total SC Pool, Total Net Pay
- Employee table with columns:
  - Name, Role, Rate, Regular Hrs, OT Hrs (pending/approved), Late Mins, Basic Pay, OT Pay, Late Deduction, SC Share, Net Pay
- OT approval buttons (approve/reject per instance)
- Late forgiveness buttons
- Service charge breakdown section
- Payroll Estimator: tweak hours → see projected cost
- Export to PDF

### Step 4 — Accounting Page
Build at `/accounting/transactions`, `/accounting/pnl`, `/accounting/accounts` with:
- Transaction ledger (manually add income/expense entries)
- P&L statement auto-generated
- Chart of Accounts management

### Step 5 (Later) — Inventory & Costing
- User requested to handle in a separate dedicated session
- Keep placeholder pages as-is for now

### Step 6 — Firebase Integration
- Set up Firebase project (user has Google account)
- Replace `src/lib/db.js` localStorage calls with Firestore calls
- Add authentication
- Test cross-device sync

---

## 19. HOW TO CONTINUE IN A NEW SESSION

1. Open VS Code or your editor
2. Open folder: `C:\Users\Carl\Downloads\New Dluca\dluca-app\`
3. Run `npm run dev` in the terminal
4. Open http://localhost:5173/ in browser
5. Share this handoff document with the AI assistant
6. Tell the AI: **"Continue building the D'Luca app. We finished the Dashboard. Next is the Sales Tracking page. Here is the full handoff document: [paste this file]"**

---

## 20. EXISTING APP REFERENCE

The old app is live at: https://dluca.netlify.app/

Pages on the old site for reference:
- **Dashboard** — Shows 5 metric cards + Sales Overview chart + Customer Activity by Hour
- **Sales Tracking** — Upload CSV, shows transaction table
- **Attendance** — Schedule & Attendance grid, weekly view, shows actual vs scheduled time
- **Payroll** — Staff table with Rate, Regular Hrs, OT Hrs, Period Earning, Service Charge, Net Pay columns
- **Inventory & Supplies** — Stock list with Item Name, Quantity, Storage Location, Status tabs by area (Kitchen, Bakery, Dining, Bar)
- **Pricelist** — Menu items with cost vs selling price
- **Purchase Request** — Order history
- **Costing Analysis** — Ingredient costs per menu item
- **Accounting/Transactions** — Ledger
- **P&L** — Profit & Loss report
- **Chart of Accounts** — Account categories

The old app login: Admin / (check site)

---

*End of handoff document. Everything discussed in the conversation is captured above.*
