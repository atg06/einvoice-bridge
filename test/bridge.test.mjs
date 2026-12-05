import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { read } from '../src/model.js';
import { check, tcknOk, vknOk } from '../src/check.js';
import { toPeppol, toUblTr, toCsv } from '../src/write.js';

const TR = fs.readFileSync(new URL('../examples/ubl-tr-satis.xml', import.meta.url), 'utf8');
test('reads a Turkish e-Fatura and finds no errors in a correct one', () => {
  const m = read(TR);
  assert.equal(m.format, 'ubl-tr'); assert.equal(m.id, 'ABC2025000000123'); assert.equal(m.seller.vkn, '2037637860'); assert.equal(m.seller.name, 'Örnek Tekstil A.Ş.');
  assert.equal(m.lines.length, 2); assert.equal(m.lines[0].vatRate, 20); assert.equal(m.totals.payable, 2040);
  const r = check(m); assert.deepEqual(r.errors, []); assert.deepEqual(r.warnings, []);
});
test('catches wrong totals, wrong tax and a bad ETTN in plain words', () => {
  const bad = TR.replace('<cbc:PayableAmount currencyID="EUR">2040.00', '<cbc:PayableAmount currencyID="EUR">2400.00').replace('<cbc:TaxAmount currencyID="EUR">340.00</cbc:TaxAmount><cac:TaxSubtotal>', '<cbc:TaxAmount currencyID="EUR">340.00</cbc:TaxAmount><cac:TaxSubtotal>').replace('<cbc:TaxAmount currencyID="EUR">340.00</cbc:TaxAmount><cbc:Percent>', '<cbc:TaxAmount currencyID="EUR">304.00</cbc:TaxAmount><cbc:Percent>').replace('3f2a9c1e-6b7d', 'x');
  const r = check(read(bad)), codes = r.errors.map((e) => e.code);
  for (const c of ['BR-CO-16', 'BR-CO-17', 'BR-CO-14', 'TR-UUID']) assert.ok(codes.includes(c), c + ' in ' + codes);
  assert.match(r.errors.find((e) => e.code === 'BR-CO-17').msg, /Tax at 20% on 1700.00 should be 340.00, but it says 304.00/);
});
test('UBL-TR -> Peppol BIS 3 passes the Peppol checks; missing buyer data is asked for, not invented', () => {
  const m = read(TR);
  assert.throws(() => toPeppol(m, { buyerRef: 'PO-7781' }), /buyer electronic address/);
  const x = toPeppol(m, { buyerRef: 'PO-7781', buyerEndpoint: '0088:5790000435951' }), p = read(x);
  assert.equal(p.format, 'peppol'); assert.equal(p.typeCode, '380'); assert.equal(p.seller.endpoint.scheme, '9952'); assert.equal(p.seller.vatId, 'TR2037637860'); assert.equal(p.vat[0].cat, 'S');
  assert.equal(p.totals.payable, 2040); assert.equal(p.lines[1].vatRate, 20);
  const r = check(p); assert.deepEqual(r.errors, [], JSON.stringify(r.errors));
  assert.throws(() => toPeppol(read(TR.replace('>SATIS<', '>TEVKIFAT<')), { buyerRef: 'x', buyerEndpoint: '0088:1' }), /cannot be converted yet/);
});
test('Peppol -> UBL-TR draft keeps the money right and needs VKNs', () => {
  const p = read(toPeppol(read(TR), { buyerRef: 'PO-7781', buyerEndpoint: '0088:5790000435951' }));
  assert.throws(() => toUblTr(p, {}), /seller VKN/);
  const t = read(toUblTr(p, { sellerVkn: '2037637860', buyerVkn: '10000000146', number: 'ABC2025000000124' }));
  assert.equal(t.format, 'ubl-tr'); assert.equal(t.buyer.vknScheme, 'TCKN'); assert.equal(t.totals.payable, 2040); assert.equal(t.vat[0].taxCode, '0015');
  assert.deepEqual(check(t).errors, []);
  assert.match(toCsv(t), /ABC2025000000124,2025-03-14,Örnek Tekstil A\.Ş\.,2037637860/);
});
test('TCKN and VKN checksums', () => {
  assert.equal(tcknOk('10000000146'), true); assert.equal(tcknOk('10000000147'), false); assert.equal(tcknOk('01234567890'), false);
  for (const v of ['3973535717', '2037637860', '2823097943', '2012460224']) assert.equal(vknOk(v), true, v); assert.equal(vknOk('3973535718'), false);
});
test('taxes other than KDV (for example ÖTV) are refused, not turned into Peppol VAT', () => {
  const otv = '<cac:TaxSubtotal><cbc:TaxableAmount currencyID="EUR">1700.00</cbc:TaxableAmount><cbc:TaxAmount currencyID="EUR">17.00</cbc:TaxAmount><cbc:Percent>1</cbc:Percent><cac:TaxCategory><cac:TaxScheme><cbc:Name>ÖTV</cbc:Name><cbc:TaxTypeCode>0071</cbc:TaxTypeCode></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal></cac:TaxTotal>';
  const m = read(TR.replace(/<\/cac:TaxSubtotal>\s*<\/cac:TaxTotal>/, '</cac:TaxSubtotal>' + otv));   // add ÖTV to the document-level tax total
  assert.equal(m.vat.length, 2);
  assert.throws(() => toPeppol(m, { buyerRef: 'PO-7781', buyerEndpoint: '0088:5790000435951' }), (e) => e.code === 'CONVERT' && /0071/.test(e.message));
});
test('an invoice without a totals block gives a plain conversion error, not a crash', () => {
  const m = read(TR); m.totals = null;
  assert.throws(() => toPeppol(m, { buyerRef: 'PO-7781', buyerEndpoint: '0088:5790000435951' }), (e) => e.code === 'CONVERT' && /LegalMonetaryTotal/.test(e.message));
  const p = read(toPeppol(read(TR), { buyerRef: 'PO-7781', buyerEndpoint: '0088:5790000435951' })); p.totals = null;
  assert.throws(() => toUblTr(p, { sellerVkn: '2037637860', buyerVkn: '10000000146' }), (e) => e.code === 'CONVERT' && /LegalMonetaryTotal/.test(e.message));
});
test('a line discount (iskonto) is carried to Peppol and back, so the lines still add up', () => {
  const disc = '<cac:AllowanceCharge><cbc:ChargeIndicator>false</cbc:ChargeIndicator><cbc:MultiplierFactorNumeric>0.1</cbc:MultiplierFactorNumeric><cbc:Amount currencyID="EUR">120.00</cbc:Amount><cbc:BaseAmount currencyID="EUR">1200.00</cbc:BaseAmount></cac:AllowanceCharge>';
  const tr = TR.replace('<cbc:LineExtensionAmount currencyID="EUR">1200.00</cbc:LineExtensionAmount>', '<cbc:LineExtensionAmount currencyID="EUR">1080.00</cbc:LineExtensionAmount>' + disc)
    .replace(/240\.00/g, '216.00').replace(/1200\.00<\/cbc:TaxableAmount>/, '1080.00</cbc:TaxableAmount>')
    .replace(/1700\.00/g, '1580.00').replace(/340\.00/g, '316.00').replace(/2040\.00/g, '1896.00');
  const m = read(tr); assert.equal(m.lines[0].allowance, 120); assert.deepEqual(check(m).errors, []); assert.deepEqual(check(m).warnings, []);
  const p = read(toPeppol(m, { buyerRef: 'PO-7781', buyerEndpoint: '0088:5790000435951' }));
  assert.equal(p.lines[0].allowance, 120); assert.deepEqual(check(p).errors, []); assert.deepEqual(check(p).warnings, [], JSON.stringify(check(p).warnings));
  const t = read(toUblTr(p, { sellerVkn: '2037637860', buyerVkn: '3973535717', number: 'ABC2025000000124' }));
  assert.equal(t.lines[0].allowance, 120); assert.deepEqual(check(t).warnings, []);
  const broken = read(tr.replace('<cbc:Amount currencyID="EUR">120.00', '<cbc:Amount currencyID="EUR">20.00'));   // 100 × 12 − 20 is not 1080
  assert.throws(() => toPeppol(broken, { buyerRef: 'x', buyerEndpoint: '0088:1' }), (e) => e.code === 'CONVERT' && /Line 1/.test(e.message));
});
test('the CLI says plainly when a file is not an invoice', async () => {
  const { spawnSync } = await import('node:child_process'), { fileURLToPath } = await import('node:url'), os = await import('node:os'), path = await import('node:path');
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'eb-')), 'order.xml'); fs.writeFileSync(f, '<Order><ID>1</ID></Order>');
  const p = spawnSync(process.execPath, [fileURLToPath(new URL('../bin/einvoice-bridge.js', import.meta.url)), 'check', f], { encoding: 'utf8' });
  assert.equal(p.status, 3); assert.match(p.stderr, /not a UBL invoice or credit note \(its root element is <Order>\)/);
});
