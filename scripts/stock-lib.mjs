// The public stock check on benko.co.il (the same request the Benko site makes for its product pages).
const URL_STOCK = 'https://www.benko.co.il/bsmart/BSmartFreeHTMLs/BSmartFreeAJX.aspx?Action=GetStockAndPriceJson&userPriceModel=0';

async function batchCheck(batch, tries = 3) {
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
      return j.ProductsIDList.map((c, k) => [String(c), +j.StockList[k]]);
    } catch (e) {
      if (i >= tries) throw e;
      await new Promise((res) => setTimeout(res, 3000 * i));
    }
  }
}

/**
 * codes → Map(code → quantity in stock).
 * STOCK_VIA_LOGIN=1 asks as the signed-in account (BENKO_USER / BENKO_PASS) instead of the open check;
 * the workflow switches to it by itself when the open check fails. Only stock is taken either way.
 */
export async function checkStock(codes, size = 200) {
  if (process.env.STOCK_VIA_LOGIN === '1') {
    const { openBenko } = await import('./benko-session.mjs');
    const s = await openBenko();
    try {
      const all = await s.stockAndPrice(codes, { model: 0 });
      console.log('stock: asked as the signed-in account');
      return new Map([...all].filter(([, x]) => Number.isFinite(x.stock)).map(([c, x]) => [c, x.stock]));
    } finally { await s.close(); }
  }
  const m = new Map();
  for (let i = 0; i < codes.length; i += size) for (const [c, n] of await batchCheck(codes.slice(i, i + size))) if (Number.isFinite(n)) m.set(c, n);
  return m;
}
