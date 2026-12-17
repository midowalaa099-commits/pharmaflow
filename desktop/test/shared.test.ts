import assert from 'node:assert/strict';
import test from 'node:test';
import { ean13Svg, internalBarcode, parseScan } from '../src/shared/gs1';
import { normalize, parseEgp, parseExpiry, priceOf, qtyText, splitQty, unitsOf } from '../src/shared/units';

const GS = '\x1d';

test('plain barcodes and their leading-zero variants are one product', () => {
  assert.equal(parseScan('6221155012345').code, '6221155012345');
  assert.equal(parseScan('06221155012345').code, '6221155012345');
  assert.equal(parseScan('036000291452').code, '0036000291452');
});

test('GS1 DataMatrix with separators gives product, expiry and lot in any order', () => {
  const want = { code: '6221155012345', expiry: '2028-06-30', lot: 'AB12' };
  assert.deepEqual(parseScan(`010622115501234517280600` + `10AB12${GS}21SER99`), want);
  assert.deepEqual(parseScan(`]d20106221155012345` + `21SER99${GS}10AB12${GS}17280630`), want);
  assert.deepEqual(parseScan(`${GS}0106221155012345` + `10AB12${GS}21SER99${GS}172806` + '00'), want);
});

test('a scanner that drops the separators never yields an invented lot or expiry', () => {
  assert.deepEqual(parseScan('0106221155012345' + '17280630' + '10AB1221SER99'), { code: '6221155012345', expiry: '2028-06-30', lot: null });
  assert.deepEqual(parseScan('0106221155012345' + '21SER17280630'), { code: '6221155012345', expiry: null, lot: null });
  assert.equal(parseScan('0106221155012345' + '17281399').expiry, null);
  assert.equal(parseScan('0106221155012345' + '17280231').expiry, null);
});

test('in-store barcodes have a valid check digit and draw 95 modules', () => {
  const code = internalBarcode(42);
  assert.equal(code.length, 13);
  const sum = [...code].reduce((a, d, i) => a + Number(d) * (i % 2 ? 3 : 1), 0);
  assert.equal(sum % 10, 0);
  const bars = [...ean13Svg('4006381333931').matchAll(/x="(\d+)"/g)].map((m) => Number(m[1]) - 9);
  const bits = Array.from({ length: 95 }, (_, i) => (bars.includes(i) ? '1' : '0')).join('');
  // Published reference encoding of 4006381333931.
  assert.equal(bits, '10100011010100111010111101111010001001011001101010100001010000101000010111010010000101100110101');
});

test('expiry, money and Arabic digits as people type them', () => {
  assert.equal(parseExpiry('2/28'), '2028-02-29');
  assert.equal(parseExpiry('٠٣/٢٠٢٧'), '2027-03-31');
  assert.equal(parseExpiry('0327'), '2027-03-31');
  for (const bad of ['13/27', '0/27', '27', 'abc', '']) assert.equal(parseExpiry(bad), null);
  assert.equal(parseEgp('١٢٫٥'), 1250);
  assert.equal(parseEgp('1,200.05'), 120005);
  for (const bad of ['', '1.234', '-5', '.', '1e5']) assert.equal(parseEgp(bad), null);
  assert.equal(normalize('أوجمنتين  ١جم'), normalize('اوجمنتين 1جم'));
});

test('box, strip and pill arithmetic', () => {
  const p = { strips: 3, pills: 10 };
  assert.deepEqual(splitQty(47, p), { box: 1, strip: 1, pill: 7 });
  assert.equal(qtyText(47, p), '1 علبة و1 شريط و7 قرص');
  assert.equal(priceOf(30, 10000, p), 10000);
  assert.equal(priceOf(10, 10000, p), 3333);
  assert.deepEqual(unitsOf({ strips: 1, pills: 1 }), ['box']);
  assert.deepEqual(unitsOf({ strips: 5, pills: 1 }), ['box', 'strip']);
});
