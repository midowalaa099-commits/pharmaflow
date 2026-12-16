// Drives the real program the way a pharmacist would: first run, scanner, sale, delivery, return, purchase, closing, restart.
// Run with a packaged program: APP="C:\\...\\PharmaFlow.exe" node test/e2e.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright-core';

const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const data = mkdtempSync(join(tmpdir(), 'pharmaflow-e2e-'));
const start = async () => {
  const app = await _electron.launch({
    executablePath: process.env.APP || createRequire(import.meta.url)('electron'), args: process.env.APP ? [] : [resolve('.')],
    env: { ...process.env, PHARMAFLOW_DATA: data },
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  if (shots) await page.setViewportSize({ width: 1366, height: 705 });
  page.on('pageerror', (e) => { console.error('PAGE ERROR', e); process.exitCode = 1; });
  page.on('console', (m) => { if (m.type() === 'error') { console.error('CONSOLE', m.text()); process.exitCode = 1; } });
  return { app, page };
};
let { app, page } = await start();
const shot = async (name) => { if (shots) { await page.waitForTimeout(250); await page.screenshot({ path: join(shots, `${name}.png`) }); } };
// Playwright cannot call into Electron 22's main process, so leave the way the pharmacist does: the window's X.
const leave = async () => { const gone = new Promise((r) => app.process().once('exit', r)); await page.close(); await gone; };
// On Windows Playwright starts the program through a shell, so only ending the whole tree really stops it.
const kill = () => (process.platform === 'win32' ? execFileSync('taskkill', ['/pid', String(app.process().pid), '/T', '/F']) : app.process().kill('SIGKILL'));
const button = (name, scope = page) => scope.getByRole('button', { name, exact: true });
const field = (name, scope = page) => scope.getByLabel(name, { exact: true });
const go = (name) => page.getByRole('navigation').getByRole('button', { name, exact: true }).click();
const dialog = () => page.getByRole('dialog').last();
const said = (text) => page.locator('.toast', { hasText: text }).first().waitFor();
const call = (name, input = {}) => page.evaluate(([n, i]) => window.bridge.api(n, i), [name, input]).then((r) => { assert.ok(r.ok, `${name}: ${r.error}`); return r.data; });
/** Types like a USB scanner. `arabic` sends the characters an Arabic keyboard layout would produce for the same keys. */
const scan = (text, { enter = true, arabic = false } = {}) => page.evaluate(([t, e, ar]) => {
  let time = performance.now();
  const send = (init) => {
    const ev = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    Object.defineProperty(ev, 'timeStamp', { value: (time += 8) });
    const el = document.activeElement ?? document.body;
    const go = el.dispatchEvent(ev);
    if (go && init.key.length === 1 && !init.ctrlKey && el instanceof HTMLInputElement) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, el.value + init.key);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
  };
  for (const c of t) {
    if (c === '\x1d') send({ key: ar ? 'د' : ']', code: 'BracketRight', ctrlKey: true });
    else if (/\d/.test(c)) send({ key: c, code: `Digit${c}` });
    else send({ key: ar ? 'ش' : c, code: `Key${c.toUpperCase()}`, shiftKey: c === c.toUpperCase() });
  }
  if (e) send({ key: 'Enter', code: 'Enter' });
}, [text, enter, arabic]);

try {
  // ---- first run ----
  await field('اسم الصيدلية').fill('صيدلية النور');
  await field('التليفون').fill('02 2555 0199');
  await field('العنوان').fill('12 شارع الجمهورية، طنطا');
  await field('اسمك').fill('د. كريم');
  await page.getByLabel('كلمة المرور').fill('1234');
  await field('اكتبها مرة أخرى').fill('1234');
  await shot('01-setup');
  await button('ابدأ').click();
  await page.locator('.recovery-code').waitFor();
  await shot('02-recovery');
  await page.getByLabel('كتبت الكود في مكان آمن').check();
  await button('متابعة').click();
  await page.getByRole('heading', { name: 'أهلًا د. كريم' }).waitFor();
  await shot('03-home-empty');

  // ---- scanner page: Arabic keyboard layout, 2D code with separators ----
  await go('الإعدادات');
  await scan('010622115501234517280630' + '10AB12\x1d' + '21SER99', { arabic: true });
  await page.getByText('6221155012345').waitFor();
  await page.getByText('06/2028').waitFor();
  await page.getByText('AB12').waitFor();
  await shot('04-scanner');

  // ---- first product, by scanning an unknown box ----
  await go('الأصناف');
  await scan('6221155012345');
  let d = dialog();
  await d.getByText('6221155012345').waitFor();
  assert.equal(await field('اسم الصنف كما هو على العلبة', d).inputValue(), '', 'the scan leaves no digits in the form');
  await field('اسم الصنف كما هو على العلبة', d).fill('Panadol Extra 500 mg');
  await d.getByLabel('الاسم بالعربي').fill('بنادول اكسترا');
  await d.getByLabel('المادة الفعالة').fill('Paracetamol');
  await field('عدد الشرائط في العلبة', d).fill('3');
  await field('عدد الأقراص في الشريط', d).fill('10');
  await field('سعر العلبة للجمهور', d).fill('63');
  await d.getByLabel('علبة', { exact: true }).fill('10');
  await d.getByLabel('تاريخ الصلاحية', { exact: true }).fill('6/28');
  await d.getByLabel('نبهني عندما يتبقى').fill('3');
  await shot('05-product-form');
  await button('حفظ', d).click();
  await said('تم حفظ الصنف');

  // The rest of the shelf, entered directly so the screens have something to show.
  const day = (n) => { const t = new Date(); t.setDate(t.getDate() + n); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };
  const add = async (p, stock) => {
    const r = await call('products.save', { strips: 1, pills: 1, minBoxes: 0, controlled: false, barcodes: [], category: 'أدوية', ...p });
    for (const [qty, expiry, boxCost] of stock) await call('stock.opening', { productId: r.id, qty, expiry, boxCost });
    return r;
  };
  await add({ name: 'Augmentin 1 g 14 tab', nameAr: 'اوجمنتين', ingredient: 'Amoxicillin + Clavulanic acid', strips: 2, pills: 7, boxPrice: 14500, shelf: 'أ 1', barcodes: ['6221000000011'] }, [[67, day(40), 11600], [140, day(500), 11600]]);
  await add({ name: 'Hibiotic 1 g 16 tab', ingredient: 'Amoxicillin + Clavulanic acid', strips: 2, pills: 8, boxPrice: 11900, shelf: 'أ 1', minBoxes: 5 }, [[35, day(300), 9500]]);
  await add({ name: 'Concor 5 mg 30 tab', nameAr: 'كونكور', ingredient: 'Bisoprolol', strips: 3, pills: 10, boxPrice: 8400, shelf: 'ب 2' }, [[214, day(420), 6700]]);
  await add({ name: 'Otrivin Adult nasal drops 10 ml', nameAr: 'اوتريفين', ingredient: 'Xylometazoline', boxPrice: 3800, shelf: 'ج 1', barcodes: ['6221000000028'] }, [[14, day(200), 3000]]);
  await add({ name: 'Neurovit 6 amp', strips: 6, pills: 1, boxPrice: 5400, shelf: 'ثلاجة' }, [[22, day(25), 4300]]);
  await add({ name: 'Lyrica 75 mg 14 cap', ingredient: 'Pregabalin', strips: 1, pills: 14, boxPrice: 13200, controlled: true }, [[42, day(600), 10500]]);

  // ---- counter ----
  await go('البيع');
  await field('النقدية في الدرج').fill('500');
  await button('فتح الوردية').click();
  await page.getByText('الفاتورة فارغة').waitFor();
  await scan('6221155012345');
  await page.locator('.line').waitFor();
  await scan('6221000000011', { enter: false });
  await page.locator('.line').nth(1).waitFor();
  assert.equal(await page.locator('.picker-input').inputValue(), '', 'the scan leaves the search box empty');
  await page.locator('.line').nth(0).getByRole('button', { name: 'شريط' }).click();
  await page.locator('.line').nth(0).getByRole('button', { name: 'زيادة' }).click();
  await page.locator('.line').nth(1).getByRole('button', { name: 'قرص' }).click();
  await page.locator('.line').nth(1).getByRole('textbox').fill('3');
  await page.locator('.picker-input').fill('اوجمن');
  await page.locator('.picker-list li').first().waitFor();
  await shot('06-pos-search');
  await page.locator('.picker-input').press('Escape');
  await page.locator('.pay-total .total', { hasText: '73.07' }).waitFor(); // 2 strips of 63/3 + 3 tablets of 145/14
  await page.locator('.notes button').last().click();
  await shot('07-pos');
  await page.keyboard.press('F12');
  await dialog().getByText('تم البيع').waitFor();
  await dialog().locator('.done-change', { hasText: '126.93' }).waitFor();
  await shot('08-done');
  await page.keyboard.press('Enter');
  await page.getByText('الفاتورة فارغة').waitFor();

  // Two customers at once, a delivery order, and a controlled medicine.
  await scan('6221000000028');
  await page.locator('.line').waitFor();
  await page.keyboard.press('F8');
  await page.getByText('الفاتورة فارغة').waitFor();
  await page.locator('.picker-input').fill('lyrica');
  await page.locator('.picker-list li').first().waitFor();
  await page.locator('.picker-input').press('Enter');
  await page.getByLabel('اسم المريض').fill('منى علي');
  await page.getByLabel('اسم الطبيب').fill('د. سامي');
  await page.keyboard.press('F7');
  await page.getByLabel('اسم المستلم').fill('منى علي');
  await page.locator('.pay').getByLabel('التليفون').fill('01012345678');
  await page.locator('.pay').getByLabel('العنوان').fill('8 شارع البحر، الدور 3');
  await page.getByLabel('الطيار').fill('حسن');
  await page.getByLabel('رسوم التوصيل').fill('15');
  await page.locator('.pay-total .total', { hasText: '147.00' }).waitFor();
  await shot('09-delivery');
  await button('تسجيل الطلب F12').click();
  await dialog().getByText('تم تسجيل الطلب').waitFor();
  await button('بيع جديد', dialog()).click();
  await page.locator('.line', { hasText: 'Otrivin' }).waitFor();

  // ---- a power cut: the waiting invoice must still be there ----
  await page.waitForTimeout(500);
  kill();
  await new Promise((r) => setTimeout(r, 1500));
  ({ app, page } = await start());
  await page.getByLabel('كلمة المرور').fill('0000');
  await button('دخول').click();
  await said('كلمة المرور غير صحيحة');
  await shot('10-login');
  await page.getByLabel('كلمة المرور').fill('1234');
  await button('دخول').click();
  await page.getByRole('heading', { name: 'أهلًا د. كريم' }).waitFor();
  await shot('11-home');
  await go('البيع');
  await page.locator('.line', { hasText: 'Otrivin' }).waitFor();
  // Credit sale to a new customer.
  await page.keyboard.press('F6');
  await page.getByRole('combobox', { name: 'اسم العميل أو تليفونه' }).fill('أستاذ فؤاد');
  await button('عميل جديد').click();
  await button('حفظ', dialog()).click();
  await page.locator('.chosen', { hasText: 'أستاذ فؤاد' }).waitFor();
  await page.keyboard.press('F12');
  await dialog().getByText('تم البيع').waitFor();
  await page.keyboard.press('Enter');

  // ---- collect the delivery, return one strip ----
  await go('التوصيل');
  await shot('12-delivery-list');
  await button('استلمت المبلغ').click();
  await said('تم تسجيل التحصيل نقدًا');
  await go('الفواتير والمرتجعات');
  await page.locator('tbody tr').last().click();
  await button('مرتجع', dialog()).click();
  await dialog().getByLabel('شريط').first().fill('1');
  await dialog().locator('.total', { hasText: '21.00' }).waitFor();
  await shot('13-return');
  await button('تسجيل المرتجع', dialog()).click();
  await said('تم تسجيل المرتجع');
  await shot('14-sale-card');
  await button('إغلاق', dialog()).click();

  // ---- purchase with a distributor discount and a bonus box, dated by the 2D code ----
  await go('المشتريات');
  await button('فاتورة شراء').click();
  await button('مورد جديد').click();
  await field('الاسم', dialog()).fill('المتحدة للصيادلة');
  await button('حفظ', dialog()).click();
  await page.getByLabel('رقم الفاتورة').fill('A-1001');
  // Day first whatever the Windows region is, and the calendar still sets it.
  const [y, m] = day(0).split('-');
  const date = page.locator('.date');
  await date.locator('input').fill(`${y}-${m}-01`);
  assert.equal(await date.locator('.num').innerText(), `01/${m}/${y}`);
  await date.locator('input').fill(day(0));
  await date.getByRole('button').click(); // a calendar that cannot open is reported as a page error
  await page.keyboard.press('Escape');
  await scan('0106221155012345' + '17290331' + '10LOT7');
  const row = page.locator('.entry tbody tr').first();
  await row.waitFor();
  assert.ok(await row.getByLabel('علب').evaluate((el) => el === document.activeElement), 'the cursor is in the boxes field as soon as the row appears, never later while something else is being typed');
  assert.equal(await row.getByLabel('الصلاحية').inputValue(), '03/29');
  await row.getByLabel('علب').fill('20');
  await row.getByLabel('بونص').fill('2');
  await row.getByLabel('سعر الجمهور').fill('66');
  await row.getByLabel('خصم %').fill('22.5');
  await page.locator('.purchase-sum .total', { hasText: '1,023.00' }).waitFor();
  await page.getByLabel('المدفوع الآن').fill('500');
  await shot('15-purchase');
  await button('حفظ الفاتورة').click();
  await said('تم حفظ الفاتورة');
  await shot('16-purchases');

  // ---- every other screen ----
  for (const [name, file] of [['الموردون', '17-suppliers'], ['العملاء والآجل', '18-customers'], ['الأصناف', '19-products'], ['النواقص', '20-shortages'], ['الجرد والصلاحية', '21-stock'], ['الخزينة والورديات', '22-cash'], ['التقارير', '23-reports']]) { await go(name); await page.waitForTimeout(250); await shot(file); }
  for (const [name, file] of [['حركة الأصناف', '24-report-products'], ['رأس المال', '25-capital'], ['دفتر الجدول', '26-controlled']]) { await button(name).click(); await shot(file); }
  await go('الأصناف');
  await page.locator('tbody tr', { hasText: 'Augmentin' }).click();
  await dialog().getByText('حركة الصنف').waitFor();
  await shot('27-product-card');
  await page.keyboard.press('Escape');
  await go('الإعدادات');
  for (const [name, file] of [['النسخ الاحتياطي', '28-backup'], ['بيانات الصيدلية', '29-general'], ['الطابعات', '30-printers'], ['المستخدمون', '31-users'], ['سجل التعديلات', '32-log']]) { await button(name).click(); await shot(file); }

  // ---- closing: 500 + 73.07 + 147 - 21 ----
  await button('إغلاق الوردية').click();
  await field('النقدية الموجودة في الدرج', dialog()).fill('690');
  await shot('33-close');
  await button('إغلاق الوردية', dialog()).click();
  await dialog().getByText('عجز').waitFor();
  await dialog().getByText('699.07').waitFor();
  await dialog().getByText('9.07').last().waitFor();
  await button('تم', dialog()).click();

  if (shots) {
    await page.setViewportSize({ width: 1024, height: 705 });
    await call('shift.open', { opening: 69000 });
    await go('البيع');
    for (const s of ['6221155012345', '6221000000011', '6221000000028']) { await scan(s); await page.waitForTimeout(200); }
    await shot('34-small-pos');
    await go('الأصناف');
    await shot('35-small-products');
  }

  // ---- leaving makes a backup, and the program opens again ----
  await leave();
  assert.ok(readdirSync(join(data, 'backups')).some((f) => /^pharmaflow-.*\.db$/.test(f)), 'closing made a backup');
  ({ app, page } = await start());
  await page.getByRole('heading', { name: 'صيدلية النور' }).waitFor();
  await leave();
  assert.equal(existsSync(join(data, 'errors.log')), false, 'nothing was logged as an error');
  console.log('e2e passed');
} catch (e) {
  if (shots) await page.screenshot({ path: join(shots, 'failed.png') }).catch(() => {});
  console.error(e);
  process.exitCode = 1;
  try { kill(); } catch { /* it may have closed already */ }
  await new Promise((r) => setTimeout(r, 1500));
}
rmSync(data, { recursive: true, force: true, maxRetries: 5 });
