// Pulls in-stock / out-of-stock for every catalog SKU from the public stock check on benko.co.il
// and writes stock.json: { t, out: [codes with no stock] }. No quantities and no prices are kept.
// Run: node scripts/sync-stock.mjs   (Node 20+)
import fs from 'node:fs';

const URL_STOCK = 'https://www.benko.co.il/bsmart/BSmartFreeHTMLs/BSmartFreeAJX.aspx?Action=GetStockAndPriceJson&userPriceModel=0';
const BATCH = 200;

const html = fs.readFileSync('index.html', 'utf8');
const a = html.indexOf('DATA='), b = html.indexOf('PRICES=', a);
if (a < 0 || b < 0) throw new Error('DATA block not found in index.html');
const codes = [...new Set([...html.slice(a, b).matchAll(/"c":"(\d{3,7})"/g)].map((m) => m[1]))];
if (codes.length < 500) throw new Error(`only ${codes.length} codes found, refusing to write`);

async function check(batch, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(URL_STOCK, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8', 'x-requested-with': 'XMLHttpRequest', referer: 'https://www.benko.co.il/' },
        body: 'prodid=' + encodeURIComponent(batch.join(';')),
        signal: AbortSignal.timeout(60000),
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = JSON.parse((await r.text()).replace(/<div.*?>.*?<\/div>/gis, ''));
      if (j.StockStatus !== 0 || !Array.isArray(j.StockList)) throw new Error('stock check failed: ' + j.StockMsg);
      return j.ProductsIDList.map((c, k) => [String(c), j.StockList[k]]);
    } catch (e) {
      if (i >= tries) throw e;
      await new Promise((res) => setTimeout(res, 3000 * i));
    }
  }
}

const out = [];
let seen = 0;
for (let i = 0; i < codes.length; i += BATCH) {
  for (const [c, n] of await check(codes.slice(i, i + BATCH))) { seen++; if (!(n > 0)) out.push(c); }
}
if (seen < codes.length * 0.9) throw new Error(`answer covered only ${seen}/${codes.length} codes, refusing to write`);
out.sort();
fs.writeFileSync('stock.json', JSON.stringify({ t: new Date().toISOString(), out }) + '\n');
console.log(`stock.json: ${seen} codes checked, ${out.length} out of stock`);
