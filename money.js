/* money.js — exact JOD arithmetic in whole fils (1 JOD = 1000 fils). No screen code. */
export const toF = n => Math.round((+n || 0) * 1000);
export const fromF = f => f / 1000;
export const sumF = (list, pick = x => x) => list.reduce((s, x) => s + toF(pick(x)), 0);
export const addJ = (...nums) => fromF(nums.reduce((s, n) => s + toF(n), 0));
/** Format a JOD amount: 3 decimals when fils matter, else 2. */
export const fmt = n => { const f = toF(n), v = f / 1000; const s = v.toFixed(3); return s.endsWith("0") ? v.toFixed(2) : s; };
export const money = n => Math.abs(toF(n)) === 0 ? "0.00" : fmt(n);
export const parseAmt = v => { const x = parseFloat(String(v ?? "").replace(",", ".")); return isFinite(x) ? fromF(toF(x)) : NaN; };
