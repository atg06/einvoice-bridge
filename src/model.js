// Read UBL 2.1 invoices (Turkish e-Fatura UBL-TR and EU Peppol BIS Billing 3.0) into one simple model.
import { parse, one, all, txt, num } from './xml.js';

export const PEPPOL_CUSTOMIZATION = 'urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0';
export const PEPPOL_PROFILE = 'urn:fdc:peppol.eu:2017:poacc:billing:01:1.0';

export function detect(doc) {
  if (doc.name !== 'Invoice' && doc.name !== 'CreditNote') return 'unknown';
  const c = txt(doc, 'CustomizationID') || '';
  if (/^TR1\./.test(c)) return 'ubl-tr';
  if (/peppol\.eu:2017:poacc:billing:3\.0/.test(c)) return 'peppol';
  if (/en16931/.test(c)) return 'en16931';
  return 'ubl';
}
function party(p) {
  if (!p) return null;
  const ids = all(p, 'PartyIdentification').map((x) => ({ id: txt(x, 'ID'), scheme: one(x, 'ID')?.attrs.schemeID || null }));
  const trId = ids.find((x) => x.scheme === 'VKN' || x.scheme === 'TCKN');
  const ep = one(p, 'EndpointID'), addr = one(p, 'PostalAddress');
  const person = one(p, 'Person');
  return {
    name: txt(p, 'PartyLegalEntity/RegistrationName') || txt(p, 'PartyName/Name') || (person ? [txt(person, 'FirstName'), txt(person, 'FamilyName')].filter(Boolean).join(' ') : null),
    vkn: trId ? trId.id : null, vknScheme: trId ? trId.scheme : null,
    vatId: txt(p, 'PartyTaxScheme/CompanyID'), taxOffice: txt(p, 'PartyTaxScheme/TaxScheme/Name'),
    endpoint: ep ? { id: ep.text.trim(), scheme: ep.attrs.schemeID || null } : null,
    address: addr ? { street: [txt(addr, 'StreetName'), txt(addr, 'BuildingNumber')].filter(Boolean).join(' ') || null, district: txt(addr, 'CitySubdivisionName'), city: txt(addr, 'CityName'), postal: txt(addr, 'PostalZone'), country: txt(addr, 'Country/IdentificationCode') || (txt(addr, 'Country/Name') && /^t(ü|u)rk/i.test(txt(addr, 'Country/Name')) ? 'TR' : null), countryName: txt(addr, 'Country/Name') } : null,
    ids
  };
}
export function read(xml) {
  const doc = parse(xml), format = detect(doc), credit = doc.name === 'CreditNote';
  const lines = all(doc, credit ? 'CreditNoteLine' : 'InvoiceLine').map((l) => {
    const cat = one(l, 'Item/ClassifiedTaxCategory'), sub = one(l, 'TaxTotal/TaxSubtotal');
    return {
      id: txt(l, 'ID'), name: txt(l, 'Item/Name'), description: txt(l, 'Item/Description'),
      qty: num(l, credit ? 'CreditedQuantity' : 'InvoicedQuantity'), unit: one(l, credit ? 'CreditedQuantity' : 'InvoicedQuantity')?.attrs.unitCode || null,
      price: num(l, 'Price/PriceAmount'), net: num(l, 'LineExtensionAmount'),
      vatRate: cat ? num(cat, 'Percent') : sub ? num(sub, 'Percent') ?? num(sub, 'TaxCategory/Percent') : null,
      vatCat: cat ? txt(cat, 'ID') : null, lineTax: sub ? num(l, 'TaxTotal/TaxAmount') : null,
      allowance: all(l, 'AllowanceCharge').filter((a) => txt(a, 'ChargeIndicator') === 'false').reduce((s, a) => s + (num(a, 'Amount') || 0), 0)
    };
  });
  const tt = all(doc, 'TaxTotal').find((t) => one(t, 'TaxAmount')?.attrs.currencyID === (txt(doc, 'DocumentCurrencyCode') || one(t, 'TaxAmount')?.attrs.currencyID)) || one(doc, 'TaxTotal');
  const vat = tt ? all(tt, 'TaxSubtotal').map((s) => ({ base: num(s, 'TaxableAmount'), amount: num(s, 'TaxAmount'), rate: num(s, 'Percent') ?? num(s, 'TaxCategory/Percent'), cat: txt(s, 'TaxCategory/ID'), taxCode: txt(s, 'TaxCategory/TaxScheme/TaxTypeCode') || txt(s, 'TaxCategory/TaxScheme/ID'), taxName: txt(s, 'TaxCategory/TaxScheme/Name'), exemption: txt(s, 'TaxCategory/TaxExemptionReason'), exemptionCode: txt(s, 'TaxCategory/TaxExemptionReasonCode') })) : [];
  const mt = one(doc, 'LegalMonetaryTotal');
  return {
    format, kind: credit ? 'credit-note' : 'invoice', rootName: doc.name,
    customization: txt(doc, 'CustomizationID'), profile: txt(doc, 'ProfileID'),
    id: txt(doc, 'ID'), uuid: txt(doc, 'UUID'), issueDate: txt(doc, 'IssueDate'), issueTime: txt(doc, 'IssueTime'), dueDate: txt(doc, 'DueDate') || txt(doc, 'PaymentMeans/PaymentDueDate'),
    typeCode: txt(doc, credit ? 'CreditNoteTypeCode' : 'InvoiceTypeCode'), currency: txt(doc, 'DocumentCurrencyCode'),
    notes: all(doc, 'Note').map((n) => n.text.trim()).filter(Boolean), buyerRef: txt(doc, 'BuyerReference'), orderRef: txt(doc, 'OrderReference/ID'),
    seller: party(one(doc, 'AccountingSupplierParty/Party')), buyer: party(one(doc, 'AccountingCustomerParty/Party')),
    iban: txt(doc, 'PaymentMeans/PayeeFinancialAccount/ID'),
    lines, vat, taxTotal: tt ? num(tt, 'TaxAmount') : null,
    totals: mt ? { lineExt: num(mt, 'LineExtensionAmount'), taxExcl: num(mt, 'TaxExclusiveAmount'), taxIncl: num(mt, 'TaxInclusiveAmount'), allowance: num(mt, 'AllowanceTotalAmount'), charge: num(mt, 'ChargeTotalAmount'), prepaid: num(mt, 'PrepaidAmount'), rounding: num(mt, 'PayableRoundingAmount'), payable: num(mt, 'PayableAmount') } : null
  };
}
