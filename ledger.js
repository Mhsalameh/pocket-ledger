/* ledger.js — all financial logic as plain functions over a data object D:
   D = {state, fixed, accounts, budgets, entries, planned, catalog}. No screen or storage code. */
import { toF, fromF, sumF } from "./money.js";

export const pad = n => String(n).padStart(2, "0");
export const ym = d => d.slice(0, 7);
export const MN = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
export const mLabel = m => { const [y, mo] = m.split("-"); return ["January","February","March","April","May","June","July","August","September","October","November","December"][+mo - 1] + " " + y; };
export const shiftM = (m, k) => { let [y, mo] = m.split("-").map(Number); mo += k; while (mo < 1) { mo += 12; y--; } while (mo > 12) { mo -= 12; y++; } return y + "-" + pad(mo); };
export const daysIn = m => { const [y, mo] = m.split("-").map(Number); return new Date(y, mo, 0).getDate(); };
export const addDays = (d, k) => { const x = new Date(d + "T12:00"); x.setDate(x.getDate() + k); return x.getFullYear() + "-" + pad(x.getMonth() + 1) + "-" + pad(x.getDate()); };
export const dayDiff = (a, b) => Math.round((new Date(b + "T12:00") - new Date(a + "T12:00")) / 864e5);
export const dateIn = (m, day) => m + "-" + pad(Math.min(+day || 1, daysIn(m)));

export const EXP = ["Groceries","Restaurant","Cafe","Tobacco","Transport","Home","Bills","Rent","Car loan","Company loan","Credit card","Subscription","Allowance","Gym","Medicine","Entertainment","Gathering","Gifts","Personal care","Printing","Adjustment","Other"];
export const INC = ["Salary","Variable income","Gift money","Adjustment","Other"];
export const FIXEDCATS = ["Rent","Car loan","Company loan","Credit card","Bills","Subscription"];
export const MOVES = [["transfer","Transfer between accounts"],["lend","Lent to someone"],["repaid","Paid back to me"],["borrow","I borrowed"],["repay","I paid back"],["in","Money in (not income)"],["out","Money out (not expense)"],["save","Put into savings"],["unsave","Taken from savings"],["withdraw","Cash withdrawal"],["deposit","Cash deposit"]];

export const accountsOf = D => { const a = D.accounts?.items?.length ? D.accounts.items : [{ id: "bank", name: "Bank" }, { id: "cash", name: "Cash" }]; return a; };
const findName = (o, n) => { n = String(n || "Someone").trim(); return Object.keys(o).find(x => x.toLowerCase() === n.toLowerCase()) || n; };

/** Balances per account (fils inside, JOD out), people balance (+ owes you, − you owe), savings by goal. */
export function totals(D) {
  const acc = {}; accountsOf(D).forEach(a => acc[a.id] = 0);
  acc.bank = (acc.bank || 0) + toF(D.state?.openBank); acc.cash = (acc.cash || 0) + toF(D.state?.openCash);
  const people = {}; (D.state?.owed || []).forEach(o => { const p = findName(people, o.name); people[p] = (people[p] || 0) + toF(o.amount); });
  let saved = toF(D.state?.openSaved); const byGoal = {};
  const mv = (id, f) => { const k = id || "bank"; acc[k] = (acc[k] || 0) + f; };
  for (const e of D.entries) {
    const a = toF(e.amt), k = e.acct || "bank";
    switch (e.kind) {
      case "expense": case "out": mv(k, -a); break;
      case "income": case "in": mv(k, a); break;
      case "withdraw": mv("bank", -a); mv("cash", a); break;
      case "deposit": mv("cash", -a); mv("bank", a); break;
      case "transfer": mv(k, -a); mv(e.to || "cash", a); break;
      case "lend": { mv(k, -a); const p = findName(people, e.person); people[p] = (people[p] || 0) + a; break; }
      case "repaid": { mv(k, a); const p = findName(people, e.person); people[p] = (people[p] || 0) - a; break; }
      case "borrow": { mv(k, a); const p = findName(people, e.person); people[p] = (people[p] || 0) - a; break; }
      case "repay": { mv(k, -a); const p = findName(people, e.person); people[p] = (people[p] || 0) + a; break; }
      case "save": mv(k, -a); saved += a; byGoal[e.goalId || "_"] = (byGoal[e.goalId || "_"] || 0) + a; break;
      case "unsave": mv(k, a); saved -= a; byGoal[e.goalId || "_"] = (byGoal[e.goalId || "_"] || 0) - a; break;
    }
  }
  const out = {}; for (const k in acc) out[k] = fromF(acc[k]);
  const ppl = {}; for (const k in people) ppl[k] = fromF(people[k]);
  const g = {}; for (const k in byGoal) g[k] = fromF(byGoal[k]);
  const spendable = new Set(accountsOf(D).filter(a => a.spend !== false).map(a => a.id));
  const availF = Object.entries(acc).filter(([k]) => spendable.has(k) || !accountsOf(D).some(a => a.id === k)).reduce((s, [, x]) => s + x, 0), allF = Object.values(acc).reduce((s, x) => s + x, 0);
  const owedToYou = fromF(Object.values(people).filter(x => x > 0).reduce((s, x) => s + x, 0));
  const youOwe = fromF(-Object.values(people).filter(x => x < 0).reduce((s, x) => s + x, 0));
  return { acc: out, avail: fromF(availF), all: fromF(allF), people: ppl, owedToYou, youOwe, saved: fromF(saved), byGoal: g };
}

export function monthStats(D, m, maxDay) {
  let inc = 0, exp = 0; const cats = {};
  for (const e of D.entries) {
    if (ym(e.date) !== m || (maxDay && +e.date.slice(8) > maxDay)) continue;
    const a = toF(e.amt);
    if (e.kind === "expense") { exp += a; const c = e.cat || "Other"; cats[c] = (cats[c] || 0) + a; }
    else if (e.kind === "income") inc += a;
  }
  return { inc: fromF(inc), exp: fromF(exp), cats: Object.entries(cats).map(([c, f]) => [c, fromF(f)]).sort((a, b) => b[1] - a[1]) };
}

export const active = (b, m) => (!b.ends || b.ends >= m) && (!b.starts || b.starts <= m);
export const isIncomeItem = b => b.type === "income";
export const paidIn = (D, id, m) => D.entries.some(e => e.fixedId === id && ym(e.date) === m);
export function billStatus(D, m) { return (D.fixed?.items || []).filter(b => active(b, m) && !isIncomeItem(b)).map(b => ({ ...b, paid: paidIn(D, b.id, m) })); }
export function incomeStatus(D, m) { return (D.fixed?.items || []).filter(b => active(b, m) && isIncomeItem(b)).map(b => ({ ...b, paid: paidIn(D, b.id, m) })); }
export const loanItem = (D, m) => (D.fixed?.items || []).find(b => b.id === "company-loan" && active(b, m));
export const salaryAmt = D => +(D.state?.salary || 1475);
export const paydayDay = D => +(D.state?.paydayDay || 29);
export const hasSalary = (D, m) => D.entries.some(e => e.kind === "income" && e.cat === "Salary" && ym(e.date) === m);
export const salaryNet = (D, m) => { const l = loanItem(D, m); return fromF(toF(salaryAmt(D)) - (l ? toF(l.amount) : 0)); };

export function nextPayday(D, T) {
  const pd = paydayDay(D), m = ym(T); let d = dateIn(m, pd);
  if (+T.slice(8) >= pd) d = dateIn(shiftM(m, 1), pd);
  return { date: d, days: Math.max(1, dayDiff(T, d)) };
}

/** Everyday spending in a month: expenses that aren't regular bills. */
export const everyday = (D, m) => fromF(sumF(D.entries.filter(e => ym(e.date) === m && e.kind === "expense" && !e.fixedId && !FIXEDCATS.includes(e.cat)), e => e.amt));
export const lastFullMonth = (D, T) => { const lm = shiftM(ym(T), -1); return lm + "-01" >= (D.state?.openDate || "") ? lm : null; };
export function dailyEstimate(D, T) {
  if (D.state?.dailyEst != null && D.state.dailyEst !== "") return +D.state.dailyEst;
  const lm = lastFullMonth(D, T); if (!lm) return 0;
  const per = Array.from({ length: daysIn(lm) }, (_, i) => fromF(sumF(D.entries.filter(e => e.date === lm + "-" + pad(i + 1) && e.kind === "expense" && !e.fixedId && !FIXEDCATS.includes(e.cat)), e => e.amt))).sort((a, b) => a - b);
  const n = per.length, med = n % 2 ? per[(n - 1) / 2] : (per[n / 2 - 1] + per[n / 2]) / 2;
  return Math.round(med * 100) / 100;
}

/** Goals with progress and the monthly amount still needed. */
export function goals(D, T) {
  const t = totals(D), list = D.state?.goals || (D.state?.goal ? [{ id: "_", ...D.state.goal }] : []);
  const only = list.length === 1;
  const m = ym(T);
  return list.map(g => {
    const saved = (t.byGoal[g.id] || 0) + (only && g.id !== "_" ? (t.byGoal["_"] || 0) : 0);
    const left = Math.max(0, fromF(toF(g.target) - toF(saved)));
    let monthly = null, months = null;
    if (g.date && left > 0) { months = Math.max(1, (+g.date.slice(0, 4) - +m.slice(0, 4)) * 12 + (+g.date.slice(5, 7) - +m.slice(5, 7)) + 1); monthly = Math.ceil(left / months * 100) / 100; }
    const savedThisMonth = fromF(sumF(D.entries.filter(e => ym(e.date) === m && (e.goalId === g.id || (only && !e.goalId)) && (e.kind === "save" || e.kind === "unsave")), e => (e.kind === "save" ? 1 : -1) * e.amt));
    return { ...g, saved, left, monthly, months, savedThisMonth, stillThisMonth: monthly ? Math.max(0, fromF(toF(monthly) - toF(savedThisMonth))) : 0 };
  });
}

/** Free to spend until payday, with each line of the working. */
export function freeToSpend(D, T) {
  const t = totals(D), m = ym(T), pd = paydayDay(D), np = nextPayday(D, T), day = +T.slice(8);
  const open = billStatus(D, m).filter(b => !b.paid && !b.auto);
  const before = open.filter(b => !b.dueDay || b.dueDay < pd || day >= pd), after = open.filter(b => !before.includes(b));
  const bills = fromF(sumF(before, b => b.amount));
  const planned = fromF(sumF((D.planned || []).filter(p => p.kind !== "income" && p.date < np.date), p => p.amt));
  const save = fromF(sumF(goals(D, T), g => g.stillThisMonth));
  const free = fromF(toF(t.avail) - toF(bills) - toF(planned) - toF(save));
  return { avail: t.avail, bills, billsList: before, later: fromF(sumF(after, b => b.amount)), laterList: after, planned, save, free, days: np.days, payday: np.date, perDay: Math.round(free / np.days * 1000) / 1000 };
}

/** Budgets: limit, spent, share for the month. */
export function budgetStatus(D, m) {
  const lim = D.budgets?.limits || {}, st = monthStats(D, m), spent = Object.fromEntries(st.cats);
  return Object.entries(lim).filter(([, v]) => +v > 0).map(([c, v]) => { const s = spent[c] || 0; return { cat: c, limit: +v, spent: s, left: fromF(toF(v) - toF(s)), pct: s / v }; }).sort((a, b) => b.pct - a.pct);
}

/** Debts: monthly payments that carry a balance, plus people you owe. */
export function debts(D, T) {
  const items = (D.fixed?.items || []).filter(b => !isIncomeItem(b) && +b.balance > 0).map(b => {
    const paid = sumF(D.entries.filter(e => e.fixedId === b.id && e.date > (b.balanceAsOf || "")), e => e.amt);
    let rem = Math.max(0, toF(b.balance) - paid); const amt = toF(b.amount), r = (+b.rate || 0) / 100 / 12;
    let months = 0, interest = 0, x = rem;
    while (x > 0 && months < 600 && amt > 0) { const i = Math.round(x * r); interest += i; x = x + i - amt; months++; }
    const payoff = months ? shiftM(ym(T), months - (paidIn(D, b.id, ym(T)) ? 0 : 1)) : null;
    return { id: b.id, name: b.name, remaining: fromF(rem), amount: b.amount, rate: +b.rate || 0, months: months >= 600 ? null : months, payoff, interest: fromF(interest) };
  });
  const t = totals(D);
  const people = Object.entries(t.people).filter(([, v]) => v < -0.0005).map(([p, v]) => ({ name: p, amount: -v }));
  return { items, people, total: fromF(sumF(items, x => x.remaining) + sumF(people, x => x.amount)) };
}

/** Day-by-day balance forecast. Planned items stay separate from actual entries. */
export function forecast(D, T, days = 90, opts = {}) {
  const t = totals(D), daily = opts.daily ?? dailyEstimate(D, T), likely = !!opts.likely, extra = opts.extra || [];
  const ev = {}; const add = (d, f, label) => { if (d < T || dayDiff(T, d) > days) return; (ev[d] = ev[d] || []).push({ f, label }); };
  const m0 = ym(T), end = addDays(T, days);
  for (let m = m0; m <= ym(end); m = shiftM(m, 1)) {
    for (const b of D.fixed?.items || []) {
      if (!active(b, m) || b.auto || paidIn(D, b.id, m)) continue;
      let d = b.dueDay ? dateIn(m, b.dueDay) : (m === m0 ? T : m + "-01"); if (d < T) d = T;
      if (isIncomeItem(b)) { if (b.certainty === "likely" && !likely) continue; add(d, toF(b.amount), b.name); }
      else add(d, -toF(b.amount), b.name);
    }
    const pdD = dateIn(m, paydayDay(D)); if (pdD >= T && !hasSalary(D, m)) add(pdD, toF(salaryNet(D, m)), "Salary");
  }
  for (const p of D.planned || []) add(p.date < T ? T : p.date, (p.kind === "income" ? 1 : -1) * toF(p.amt), p.desc || "Planned");
  for (const x of extra) add(x.date, -toF(x.amt), x.label || "Purchase");
  const pts = []; let bal = toF(t.avail), low = { d: T, f: bal };
  for (let i = 0; i <= days; i++) {
    const d = addDays(T, i);
    if (i > 0) bal -= toF(daily);
    for (const x of ev[d] || []) bal += x.f;
    pts.push({ d, bal: fromF(bal), events: ev[d] || [] });
    if (bal < low.f) low = { d, f: bal };
  }
  return { pts, low: { date: low.d, bal: fromF(low.f) }, daily, end: pts[pts.length - 1].bal };
}

/* ---------- CSV ---------- */
export const CSV_HEAD = ["date","kind","category","description","account","to_account","person","amount_jod"];
export function toCSV(D) {
  const c = v => { v = String(v ?? ""); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const rows = [...D.entries].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : (a.ts || 0) - (b.ts || 0));
  return [CSV_HEAD.join(",")].concat(rows.map(e => [e.date, e.kind, e.cat, e.desc, e.acct, e.to, e.person, (toF(e.amt) / 1000).toFixed(3)].map(c).join(","))).join("\n");
}
export function parseCSV(text) {
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) { const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true; else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch; }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim() !== ""));
}
const KINDS = ["expense","income","withdraw","deposit","transfer","lend","repaid","borrow","repay","in","out","save","unsave"];
export const entryKey = e => [e.date, e.kind, (toF(e.amt) / 1000).toFixed(3), String(e.desc || "").trim().toLowerCase()].join("|");
export function csvToEntries(text, D) {
  const rows = parseCSV(text); if (!rows.length) return { error: "The file is empty." };
  const head = rows[0].map(h => h.trim().toLowerCase()), idx = n => head.indexOf(n);
  for (const n of ["date","kind","amount_jod"]) if (idx(n) < 0) return { error: "Missing column: " + n + ". Use a CSV exported from this ledger." };
  const accs = accountsOf(D), accId = v => { v = String(v || "").trim(); if (!v) return "bank"; const a = accs.find(x => x.id === v || x.name.toLowerCase() === v.toLowerCase()); return a ? a.id : v; };
  const have = {}; D.entries.forEach(e => { const k = entryKey(e); have[k] = (have[k] || 0) + 1; }); const out = [], bad = []; let dup = 0;
  rows.slice(1).forEach((r, i) => {
    const g = n => idx(n) >= 0 ? (r[idx(n)] || "").trim() : "";
    const amt = parseFloat(g("amount_jod").replace(/,/g, "")), date = g("date"), kind = g("kind").toLowerCase();
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || !(amt > 0) || !KINDS.includes(kind)) { bad.push(i + 2); return; }
    const e = { date, kind, amt: fromF(toF(amt)), desc: g("description"), acct: accId(g("account")) };
    if (g("category")) e.cat = g("category"); if (g("to_account")) e.to = accId(g("to_account")); if (g("person")) e.person = g("person");
    if (["expense","income"].includes(kind) && !e.cat) e.cat = "Other";
    const k = entryKey(e); if (have[k] > 0) { have[k]--; dup++; return; } out.push(e);
  });
  return { entries: out, dup, bad };
}

/* ---------- backup ---------- */
export const BACKUP_FORMAT = "pocket-ledger-backup";
export function buildBackup(D, now) {
  const strip = list => Object.fromEntries(list.map(({ id, ...r }) => [id, r]));
  return { format: BACKUP_FORMAT, version: 1, exportedAt: now, meta: { state: D.state, fixed: D.fixed, accounts: D.accounts || null, budgets: D.budgets || null },
    entries: strip(D.entries), items: strip(D.catalog || []), planned: strip(D.planned || []) };
}
export function readBackup(obj) {
  if (!obj || obj.format !== BACKUP_FORMAT || !obj.meta || !obj.meta.state || typeof obj.entries !== "object") return { error: "This isn't a Pocket Ledger backup file." };
  const entries = Object.entries(obj.entries).map(([id, e]) => ({ id, ...e }));
  const badE = entries.filter(e => !/^\d{4}-\d\d-\d\d$/.test(e.date || "") || !(+e.amt > 0) || !KINDS.includes(e.kind));
  if (badE.length) return { error: badE.length + " entries in the file are damaged, so nothing was restored." };
  const dates = entries.map(e => e.date).sort();
  const D = { state: obj.meta.state, fixed: obj.meta.fixed, accounts: obj.meta.accounts, budgets: obj.meta.budgets, entries, catalog: Object.entries(obj.items || {}).map(([id, x]) => ({ id, ...x })), planned: Object.entries(obj.planned || {}).map(([id, x]) => ({ id, ...x })) };
  return { D, summary: { exportedAt: obj.exportedAt, entries: entries.length, from: dates[0], to: dates[dates.length - 1], avail: totals(D).avail, items: D.catalog.length, planned: D.planned.length } };
}
