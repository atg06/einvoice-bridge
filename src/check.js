// Plain-language checks. A practical subset of EN 16931 / Peppol BIS 3 and GİB UBL-TR rules, NOT the official Schematron.
export const TR_PROFILES = ['TEMELFATURA', 'TICARIFATURA', 'IHRACAT', 'YOLCUBERABERFATURA', 'EARSIVFATURA', 'KAMU', 'HKS', 'ENERJI', 'ILAC_TIBBICIHAZ', 'YATIRIMTESVIK', 'IDIS'];
export const TR_TYPES = ['SATIS', 'IADE', 'TEVKIFAT', 'TEVKIFATIADE', 'ISTISNA', 'OZELMATRAH', 'IHRACKAYITLI', 'SGK', 'KOMISYONCU', 'HKSSATIS', 'HKSKOMISYONCU', 'KONAKLAMAVERGISI', 'TEKNOLOJIDESTEK', 'YTBSATIS', 'YTBISTISNA', 'YTBIADE', 'YTBTEVKIFAT', 'YTBTEVKIFATIADE'];
const PEPPOL_TYPES = ['380', '383', '384', '386', '389', '751', '82', '80', '84', '102', '218', '219', '326', '331', '382', '385', '387', '388', '390', '393', '394', '395', '456', '457', '527', '575', '623', '633', '780', '935', '381'];

export function tcknOk(s) {
  if (!/^[1-9]\d{10}$/.test(s || '')) return false; const d = [...s].map(Number);
  const d10 = (((d[0] + d[2] + d[4] + d[6] + d[8]) * 7 - (d[1] + d[3] + d[5] + d[7])) % 10 + 10) % 10;
  return d10 === d[9] && d.slice(0, 10).reduce((a, b) => a + b, 0) % 10 === d[10];
}
export function vknOk(s) {
  if (!/^\d{10}$/.test(s || '')) return false; const d = [...s].map(Number); let sum = 0;
  for (let i = 0; i < 9; i++) { const t = (d[i] + 9 - i) % 10; let v = (t * 2 ** (9 - i)) % 9; if (t !== 0 && v === 0) v = 9; sum += v; }
  return (10 - (sum % 10)) % 10 === d[9];
}
const near = (a, b, tol = 0.011) => a != null && b != null && Math.abs(a - b) <= tol;
const money = (n) => (n == null ? '?' : (+n).toFixed(2));

export function check(m) {
  const errors = [], warnings = [], E = (code, msg) => errors.push({ code, msg }), W = (code, msg) => warnings.push({ code, msg });
  // core (EN 16931 BR-xx) - apply to every UBL invoice
  if (!m.id) E('BR-02', 'The invoice number is missing.');
  if (!m.issueDate || !/^\d{4}-\d\d-\d\d$/.test(m.issueDate)) E('BR-03', 'The issue date is missing or not in YYYY-MM-DD form.');
  if (!m.typeCode) E('BR-04', 'The invoice type code is missing.');
  if (!m.currency || !/^[A-Z]{3}$/.test(m.currency)) E('BR-05', 'The currency code is missing or not a 3-letter code (for example TRY, EUR).');
  if (!m.seller?.name) E('BR-06', 'The seller name is missing.');
  if (!m.buyer?.name) E('BR-07', 'The buyer name is missing.');
  if (!m.lines.length) E('BR-16', 'The invoice has no lines.');
  m.lines.forEach((l, i) => {
    const n = `Line ${l.id || i + 1}`;
    if (l.qty == null) E('BR-22', `${n}: the quantity is missing.`);
    if (l.net == null) E('BR-24', `${n}: the line amount is missing.`);
    if (!l.name) E('BR-25', `${n}: the item name is missing.`);
    if (l.qty != null && l.price != null && l.net != null && !near(l.qty * l.price - (l.allowance || 0), l.net, 0.02)) W('LINE-CALC', `${n}: ${l.qty} × ${money(l.price)} − discounts = ${money(l.qty * l.price - (l.allowance || 0))}, but the line says ${money(l.net)}.`);
  });
  const t = m.totals;
  if (!t || t.payable == null) E('BR-12..15', 'The totals block (LegalMonetaryTotal) is missing or has no payable amount.');
  else {
    const sum = m.lines.reduce((s, l) => s + (l.net || 0), 0);
    if (t.lineExt != null && !near(sum, t.lineExt)) E('BR-CO-10', `The lines add up to ${money(sum)}, but the total of lines says ${money(t.lineExt)}.`);
    if (t.taxExcl != null && t.lineExt != null && !near(t.lineExt - (t.allowance || 0) + (t.charge || 0), t.taxExcl)) E('BR-CO-13', `Total without tax should be ${money(t.lineExt - (t.allowance || 0) + (t.charge || 0))}, but it says ${money(t.taxExcl)}.`);
    if (t.taxIncl != null && t.taxExcl != null && m.taxTotal != null && !near(t.taxExcl + m.taxTotal, t.taxIncl)) E('BR-CO-15', `Total with tax should be ${money(t.taxExcl + m.taxTotal)} (${money(t.taxExcl)} + tax ${money(m.taxTotal)}), but it says ${money(t.taxIncl)}.`);
    if (t.taxIncl != null && !near(t.taxIncl - (t.prepaid || 0) + (t.rounding || 0), t.payable)) E('BR-CO-16', `The amount to pay should be ${money(t.taxIncl - (t.prepaid || 0) + (t.rounding || 0))}, but it says ${money(t.payable)}.`);
  }
  if (m.vat.length) {
    let s = 0;
    for (const v of m.vat) { s += v.amount || 0; if (v.base != null && v.rate != null && v.amount != null && !near(v.base * v.rate / 100, v.amount, 0.02)) E('BR-CO-17', `Tax at ${v.rate}% on ${money(v.base)} should be ${money(v.base * v.rate / 100)}, but it says ${money(v.amount)}.`); }
    if (m.taxTotal != null && !near(s, m.taxTotal)) E('BR-CO-14', `The tax breakdown adds up to ${money(s)}, but the tax total says ${money(m.taxTotal)}.`);
  } else E('BR-CO-18', 'There is no tax breakdown (TaxSubtotal).');

  if (m.format === 'peppol' || m.format === 'en16931') {
    if (!PEPPOL_TYPES.includes(m.typeCode || '')) E('PEPPOL-R027', `Invoice type ${m.typeCode} is not allowed in Peppol (use 380 for a normal invoice).`);
    if (m.profile !== 'urn:fdc:peppol.eu:2017:poacc:billing:01:1.0') E('PEPPOL-R007', 'The ProfileID must be urn:fdc:peppol.eu:2017:poacc:billing:01:1.0.');
    if (!m.buyerRef && !m.orderRef) E('PEPPOL-R003', 'Peppol needs a buyer reference or an order reference (ask your customer for it).');
    if (!m.seller?.endpoint?.id || !m.seller.endpoint.scheme) E('PEPPOL-R020', 'The seller electronic address (EndpointID with schemeID) is missing.');
    if (!m.buyer?.endpoint?.id || !m.buyer.endpoint.scheme) E('PEPPOL-R010', 'The buyer electronic address (EndpointID with schemeID) is missing.');
    if (!m.seller?.address?.country) E('BR-09', 'The seller country code is missing.');
    if (!m.buyer?.address?.country) E('BR-11', 'The buyer country code is missing.');
    for (const v of m.vat) if (!v.cat) E('BR-47', `The tax breakdown at ${v.rate}% has no VAT category (S, Z, E, AE, K, G, O).`);
    if (m.seller?.vatId && !/^[A-Z]{2}/.test(m.seller.vatId)) E('BR-CO-09', `The seller VAT number "${m.seller.vatId}" must start with a 2-letter country code.`);
  }
  if (m.format === 'ubl-tr') {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(m.uuid || '')) E('TR-UUID', 'ETTN (UUID) is missing or not in the 8-4-4-4-12 form.');
    if (!TR_PROFILES.includes(m.profile || '')) W('TR-PROFILE', `Unknown e-Fatura scenario (ProfileID) "${m.profile}".`);
    if (!TR_TYPES.includes(m.typeCode || '')) W('TR-TYPE', `Unknown invoice type "${m.typeCode}".`);
    if (m.id && !/^[A-Z0-9]{3}\d{13}$/.test(m.id)) W('TR-ID', `The invoice number "${m.id}" is not in the usual GİB form (3 letters/digits + year + 9 digits, 16 characters).`);
    for (const [who, p] of [['seller', m.seller], ['buyer', m.buyer]]) {
      if (!p?.vkn) { if (!(who === 'buyer' && m.profile === 'IHRACAT')) E('TR-VKN', `The ${who} has no VKN or TCKN.`); continue; }
      if (p.vknScheme === 'TCKN' && !tcknOk(p.vkn)) W('TR-TCKN', `The ${who} TCKN ${p.vkn} fails the checksum.`);
      if (p.vknScheme === 'VKN' && !vknOk(p.vkn)) W('TR-VKN-SUM', `The ${who} VKN ${p.vkn} fails the checksum.`);
    }
    if (m.profile === 'TEMELFATURA' || m.profile === 'TICARIFATURA') if (m.vat.some((v) => v.taxCode && v.taxCode !== '0015' && /KDV/i.test(v.taxName || ''))) W('TR-KDV', 'KDV should use tax type code 0015.');
  }
  return { ok: !errors.length, errors, warnings };
}
