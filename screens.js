/* screens.js — what you see and tap. Reads data through store.js, computes through ledger.js. */
import { toF, fromF, fmt, money, parseAmt, sumF } from "./money.js";
import * as L from "./ledger.js";
import { parseSMS, splitCard } from "./sms.js";
import { S, connect, onChange, addEntry, setEntry, delEntry, addPlanned, setPlanned, delPlanned, setItem, delItem, setMeta, patchState, saveSnapshot, listSnapshots, pruneSnapshots, restoreFrom } from "./store.js";

const { EXP, INC, MOVES, MN, ym, mLabel, shiftM, pad } = L;
const QUICK = [["Cigarettes", 2.6, "Tobacco"], ["Coffee", 0.6, "Cafe"], ["Careem ride", null, "Transport"], ["Groceries", null, "Groceries"], ["Careem food", null, "Restaurant"], ["Petrol", null, "Transport"]];
const TRACK = [["Cigarette packs", e => e.cat === "Tobacco" && /cigarette/i.test(e.desc || "")], ["Coffees", e => e.cat === "Cafe" && /coffee|macchiato|nescafe/i.test(e.desc || "")], ["Careem rides", e => /careem ride/i.test(e.desc || "")], ["Careem food orders", e => e.cat === "Restaurant" && /careem/i.test(e.desc || "")], ["Petrol fills", e => /petrol/i.test(e.desc || "")], ["Shisha / hookah", e => /shisha|hookah/i.test(e.desc || "")]];

const $ = s => document.querySelector(s);
const EYE = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M3 3l18 18M10.6 5.1A10.7 10.7 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7c1.7 0 3.2-.5 4.5-1.2M9.9 9.9a3 3 0 0 0 4.2 4.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const today = () => { const d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
const dLabel = d => { const t = today(); if (d === t) return "Today"; if (d === L.addDays(t, -1)) return "Yesterday"; if (d === L.addDays(t, 1)) return "Tomorrow"; const x = new Date(d + "T12:00"); return ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"][x.getDay()] + " " + x.getDate() + " " + MN[x.getMonth()]; };
const short = d => { const x = new Date(d + "T12:00"); return x.getDate() + " " + MN[x.getMonth()]; };
const ord = n => n + (n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th");
const D = () => ({ state: S.state, fixed: S.fixed, accounts: S.accounts, budgets: S.budgets, entries: S.entries, planned: S.planned, catalog: S.catalog });
const accName = id => (L.accountsOf(D()).find(a => a.id === id) || { name: id || "Bank" }).name;
const pct = (v, p) => { if (!p) return v ? '<span class="chg">new</span>' : ""; const c = Math.round((v - p) / p * 100); if (!c) return '<span class="chg">=</span>'; return `<span class="chg ${c > 0 ? "up" : "down"}">${c > 0 ? "↑" : "↓"}${Math.abs(c)}%</span>`; };
const ikey = n => { let h = 5381; for (const ch of String(n).trim().toLowerCase()) h = (Math.imul(h, 33) ^ ch.codePointAt(0)) >>> 0; return "i" + h.toString(36); };
const isCig = n => /cigarette|سجائر|سجاير|دخان/i.test(String(n || ""));

let hidden = (() => { try { return localStorage.getItem("pl-hide") === "1"; } catch (e) { return false; } })();
const bal = n => hidden ? "•••" : money(n);
let tab = "home", month = ym(today()), q = "", qcat = "", form = null, likely = false, afford = null, snapList = null, ro = null;

/* ---------- small renderers ---------- */
function bars(cats, prev) {
  if (!cats.length) return '<p class="note">Nothing spent yet this month.</p>'; const max = cats[0][1];
  return '<div class="bars">' + cats.map(([c, v]) => `<div class="bar"><span>${esc(c)}</span><span class="t"><i style="width:${Math.max(1.5, v / max * 100)}%"></i></span><span class="num">${fmt(v)}${prev ? pct(v, prev[c] || 0) : ""}</span></div>`).join("") + "</div>";
}
function budgetRows(list) {
  return '<div class="bars">' + list.map(b => `<div class="bar bud ${b.pct >= 1 ? "over" : b.pct >= .8 ? "warn" : ""}"><span>${esc(b.cat)}</span><span class="t"><i style="width:${Math.min(100, Math.max(1.5, b.pct * 100))}%"></i></span><span class="num">${fmt(b.spent)} / ${fmt(b.limit)}</span></div>`).join("") + "</div>";
}
function itemRow(e) {
  let sign = "", cls = "mv", sub = e.cat || "";
  if (e.kind === "expense") { sign = "−"; cls = "out"; } else if (e.kind === "income") { sign = "+"; cls = "in"; }
  else { const mv = MOVES.find(x => x[0] === e.kind); sub = mv ? mv[1] : "Transfer"; if (e.person) sub += " · " + e.person; }
  const acct = e.kind === "withdraw" ? "bank → cash" : e.kind === "deposit" ? "cash → bank" : e.kind === "transfer" ? accName(e.acct) + " → " + accName(e.to) : accName(e.acct);
  return `<button class="item" data-id="${esc(e.id)}"><span class="d" dir="auto">${esc(e.desc || e.cat || sub)}</span><span class="s">${esc(sub)} · ${esc(acct)}</span><span class="a num ${cls}">${sign}${fmt(e.amt)}</span></button>`;
}
const sorted = list => [...list].sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : (b.ts || 0) - (a.ts || 0));
function dayGroups(list, showYear) {
  const days = {}; list.forEach(e => (days[e.date] = days[e.date] || []).push(e));
  return Object.entries(days).map(([d, es]) => { const sp = fromF(sumF(es.filter(e => e.kind === "expense"), e => e.amt)); return `<div class="day"><span>${esc(dLabel(d))}${showYear && dLabel(d).length > 9 ? " " + d.slice(0, 4) : ""}</span><span class="num">${sp ? "spent " + fmt(sp) : ""}</span></div><div class="list">${es.map(itemRow).join("")}</div>`; }).join("");
}
function billRow(b, editable) {
  const s = [b.dueDay ? "due " + ord(b.dueDay) : "", b.note].filter(Boolean).join(" · ");
  const name = editable ? `<button type="button" class="bname" data-editbill="${esc(b.id)}" dir="auto">${esc(b.name)}<div class="s">${esc(s)}</div></button>` : `<div dir="auto">${esc(b.name)}<div class="s">${esc(s)}</div></div>`;
  const act = b.paid ? `<span class="paid">${L.isIncomeItem(b) ? "Received" : "Paid"}</span>` : b.auto ? '<span class="paid" style="color:var(--mute)">From wage</span>' : `<button class="pay" data-bill="${esc(b.id)}">${L.isIncomeItem(b) ? "Received" : "Pay"}</button>`;
  return `<div class="bill">${name}<b class="num">${fmt(b.amount)}</b>${act}</div>`;
}
const mnav = () => `<div class="mnav"><button data-m="-1" aria-label="Previous month">‹</button><b>${esc(mLabel(month))}</b><button data-m="1" aria-label="Next month">›</button></div>`;
function goalCard(g) {
  const p = Math.min(100, Math.max(0, g.saved / g.target * 100));
  const sub = g.left <= 0 ? "Goal reached" : (g.monthly ? `${fmt(g.monthly)} a month to reach it by ${MN[+g.date.slice(5) - 1]} ${g.date.slice(0, 4)}` : fmt(g.left) + " to go");
  return `<button type="button" class="goal" data-goal="${esc(g.id)}"><div class="gt"><b dir="auto">${esc(g.name || "Savings goal")}</b><span class="num">${money(g.saved)} / ${fmt(g.target)}</span></div><div class="t"><i style="width:${p}%"></i></div><div class="note" style="margin:0">${Math.round(p)}% · ${esc(sub)}</div></button>`;
}
function backupLine() {
  const lb = S.state?.lastBackup; const days = lb ? L.dayDiff(lb, today()) : null;
  const txt = lb ? (days === 0 ? "today" : days === 1 ? "yesterday" : days + " days ago") : "never";
  return `<button type="button" class="bk ${days === null || days >= 14 ? "old" : ""}" data-act="settings">Last backup file: ${esc(txt)}</button>`;
}
function logList() {
  const ql = q.trim().toLowerCase();
  if (ql || qcat) {
    const list = sorted(S.entries.filter(e => (!qcat || e.cat === qcat) && (!ql || [e.desc, e.cat, e.person].some(x => String(x || "").toLowerCase().includes(ql)))));
    const tot = fromF(sumF(list.filter(e => e.kind === "expense"), e => e.amt));
    return list.length ? `<p class="note">${list.length} ${list.length === 1 ? "entry" : "entries"} across all months${tot ? " · " + fmt(tot) + " JOD spent" : ""}.</p>` + dayGroups(list, true) : '<p class="empty">Nothing matches.</p>';
  }
  const list = sorted(S.entries.filter(e => ym(e.date) === month));
  return mnav() + (list.length ? dayGroups(list) : '<p class="empty">No entries in ' + esc(mLabel(month)) + ".</p>");
}

/* ---------- forecast chart ---------- */
function drawForecast() {
  const s = $("#fcsvg"); if (!s) return; const W = s.clientWidth, H = s.clientHeight; if (!W || !H) return;
  const fc = L.forecast(D(), today(), 90, { likely, extra: afford ? [afford] : [] }), floor = +(S.state?.floor || 0);
  const vals = fc.pts.map(p => p.bal), lo = Math.min(...vals, floor, 0), hi = Math.max(...vals, floor, 0), span = (hi - lo) || 1;
  const pl = 8, pr = 8, pt = 22, pb = 26, x = i => pl + i / (fc.pts.length - 1) * (W - pl - pr), y = v => pt + (hi - v) / span * (H - pt - pb);
  const path = fc.pts.map((p, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(p.bal).toFixed(1)).join("");
  const li = fc.pts.findIndex(p => p.d === fc.low.date), lx = x(li), anchor = lx > W * .7 ? "end" : lx < W * .3 ? "start" : "middle";
  const ticks = fc.pts.map((p, i) => [p, i]).filter(([p]) => p.d.endsWith("-01")).map(([p, i]) => `<line x1="${x(i)}" x2="${x(i)}" y1="${pt}" y2="${H - pb}" stroke="var(--rule)"/>${W > 360 ? `<text x="${x(i) + 3}" y="${H - 8}" font-size="11" fill="var(--mute)">${MN[+p.d.slice(5, 7) - 1]}</text>` : ""}`).join("");
  s.innerHTML = `${ticks}<line x1="${pl}" x2="${W - pr}" y1="${y(0)}" y2="${y(0)}" stroke="var(--mute)" stroke-width="1"/>
    ${floor ? `<line x1="${pl}" x2="${W - pr}" y1="${y(floor)}" y2="${y(floor)}" stroke="var(--red)" stroke-dasharray="4 4"/><text x="${W - pr}" y="${y(floor) - 4}" text-anchor="end" font-size="11" fill="var(--red)">floor ${esc(fmt(floor))}</text>` : ""}
    <path d="${path}" fill="none" stroke="var(--teal)" stroke-width="2.2" stroke-linejoin="round"/>
    <circle cx="${lx}" cy="${y(fc.low.bal)}" r="4.5" fill="var(--red)"/>
    <text x="${lx}" y="${Math.min(H - pb - 4, y(fc.low.bal) + 18)}" text-anchor="${anchor}" font-size="12" font-weight="600" fill="var(--ink)">Lowest ${esc(fmt(fc.low.bal))} · ${esc(short(fc.low.date))}</text>
    <text x="${pl}" y="14" font-size="11" fill="var(--mute)">Today ${esc(fmt(fc.pts[0].bal))}</text>
    <text x="${W - pr}" y="14" text-anchor="end" font-size="11" fill="var(--mute)">${esc(short(fc.pts[fc.pts.length - 1].d))}: ${esc(fmt(fc.end))}</text>`;
}

/* ---------- views ---------- */
function render() {
  const v = $("#view"); if (!S.gotState || !S.gotEntries) return;
  if (!S.state) { renderWelcome(v); return; }
  if (ro) { ro.disconnect(); ro = null; }
  const Dx = D(), T = today(), t = L.totals(Dx), accs = L.accountsOf(Dx);
  if (tab === "home") {
    const m = ym(T), st = L.monthStats(Dx, m), f = L.freeToSpend(Dx, T), pd = L.paydayDay(Dx), gs = L.goals(Dx, T), bud = L.budgetStatus(Dx, m).slice(0, 4);
    const showPay = !L.hasSalary(Dx, m) && +T.slice(8) >= pd - 2;
    v.innerHTML = `<div class="hero"><div class="hrow"><div class="lbl">Available now</div><button type="button" class="eye" data-act="hide" aria-pressed="${hidden}" aria-label="${hidden ? "Show balances" : "Hide balances"}">${hidden ? EYE_OFF : EYE}<span>${hidden ? "Show" : "Hide"}</span></button></div><div class="big num">${bal(t.avail)}<small>JOD</small></div>
      <div class="split">${accs.map(a => `<div>${esc(a.name)}${a.spend === false ? " (saved)" : ""}<b class="num">${bal(t.acc[a.id] || 0)}</b></div>`).join("")}<div>Owed to you<b class="num">${bal(t.owedToYou)}</b></div>${t.youOwe > 0.0005 ? `<div>You owe<b class="num">${bal(t.youOwe)}</b></div>` : ""}</div></div>
      <button type="button" class="daily${f.free < 0 ? " over" : ""}" data-act="why"><div><span>${f.free < 0 ? "Over until payday by" : "Free to spend per day"}</span><br><b class="num">${f.free < 0 ? fmt(-f.free) : fmt(f.perDay)}</b> <span>JOD</span></div><span>${fmt(Math.max(0, f.free))} for ${f.days} day${f.days === 1 ? "" : "s"}, until payday on ${esc(short(f.payday))} · how it's worked out</span></button>
      ${showPay ? '<div class="row2"><button class="pay" data-act="payday">Salary arrived</button></div>' : ""}
      ${bud.length ? `<h2>Budgets</h2>${budgetRows(bud)}` : ""}
      ${gs.map(goalCard).join("")}
      <div class="row2"><button class="ghost" data-act="sms">Log a bank text</button><button class="ghost" data-act="match">Match a balance</button><button class="ghost" data-act="owed">Who owes whom</button><button class="ghost" data-act="plan">Plan ahead</button><button class="ghost" data-act="settings">Settings</button></div>
      ${backupLine()}
      <h2>${esc(mLabel(m))}</h2>
      <div class="figs"><div>Spent<b class="num">${fmt(st.exp)}</b></div><div>Income<b class="num">${fmt(st.inc)}</b></div><div>Free to payday<b class="num">${money(f.free)}</b></div></div>
      ${bars(st.cats.slice(0, 6))}
      <h2>Due before payday</h2>
      ${f.billsList.length ? '<div class="list">' + f.billsList.map(b => billRow(b)).join("") + '</div><p class="note">' + fmt(f.bills) + " JOD in total." + (f.later ? " Another " + fmt(f.later) + " JOD is due after payday, around the " + ord(pd) + "." : "") + "</p>" : '<p class="note">Nothing left to pay before payday.' + (f.later ? " " + fmt(f.later) + " JOD is due after it." : "") + "</p>"}
      <h2>Recent</h2>${S.entries.length ? '<div class="list">' + sorted(S.entries).slice(0, 6).map(itemRow).join("") + "</div>" : '<p class="note">No entries yet.</p>'}`;
  }
  else if (tab === "log") {
    if (document.activeElement && ["q", "qcat"].includes(document.activeElement.id) && $("#logList")) { $("#logList").innerHTML = logList(); return; }
    const cats = [...new Set(S.entries.map(e => e.cat).filter(Boolean))].sort();
    v.innerHTML = `<div class="srch"><input class="inp" id="q" type="search" dir="auto" placeholder="Search all months" value="${esc(q)}" aria-label="Search entries"><select class="inp" id="qcat" aria-label="Filter by category"><option value="">All categories</option>${cats.map(c => `<option${c === qcat ? " selected" : ""}>${esc(c)}</option>`).join("")}</select></div><div id="logList">${logList()}</div>`;
  }
  else if (tab === "month") {
    const cur = month === ym(T), dd = cur ? +T.slice(8) : 0, st = L.monthStats(Dx, month), pm = shiftM(month, -1), ps = L.monthStats(Dx, pm, dd), prev = Object.fromEntries(ps.cats), hasPrev = ps.cats.length > 0 && pm + "-01" >= (S.state.openDate || "");
    const cmpLbl = cur ? (dd === 1 ? "" : "1–") + dd + " " + MN[+pm.slice(5) - 1] : mLabel(pm), bud = L.budgetStatus(Dx, month);
    const me = S.entries.filter(e => ym(e.date) === month), pe = S.entries.filter(e => ym(e.date) === pm && (!dd || +e.date.slice(8) <= dd));
    const rows = TRACK.map(([n, fn]) => { const a = me.filter(fn), b = pe.filter(fn); return [n, a.length, fromF(sumF(a, e => e.amt)), b.length]; }).filter(r => r[1] || r[3]);
    const gi = {}; me.filter(e => e.kind === "expense" && Array.isArray(e.items)).forEach(e => e.items.forEach(x => { const k = String(x.name).toLowerCase(); gi[k] = gi[k] || { name: x.name, n: 0, f: 0 }; gi[k].n++; gi[k].f += toF(x.amt); }));
    const gl = Object.values(gi).sort((a, b) => b.f - a.f);
    v.innerHTML = mnav() + `<div class="figs" style="margin-top:16px"><div>Income<b class="num">${fmt(st.inc)}</b></div><div>Expenses<b class="num">${fmt(st.exp)}${hasPrev ? pct(st.exp, ps.exp) : ""}</b></div><div>Net<b class="num ${st.inc - st.exp < 0 ? "out" : "in"}">${st.inc - st.exp < 0 ? "−" : "+"}${fmt(Math.abs(fromF(toF(st.inc) - toF(st.exp))))}</b></div></div>
      ${bud.length ? `<h2>Budgets</h2>${budgetRows(bud)}<p class="note">${bud.filter(b => b.pct >= 1).length ? bud.filter(b => b.pct >= 1).map(b => esc(b.cat) + " is over by " + fmt(-b.left)).join("; ") + ". " : ""}Limits reset each month. <button type="button" class="lnk" data-act="budgets">Change limits</button></p>` : `<p class="note"><button type="button" class="lnk" data-act="budgets">Set monthly budgets</button></p>`}
      <h2>By category</h2>${bars(st.cats, hasPrev ? prev : null)}
      <p class="note">${hasPrev ? "Arrows compare each category with " + esc(cmpLbl) + ". " : ""}Transfers, cash withdrawals, savings and money lent or borrowed are left out of these totals.</p>
      <h2>Grocery items</h2>${gl.length ? `<div class="cnt hd"><span></span><span>Times</span><span>Cost</span></div>` + gl.slice(0, 15).map(g => `<div class="cnt"><span dir="auto">${esc(g.name)}</span><b class="num">${g.n}</b><span class="num">${fmt(fromF(g.f))}</span></div>`).join("") : '<p class="note">Add items to a grocery entry and they show up here.</p>'}
      <div class="row2"><button class="ghost" data-act="items">Saved items (${S.catalog.length})</button></div>
      <h2>How often</h2>${rows.length ? `<div class="cnt hd"><span></span><span>Times</span><span>Cost</span></div>` + rows.map(([n, c, s, pc]) => `<div class="cnt"><span>${esc(n)}</span><b class="num">${c}${hasPrev && pc !== c ? ` <span class="chg">${pc} in ${esc(cmpLbl)}</span>` : ""}</b><span class="num">${fmt(s)}</span></div>`).join("") : '<p class="note">Nothing to count this month.</p>'}`;
  }
  else if (tab === "bills") {
    const bs = L.billStatus(Dx, month), inc = L.incomeStatus(Dx, month), left = fromF(sumF(bs.filter(b => !b.paid && !b.auto), b => b.amount));
    const pl = (S.planned || []).filter(p => ym(p.date) === month).sort((a, b) => a.date < b.date ? -1 : 1);
    const stopped = (S.fixed?.items || []).filter(b => b.ends && b.ends < month && b.ends >= shiftM(month, -3));
    v.innerHTML = mnav() + `<p class="note">${fmt(left)} JOD of monthly payments still to pay in ${esc(mLabel(month))}. Tap a name to change or stop it.</p><div class="list">${bs.map(b => billRow(b, true)).join("")}</div>
      ${inc.length ? `<h2>Income expected</h2><div class="list">${inc.map(b => billRow({ ...b, note: [b.certainty === "likely" ? "likely" : "certain", b.note].filter(Boolean).join(" · ") }, true)).join("")}</div>` : ""}
      ${pl.length ? `<h2>Planned one-offs</h2><div class="list">${pl.map(plannedRow).join("")}</div>` : ""}
      <div class="row2"><button class="ghost" data-act="addbill">Add a monthly payment or income</button><button class="ghost" data-act="addplanned">Plan a one-off</button></div>${stopped.length ? '<p class="note">Recently ended: ' + stopped.map(b => esc(b.name) + " (last " + esc(MN[+b.ends.slice(5) - 1] + " " + b.ends.slice(0, 4)) + ")").join(", ") + ".</p>" : ""}`;
  }
  else if (tab === "owed") {
    const ps = Object.entries(t.people).filter(x => Math.abs(x[1]) > 0.0005).sort((a, b) => b[1] - a[1]);
    v.innerHTML = `<h2>Who owes whom</h2>${ps.length ? '<div class="list">' + ps.map(([p, a]) => `<div class="bill"><div dir="auto">${esc(p)}<div class="s">${a > 0 ? "owes you" : "you owe"}</div></div><b class="num">${fmt(Math.abs(a))}</b><button class="pay" data-${a > 0 ? "repaid" : "repay"}="${esc(p)}">${a > 0 ? "Paid back" : "I paid"}</button></div>`).join("") + "</div>" : '<p class="note">Nobody owes anything right now.</p>'}
      <div class="row2"><button class="ghost" data-act="lend">Lend money</button><button class="ghost" data-act="borrow">I borrowed</button></div><p class="note">Lending, borrowing and repayments move your balance but never count as spending or income.</p>`;
  }
  else if (tab === "items") {
    const list = [...S.catalog].sort((a, b) => a.name.localeCompare(b.name));
    v.innerHTML = `<h2>Saved grocery items</h2><p class="note">Saved when you add them to a grocery entry, with the last price you paid.</p>${list.length ? '<div class="list">' + list.map(c => `<div class="bill"><div dir="auto">${esc(c.name)}<div class="s">bought ${c.uses || 0} time${c.uses == 1 ? "" : "s"}${c.last ? " · last " + esc(dLabel(c.last)) : ""}</div></div><b class="num">${fmt(c.price)}</b><button class="ghost" data-delitem="${esc(c.id)}">Remove</button></div>`).join("") + "</div>" : '<p class="empty">No saved items yet.</p>'}`;
  }
  else if (tab === "plan") renderPlan(v, Dx, T, t);
  else if (tab === "settings") renderSettings(v, Dx, t);
}

function plannedRow(p) {
  return `<div class="bill"><button type="button" class="bname" data-editplanned="${esc(p.id)}" dir="auto">${esc(p.desc || "Planned")}<div class="s">${esc(dLabel(p.date))}${p.kind === "income" ? " · income" : p.cat ? " · " + esc(p.cat) : ""}</div></button><b class="num">${p.kind === "income" ? "+" : ""}${fmt(p.amt)}</b><button class="pay" data-plannedpaid="${esc(p.id)}">${p.kind === "income" ? "Received" : "Paid"}</button></div>`;
}

function renderPlan(v, Dx, T, t) {
  const f = L.freeToSpend(Dx, T), fc = L.forecast(Dx, T, 90, { likely, extra: afford ? [afford] : [] }), floor = +(S.state.floor || 0), gs = L.goals(Dx, T), dbt = L.debts(Dx, T);
  const base = afford ? L.forecast(Dx, T, 90, { likely }) : null;
  const sal = L.salaryAmt(Dx), m0 = ym(T), rows = []; let last = null;
  for (let i = 0; i < 7; i++) {
    const m = shiftM(m0, i), items = (S.fixed?.items || []).filter(b => L.active(b, m)), bills = fromF(sumF(items.filter(b => !b.auto && !L.isIncomeItem(b)), b => b.amount)), incF = sumF(items.filter(b => L.isIncomeItem(b) && (b.certainty !== "likely" || likely)), b => b.amount);
    const left = fromF(toF(L.salaryNet(Dx, m)) + incF - toF(bills)), ended = last ? last.ids.filter(id => !items.some(b => b.id === id)).map(id => ((S.fixed.items.find(b => b.id === id) || {}).name)).filter(Boolean) : [];
    rows.push({ m, bills, left, gain: last ? fromF(toF(left) - toF(last.left)) : 0, ended }); last = { left, ids: items.map(b => b.id) };
  }
  const pl = [...(S.planned || [])].sort((a, b) => a.date < b.date ? -1 : 1);
  const lowMsg = fc.low.bal < floor ? `<p class="warnline">Your balance is forecast to fall to ${esc(fmt(fc.low.bal))} on ${esc(dLabel(fc.low.date))}${floor ? ", below your floor of " + esc(fmt(floor)) : ""}.</p>` : `<p class="note">Lowest point: ${esc(fmt(fc.low.bal))} on ${esc(dLabel(fc.low.date))}.</p>`;
  v.innerHTML = `<h2>Free to spend</h2>
    <div class="ft"><div><span>Available now</span><b class="num">${fmt(f.avail)}</b></div><div><span>Bills due before payday</span><b class="num">−${fmt(f.bills)}</b></div>${f.planned ? `<div><span>Planned one-offs before payday</span><b class="num">−${fmt(f.planned)}</b></div>` : ""}${f.save ? `<div><span>Still to save this month for goals</span><b class="num">−${fmt(f.save)}</b></div>` : ""}<div class="tot"><span>Free until payday (${f.days} days)</span><b class="num ${f.free < 0 ? "out" : ""}">${money(f.free)}</b></div><div><span>Per day</span><b class="num">${fmt(f.perDay)}</b></div></div>
    <h2>Balance forecast, next 90 days</h2>
    <div class="fig"><svg id="fcsvg" role="img" aria-label="Forecast balance over the next 90 days"></svg></div>
    ${lowMsg}
    <p class="note">Assumes ${esc(fmt(fc.daily))} JOD of everyday spending a day${S.state.dailyEst != null && S.state.dailyEst !== "" ? " (your setting)" : " (your typical day last month)"}, your salary on the ${ord(L.paydayDay(Dx))}, unpaid bills on their due days and planned one-offs. <button type="button" class="lnk" data-act="fcset">Change</button></p>
    <label class="chk"><input type="checkbox" id="likely"${likely ? " checked" : ""}> Include likely income</label>
    <h2>Can I afford it?</h2>
    <div class="iadd" style="grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto"><input class="inp" id="afa" inputmode="decimal" placeholder="Price" value="${afford ? esc(afford.amt) : ""}" aria-label="Price"><input class="inp" id="afd" type="date" value="${esc(afford ? afford.date : T)}" aria-label="Date"><button type="button" class="ghost" data-act="afford">Check</button></div>
    ${afford ? `<p class="${fc.low.bal < floor ? "warnline" : "note"}">With ${esc(fmt(afford.amt))} on ${esc(dLabel(afford.date))}, your lowest balance goes from ${esc(fmt(base.low.bal))} to ${esc(fmt(fc.low.bal))} (${esc(dLabel(fc.low.date))}). ${fc.low.bal < floor ? "That's below your floor." : "It stays above your floor."} <button type="button" class="lnk" data-act="affordclear">Clear</button></p>` : ""}
    <h2>Planned one-offs</h2>${pl.length ? '<div class="list">' + pl.map(plannedRow).join("") + "</div>" : '<p class="note">Nothing planned. Add yearly or irregular costs so they show in the forecast.</p>'}
    <div class="row2"><button class="ghost" data-act="addplanned">Plan a one-off</button></div>
    <h2>Savings goals</h2>${gs.length ? gs.map(goalCard).join("") : '<p class="note">No goals yet.</p>'}
    <div class="row2"><button class="ghost" data-act="addgoal">Add a goal</button><button class="ghost" data-act="save">Put into savings</button>${t.saved > 0.0005 ? '<button class="ghost" data-act="unsave">Take out</button>' : ""}</div>
    <p class="note">Saved so far: ${esc(money(t.saved))} JOD. Savings leave your available balance and never count as spending.</p>
    <h2>Debts</h2>${dbt.items.length || dbt.people.length ? '<div class="list">' + dbt.items.map(d => `<div class="bill"><button type="button" class="bname" data-editbill="${esc(d.id)}" dir="auto">${esc(d.name)}<div class="s">${fmt(d.amount)} a month${d.rate ? " · " + d.rate + "% a year" : ""}${d.payoff ? " · paid off " + esc(MN[+d.payoff.slice(5) - 1] + " " + d.payoff.slice(0, 4)) : ""}${d.interest ? " · " + fmt(d.interest) + " interest to go" : ""}</div></button><b class="num">${fmt(d.remaining)}</b><span></span></div>`).join("") + dbt.people.map(p => `<div class="bill"><div dir="auto">${esc(p.name)}<div class="s">you borrowed</div></div><b class="num">${fmt(p.amount)}</b><button class="pay" data-repay="${esc(p.name)}">I paid</button></div>`).join("") + `</div><p class="note">${fmt(dbt.total)} JOD owed in total.</p>` : '<p class="note">No balances yet.</p>'}
    <p class="note">To track a loan or card balance, open it on the Bills tab and fill in what's left and the interest rate.</p>
    <h2>Next 7 months</h2><p class="note">Your ${fmt(sal)} salary, less the company loan while it lasts, plus certain income, minus regular bills.</p>
    <div class="fc h"><span>Month</span><span>Bills</span><span>Left</span></div>
    ${rows.map(r => `<div class="fc"><span>${esc(mLabel(r.m))}</span><span class="num">${fmt(r.bills)}</span><b class="num">${fmt(r.left)}</b>${r.gain > 0.0005 ? `<span class="s">+${fmt(r.gain)} a month from here${r.ended.length ? " (" + esc(r.ended.join(", ")) + " finished)" : ""}</span>` : ""}</div>`).join("")}`;
  const s = $("#fcsvg"); if (s) { ro = new ResizeObserver(drawForecast); ro.observe(s); drawForecast(); }
}

function renderSettings(v, Dx, t) {
  const accs = L.accountsOf(Dx), used = id => S.entries.some(e => e.acct === id || e.to === id);
  v.innerHTML = `<h2>Settings</h2>
    <p class="note">Everything is stored only on this phone${S.persisted ? ", protected from automatic clean-up" : ""}. Uninstalling the app or clearing Chrome's site data deletes it, so keep a recent backup file.</p>
    <h2>Backup</h2>${backupLine()}
    <div class="row2"><button class="pay" data-act="dljson">Download backup</button><label class="ghost filebtn">Restore from file<input type="file" id="restorefile" accept=".json,application/json"></label></div>
    <p class="note">One file with everything: entries, settings, bills, budgets, accounts, goals, planned items and saved grocery items.</p>
    <h2>Automatic snapshots</h2><p class="note">A full copy is saved inside the ledger once a day, and before any restore. The last 14 days are kept.</p>
    <div id="snaps">${snapList ? (snapList.length ? '<div class="list">' + snapList.map(s => `<div class="bill"><div>${esc(new Date(s.at).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }))}<div class="s">${s.label === "daily" ? "daily" : esc(s.label.replace(/-/g, " "))}</div></div><span></span><button class="ghost" data-snap="${esc(s.id)}">Go back to this</button></div>`).join("") + "</div>" : '<p class="note">No snapshots yet.</p>') : '<p class="note">Loading…</p>'}</div>
    <h2>Spreadsheet</h2>
    <div class="row2"><button class="ghost" data-act="dlcsv">Download CSV</button><label class="ghost filebtn">Import CSV<input type="file" id="csvfile" accept=".csv,text/csv"></label></div>
    <p class="note">Opens in Excel or Google Sheets. Import skips rows already in the ledger.</p>
    <h2>Accounts</h2><div class="list">${accs.map(a => `<div class="bill"><button type="button" class="bname" data-editacct="${esc(a.id)}" dir="auto">${esc(a.name)}<div class="s">${a.spend === false ? "kept aside, not counted as available" : "spending money"}${used(a.id) ? "" : " · no entries yet"}</div></button><b class="num">${bal(t.acc[a.id] || 0)}</b><button class="ghost" data-matchacct="${esc(a.id)}">Match</button></div>`).join("")}</div>
    <div class="row2"><button class="ghost" data-act="addacct">Add an account</button></div>
    <h2>Budgets</h2><p class="note">${Object.values(S.budgets?.limits || {}).filter(x => +x > 0).length} monthly limits set.${S.budgets?.note ? " " + esc(S.budgets.note) + "." : ""}</p><div class="row2"><button class="ghost" data-act="budgets">Change limits</button></div>
    <h2>Pay and forecast</h2><p class="note">Salary ${fmt(L.salaryAmt(Dx))} on the ${ord(L.paydayDay(Dx))}. Everyday spending in the forecast: ${fmt(L.dailyEstimate(Dx, today()))} a day. Floor: ${fmt(+(S.state.floor || 0))}.</p><div class="row2"><button class="ghost" data-act="fcset">Change</button></div>`;
  if (!snapList) listSnapshots().then(l => { snapList = l; if (tab === "settings") render(); }).catch(() => { snapList = []; if (tab === "settings") render(); });
}

/* ---------- sheets ---------- */
function sheet(html) { $("#sheet").innerHTML = `<div class="sheet" id="bg"><form id="sf" novalidate>${html}</form></div>`; return $("#sf"); }
function closeSheet() { $("#sheet").innerHTML = ""; form = null; }
function guard() { if (S.readOnly) { toast("This view is read-only."); return true; } return false; }

function openSheet(init) {
  if (guard()) return;
  form = Object.assign({ kind: "expense", cat: "", acct: "bank", to: "cash", date: today(), desc: "", amt: "", person: "", loanDeduct: true, items: [], goalId: "" }, init || {}); drawSheet();
}
function itemsBlock(f) {
  const top = [...S.catalog].filter(c => !isCig(c.name)).sort((a, b) => (b.uses || 0) - (a.uses || 0) || String(b.last || "").localeCompare(String(a.last || ""))).slice(0, 12);
  return `<label class="f">Items · the total follows them</label>
   ${f.items.length ? '<div class="its">' + f.items.map((x, i) => `<div class="it"><span dir="auto">${esc(x.name)}${isCig(x.name) ? " <small>→ Tobacco</small>" : ""}</span><input class="inp ip" data-ii="${i}" inputmode="decimal" placeholder="0.00" value="${esc(x.amt)}" aria-label="Price"><button type="button" class="rm" data-rm="${i}" aria-label="Remove item">×</button></div>`).join("") + "</div>" : ""}
   <div class="iadd"><input class="inp" id="iname" dir="auto" list="ilist" placeholder="Add an item" value="${esc(f.iname || "")}" autocomplete="off"><input class="inp" id="iprice" inputmode="decimal" placeholder="0.00" value="${esc(f.iprice || "")}" aria-label="Item price"><button type="button" class="ghost" id="iadd">Add</button></div>
   <datalist id="ilist">${S.catalog.map(c => `<option value="${esc(c.name)}">`).join("")}</datalist>
   <div class="chips quick"><button type="button" data-qi="Cigarettes" data-qp="2.6">Cigarettes 2.60</button>${top.map(c => `<button type="button" data-qi="${esc(c.name)}" data-qp="${esc(c.price)}">${esc(c.name)} ${fmt(c.price)}</button>`).join("")}</div>`;
}
const itemSum = f => fromF(sumF(f.items, x => parseAmt(x.amt) || 0));
function drawSheet() {
  const f = form, isMove = !["expense", "income"].includes(f.kind), cats = f.kind === "income" ? INC : EXP, top = f.kind === "income" ? "income" : isMove ? "move" : "expense", accs = L.accountsOf(D()), gs = L.goals(D(), today());
  const li = L.loanItem(D(), ym(f.date || today()));
  const accSeg = (key, label) => `<div><label class="f">${label}</label><div class="chips" style="margin-top:5px">${accs.map(a => `<button type="button" data-${key}="${esc(a.id)}" aria-pressed="${f[key] === a.id}">${esc(a.name)}</button>`).join("")}</div></div>`;
  sheet(`<div class="seg">${[["expense", "Expense"], ["income", "Income"], ["move", "Move money"]].map(([k, l]) => `<button type="button" data-top="${k}" aria-pressed="${top === k}">${l}</button>`).join("")}</div>
   ${f.sms ? `<p class="smsnote">From ${esc(f.sms)} text${f.smsBalance != null ? " · bank balance " + esc(fmt(f.smsBalance)) : ""}. Check it, then save.</p>` : !f.id ? '<button type="button" class="ghost smsbtn" id="smsopen">From a bank text</button>' : ""}
   <div class="amt"><input id="amt" inputmode="decimal" placeholder="0.00" value="${esc(f.amt)}" aria-label="Amount"><span>JOD</span></div>
   ${f.kind === "expense" && !f.id ? '<div class="chips quick">' + QUICK.map(([n, a], i) => `<button type="button" data-q="${i}">${esc(n)}${a ? " " + fmt(a) : ""}</button>`).join("") + "</div>" : ""}
   ${isMove ? `<label class="f" for="mv">Kind of move</label><select class="inp" id="mv">${MOVES.map(([k, l]) => `<option value="${k}"${k === f.kind ? " selected" : ""}>${l}</option>`).join("")}</select>` : `<label class="f">Category</label><div class="chips">${cats.map(c => `<button type="button" data-cat="${esc(c)}" aria-pressed="${c === f.cat}">${esc(c)}</button>`).join("")}</div>`}
   ${f.kind === "expense" && f.cat === "Groceries" ? itemsBlock(f) : ""}
   ${["lend", "repaid", "borrow", "repay"].includes(f.kind) ? `<label class="f" for="person">Who</label><input class="inp" id="person" dir="auto" value="${esc(f.person)}" list="people"><datalist id="people">${Object.keys(L.totals(D()).people).map(p => `<option value="${esc(p)}">`).join("")}</datalist>` : ""}
   ${["save", "unsave"].includes(f.kind) && gs.length > 1 ? `<label class="f" for="goalsel">Goal</label><select class="inp" id="goalsel">${gs.map(g => `<option value="${esc(g.id)}"${g.id === f.goalId ? " selected" : ""}>${esc(g.name)}</option>`).join("")}</select>` : ""}
   <label class="f" for="desc">Description</label><input class="inp" id="desc" dir="auto" value="${esc(f.desc)}" placeholder="What was it?">
   ${["withdraw", "deposit"].includes(f.kind) ? "" : f.kind === "transfer" ? accSeg("acct", "From") + accSeg("to", "To") : accSeg("acct", f.kind === "income" || ["in", "repaid", "borrow", "unsave"].includes(f.kind) ? "Into" : "Paid from")}
   <label class="f" for="date">Date</label><input class="inp" type="date" id="date" value="${esc(f.date)}">
   ${f.kind === "income" && f.cat === "Salary" && !f.id && li ? `<label class="chk"><input type="checkbox" id="ld"${f.loanDeduct ? " checked" : ""}> Company loan ${fmt(li.amount)} was deducted (logs it as an expense)</label>` : ""}
   <div class="err" id="err"></div>
   <div class="actions">${f.id ? '<button type="button" class="del" id="del">Delete</button>' : '<button type="button" class="cancel" id="cx">Cancel</button>'}<button class="save" type="submit">${f.id ? "Save changes" : "Add"}</button></div>`);
  $("#sf").dataset.kind = "entry";
  if (!f.id && !f.items.length && !f.cat) setTimeout(() => { try { $("#amt").focus(); } catch (e) {} }, 50);
}
function syncForm() {
  if (!form) return; const g = id => document.getElementById(id);
  for (const [id, k] of [["amt", "amt"], ["desc", "desc"], ["date", "date"], ["person", "person"], ["iname", "iname"], ["iprice", "iprice"], ["goalsel", "goalId"]]) if (g(id)) form[k] = g(id).value;
  if (g("ld")) form.loanDeduct = g("ld").checked;
}
function addItem(name, price) {
  name = String(name || "").trim(); if (!name) return;
  const c = S.catalog.find(x => x.name.toLowerCase() === name.toLowerCase()), p = price !== undefined && price !== "" ? price : (c ? c.price : "");
  form.items = [...form.items, { name: c ? c.name : name, amt: p === "" ? "" : String(p) }]; const sm = itemSum(form); form.amt = sm ? String(sm) : ""; form.iname = ""; form.iprice = ""; drawSheet();
  if (p === "") { const ins = document.querySelectorAll("[data-ii]"); if (ins.length) ins[ins.length - 1].focus(); } else { const n = $("#iname"); if (n) n.focus(); }
}

async function submitEntry() {
  syncForm(); const f = form, err = $("#err");
  const groc = f.kind === "expense" && f.cat === "Groceries";
  let items = groc ? f.items.map(x => ({ name: String(x.name).trim(), amt: parseAmt(x.amt) })).filter(x => x.name) : [];
  if (groc && String(f.iname || "").trim()) items.push({ name: f.iname.trim(), amt: parseAmt(f.iprice) });
  if (items.some(x => !(x.amt > 0))) return err.textContent = "Give every item a price.";
  const cigs = items.filter(x => isCig(x.name)), rest = items.filter(x => !isCig(x.name));
  let a = items.length ? fromF(sumF(rest, x => x.amt)) : parseAmt(f.amt), mainCat = f.cat, mainDesc = f.desc.trim(), extra = cigs;
  if (items.length && !rest.length) { a = fromF(sumF(cigs, x => x.amt)); mainCat = "Tobacco"; mainDesc = cigs.length > 1 ? "Cigarettes (" + cigs.length + " packs)" : "Cigarettes"; extra = []; }
  else if (rest.length && (!mainDesc || mainDesc === "Groceries")) mainDesc = rest.map(x => x.name).join(", ");
  if (!(a > 0)) return err.textContent = "Enter an amount above zero.";
  if (["expense", "income"].includes(f.kind) && !f.cat) return err.textContent = "Pick a category.";
  if (["lend", "repaid", "borrow", "repay"].includes(f.kind) && !f.person.trim()) return err.textContent = "Say who.";
  if (f.kind === "transfer" && f.acct === f.to) return err.textContent = "Pick two different accounts.";
  if (!f.date) return err.textContent = "Pick a date.";
  const doc = { date: f.date, kind: f.kind, amt: a, desc: f.kind === "expense" ? mainDesc : f.desc.trim(), acct: ["withdraw", "deposit"].includes(f.kind) ? "bank" : f.acct, ts: f.ts || Date.now() };
  if (["expense", "income"].includes(f.kind)) doc.cat = mainCat;
  if (f.kind === "transfer") doc.to = f.to;
  if (["lend", "repaid", "borrow", "repay"].includes(f.kind)) doc.person = f.person.trim();
  if (["save", "unsave"].includes(f.kind)) { const gs = L.goals(D(), today()); const gid = f.goalId || (gs.length === 1 ? gs[0].id : ""); if (gid) doc.goalId = gid; }
  if (f.fixedId) doc.fixedId = f.fixedId;
  if (rest.length && mainCat === "Groceries") doc.items = rest;
  const made = [];
  const addCigs = async () => { let k = 2; for (const c of extra) made.push(await addEntry({ date: f.date, kind: "expense", cat: "Tobacco", amt: c.amt, desc: "Cigarettes (split from groceries)", acct: f.acct, ts: doc.ts + (k++) })); };
  const saveCatalog = async () => { if (mainCat !== "Groceries") return; for (const x of rest) { const id = ikey(x.name), old = S.catalog.find(c => c.id === id); try { await setItem(id, { name: old ? old.name : x.name, price: x.amt, uses: (old?.uses || 0) + (f.id && old ? 0 : 1), last: f.date }); } catch (e) {} } };
  try {
    if (f.id) { await setEntry(f.id, doc); await addCigs(); await saveCatalog(); closeSheet(); toast(made.length ? "Saved, cigarettes moved to Tobacco" : "Saved"); return; }
    made.push(await addEntry(doc)); await addCigs(); await saveCatalog();
    const li = L.loanItem(D(), ym(f.date)), isPay = f.kind === "income" && f.cat === "Salary";
    if (isPay && f.loanDeduct && li) made.push(await addEntry({ date: f.date, kind: "expense", cat: "Company loan", amt: +li.amount, desc: "Company loan installment, deducted from wage", acct: f.acct, fixedId: "company-loan", ts: Date.now() + 1 }));
    if (f.plannedId) { try { await delPlanned(f.plannedId); } catch (e) {} }
    const smsBal = f.smsBalance, smsAcct = f.acct; closeSheet();
    const xs = fromF(sumF(extra, x => x.amt));
    if (smsBal != null && smsAcct) { const now = L.totals(D()).acc[smsAcct] || 0; if (toF(now) !== toF(smsBal)) { setTimeout(() => toast("Saved. The bank says " + fmt(smsBal) + ", the ledger says " + fmt(now) + ".", () => openMatch(smsAcct, smsBal), "Match", 12000), 50); return; } }
    toast("Added " + fmt(fromF(toF(a) + toF(xs))) + " JOD" + (xs ? " (" + fmt(xs) + " to Tobacco)" : ""), async () => { for (const r of made) await r.delete(); });
    if (isPay) { month = ym(f.date); setTab("bills"); toast("Salary logged. Tick off the bills below as you pay them.", async () => { for (const r of made) await r.delete(); }); }
  } catch (e) { err.textContent = "Couldn't save on this phone. Try again."; }
}
async function removeEntry(id) {
  const old = S.entries.find(e => e.id === id);
  try { await delEntry(id); closeSheet(); if (old) { const { id: _, ...body } = old; toast("Deleted", async () => { await setEntry(id, body); }); } } catch (e) { $("#err").textContent = "Couldn't delete. Try again."; }
}

/* match a balance */
function openMatchPicker() { const t = L.totals(D()); sheet(`<h2 style="margin-top:0">Which balance?</h2><div class="list">${L.accountsOf(D()).map(a => `<div class="bill"><div>${esc(a.name)}</div><b class="num">${bal(t.acc[a.id] || 0)}</b><button type="button" class="pay" data-matchacct="${esc(a.id)}">Match</button></div>`).join("")}</div><div class="actions"><button type="button" class="cancel" id="cx">Cancel</button></div>`); }
function openMatch(id, preset) {
  if (guard()) return; const cur = L.totals(D()).acc[id] || 0, name = accName(id);
  const fm = sheet(`<h2 style="margin-top:0">What does ${esc(name)} show?</h2><p class="note">The ledger says ${money(cur)} JOD. Enter the real figure and I'll add an adjustment for the difference.</p>
   <div class="amt"><input id="real" inputmode="decimal" placeholder="${money(cur)}" value="${preset != null ? esc(preset) : ""}" aria-label="Actual balance"><span>JOD</span></div><div class="err" id="err"></div>
   <div class="actions"><button type="button" class="cancel" id="cx">Cancel</button><button class="save" type="submit">Match</button></div>`);
  setTimeout(() => { try { $("#real").focus(); } catch (e) {} }, 50);
  fm.onsubmit = async ev => { ev.preventDefault(); const real = parseAmt($("#real").value); if (isNaN(real)) return $("#err").textContent = "Enter the balance.";
    const diff = fromF(toF(real) - toF(cur)); if (!toF(diff)) { closeSheet(); return toast("Already matches"); }
    try { const r = await addEntry({ date: today(), kind: diff < 0 ? "expense" : "income", cat: "Adjustment", amt: Math.abs(diff), acct: id, desc: (diff < 0 ? "Unlogged spending" : "Unlogged money in") + ", to match actual " + name + " (" + fmt(real) + ")", ts: Date.now() });
      closeSheet(); toast("Adjusted by " + (diff < 0 ? "−" : "+") + fmt(Math.abs(diff)), async () => { await r.delete(); }); } catch (e) { $("#err").textContent = "Couldn't save. Try again."; } };
}

/* free-to-spend working */
function openWhy() {
  const f = L.freeToSpend(D(), today());
  sheet(`<h2 style="margin-top:0">How free to spend is worked out</h2><div class="ft"><div><span>Available now (all accounts)</span><b class="num">${fmt(f.avail)}</b></div>${f.billsList.map(b => `<div><span>${esc(b.name)}${b.dueDay ? " · " + ord(b.dueDay) : ""}</span><b class="num">−${fmt(b.amount)}</b></div>`).join("")}${f.planned ? `<div><span>Planned one-offs before payday</span><b class="num">−${fmt(f.planned)}</b></div>` : ""}${f.save ? `<div><span>Still to save this month for goals</span><b class="num">−${fmt(f.save)}</b></div>` : ""}<div class="tot"><span>Free until payday</span><b class="num">${money(f.free)}</b></div><div><span>÷ ${f.days} days</span><b class="num">${fmt(f.perDay)} a day</b></div></div>
   <p class="note">Bills due on or after payday (${fmt(f.later)} JOD) are paid from the salary, so they're left out.</p><div class="actions"><button type="button" class="cancel" id="cx">Close</button></div>`);
}

/* monthly payments and income */
function openBill(b) {
  if (guard()) return; b = b || { name: "", amount: "", category: "Subscription", type: "payment" }; const isNew = !b.id;
  const used = !isNew && S.entries.some(e => e.fixedId === b.id), cm = ym(today()), paidNow = !isNew && L.paidIn(D(), b.id, cm), inc = b.type === "income";
  const fm = sheet(`<h2 style="margin-top:0">${isNew ? "New monthly item" : esc(b.name)}</h2>
   <div class="seg" id="btype">${[["payment", "Payment"], ["income", "Income"]].map(([k, l]) => `<button type="button" data-btype="${k}" aria-pressed="${(b.type || "payment") === k}">${l}</button>`).join("")}</div>
   <label class="f" for="bn">Name</label><input class="inp" id="bn" dir="auto" value="${esc(b.name)}" placeholder="${inc ? "Variable income" : "Spotify"}">
   <label class="f" for="ba">Amount each month</label><div class="amt" style="margin-top:4px"><input id="ba" inputmode="decimal" placeholder="0.00" value="${esc(b.amount)}" aria-label="Amount"><span>JOD</span></div>
   <label class="f" for="bc">Category</label><select class="inp" id="bc">${(inc ? INC : EXP.filter(c => c !== "Adjustment")).map(c => `<option${c === b.category ? " selected" : ""}>${esc(c)}</option>`).join("")}</select>
   <div class="two"><div><label class="f" for="bd">${inc ? "Expected day" : "Due day"} (optional)</label><input class="inp" id="bd" type="number" min="1" max="31" inputmode="numeric" value="${esc(b.dueDay || "")}" placeholder="e.g. 15"></div>
     <div><label class="f" for="be">Last month (optional)</label><input class="inp" id="be" type="month" value="${esc(b.ends || "")}"></div></div>
   ${inc ? `<label class="f" for="bcert">How sure</label><select class="inp" id="bcert"><option value="certain"${b.certainty !== "likely" ? " selected" : ""}>Certain: count it in the forecast</option><option value="likely"${b.certainty === "likely" ? " selected" : ""}>Likely: only when I include likely income</option></select>`
     : `<div class="two"><div><label class="f" for="bbal">Balance left (loans, cards)</label><input class="inp" id="bbal" inputmode="decimal" value="${esc(b.balance || "")}" placeholder="optional"></div><div><label class="f" for="brate">Interest % a year</label><input class="inp" id="brate" inputmode="decimal" value="${esc(b.rate || "")}" placeholder="optional"></div></div>`}
   <label class="f" for="bno">Note (optional)</label><input class="inp" id="bno" dir="auto" value="${esc(b.note || "")}" placeholder="varies, annual, …">
   ${b.auto ? '<p class="note">Taken from your wage automatically.</p>' : ""}
   <div class="err" id="err"></div>
   <div class="actions">${isNew ? '<button type="button" class="cancel" id="cx">Cancel</button>' : `<button type="button" class="del" id="bstop">${used ? "Stop it" : "Delete"}</button>`}<button class="save" type="submit">${isNew ? "Add" : "Save"}</button></div>
   ${!isNew && used ? `<p class="note">Stopping keeps its past payments in your history. ${paidNow ? "It's done this month, so " + esc(mLabel(cm)) + " will be its last." : "It won't appear from " + esc(mLabel(cm)) + "."}</p>` : ""}`);
  const read = () => ({ name: $("#bn").value, amount: $("#ba").value, category: $("#bc").value, dueDay: $("#bd").value, ends: $("#be").value, note: $("#bno").value, certainty: $("#bcert")?.value, balance: $("#bbal")?.value, rate: $("#brate")?.value });
  fm.querySelectorAll("[data-btype]").forEach(x => x.onclick = () => { const cur = read(); openBill({ ...b, ...cur, type: x.dataset.btype, category: x.dataset.btype === "income" ? "Variable income" : "Subscription" }); });
  setTimeout(() => { try { if (isNew) $("#bn").focus(); } catch (e) {} }, 50);
  fm.onsubmit = async ev => { ev.preventDefault(); const r = read(), name = r.name.trim(), amt = parseAmt(r.amount), dd = parseInt(r.dueDay, 10);
    if (!name) return $("#err").textContent = "Give it a name."; if (!(amt > 0)) return $("#err").textContent = "Enter an amount above zero."; if (r.dueDay && !(dd >= 1 && dd <= 31)) return $("#err").textContent = "Day must be 1 to 31.";
    const item = { ...b, id: b.id || "b" + Date.now().toString(36), name, amount: amt, category: r.category, type: b.type || "payment" }; delete item.paid;
    const setOpt = (k, v) => { if (v !== undefined && v !== "" && v !== null) item[k] = v; else delete item[k]; };
    setOpt("dueDay", dd || ""); setOpt("ends", r.ends); setOpt("note", r.note.trim());
    if (item.type === "income") { item.certainty = r.certainty || "certain"; delete item.balance; delete item.rate; delete item.balanceAsOf; }
    else { delete item.certainty; const bal = parseAmt(r.balance), rate = parseFloat(String(r.rate || "").replace(",", "."));
      if (bal > 0) { if (bal !== +b.balance) item.balanceAsOf = today(); item.balance = bal; } else { delete item.balance; delete item.balanceAsOf; }
      setOpt("rate", rate > 0 ? rate : ""); }
    const items = [...(S.fixed?.items || [])], i = items.findIndex(x => x.id === item.id); if (i >= 0) items[i] = item; else items.push(item);
    try { await setMeta("fixed", { ...(S.fixed || {}), items }); closeSheet(); toast(isNew ? "Added " + name : "Saved"); } catch (e) { $("#err").textContent = "Couldn't save. Try again."; } };
  const st = $("#bstop"); if (st) { let armed = false; st.onclick = async () => { if (!armed) { armed = true; st.textContent = used ? "Tap again to stop" : "Tap again to delete"; return; }
    const before = [...(S.fixed?.items || [])]; const items = used ? before.map(x => x.id === b.id ? { ...x, ends: paidNow ? cm : shiftM(cm, -1), note: "stopped " + MN[+cm.slice(5) - 1] + " " + cm.slice(0, 4) } : x) : before.filter(x => x.id !== b.id);
    try { await setMeta("fixed", { ...(S.fixed || {}), items }); closeSheet(); toast((used ? "Stopped " : "Deleted ") + b.name, async () => { await setMeta("fixed", { ...(S.fixed || {}), items: before }); }); } catch (e) { $("#err").textContent = "Couldn't save. Try again."; } }; }
}

/* planned one-offs */
function openPlanned(p) {
  if (guard()) return; const isNew = !p; p = p || { kind: "expense", date: L.addDays(today(), 7), amt: "", desc: "", cat: "Other", acct: "bank" };
  const fm = sheet(`<h2 style="margin-top:0">${isNew ? "Plan a one-off" : "Planned one-off"}</h2>
   <div class="seg">${[["expense", "Payment"], ["income", "Income"]].map(([k, l]) => `<button type="button" data-pk="${k}" aria-pressed="${p.kind === k}">${l}</button>`).join("")}</div>
   <div class="amt"><input id="pa" inputmode="decimal" placeholder="0.00" value="${esc(p.amt)}" aria-label="Amount"><span>JOD</span></div>
   <label class="f" for="pd">What</label><input class="inp" id="pd" dir="auto" value="${esc(p.desc)}" placeholder="Car service">
   <div class="two"><div><label class="f" for="pdt">Date</label><input class="inp" id="pdt" type="date" value="${esc(p.date)}"></div><div><label class="f" for="pc">Category</label><select class="inp" id="pc">${(p.kind === "income" ? INC : EXP).map(c => `<option${c === p.cat ? " selected" : ""}>${esc(c)}</option>`).join("")}</select></div></div>
   <p class="note">Planned items show in the forecast and on Bills, and never touch your balance until you mark them paid.</p><div class="err" id="err"></div>
   <div class="actions">${isNew ? '<button type="button" class="cancel" id="cx">Cancel</button>' : '<button type="button" class="del" id="pdel">Delete</button>'}<button class="save" type="submit">${isNew ? "Add" : "Save"}</button></div>`);
  fm.querySelectorAll("[data-pk]").forEach(x => x.onclick = () => openPlanned({ ...p, id: p.id, amt: $("#pa").value, desc: $("#pd").value, date: $("#pdt").value, kind: x.dataset.pk, cat: x.dataset.pk === "income" ? "Other" : p.cat }));
  fm.onsubmit = async ev => { ev.preventDefault(); const amt = parseAmt($("#pa").value), date = $("#pdt").value, desc = $("#pd").value.trim();
    if (!(amt > 0)) return $("#err").textContent = "Enter an amount above zero."; if (!date) return $("#err").textContent = "Pick a date."; if (!desc) return $("#err").textContent = "Say what it is.";
    const doc = { kind: p.kind, amt, date, desc, cat: $("#pc").value, acct: p.acct || "bank" };
    try { if (p.id) await setPlanned(p.id, doc); else await addPlanned(doc); closeSheet(); toast(isNew ? "Planned" : "Saved"); } catch (e) { $("#err").textContent = "Couldn't save. Try again."; } };
  const del = $("#pdel"); if (del) del.onclick = async () => { try { const { id, ...body } = p; await delPlanned(id); closeSheet(); toast("Deleted", async () => { await setPlanned(id, body); }); } catch (e) { $("#err").textContent = "Couldn't delete."; } };
}

/* goals */
function openGoal(g) {
  if (guard()) return; const isNew = !g; g = g || { name: "", target: "", date: "" };
  const fm = sheet(`<h2 style="margin-top:0">${isNew ? "New savings goal" : "Savings goal"}</h2>
   <label class="f" for="gn">What it's for</label><input class="inp" id="gn" dir="auto" value="${esc(g.name)}" placeholder="Emergency fund">
   <label class="f" for="gt">Target</label><div class="amt" style="margin-top:4px"><input id="gt" inputmode="decimal" placeholder="0.00" value="${esc(g.target)}" aria-label="Target amount"><span>JOD</span></div>
   <label class="f" for="gd">By (optional)</label><input class="inp" id="gd" type="month" value="${esc(g.date || "")}">
   <p class="note">With a date, the monthly amount still needed this month is set aside in your free-to-spend figure.</p><div class="err" id="err"></div>
   <div class="actions">${isNew ? '<button type="button" class="cancel" id="cx">Cancel</button>' : '<button type="button" class="del" id="gdel">Remove</button>'}<button class="save" type="submit">Save goal</button></div>`);
  const list = () => [...(S.state.goals || (S.state.goal ? [{ id: "_", ...S.state.goal }] : []))];
  fm.onsubmit = async ev => { ev.preventDefault(); const tg = parseAmt($("#gt").value); if (!(tg > 0)) return $("#err").textContent = "Enter a target above zero.";
    const ng = { id: g.id || "g" + Date.now().toString(36), name: $("#gn").value.trim() || "Savings goal", target: tg }; if ($("#gd").value) ng.date = $("#gd").value;
    const gs = list(), i = gs.findIndex(x => x.id === ng.id); if (i >= 0) gs[i] = ng; else gs.push(ng);
    try { const { goal: _g, ...rest } = S.state; await setMeta("state", { ...rest, goals: gs }); closeSheet(); toast("Goal saved"); } catch (e) { $("#err").textContent = "Couldn't save. Try again."; } };
  const del = $("#gdel"); if (del) del.onclick = async () => { try { const { goal: _g, ...rest } = S.state; await setMeta("state", { ...rest, goals: list().filter(x => x.id !== g.id) }); closeSheet(); toast("Goal removed"); } catch (e) { $("#err").textContent = "Couldn't remove."; } };
}

/* budgets */
function openBudgets() {
  if (guard()) return; const lim = S.budgets?.limits || {}, m = ym(today()), lm = shiftM(m, -1), st = Object.fromEntries(L.monthStats(D(), lm).cats);
  const cats = EXP.filter(c => !["Adjustment", "Rent", "Car loan", "Company loan", "Credit card"].includes(c));
  const fm = sheet(`<h2 style="margin-top:0">Monthly budgets</h2><p class="note">Leave a box empty for no limit. Grey figures are what you spent in ${esc(mLabel(lm))}. Limits reset each month.</p>
   <div class="budg">${cats.map(c => `<label for="b-${esc(c)}"><span>${esc(c)}<small>${st[c] ? fmt(st[c]) : "—"}</small></span><input class="inp" id="b-${esc(c)}" data-bud="${esc(c)}" inputmode="decimal" value="${esc(lim[c] || "")}" placeholder="no limit"></label>`).join("")}</div>
   <div class="err" id="err"></div><div class="actions"><button type="button" class="cancel" id="cx">Cancel</button><button class="save" type="submit">Save budgets</button></div>`);
  fm.onsubmit = async ev => { ev.preventDefault(); const limits = {}; fm.querySelectorAll("[data-bud]").forEach(i => { const v = parseAmt(i.value); if (v > 0) limits[i.dataset.bud] = v; });
    try { await setMeta("budgets", { limits }); closeSheet(); toast("Budgets saved"); } catch (e) { $("#err").textContent = "Couldn't save. Try again."; } };
}

/* accounts */
function openAccount(a) {
  if (guard()) return; const isNew = !a, used = a && S.entries.some(e => e.acct === a.id || e.to === a.id) || (a && ["bank", "cash"].includes(a.id));
  const fm = sheet(`<h2 style="margin-top:0">${isNew ? "New account" : "Account"}</h2><label class="f" for="an">Name</label><input class="inp" id="an" dir="auto" value="${esc(a?.name || "")}" placeholder="Savings account, e-wallet…">
   <label class="chk"><input type="checkbox" id="asp"${a?.spend === false ? "" : " checked"}> Spending money: count it in Available and Free to spend</label>
   ${isNew ? '<label class="f" for="aob">Balance today</label><div class="amt" style="margin-top:4px"><input id="aob" inputmode="decimal" placeholder="0.00" aria-label="Opening balance"><span>JOD</span></div><p class="note">If it holds money, it\'s logged as money in (not income) so your totals stay right.</p>' : ""}
   <div class="err" id="err"></div><div class="actions">${isNew || used ? '<button type="button" class="cancel" id="cx">Cancel</button>' : '<button type="button" class="del" id="adel">Remove</button>'}<button class="save" type="submit">Save</button></div>`);
  const list = () => [...L.accountsOf(D())];
  fm.onsubmit = async ev => { ev.preventDefault(); const name = $("#an").value.trim(); if (!name) return $("#err").textContent = "Give it a name.";
    const accs = list(); let id = a?.id; const spend = $("#asp").checked; if (isNew) { id = "a" + Date.now().toString(36); accs.push(spend ? { id, name } : { id, name, spend: false }); } else { const na = { ...a, name }; if (spend) delete na.spend; else na.spend = false; accs[accs.findIndex(x => x.id === id)] = na; }
    try { await setMeta("accounts", { items: accs }); if (isNew) { const ob = parseAmt($("#aob").value); if (ob > 0) await addEntry({ date: today(), kind: "in", amt: ob, desc: "Opening balance of " + name, acct: id, ts: Date.now() }); } closeSheet(); toast("Saved"); } catch (e) { $("#err").textContent = "Couldn't save. Try again."; } };
  const del = $("#adel"); if (del) del.onclick = async () => { try { await setMeta("accounts", { items: list().filter(x => x.id !== a.id) }); closeSheet(); toast("Removed"); } catch (e) { $("#err").textContent = "Couldn't remove."; } };
}

/* forecast and pay settings */
function openForecastSettings() {
  if (guard()) return; const st = S.state;
  const fm = sheet(`<h2 style="margin-top:0">Pay and forecast</h2>
   <div class="two"><div><label class="f" for="ss">Salary (gross)</label><input class="inp" id="ss" inputmode="decimal" value="${esc(L.salaryAmt(D()))}"></div><div><label class="f" for="sp">Payday</label><input class="inp" id="sp" type="number" min="1" max="31" value="${esc(L.paydayDay(D()))}"></div></div>
   <label class="f" for="sd">Everyday spending a day (blank = my typical day last month, ${fmt(L.dailyEstimate({ ...D(), state: { ...st, dailyEst: null } }, today()))})</label><input class="inp" id="sd" inputmode="decimal" value="${esc(st.dailyEst ?? "")}" placeholder="automatic">
   <label class="f" for="sfl">Floor: warn me if the forecast drops below</label><input class="inp" id="sfl" inputmode="decimal" value="${esc(st.floor || "")}" placeholder="0">
   <label class="f" for="son">Your family name as it appears in bank texts (spots transfers between your own accounts)</label><input class="inp" id="son" value="${esc(st.ownName || "SALAMEH")}">
   <div class="err" id="err"></div><div class="actions"><button type="button" class="cancel" id="cx">Cancel</button><button class="save" type="submit">Save</button></div>`);
  fm.onsubmit = async ev => { ev.preventDefault(); const sal = parseAmt($("#ss").value), pd = parseInt($("#sp").value, 10), de = $("#sd").value.trim(), fl = parseAmt($("#sfl").value);
    if (!(sal > 0)) return $("#err").textContent = "Enter your salary."; if (!(pd >= 1 && pd <= 31)) return $("#err").textContent = "Payday must be 1 to 31.";
    const next = { ...st, salary: sal, paydayDay: pd, floor: fl > 0 ? fl : 0, ownName: $("#son").value.trim().toUpperCase() }; if (de === "") delete next.dailyEst; else { const x = parseAmt(de); if (!(x >= 0)) return $("#err").textContent = "Enter a daily amount or leave it blank."; next.dailyEst = x; }
    try { await setMeta("state", next); closeSheet(); toast("Saved"); } catch (e) { $("#err").textContent = "Couldn't save. Try again."; } };
}

/* ---------- bank texts ---------- */
function openPasteSMS(prefill) {
  if (guard()) return;
  const fm = sheet(`<h2 style="margin-top:0">Log a bank text</h2><p class="note">Copy a Bank of Jordan or Arab Bank message and paste it here. Next time, use Share on the message and pick Pocket Ledger.</p>
   <textarea class="inp" id="smstext" dir="auto" placeholder="Paste the bank message">${esc(prefill || "")}</textarea><div class="err" id="err"></div>
   <div class="actions"><button type="button" class="cancel" id="cx">Cancel</button><button class="save" type="submit">Read it</button></div>`);
  setTimeout(() => { try { $("#smstext").focus(); } catch (e) {} }, 50);
  fm.onsubmit = ev => { ev.preventDefault(); handleSMS($("#smstext").value, true); };
}
function handleSMS(text, fromSheet) {
  const r = parseSMS(text, { accounts: L.accountsOf(D()), fixed: S.fixed, ownName: S.state?.ownName || "SALAMEH" });
  if (!r.ok) { if (fromSheet && $("#err")) { $("#err").textContent = r.reason; return; } openPasteSMS(text); setTimeout(() => { const e = $("#err"); if (e) e.textContent = r.reason; }, 30); return; }
  const d = r.draft;
  if (!d.acct) { toast("Add an account for " + r.bank + " in Settings first."); return; }
  if (d.split) return openCardSplit(d, r);
  openSheet({ kind: d.kind, cat: d.cat || "", amt: String(d.amt), desc: d.desc || "", acct: d.acct, to: d.to || "cash", date: d.date || today(), fixedId: d.fixedId, person: d.person || "", sms: r.bank, smsBalance: r.balance });
}
function openCardSplit(d, r) {
  const parts = splitCard(d.amt, d.split);
  const fm = sheet(`<h2 style="margin-top:0">Card payment ${esc(fmt(d.amt))}</h2><p class="smsnote">From ${esc(r.bank)} text${r.balance != null ? " · bank balance " + esc(fmt(r.balance)) : ""}.</p>
   <p class="note">It covers your card plans like this:</p><div class="ft">${parts.map(p => `<div><span>${esc(p.name)}</span><b class="num">${fmt(p.amt)}</b></div>`).join("")}</div>
   <label class="f" for="date">Date</label><input class="inp" type="date" id="date" value="${esc(d.date || today())}"><div class="err" id="err"></div>
   <div class="actions"><button type="button" class="cancel" id="cx">Cancel</button><button class="save" type="submit">Save ${parts.length} payments</button></div>`);
  fm.onsubmit = async ev => { ev.preventDefault(); const date = $("#date").value || today(), made = [];
    try { let k = 0; for (const p of parts) made.push(await addEntry({ date, kind: "expense", cat: "Credit card", amt: p.amt, desc: p.name + " payment", acct: d.acct, fixedId: p.fixedId, ts: Date.now() + (k++) }));
      closeSheet(); const now = L.totals(D()).acc[d.acct] || 0;
      if (r.balance != null && toF(now) !== toF(r.balance)) toast("Saved. The bank says " + fmt(r.balance) + ", the ledger says " + fmt(now) + ".", () => openMatch(d.acct, r.balance), "Match", 12000);
      else toast("Card payments saved", async () => { for (const x of made) await x.delete(); }); }
    catch (e) { $("#err").textContent = "Couldn't save. Try again."; } };
}

/* ---------- first run ---------- */
function renderWelcome(v) {
  v.innerHTML = `<div class="hero"><div class="lbl">Welcome</div><div class="big" style="font-size:34px">Your ledger lives on this phone</div><p style="margin:0;opacity:.9">Nothing is sent anywhere. Back it up from Settings now and then.</p></div>
   <h2>Moving from Claude?</h2><p class="note">In your Pocket Ledger in Claude, open Settings and tap Download backup. Then pick that file here.</p>
   <div class="row2"><label class="pay filebtn">Restore from backup file<input type="file" id="restorefile" accept=".json,application/json"></label></div>
   <h2>Starting fresh?</h2><div class="row2"><button class="ghost" data-act="fresh">Start a new ledger</button></div>`;
}
function openFresh() {
  const fm = sheet(`<h2 style="margin-top:0">New ledger</h2><label class="f" for="fb">Bank balance today</label><div class="amt" style="margin-top:4px"><input id="fb" inputmode="decimal" placeholder="0.00"><span>JOD</span></div>
   <label class="f" for="fc">Cash in hand</label><input class="inp" id="fc" inputmode="decimal" placeholder="0.00">
   <div class="two"><div><label class="f" for="fs">Monthly salary</label><input class="inp" id="fs" inputmode="decimal" placeholder="0.00"></div><div><label class="f" for="fp">Payday</label><input class="inp" id="fp" type="number" min="1" max="31" value="29"></div></div>
   <div class="err" id="err"></div><div class="actions"><button type="button" class="cancel" id="cx">Cancel</button><button class="save" type="submit">Start</button></div>`);
  fm.onsubmit = async ev => { ev.preventDefault();
    await setMeta("state", { openDate: today(), openBank: parseAmt($("#fb").value) || 0, openCash: parseAmt($("#fc").value) || 0, salary: parseAmt($("#fs").value) || 0, paydayDay: parseInt($("#fp").value, 10) || 29, owed: [] });
    await setMeta("fixed", { items: [] }); await setMeta("accounts", { items: [{ id: "bank", name: "Bank" }, { id: "cash", name: "Cash" }] }); closeSheet(); };
}

/* ---------- backup, restore, CSV ---------- */
const backupJSON = () => JSON.stringify(L.buildBackup(D(), new Date().toISOString()));
async function saveFile(filename, data) {
  try {
    const blob = new Blob([data], { type: filename.endsWith(".csv") ? "text/csv" : "application/json" });
    const url = URL.createObjectURL(blob), a = document.createElement("a"); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000); return true;
  } catch (e) { showText(filename, data); return false; }
}
function showText(filename, data) {
  sheet(`<h2 style="margin-top:0">${esc(filename)}</h2><p class="note">The download didn't start. Select all of this and copy it into a note or file.</p><textarea class="inp" id="csvt" readonly></textarea><div class="actions"><button type="button" class="cancel" id="cx">Close</button></div>`);
  $("#csvt").value = data; setTimeout(() => { try { $("#csvt").select(); } catch (e) {} }, 50);
}
async function downloadBackup() { const ok = await saveFile("pocket-ledger-backup-" + today() + ".json", backupJSON()); if (ok) { try { await patchState({ lastBackup: today() }); } catch (e) {} toast("Backup saved"); } }
async function downloadCSV() { const ok = await saveFile("pocket-ledger-" + today() + ".csv", L.toCSV(D())); if (ok) toast("CSV saved"); }
function confirmRestore(obj, sourceLabel) {
  if (guard()) return; const r = L.readBackup(obj); if (r.error) return toast(r.error);
  const s = r.summary, cur = L.totals(D());
  const fm = sheet(`<h2 style="margin-top:0">Replace the ledger?</h2><p class="note">${esc(sourceLabel)}</p>
   <div class="ft"><div><span>Entries</span><b class="num">${s.entries} (now ${S.entries.length})</b></div><div><span>Dates</span><b class="num">${esc(s.from || "—")} to ${esc(s.to || "—")}</b></div><div><span>Available balance</span><b class="num">${fmt(s.avail)} (now ${fmt(cur.avail)})</b></div><div><span>Saved items · planned</span><b class="num">${s.items} · ${s.planned}</b></div></div>
   <p class="note">Everything in the ledger will be replaced with this copy. A snapshot of the current ledger is saved first, so you can go back.</p><div class="err" id="err"></div>
   <div class="actions"><button type="button" class="cancel" id="cx">Cancel</button><button class="save" type="submit" id="rgo">Replace</button></div>`);
  fm.onsubmit = async ev => { ev.preventDefault(); const go = $("#rgo"); go.disabled = true;
    try { go.textContent = "Saving a snapshot…"; await saveSnapshot(backupJSON(), "before-restore");
      const n = await restoreFrom(obj, (i, total) => { go.textContent = "Restoring " + i + " of " + total; });
      snapList = null; closeSheet(); toast(n ? "Restored" : "Already identical"); render(); }
    catch (e) { go.disabled = false; go.textContent = "Replace"; $("#err").textContent = "Restore stopped partway: " + (e?.message || "connection problem") + ". The snapshot taken first is in Settings."; } };
}
function confirmImport(res) {
  if (guard()) return; if (res.error) return toast(res.error);
  const fm = sheet(`<h2 style="margin-top:0">Import CSV</h2><p class="note">${res.entries.length} new ${res.entries.length === 1 ? "entry" : "entries"} to add. ${res.dup} already in the ledger will be skipped.${res.bad.length ? " " + res.bad.length + " rows couldn't be read (line " + res.bad.slice(0, 5).join(", ") + (res.bad.length > 5 ? "…" : "") + ")." : ""}</p>
   <div class="err" id="err"></div><div class="actions"><button type="button" class="cancel" id="cx">Cancel</button><button class="save" type="submit" id="igo"${res.entries.length ? "" : " disabled"}>Add ${res.entries.length}</button></div>`);
  fm.onsubmit = async ev => { ev.preventDefault(); const go = $("#igo"); go.disabled = true;
    try { let i = 0; for (const e of res.entries) { await addEntry({ ...e, ts: Date.now() + i }); i++; go.textContent = "Adding " + i + " of " + res.entries.length; } closeSheet(); toast("Imported " + i); }
    catch (e) { $("#err").textContent = "Import stopped partway. Run it again; rows already added are skipped."; go.disabled = false; } };
}
async function openSnapshot(id) {
  const s = (snapList || []).find(x => x.id === id); if (!s) return;
  try { confirmRestore(JSON.parse(s.chunks.join("")), "Snapshot from " + new Date(s.at).toLocaleString()); } catch (e) { toast("That snapshot couldn't be read."); }
}
let snapDone = false;
async function dailySnapshot() {
  if (snapDone || S.readOnly || !S.state || !S.gotEntries) return; snapDone = true;
  if (S.state.lastSnapshot === today()) return;
  try { await saveSnapshot(backupJSON(), ""); await patchState({ lastSnapshot: today() }); await pruneSnapshots(14); } catch (e) { console.warn("snapshot failed", e); }
}

/* ---------- toast ---------- */
let tt = null;
function toast(msg, undo, label = "Undo", ms = 5000) {
  clearTimeout(tt); const el = $("#toast"); el.innerHTML = `<div class="toast"><span></span>${undo ? `<button type="button">${esc(label)}</button>` : ""}</div>`; el.querySelector("span").textContent = msg;
  if (undo) el.querySelector("button").onclick = async () => { el.innerHTML = ""; try { await undo(); } catch (e) {} };
  tt = setTimeout(() => { el.innerHTML = ""; }, ms);
}

/* ---------- events ---------- */
function setTab(t) { tab = t; document.querySelectorAll("nav [data-tab]").forEach(x => x.setAttribute("aria-current", x.dataset.tab === t)); render(); window.scrollTo(0, 0); }
document.querySelector("nav").addEventListener("click", ev => { const b = ev.target.closest("button"); if (!b) return; if (b.id === "addBtn") return openSheet(); setTab(b.dataset.tab); });

const ACT = {
  why: openWhy, match: openMatchPicker, owed: () => setTab("owed"), plan: () => setTab("plan"), settings: () => { snapList = null; setTab("settings"); }, items: () => setTab("items"),
  payday: () => openSheet({ kind: "income", cat: "Salary", amt: String(L.salaryAmt(D())), desc: "Monthly wage (gross, before loan deduction)" }),
  lend: () => openSheet({ kind: "lend" }), borrow: () => openSheet({ kind: "borrow" }),
  save: () => openSheet({ kind: "save", desc: "Put into savings" }), unsave: () => openSheet({ kind: "unsave", desc: "Taken from savings" }),
  addgoal: () => openGoal(null), addbill: () => openBill(null), addplanned: () => openPlanned(null), budgets: openBudgets, addacct: () => openAccount(null), fcset: openForecastSettings,
  dljson: downloadBackup, dlcsv: downloadCSV, fresh: openFresh, sms: () => openPasteSMS(),
  afford: () => { const a = parseAmt($("#afa").value), d = $("#afd").value; if (!(a > 0) || !d) return toast("Enter a price and a date."); afford = { amt: a, date: d < today() ? today() : d, label: "Purchase" }; render(); },
  affordclear: () => { afford = null; render(); },
  hide: () => { hidden = !hidden; try { localStorage.setItem("pl-hide", hidden ? "1" : "0"); } catch (e) {} render(); }
};
$("#view").addEventListener("click", ev => {
  const b = ev.target.closest("button"); if (!b) return; const ds = b.dataset;
  if (ds.id) { const e = S.entries.find(x => x.id === ds.id); if (e) openSheet({ ...e, amt: String(e.amt), person: e.person || "", items: (e.items || []).map(x => ({ ...x, amt: String(x.amt) })), goalId: e.goalId || "" }); }
  else if (ds.m) { month = shiftM(month, +ds.m); render(); }
  else if (ds.bill) { const bl = (S.fixed?.items || []).find(x => x.id === ds.bill); if (bl) openSheet({ kind: L.isIncomeItem(bl) ? "income" : "expense", cat: bl.category, amt: String(bl.amount), desc: bl.name, fixedId: bl.id, date: month === ym(today()) ? today() : L.dateIn(month, bl.dueDay || 1) }); }
  else if (ds.editbill) openBill((S.fixed?.items || []).find(x => x.id === ds.editbill) || null);
  else if (ds.editplanned) openPlanned((S.planned || []).find(x => x.id === ds.editplanned));
  else if (ds.plannedpaid) { const p = S.planned.find(x => x.id === ds.plannedpaid); if (p) openSheet({ kind: p.kind === "income" ? "income" : "expense", cat: p.cat || "Other", amt: String(p.amt), desc: p.desc, date: today(), acct: p.acct || "bank", plannedId: p.id }); }
  else if (ds.repaid) openSheet({ kind: "repaid", person: ds.repaid, amt: String(Math.max(0, L.totals(D()).people[ds.repaid] || 0)) });
  else if (ds.repay) openSheet({ kind: "repay", person: ds.repay, amt: String(Math.max(0, -(L.totals(D()).people[ds.repay] || 0))) });
  else if (ds.goal) openGoal(L.goals(D(), today()).find(g => g.id === ds.goal));
  else if (ds.editacct) openAccount(L.accountsOf(D()).find(a => a.id === ds.editacct));
  else if (ds.matchacct) openMatch(ds.matchacct);
  else if (ds.snap) openSnapshot(ds.snap);
  else if (ds.delitem) { if (guard()) return; const c = S.catalog.find(x => x.id === ds.delitem); if (c) { const { id, ...body } = c; delItem(id).then(() => toast("Removed " + c.name, async () => { await setItem(id, body); })).catch(() => toast("Couldn't remove. Try again.")); } }
  else if (ds.act && ACT[ds.act]) ACT[ds.act]();
});
$("#view").addEventListener("input", ev => { if (ev.target.id === "q") { q = ev.target.value; const l = $("#logList"); if (l) l.innerHTML = logList(); } });
$("#view").addEventListener("change", async ev => {
  const t = ev.target;
  if (t.id === "qcat") { qcat = t.value; const l = $("#logList"); if (l) l.innerHTML = logList(); }
  else if (t.id === "likely") { likely = t.checked; render(); }
  else if (t.id === "restorefile" || t.id === "csvfile") { const file = t.files && t.files[0]; t.value = ""; if (!file) return; const text = await (file.text ? file.text() : new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsText(file); }));
    if (t.id === "restorefile") { try { confirmRestore(JSON.parse(text), "From the file " + file.name); } catch (e) { toast("That file isn't a valid backup."); } }
    else confirmImport(L.csvToEntries(text, D())); }
});
$("#sheet").addEventListener("click", ev => {
  const b = ev.target.closest("button"); if (ev.target.id === "bg") { closeSheet(); return; } if (!b) return;
  if (b.id === "cx") return closeSheet();
  if (b.id === "smsopen") return openPasteSMS();
  if (b.dataset.matchacct) return openMatch(b.dataset.matchacct);
  if ($("#sf")?.dataset.kind !== "entry" || !form) return; syncForm(); const ds = b.dataset;
  if (ds.top) { form.kind = ds.top === "move" ? "transfer" : ds.top; form.cat = ""; drawSheet(); }
  else if (ds.cat) { form.cat = ds.cat; drawSheet(); }
  else if (ds.acct) { form.acct = ds.acct; drawSheet(); }
  else if (ds.to) { form.to = ds.to; drawSheet(); }
  else if (ds.q) { const [n, a, c] = QUICK[+ds.q]; form.cat = c; form.desc = n; if (a) form.amt = String(a); drawSheet(); if (!a) $("#amt").focus(); }
  else if (ds.qi) addItem(ds.qi, ds.qp);
  else if (b.id === "iadd") addItem(form.iname, form.iprice);
  else if (ds.rm) { form.items.splice(+ds.rm, 1); const sm = itemSum(form); form.amt = sm ? String(sm) : ""; drawSheet(); }
  else if (b.id === "del") { if (b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = "Tap again to delete"; return; } removeEntry(form.id); }
});
$("#sheet").addEventListener("input", ev => {
  const t = ev.target; if (!form) return;
  if (t.dataset.ii !== undefined) { form.items[+t.dataset.ii].amt = t.value; const sm = itemSum(form); form.amt = sm ? String(sm) : ""; const a = $("#amt"); if (a) a.value = form.amt; }
  else if (t.id === "iname") { form.iname = t.value; const c = S.catalog.find(x => x.name.toLowerCase() === t.value.trim().toLowerCase()), p = $("#iprice"); if (c && p && !p.value) { p.value = fmt(c.price); form.iprice = p.value; } }
  else if (t.id === "iprice") form.iprice = t.value;
});
$("#sheet").addEventListener("keydown", ev => { if (form && ev.key === "Enter" && ["iname", "iprice"].includes(ev.target.id)) { ev.preventDefault(); syncForm(); addItem(form.iname, form.iprice); } });
$("#sheet").addEventListener("change", ev => { if (!form || $("#sf")?.dataset.kind !== "entry") return; if (ev.target.id === "mv") { syncForm(); form.kind = ev.target.value; drawSheet(); } else if (ev.target.id === "date" && form.kind === "income" && form.cat === "Salary") { syncForm(); drawSheet(); } });
$("#sheet").addEventListener("submit", ev => { if ($("#sf")?.dataset.kind === "entry" && form) { ev.preventDefault(); submitEntry(); } });

/* ---------- start ---------- */
onChange(() => { render(); if (S.gotState && S.gotEntries) dailySnapshot(); });
(async () => {
  const timer = setTimeout(() => { if (!S.gotState || !S.gotEntries) { const l = $("#loading"); if (l) l.textContent = "Can't reach your ledger yet. It will appear once the connection is back."; } }, 10000);
  const ok = await connect(); clearTimeout(timer); if (!ok) { $("#view").innerHTML = '<p class="empty">This browser can\'t store data for the app. Open it in Chrome.</p>'; return; }
  const p = new URLSearchParams(location.search), shared = [p.get("text"), p.get("title")].filter(Boolean).join(" ").trim();
  if (shared) { history.replaceState(null, "", location.pathname); if (S.state) handleSMS(shared); }
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});
})();
