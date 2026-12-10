/* sms.js — reads Bank of Jordan (Arabic) and Arab Bank (English) transaction texts into a draft entry.
   Never saves anything: the app shows the draft for you to check. */
import { fromF, toF } from "./money.js";

const num = s => fromF(toF(parseFloat(String(s).replace(/,/g, ""))));
const clean = s => String(s || "").replace(/\*+/g, " ").replace(/\s+/g, " ").replace(/\b(JORDAN|JOR|JO|AMMAN)\b/g, "").replace(/\s+/g, " ").trim();
const title = s => clean(s).toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase());
const dmy = s => { const m = String(s).match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? m[3] + "-" + m[2].padStart(2, "0") + "-" + m[1].padStart(2, "0") : null; };

const MERCHANT_CATS = [
  [/careem\s*food|talabat|deliveroo|mrsool/i, "Restaurant"],
  [/careem|uber|taxi|jett/i, "Transport"],
  [/petrol|jopetrol|manaseer|total|gulf|fuel|محروقات/i, "Transport"],
  [/carrefour|safeway|sameh|cozmo|miles|supermarket|market|سوبر/i, "Groceries"],
  [/pharm|صيدلي/i, "Medicine"],
  [/cafe|coffee|starbucks|caribou|dimitri|كافيه/i, "Cafe"],
  [/zain|orange|umniah/i, "Bills"],
  [/netflix/i, "Subscription"], [/anthropic|claude/i, "Subscription"], [/shahid/i, "Subscription"],
];
const BILL_IDS = [[/الكهرباء|electric/i, "electricity", "Electricity"], [/المياه|water|مياه/i, "water", "Water"], [/الانترنت|internet|damamax|دماماكس/i, "internet", "Damamax internet"], [/zain|orange|umniah|خلوي|موبايل/i, "mobile", "Mobile"]];

/** Which of your accounts a text belongs to. */
export function bankOf(text, accounts) {
  const find = re => accounts.find(a => re.test(a.name) || re.test(a.id));
  if (/has been (debited|credited)/i.test(text)) return { bank: "Arab Bank", acct: (find(/arab/i) || {}).id };
  if (/حسابك|دينار|رصيدك/.test(text)) return { bank: "Bank of Jordan", acct: (find(/\bjob\b|\bboj\b|jordan|الأردن/i) || accounts.find(a => a.id === "bank") || {}).id };
  return { bank: null, acct: null };
}

/**
 * parseSMS(text, {accounts, fixed, ownName}) -> {ok, draft, balance, bank, note} or {ok:false, reason}
 * draft fields match an entry: kind, amt, cat, desc, acct, to, date, fixedId, person.
 */
export function parseSMS(text, ctx = {}) {
  const t = String(text || "").replace(/‏|‎/g, "").replace(/\s+/g, " ").trim();
  if (!t) return { ok: false, reason: "The text is empty." };
  const accounts = ctx.accounts || [], own = String(ctx.ownName || "").trim().toUpperCase();
  const { bank, acct } = bankOf(t, accounts);
  const other = accounts.find(a => a.id !== acct && a.id !== "cash" && a.spend !== false);
  const bal = (t.match(/(?:رصيدك (?:الحالي|المتوفر)|Balance)\s*:?\s*(?:JOD\s*)?([\d,]+\.\d+)/i) || [])[1];
  const balance = bal ? num(bal) : null, date = dmy(t);
  const isOwn = name => own && clean(name).toUpperCase().split(" ").some(w => w.length > 2 && own.split(/\s+/).includes(w));
  let d = null, m;

  // ---- Bank of Jordan (Arabic) ----
  if ((m = t.match(/مشتريات بقيمة ([\d,.]+) .*? من (.+?) رصيدك/))) {
    const merchant = m[2].replace(/حسابك.*?رقم \S+ من /, "");
    const cat = (MERCHANT_CATS.find(([re]) => re.test(merchant)) || [, "Other"])[1];
    d = { kind: "expense", amt: num(m[1]), cat, desc: title(merchant) };
  } else if ((m = t.match(/تنفيذ حوالة CliQ بقيمة ([\d,.]+) .*?الى (.+?)\. رصيدك/i))) {
    d = cliqOut(num(m[1]), m[2]);
  } else if ((m = t.match(/استلام حوالة CliQ\s+بقيمة ([\d,.]+) .*?من\s+(.+?)\. رصيدك/i))) {
    d = cliqIn(num(m[1]), m[2]);
  } else if ((m = t.match(/سحب نقدي ([\d,.]+) .*?صراف (.+?)\. رصيدك/))) {
    d = { kind: "transfer", amt: num(m[1]), desc: "Cash withdrawal, " + title(m[2]), to: (accounts.find(a => a.id === "cash") || {}).id || "cash" };
  } else if ((m = t.match(/تم دفع فاتورة (.+?) بمبلغ مقداره ([\d,.]+)/))) {
    const b = BILL_IDS.find(([re]) => re.test(m[1]));
    d = { kind: "expense", amt: num(m[2]), cat: "Bills", desc: b ? b[2] : "Bill payment" }; if (b) d.fixedId = b[1];
  }
  // ---- Arab Bank (English) ----
  else if ((m = t.match(/JOD\s*([\d,.]+) has been debited .*?(?:on [\d/]+ )?as Credit Card Payment/i))) {
    d = { kind: "expense", amt: num(m[1]), cat: "Credit card", desc: "Arabi card payment", cardPayment: true };
  } else if ((m = t.match(/JOD\s*([\d,.]+) has been debited from \S+ to (.+?) as CliQ transfer/i))) {
    d = cliqOut(num(m[1]), m[2]);
  } else if ((m = t.match(/JOD\s*([\d,.]+) has been credited to \S+ from (.+?) as CliQ transfer/i))) {
    d = cliqIn(num(m[1]), m[2]);
  } else if ((m = t.match(/JOD\s*([\d,.]+) has been debited .*? at (.+?)(?: on| Balance|\.|$)/i))) {
    const cat = (MERCHANT_CATS.find(([re]) => re.test(m[2])) || [, "Other"])[1];
    d = { kind: "expense", amt: num(m[1]), cat, desc: title(m[2]) };
  } else if ((m = t.match(/JOD\s*([\d,.]+) has been (debited|credited)/i))) {
    d = m[2].toLowerCase() === "debited" ? { kind: "out", amt: num(m[1]), desc: "Arab Bank debit" } : { kind: "in", amt: num(m[1]), desc: "Arab Bank credit" };
  }
  if (!d || !(d.amt > 0)) return { ok: false, reason: "I couldn't read this text. You can still add the entry by hand." };

  function cliqOut(amt, name) {
    if (/ESRAA|اسراء|إسراء/i.test(name)) return { kind: "expense", amt, cat: "Allowance", desc: "Allowance to wife" };
    if (isOwn(name) && other) return { kind: "transfer", amt, desc: "CliQ to my " + other.name, to: other.id };
    return { kind: "out", amt, desc: "CliQ to " + title(name), person: title(name) };
  }
  function cliqIn(amt, name) {
    if (isOwn(name) && other) return { kind: "in", amt, desc: "CliQ from my " + other.name + " (check: may be a transfer)" };
    return { kind: "in", amt, desc: "CliQ from " + title(name) };
  }
  // match bills to your monthly payments
  if (d.fixedId && !(ctx.fixed?.items || []).some(b => b.id === d.fixedId)) delete d.fixedId;
  if (d.cardPayment) {
    delete d.cardPayment;
    const cards = (ctx.fixed?.items || []).filter(b => b.category === "Credit card");
    if (cards.length === 1) d.fixedId = cards[0].id;
    else if (cards.length > 1) d.split = cards.map(b => ({ fixedId: b.id, name: b.name, amount: b.amount }));
  }
  d.acct = acct; if (date) d.date = date;
  return { ok: true, draft: d, balance, bank, acct };
}

/** Split a card payment across the card plans: each plan gets its amount, the last takes the difference. */
export function splitCard(amt, plans) {
  const out = []; let left = toF(amt);
  plans.forEach((p, i) => { const f = i === plans.length - 1 ? left : Math.min(left, toF(p.amount)); out.push({ ...p, amt: fromF(f) }); left -= f; });
  return out.filter(x => toF(x.amt) > 0);
}
