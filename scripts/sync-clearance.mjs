// Updates the stock of every clearance item from the public stock check on benko.co.il.
// The clearance list is encrypted (prices and discounts), so this needs both keys:
//   BK_KEY  = the store-link key (#k-…)        → s/c.json
//   BK_CKEY = the clearance-link key (#c-…)    → s/c2.json
// Only the stock field (s) changes; items at 0 stay in the file and the page hides them,
// so an item that comes back into stock reappears by itself.
// Logs print counts only: this repository and its Actions logs are public.
import fs from 'node:fs';
import { checkStock } from './stock-lib.mjs';

const hex = (name) => {
  const v = (process.env[name] || '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(v)) throw new Error(`${name} is missing or not 64 hex characters`);
  return v;
};
const b64 = { from: (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)), to: (u) => btoa(String.fromCharCode(...u)) };
const key = (h, use) => crypto.subtle.importKey('raw', Uint8Array.from(h.match(/../g).map((x) => parseInt(x, 16))), 'AES-GCM', false, [use]);

async function open(path, h) {
  const e = JSON.parse(fs.readFileSync(path, 'utf8'));
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64.from(e.iv) }, await key(h, 'decrypt'), b64.from(e.ct));
  return { v: e.v, data: JSON.parse(new TextDecoder().decode(pt)) };
}
async function seal(path, h, v, data) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(h, 'encrypt'), new TextEncoder().encode(JSON.stringify(data))));
  let s = '';
  for (let i = 0; i < ct.length; i += 0x8000) s += String.fromCharCode(...ct.subarray(i, i + 0x8000));
  fs.writeFileSync(path, JSON.stringify({ v, iv: b64.to(iv), ct: btoa(s) }));
}

const K = hex('BK_KEY'), KC = hex('BK_CKEY');
const a = await open('s/c.json', K), b = await open('s/c2.json', KC);
if (!Array.isArray(a.data) || !a.data.length) throw new Error('s/c.json: no items');

const stock = await checkStock([...new Set(a.data.map((x) => String(x.c)))]);
// Items without an answer keep their last stock; too few answers means something is wrong.
if (stock.size < a.data.length * 0.5) throw new Error(`answer covered only ${stock.size}/${a.data.length} items, not writing`);
if (stock.size < a.data.length) console.log(`clearance: ${a.data.length - stock.size} items without an answer keep their last stock`);

let changed = 0;
const upd = (items) => items.forEach((x) => {
  const n = stock.get(String(x.c));
  if (n == null) return;
  const s = Math.max(0, Math.floor(n));
  if (x.s !== s) { x.s = s; changed++; }
});
upd(a.data); upd(b.data);

const shown = a.data.filter((x) => x.s > 0).length;
// An unknown code answers 0 too, so a mass "0" means a mismatch, not a sell-out: keep the old file.
if (shown < a.data.length * 0.25) throw new Error(`only ${shown}/${a.data.length} items would stay visible, not writing`);
if (!changed) { console.log(`clearance: no change · ${shown}/${a.data.length} items shown`); process.exit(0); }
await seal('s/c.json', K, a.v, a.data);
await seal('s/c2.json', KC, b.v, b.data);
console.log(`clearance: ${changed} stock values updated · ${shown}/${a.data.length} items shown (the rest are at 0 and hidden)`);
