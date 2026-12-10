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
  async function stockAndPrice(codes, size = 200) {
    const out = new Map();
    for (let i = 0; i < codes.length; i += size) {
      const j = await page.evaluate(async (batch) => {
        const r = await fetch('/bsmart/BSmartFreeHTMLs/BSmartFreeAJX.aspx?Action=GetStockAndPriceJson&userPriceModel=1', {
          method: 'POST', credentials: 'include',
          headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8', 'x-requested-with': 'XMLHttpRequest' },
          body: 'prodid=' + encodeURIComponent(batch.join(';')),
        });
        return JSON.parse((await r.text()).replace(/<div.*?>.*?<\/div>/gis, ''));
      }, codes.slice(i, i + size));
      if (j.ERROR || !Array.isArray(j.ProductsIDList)) throw new Error('price check failed');
      j.ProductsIDList.forEach((c, k) => out.set(String(c), { stock: +j.StockList[k], ex: +j.PriceWithOutTaxList[k], inc: +j.PriceWithTaxList[k], pl: +(j.PlPrcList || [])[k] }));
    }
    return out;
  }
  return { who, stockAndPrice, close: () => browser.close() };
}
