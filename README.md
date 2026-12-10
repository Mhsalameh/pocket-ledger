# Pocket Ledger

A personal money ledger that installs on an Android phone from Chrome. All data stays on the phone (IndexedDB); nothing is sent to any server. Only this app's code lives here.

## Install
1. Open https://mhsalameh.github.io/pocket-ledger/ in Chrome on the phone.
2. Menu (⋮) → **Install app** (or **Add to Home screen**).
3. First run: **Restore from backup file** to bring your history across, or **Start a new ledger**.

## Logging bank texts
Long-press a Bank of Jordan or Arab Bank SMS → **Share** → **Pocket Ledger**. The app fills in the entry for you to check. Or use **Log a bank text** and paste.

## Code layout
| File | Role |
| --- | --- |
| `money.js` | Exact JOD arithmetic in whole fils |
| `ledger.js` | Balances, budgets, bills, debts, forecast, CSV and backup format. No screen or storage code |
| `sms.js` | Reads bank texts into a draft entry |
| `store.js` | The only code that touches storage (IndexedDB). Swap it for a server later |
| `screens.js` | Everything you see |
| `sw.js`, `manifest.webmanifest` | Offline use, install and Share target |

Test the bank text reader: `node tests/sms.test.mjs`
