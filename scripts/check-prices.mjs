// One-off check, changes nothing on the site: signs in to benko.co.il and compares the prices that
// account sees with the store prices in s/p.json. The report is encrypted with the public key in
// scripts/report-key.pub (its private half is not in this repository) and written to
// reports/price-check.enc.json, because this repository and its Actions logs are public.
import fs from 'node:fs';
import { webcrypto as wc } from 'node:crypto';
import { openBenko } from './benko-session.mjs';

const hex = (process.env.BK_KEY || '').trim().toLowerCase();
if (!/^[0-9a-f]{64}$/.test(hex)) throw new Error('BK_KEY missing');
const b64 = (u) => Buffer.from(u).toString('base64'), unb64 = (s) => Buffer.from(s, 'base64');

const e = JSON.parse(fs.readFileSync('s/p.json', 'utf8'));
const k = await wc.subtle.importKey('raw', Buffer.from(hex, 'hex'), 'AES-GCM', false, ['decrypt']);
const ours = JSON.parse(new TextDecoder().decode(await wc.subtle.decrypt({ name: 'AES-GCM', iv: unb64(e.iv) }, k, unb64(e.ct))));
const codes = Object.keys(ours);

const s = await openBenko();
let site;
try { site = await s.stockAndPrice(codes); } finally { await s.close(); }

const rows = codes.map((c) => { const x = site.get(c) || {}; return [c, ours[c], x.ex ?? null, x.inc ?? null, x.pl ?? null, x.stock ?? null]; });
const withPrice = rows.filter((r) => r[2] > 0);
const same = withPrice.filter((r) => Math.abs(r[2] - r[1]) < 0.6).length;
const report = { at: new Date().toISOString(), who: s.who, total: codes.length, withPrice: withPrice.length, same,
  cols: ['code', 'ours', 'siteEx', 'siteInc', 'sitePl', 'stock'], rows };

// hybrid: random AES key for the report, wrapped with the RSA public key
const pub = await wc.subtle.importKey('spki', unb64(fs.readFileSync('scripts/report-key.pub', 'utf8').replace(/-----[^-]+-----|\s/g, '')), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']);
const ak = await wc.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
const iv = wc.getRandomValues(new Uint8Array(12));
const ct = await wc.subtle.encrypt({ name: 'AES-GCM', iv }, ak, new TextEncoder().encode(JSON.stringify(report)));
const wk = await wc.subtle.encrypt({ name: 'RSA-OAEP' }, pub, await wc.subtle.exportKey('raw', ak));
fs.mkdirSync('reports', { recursive: true });
fs.writeFileSync('reports/price-check.enc.json', JSON.stringify({ wk: b64(wk), iv: b64(iv), ct: b64(ct) }));
console.log(`price check: signed in (group ${s.who.group || '?'}) · ${codes.length} codes · ${withPrice.length} with a price · ${same} identical to ours`);
