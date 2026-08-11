# D'Luca Bistro & Cafe — Restaurant Management App

Full management app for D'Luca Bistro & Cafe: dashboard, sales tracking, attendance,
payroll, staff self-service (attendance, payslips, profile), inventory, and accounting
(transactions, bank register, reconciliation, Excel import).

Dark SaaS theme with amber/orange accent. Data lives in **Firebase Firestore** — no
localStorage, no IndexedDB. Works as a web app (Vite build) and an Android APK
(Capacitor) that loads the live web build.

- **Live web app:** https://dluca-v2.web.app
- **Android APK:** https://dluca-v2.web.app/dlucca.apk
- **Reference (old app):** https://dluca.netlify.app/

---

## Setting up on a NEW computer (after git clone)

You need Node.js (v18+), the `firebase-tools` CLI, and — only for APK builds — the
Android SDK / Android Studio.

```bash
# 1. Get the code (already done if you cloned this repo)
git clone https://github.com/aLdReZz/dluca-new-app.git
cd dluca-new-app

# 2. Switch to the active work branch
git checkout preserve-1am

# 3. Install dependencies
npm install

# 4. Start the dev server
npm run dev
# Open http://localhost:5173
```

Then sign in to Firebase (Google account that owns the `dluca-v2` project):

```bash
npx firebase login
```

---

## Running the Android APK build

The Android project lives in `android/`. Web changes appear in the APK automatically
(no rebuild needed) because the APK loads the live hosted site. Rebuild only for
native/Capacitor changes:

```bash
cd android && ./gradlew assembleRelease
```

The keystore `android/app/dlucca.keystore` is committed to this repo on purpose so the
same signing identity works on any computer.

---

## Deploying the web app

```bash
npm run build && npx firebase deploy --only hosting --project dluca-v2
```

---

## Where to read before continuing work

| File | Purpose |
|------|---------|
| `HANDOFF.md` | Full project handoff: what's built, build order, how to deploy, gotchas |
| `PROGRESS.md` | Current progress and what's next |
| `START.txt` | One-line "where to resume" instruction |
| `CLAUDE.md` | Project rules + gstack skills |

---

## Tech stack

React + Vite, vanilla CSS design system, react-router-dom · Firebase Firestore ·
Firebase Auth (Google + anonymous) · Firebase Hosting · Capacitor Android · recharts,
lucide-react, date-fns, papaparse, xlsx.

## Key project rules

- Firestore ONLY — no localStorage, no IndexedDB
- Never change `importTransactions` logic (full rewrite, not append)
- Never change design system variables
- OT requires manual admin approval before counting in payroll
- Google Sign-In: `useCredentialManager: false`, `signInWithPopup` for browser
