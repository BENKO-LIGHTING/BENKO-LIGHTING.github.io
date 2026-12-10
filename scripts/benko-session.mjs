// Signs in to benko.co.il with BENKO_USER / BENKO_PASS (GitHub secrets) and asks the site's own
// stock-and-price check from inside the signed-in page, so the answer is what that account sees.
// Needs Playwright with Chromium (the workflow installs it). Never logs a price, a code or the login.
import { chromium } from 'playwright';

const SITE = 'https://www.benko.co.il';

export async function openBenko() {
  const user = (process.env.BENKO_USER || '').trim(), pass = process.env.BENKO_PASS || '';
  if (!user || !pass) throw new Error('BENKO_USER / BENKO_PASS are not set');
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.route(/googletagmanager|cloudflareinsights|google-analytics|facebook/, (r) => r.abort());
  await page.goto(`${SITE}/loginpage`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.fill('#unameInput', user);
  await page.fill('#upassInput', pass);
  await Promise.all([page.waitForNavigation({ timeout: 60000 }).catch(() => {}), page.click('#login-btn')]);
  await page.waitForLoadState('domcontentloaded');
  const who = await page.evaluate(() => ({
    login: typeof myLogin !== 'undefined' ? String(myLogin) : (document.getElementById('userStatus') || {}).value || '0',
    group: typeof myGroup !== 'undefined' ? String(myGroup) : (document.getElementById('bsgroup') || {}).value || '',
  }));
  if (!who.login || who.login === '0') { await browser.close(); throw new Error('login failed: check BENKO_USER / BENKO_PASS'); }

  /** codes → Map(code → { stock, ex, inc }) as this account sees them (ex = before VAT). */
  const ask = (batch, model) => page.evaluate(async ([batch, model]) => {
    const r = await fetch('/bsmart/BSmartFreeHTMLs/BSmartFreeAJX.aspx?Action=GetStockAndPriceJson&userPriceModel=' + model, {
      method: 'POST', credentials: 'include',
      headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8', 'x-requested-with': 'XMLHttpRequest' },
      body: 'prodid=' + encodeURIComponent(batch.join(';')),
    });
    const t = await r.text();
    try { return JSON.parse(t.replace(/<div.*?>.*?<\/div>/gis, '')); } catch (_) { return { ERROR: `HTTP ${r.status}, not JSON (${t.length} chars, starts ${JSON.stringify(t.slice(0, 40))})` }; }
  }, [batch, model]);

  /** codes → Map(code → { stock, ex, inc, pl }) as this account sees them (ex = before VAT). model 0 = stock without the account's price lookup. */
  async function stockAndPrice(codes, { size = 100, model = 1 } = {}) {
    const out = new Map();
    let failed = 0, lastErr = '';
    const run = async (batch) => {
      const j = await ask(batch, model);
      if (!j.ERROR && Array.isArray(j.ProductsIDList)) {
        j.ProductsIDList.forEach((c, k) => out.set(String(c), { stock: +(j.StockList || [])[k], ex: +(j.PriceWithOutTaxList || [])[k], inc: +(j.PriceWithTaxList || [])[k], pl: +(j.PlPrcList || [])[k] }));
        return;
      }
      lastErr = String(j.ERROR || 'no list').slice(0, 200);
      if (batch.length > 1) { const h = Math.ceil(batch.length / 2); await run(batch.slice(0, h)); await run(batch.slice(h)); }
      else failed++;
    };
    for (let i = 0; i < codes.length; i += size) await run(codes.slice(i, i + size));
    if (failed) console.log(`price check: ${failed} codes answered with an error (last: ${lastErr})`);
    if (!out.size) throw new Error('price check failed: ' + lastErr);
    return out;
  }
  return { who, stockAndPrice, close: () => browser.close() };
}
