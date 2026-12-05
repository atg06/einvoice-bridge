#!/usr/bin/env node
// einvoice-bridge: read, check and convert e-invoices (Turkish e-Fatura UBL-TR <-> EU Peppol BIS Billing 3.0).
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { read } from '../src/model.js';
import { check } from '../src/check.js';
import { toPeppol, toUblTr, toCsv } from '../src/write.js';

const argv = process.argv.slice(2), flags = new Set(argv.filter((a) => a.startsWith('--')));
const OPTS = ['--to', '--out', '--buyer-ref', '--buyer-endpoint', '--seller-endpoint', '--seller-vkn', '--buyer-vkn', '--profile', '--number', '--tax-office'];
const val = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
if (flags.has('--version')) { console.log(createRequire(import.meta.url)('../package.json').version); process.exit(0); }
const [cmd, file] = argv.filter((a, i) => !a.startsWith('--') && !OPTS.includes(argv[i - 1]));
const usage = () => { console.log(`einvoice-bridge - check and convert e-invoices (Turkish e-Fatura UBL-TR <-> EU Peppol BIS 3)

  einvoice-bridge show    invoice.xml                  what is in it, in plain words
  einvoice-bridge check   invoice.xml                  totals, tax, required fields, IDs
  einvoice-bridge convert fatura.xml --to peppol --buyer-ref PO-7781 --buyer-endpoint 0088:5790000435951
  einvoice-bridge convert peppol.xml --to ubl-tr --seller-vkn 1234567890 --buyer-vkn 9876543217
  einvoice-bridge convert invoice.xml --to json|csv

Options: --out file   --json   --profile TEMELFATURA|TICARIFATURA|IHRACAT   --number ABC2025000000001   --version`); };
if (!cmd || !file || flags.has('--help')) { usage(); process.exit(cmd ? 1 : 0); }
const fmt = { 'ubl-tr': 'Turkish e-Fatura (UBL-TR)', peppol: 'Peppol BIS Billing 3.0', en16931: 'EN 16931 (UBL)', ubl: 'UBL 2.1 invoice', unknown: 'not a UBL invoice' };
let m; try { m = read(fs.readFileSync(file, 'utf8')); } catch (e) { console.error('einvoice-bridge: cannot read ' + file + ': ' + e.message); process.exit(3); }
if (m.format === 'unknown') { console.error(`einvoice-bridge: ${file} is not a UBL invoice or credit note (its root element is <${m.rootName || '?'}>).`); process.exit(3); }
const money = (n) => (n == null ? '?' : (+n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const out = (s) => { if (val('--out')) { fs.writeFileSync(val('--out'), s); console.error('written: ' + val('--out')); } else process.stdout.write(s + '\n'); };

if (cmd === 'show') {
  if (flags.has('--json')) { out(JSON.stringify(m, null, 2)); process.exit(0); }
  const who = (p) => p ? `${p.name || '?'}${p.vkn ? ` (${p.vknScheme} ${p.vkn})` : p.vatId ? ` (${p.vatId})` : ''}${p.address?.city ? ', ' + p.address.city : ''}${p.address?.country ? ' ' + p.address.country : ''}` : '?';
  console.log([`${fmt[m.format]} ${m.kind}${m.profile ? ' · ' + m.profile : ''}`, `Number ${m.id}  ·  date ${m.issueDate}  ·  type ${m.typeCode}  ·  ${m.currency}`, `From: ${who(m.seller)}`, `To:   ${who(m.buyer)}`, '',
    ...m.lines.map((l) => `  ${l.id}. ${l.name}  ${l.qty} ${l.unit || ''} × ${money(l.price)} = ${money(l.net)}${l.vatRate != null ? `  (VAT ${l.vatRate}%)` : ''}`), '',
    ...m.vat.map((v) => `  Tax ${v.rate}% on ${money(v.base)} = ${money(v.amount)}`), `  Total ${money(m.totals?.taxIncl)}  ·  to pay ${money(m.totals?.payable)} ${m.currency}`].join('\n'));
} else if (cmd === 'check') {
  const r = check(m);
  if (flags.has('--json')) out(JSON.stringify(r, null, 2));
  else console.log(`${fmt[m.format]}: ${r.ok ? 'no errors found' : r.errors.length + ' error(s)'}${r.warnings.length ? ', ' + r.warnings.length + ' warning(s)' : ''}` + [...r.errors.map((e) => `\n  ✗ [${e.code}] ${e.msg}`), ...r.warnings.map((w) => `\n  ! [${w.code}] ${w.msg}`)].join('') + '\n\nThese are practical checks, not the official validator. Before sending, use your integrator or the official Peppol / GİB validation.');
  process.exit(r.ok ? 0 : 2);
} else if (cmd === 'convert') {
  const to = val('--to');
  try {
    if (to === 'json') out(JSON.stringify(m, null, 2));
    else if (to === 'csv') out(toCsv(m));
    else if (to === 'peppol') { const x = toPeppol(m, { buyerRef: val('--buyer-ref'), buyerEndpoint: val('--buyer-endpoint'), sellerEndpoint: val('--seller-endpoint') }); const r = check(read(x)); out(x); if (!r.ok) { console.error('Converted, but the result still has problems:\n' + r.errors.map((e) => '  ✗ ' + e.msg).join('\n')); process.exit(2); } }
    else if (to === 'ubl-tr') { const x = toUblTr(m, { sellerVkn: val('--seller-vkn'), buyerVkn: val('--buyer-vkn'), profile: val('--profile'), number: val('--number'), taxOffice: val('--tax-office') }); out(x); console.error('This is a DRAFT e-Fatura: your e-Fatura integrator (özel entegratör) or GİB portal must sign and send it. Check the invoice number series.'); }
    else { usage(); process.exit(1); }
  } catch (e) { if (e.code === 'CONVERT') { console.error('einvoice-bridge: ' + e.message); process.exit(2); } throw e; }
} else { usage(); process.exit(1); }
