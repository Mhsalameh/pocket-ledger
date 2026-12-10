/* store.js — keeps everything on this phone in IndexedDB. Same functions as the Claude Artifact version,
   so the rest of the app doesn't know where data lives. */
import { readBackup } from "./ledger.js";

export const S = { state: null, fixed: null, accounts: null, budgets: null, entries: [], planned: [], catalog: [], gotState: false, gotEntries: false, readOnly: false, persisted: null };
const listeners = new Set();
export const onChange = f => listeners.add(f);
const emit = () => listeners.forEach(f => { try { f(); } catch (e) { console.error(e); } });

const DB_NAME = "pocket-ledger", VER = 1;
let idb = null;
const open = () => new Promise((res, rej) => {
  const r = indexedDB.open(DB_NAME, VER);
  r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains("kv")) d.createObjectStore("kv"); if (!d.objectStoreNames.contains("backups")) d.createObjectStore("backups"); };
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const tx = (store, mode, fn) => new Promise((res, rej) => {
  const t = idb.transaction(store, mode), os = t.objectStore(store); let out; const r = fn(os); if (r && "onsuccess" in r) r.onsuccess = () => { out = r.result; };
  t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
});
const putKV = (key, val) => tx("kv", "readwrite", os => os.put(val, key));
const delKV = key => tx("kv", "readwrite", os => os.delete(key));
const allKV = () => new Promise((res, rej) => { const out = {}; const t = idb.transaction("kv"); const c = t.objectStore("kv").openCursor(); c.onsuccess = () => { const cur = c.result; if (cur) { out[cur.key] = cur.value; cur.continue(); } }; t.oncomplete = () => res(out); t.onerror = () => rej(t.error); });

const COLS = { entries: "entries", planned: "planned", items: "catalog" };
const METAS = ["state", "fixed", "accounts", "budgets"];
const clone = v => JSON.parse(JSON.stringify(v));
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

function loadInto(all) {
  for (const m of METAS) S[m] = all["meta/" + m] ?? null;
  for (const [col, key] of Object.entries(COLS)) S[key] = Object.entries(all).filter(([k]) => k.startsWith(col + "/")).map(([k, v]) => ({ id: k.slice(col.length + 1), ...v }));
}
async function write(path, val) { // val null = delete
  if (val == null) await delKV(path); else await putKV(path, clone(val));
  const [col, id] = path.split("/");
  if (col === "meta") S[id] = val == null ? null : clone(val);
  else { const key = COLS[col]; S[key] = S[key].filter(x => x.id !== id); if (val != null) S[key] = [...S[key], { id, ...clone(val) }]; }
  emit();
}

export async function connect() {
  try { idb = await open(); } catch (e) { return false; }
  loadInto(await allKV()); S.gotState = true; S.gotEntries = true;
  try { if (navigator.storage?.persist) S.persisted = await navigator.storage.persist(); } catch (e) {}
  emit(); return true;
}

const ref = (col, id) => ({ id, delete: () => write(col + "/" + id, null) });
export const addEntry = async doc => { const id = newId(); await write("entries/" + id, doc); return ref("entries", id); };
export const setEntry = (id, doc) => write("entries/" + id, doc);
export const delEntry = id => write("entries/" + id, null);
export const addPlanned = async doc => { const id = newId(); await write("planned/" + id, doc); return ref("planned", id); };
export const setPlanned = (id, doc) => write("planned/" + id, doc);
export const delPlanned = id => write("planned/" + id, null);
export const setItem = (id, doc) => write("items/" + id, doc);
export const delItem = id => write("items/" + id, null);
export const setMeta = (name, doc) => write("meta/" + name, doc);
export const patchState = patch => write("meta/state", { ...(S.state || {}), ...patch });

/* ---------- snapshots kept on the phone ---------- */
export async function saveSnapshot(json, label) {
  const at = new Date().toISOString(), id = at.replace(/[^0-9]/g, "").slice(0, 14) + (label ? "-" + label.replace(/[^a-z0-9-]/gi, "") : "");
  await tx("backups", "readwrite", os => os.put({ id, at, label: label || "daily", json }, id)); return id;
}
export async function listSnapshots() {
  const list = await new Promise((res, rej) => { const out = []; const t = idb.transaction("backups"); const c = t.objectStore("backups").openCursor(); c.onsuccess = () => { const cur = c.result; if (cur) { out.push(cur.value); cur.continue(); } }; t.oncomplete = () => res(out); t.onerror = () => rej(t.error); });
  return list.map(s => ({ ...s, chunks: [s.json] })).sort((a, b) => b.at < a.at ? -1 : 1);
}
export async function pruneSnapshots(keep = 14) {
  const all = await listSnapshots(), daily = all.filter(s => s.label === "daily"), other = all.filter(s => s.label !== "daily");
  for (const s of [...daily.slice(keep), ...other.slice(5)]) await tx("backups", "readwrite", os => os.delete(s.id));
}

/* ---------- restore: replace everything with a backup's contents ---------- */
export async function restoreFrom(backupObj, onProgress = () => {}) {
  const r = readBackup(backupObj); if (r.error) throw new Error(r.error);
  const N = r.D, all = {};
  for (const m of METAS) if (N[m]) all["meta/" + m] = N[m];
  N.entries.forEach(({ id, ...b }) => all["entries/" + id] = b);
  N.catalog.forEach(({ id, ...b }) => all["items/" + id] = b);
  N.planned.forEach(({ id, ...b }) => all["planned/" + id] = b);
  await new Promise((res, rej) => { const t = idb.transaction("kv", "readwrite"), os = t.objectStore("kv"); os.clear(); for (const [k, v] of Object.entries(all)) os.put(clone(v), k); t.oncomplete = res; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
  loadInto(all); onProgress(1, 1); emit();
  return Object.keys(all).length;
}
