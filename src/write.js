// Write the simple model as Peppol BIS Billing 3.0 or as a UBL-TR (e-Fatura) draft.
import crypto from 'node:crypto';
import { el, v, pretty } from './xml.js';
import { PEPPOL_CUSTOMIZATION, PEPPOL_PROFILE } from './model.js';

const NS = 'xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"';
const amt = (name, n, cur) => (n == null ? null : v('cbc:' + name, (Math.round(n * 100) / 100).toFixed(2), { currencyID: cur }));
const fail = (msg) => { const e = new Error(msg); e.code = 'CONVERT'; throw e; };
const splitEp = (s) => { const m = /^(\d{4}):(.+)$/.exec(s || ''); return m ? { scheme: m[1], id: m[2] } : null; };

export function toPeppol(m, o = {}) {
  if (m.kind !== 'invoice') fail('Only invoices can be converted for now (credit notes come later).');
  if (m.format === 'ubl-tr' && m.typeCode !== 'SATIS') fail(`Invoice type ${m.typeCode} cannot be converted yet; only SATIS (a normal sale).`);
  if (!m.totals) fail('The invoice has no totals block (LegalMonetaryTotal), so it cannot be converted.');
  const other = m.format === 'ubl-tr' && m.vat.find((x) => x.taxCode && x.taxCode !== '0015');
  if (other) fail(`Tax ${other.taxName || ''} (code ${other.taxCode}) is not KDV; only KDV (0015) can be converted to Peppol VAT for now.`);
  if (m.vat.some((x) => !(x.rate > 0))) fail('Zero-rated or exempt tax (istisna) needs an exemption reason in Peppol; not supported yet.');
  if (m.totals.allowance || m.totals.charge) fail('Discounts or charges on the whole invoice (not on a line) cannot be converted yet.');
  const off = m.lines.find((l) => l.qty != null && l.price != null && l.net != null && Math.abs(l.qty * l.price - (l.allowance || 0) - l.net) > 0.02);
  if (off) fail(`Line ${off.id}: ${off.qty} × ${off.price} − discounts does not give the line amount ${off.net}; Peppol would reject it. Fix the line (or its charge) first.`);
  const buyerRef = o.buyerRef || m.buyerRef, orderRef = m.orderRef;
  if (!buyerRef && !orderRef) fail('Peppol needs a buyer reference: ask your customer and pass --buyer-ref "...".');
  const sEp = splitEp(o.sellerEndpoint) || m.seller.endpoint || (m.seller.vkn && m.seller.vknScheme === 'VKN' ? { scheme: '9952', id: m.seller.vkn } : null);
  const bEp = splitEp(o.buyerEndpoint) || m.buyer.endpoint;
  if (!bEp) fail('Peppol needs the buyer electronic address: pass --buyer-endpoint <scheme>:<id>, for example 0088:5790000435951 or 9930:DE123456789.');
  if (!sEp) fail('Peppol needs your electronic address: pass --seller-endpoint <scheme>:<id>.');
  const cur = m.currency, country = (p) => p.address?.country || (p.vkn ? 'TR' : null);
  const party = (p, ep) => el('cac:Party', null,
    v('cbc:EndpointID', ep.id, { schemeID: ep.scheme }),
    p.name && el('cac:PartyName', null, v('cbc:Name', p.name)),
    el('cac:PostalAddress', null, v('cbc:StreetName', p.address?.street), v('cbc:CityName', p.address?.city || p.address?.district), v('cbc:PostalZone', p.address?.postal), el('cac:Country', null, v('cbc:IdentificationCode', country(p)))),
    (p.vatId || (p.vkn && p.vknScheme === 'VKN')) && el('cac:PartyTaxScheme', null, v('cbc:CompanyID', p.vatId || 'TR' + p.vkn), el('cac:TaxScheme', null, v('cbc:ID', 'VAT'))),
    el('cac:PartyLegalEntity', null, v('cbc:RegistrationName', p.name)));
  const xml = `<?xml version="1.0" encoding="UTF-8"?>` + el('Invoice', null,
    v('cbc:CustomizationID', PEPPOL_CUSTOMIZATION), v('cbc:ProfileID', PEPPOL_PROFILE),
    v('cbc:ID', m.id), v('cbc:IssueDate', m.issueDate), v('cbc:DueDate', m.dueDate), v('cbc:InvoiceTypeCode', '380'),
    m.notes.slice(0, 1).map((n) => v('cbc:Note', n)), v('cbc:DocumentCurrencyCode', cur), v('cbc:BuyerReference', buyerRef),
    orderRef && el('cac:OrderReference', null, v('cbc:ID', orderRef)),
    el('cac:AccountingSupplierParty', null, party(m.seller, sEp)), el('cac:AccountingCustomerParty', null, party(m.buyer, bEp)),
    m.iban && el('cac:PaymentMeans', null, v('cbc:PaymentMeansCode', '58'), el('cac:PayeeFinancialAccount', null, v('cbc:ID', m.iban.replace(/\s/g, '')))),
    el('cac:TaxTotal', null, amt('TaxAmount', m.taxTotal, cur), m.vat.map((x) => el('cac:TaxSubtotal', null, amt('TaxableAmount', x.base, cur), amt('TaxAmount', x.amount, cur), el('cac:TaxCategory', null, v('cbc:ID', 'S'), v('cbc:Percent', x.rate), el('cac:TaxScheme', null, v('cbc:ID', 'VAT')))))),
    el('cac:LegalMonetaryTotal', null, amt('LineExtensionAmount', m.totals.lineExt, cur), amt('TaxExclusiveAmount', m.totals.taxExcl, cur), amt('TaxInclusiveAmount', m.totals.taxIncl, cur), amt('AllowanceTotalAmount', m.totals.allowance || null, cur), amt('ChargeTotalAmount', m.totals.charge || null, cur), amt('PrepaidAmount', m.totals.prepaid || null, cur), amt('PayableRoundingAmount', m.totals.rounding || null, cur), amt('PayableAmount', m.totals.payable, cur)),
    m.lines.map((l, i) => el('cac:InvoiceLine', null, v('cbc:ID', l.id || i + 1), v('cbc:InvoicedQuantity', l.qty, { unitCode: l.unit || 'C62' }), amt('LineExtensionAmount', l.net, cur),
      l.allowance > 0 && el('cac:AllowanceCharge', null, v('cbc:ChargeIndicator', 'false'), v('cbc:AllowanceChargeReasonCode', '95'), v('cbc:AllowanceChargeReason', 'Discount'), amt('Amount', l.allowance, cur)),
      el('cac:Item', null, v('cbc:Description', l.description), v('cbc:Name', l.name), el('cac:ClassifiedTaxCategory', null, v('cbc:ID', 'S'), v('cbc:Percent', l.vatRate ?? m.vat[0]?.rate), el('cac:TaxScheme', null, v('cbc:ID', 'VAT')))),
      el('cac:Price', null, amt('PriceAmount', l.price ?? (l.qty ? l.net / l.qty : l.net), cur))))
  ).replace('<Invoice>', `<Invoice ${NS}>`);
  return pretty(xml);
}

export function toUblTr(m, o = {}) {
  if (m.kind !== 'invoice') fail('Only invoices can be converted for now.');
  if (m.typeCode && m.typeCode !== '380') fail(`Peppol invoice type ${m.typeCode} cannot be converted yet; only 380 (a normal invoice).`);
  if (!m.totals) fail('The invoice has no totals block (LegalMonetaryTotal), so it cannot be converted.');
  if (m.vat.some((x) => x.cat && x.cat !== 'S')) fail('Only standard-rated VAT (category S) can be converted for now.');
  const sV = o.sellerVkn || m.seller.vkn, bV = o.buyerVkn || m.buyer.vkn;
  if (!sV) fail('UBL-TR needs the seller VKN or TCKN: pass --seller-vkn.');
  if (!bV && o.profile !== 'IHRACAT') fail('UBL-TR needs the buyer VKN or TCKN: pass --buyer-vkn (or --profile IHRACAT for export).');
  const cur = m.currency, idScheme = (x) => (String(x).length === 11 ? 'TCKN' : 'VKN');
  const party = (p, vkn) => el('cac:Party', null,
    vkn && el('cac:PartyIdentification', null, v('cbc:ID', vkn, { schemeID: idScheme(vkn) })),
    p.name && el('cac:PartyName', null, v('cbc:Name', p.name)),
    el('cac:PostalAddress', null, v('cbc:StreetName', p.address?.street), v('cbc:CitySubdivisionName', p.address?.district || p.address?.city), v('cbc:CityName', p.address?.city), v('cbc:PostalZone', p.address?.postal), el('cac:Country', null, v('cbc:IdentificationCode', p.address?.country), v('cbc:Name', p.address?.countryName || p.address?.country))),
    o.taxOffice && p === m.seller && el('cac:PartyTaxScheme', null, el('cac:TaxScheme', null, v('cbc:Name', o.taxOffice))));
  const tax = (x) => el('cac:TaxSubtotal', null, amt('TaxableAmount', x.base, cur), amt('TaxAmount', x.amount, cur), v('cbc:Percent', x.rate), el('cac:TaxCategory', null, el('cac:TaxScheme', null, v('cbc:Name', 'KDV'), v('cbc:TaxTypeCode', '0015'))));
  const xml = `<?xml version="1.0" encoding="UTF-8"?>` + el('Invoice', null,
    v('cbc:UBLVersionID', '2.1'), v('cbc:CustomizationID', 'TR1.2'), v('cbc:ProfileID', o.profile || 'TEMELFATURA'),
    v('cbc:ID', o.number || m.id), v('cbc:CopyIndicator', 'false'), v('cbc:UUID', o.uuid || crypto.randomUUID()), v('cbc:IssueDate', m.issueDate), v('cbc:InvoiceTypeCode', 'SATIS'),
    m.notes.map((n) => v('cbc:Note', n)), v('cbc:DocumentCurrencyCode', cur), v('cbc:LineCountNumeric', m.lines.length),
    m.orderRef && el('cac:OrderReference', null, v('cbc:ID', m.orderRef), v('cbc:IssueDate', m.issueDate)),
    el('cac:AccountingSupplierParty', null, party(m.seller, sV)), el('cac:AccountingCustomerParty', null, party(m.buyer, bV)),
    el('cac:TaxTotal', null, amt('TaxAmount', m.taxTotal, cur), m.vat.map(tax)),
    el('cac:LegalMonetaryTotal', null, amt('LineExtensionAmount', m.totals.lineExt, cur), amt('TaxExclusiveAmount', m.totals.taxExcl, cur), amt('TaxInclusiveAmount', m.totals.taxIncl, cur), amt('AllowanceTotalAmount', m.totals.allowance || null, cur), amt('PayableAmount', m.totals.payable, cur)),
    m.lines.map((l, i) => el('cac:InvoiceLine', null, v('cbc:ID', l.id || i + 1), v('cbc:InvoicedQuantity', l.qty, { unitCode: l.unit || 'C62' }), amt('LineExtensionAmount', l.net, cur),
      l.allowance > 0 && el('cac:AllowanceCharge', null, v('cbc:ChargeIndicator', 'false'), v('cbc:AllowanceChargeReason', 'İskonto'), amt('Amount', l.allowance, cur)),
      el('cac:TaxTotal', null, amt('TaxAmount', l.net * (l.vatRate ?? 0) / 100, cur), tax({ base: l.net, amount: l.net * (l.vatRate ?? 0) / 100, rate: l.vatRate })),
      el('cac:Item', null, v('cbc:Name', l.name)), el('cac:Price', null, amt('PriceAmount', l.price ?? l.net, cur))))
  ).replace('<Invoice>', `<Invoice ${NS}>`);
  return pretty(xml);
}

export function toCsv(m) {
  const q = (s) => (s == null ? '' : /[",;\n]/.test(String(s)) ? `"${String(s).replace(/"/g, '""')}"` : String(s));
  const head = ['invoice', 'date', 'seller', 'seller_tax_id', 'buyer', 'buyer_tax_id', 'currency', 'line', 'item', 'qty', 'unit', 'price', 'net', 'vat_rate'];
  return [head.join(','), ...m.lines.map((l) => [m.id, m.issueDate, m.seller?.name, m.seller?.vkn || m.seller?.vatId, m.buyer?.name, m.buyer?.vkn || m.buyer?.vatId, m.currency, l.id, l.name, l.qty, l.unit, l.price, l.net, l.vatRate].map(q).join(','))].join('\n');
}
