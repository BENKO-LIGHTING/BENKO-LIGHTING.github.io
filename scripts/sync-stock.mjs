// Pulls in-stock / out-of-stock for every catalog SKU from the public stock check on benko.co.il
// and writes stock.json: { t, out: [codes with no stock] }. No quantities and no prices are kept.
// Run: node scripts/sync-stock.mjs   (Node 20+)
import fs from 'node:fs';
import { checkStock } from './stock-lib.mjs';

const BATCH = 200;

const html = fs.readFileSync('index.html', 'utf8');
const a = html.indexOf('DATA='), b = html.indexOf('PRICES=', a);
if (a < 0 || b < 0) throw new Error('DATA block not found in index.html');
const codes = [...new Set([...html.slice(a, b).matchAll(/"c":"(\d{3,7})"/g)].map((m) => m[1]))];
if (codes.length < 500) throw new Error(`only ${codes.length} codes found, refusing to write`);

const stock = await checkStock(codes, BATCH);
const seen = stock.size;
const out = [...stock].filter(([, n]) => !(n > 0)).map(([c]) => c);
if (seen < codes.length * 0.9) throw new Error(`answer covered only ${seen}/${codes.length} codes, refusing to write`);
// The open check answering 0 for nearly everything means it changed, not that the stock is gone.
if (out.length > seen * 0.8) throw new Error(`${out.length}/${seen} codes at 0, not writing`);
out.sort();
fs.writeFileSync('stock.json', JSON.stringify({ t: new Date().toISOString(), out }) + '\n');
console.log(`stock.json: ${seen} codes checked, ${out.length} out of stock`);
