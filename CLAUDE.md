# D'Luca Bistro & Cafe — App

## gstack skills

Run `/qa` to test the live app in a real browser.
Run `/review` before deploying.
Run `/cso` for security audits.
Run `/office-hours` for product planning.

## Project rules

- Firestore ONLY — no localStorage, no IndexedDB
- Never change importTransactions logic (full rewrite, not append)
- Never change design system variables
- OT requires manual admin approval before counting in payroll
- Google Sign-In: useCredentialManager: false, signInWithPopup for browser
- Web changes auto-appear in APK (no rebuild needed)

## Deploy

```bash
npm run build && npx firebase deploy --only hosting --project dluca-v2
```
