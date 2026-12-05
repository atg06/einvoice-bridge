# einvoice-bridge

**Read, check and convert e-invoices between Turkey's e-Fatura (UBL-TR) and Europe's Peppol BIS Billing 3.0.**
Plain-language errors instead of schema dumps. No dependencies, nothing uploaded.

```
npx github:atg06/einvoice-bridge show    fatura.xml
npx github:atg06/einvoice-bridge check   fatura.xml
npx github:atg06/einvoice-bridge convert fatura.xml --to peppol --buyer-ref PO-7781 --buyer-endpoint 0088:5790000435951
npx github:atg06/einvoice-bridge convert invoice.xml --to ubl-tr --seller-vkn 2037637860 --buyer-vkn 3973535717
npx github:atg06/einvoice-bridge convert invoice.xml --to csv
```

```
$ einvoice-bridge check fatura.xml
Turkish e-Fatura (UBL-TR): 2 error(s)
  ✗ [BR-CO-17] Tax at 20% on 1700.00 should be 340.00, but it says 304.00.
  ✗ [BR-CO-14] The tax breakdown adds up to 304.00, but the tax total says 340.00.
```

## Install
**Install only from this GitHub repository.** We have no npm account, so `einvoice-bridge` is not on npm. A package with the same name there is not ours; do not use `npx einvoice-bridge` or `npm install einvoice-bridge`. Install from GitHub (needs Node.js 18+ and git):

```
npm install -g github:atg06/einvoice-bridge
```

Then run `einvoice-bridge ...`. To try it once without installing: `npx github:atg06/einvoice-bridge ...`

## Who it is for
Turkish exporters who invoice EU customers. Since EU countries started requiring e-invoices (Belgium in 2026, then others),
those customers ask for Peppol. Also accountants and developers who need to know quickly what is wrong with an invoice XML.

## What it does
- **show:** The invoice in plain words: parties with VKN, TCKN or VAT number, lines, tax and totals.
- **check:** A practical subset of the EN 16931, Peppol and GİB rules:
  - Required fields; lines that add up; tax that adds up (BR-CO-10/13/14/15/16/17).
  - Peppol buyer reference and electronic addresses; Peppol VAT number prefix.
  - The UBL-TR side:
    - ETTN (UUID) format.
    - e-Fatura scenario (ProfileID) and invoice type.
    - GİB invoice number form.
    - VKN and TCKN checksums.
- **convert:**
  - **UBL-TR → Peppol:** For a normal sale (`SATIS`) with standard-rated KDV. Your VKN becomes Peppol address `9952:<VKN>` (Turkey VAT) and VAT number `TR<VKN>`. Data it cannot know, such as the buyer's Peppol address and buyer reference, it **asks for instead of inventing**. The result is checked again before it is written.
  - **Peppol → UBL-TR:** A **draft** e-Fatura (new ETTN, KDV 0015) that your özel entegratör or the GİB portal must sign and send.
  - **CSV / JSON:** One row per line, for spreadsheets and accounting imports.
- A file that is not a UBL invoice is reported in one line (exit code 3). `--version` prints the version.

## Not yet (honest)
- Tevkifat, istisna, iade, exempt or zero-rated VAT, credit notes, discounts or charges on the whole invoice, attachments, e-Arşiv specifics. (Line discounts, iskonto, are converted.)
- This is **not** the official validator. Before sending, run the official Peppol validation or your integrator's check.
- Mexico CFDI and India GST are on the roadmap; adapters are welcome.

## Türkçe
e-Fatura (UBL-TR) XML'inizi okur, toplamları ve vergileri kontrol eder, hataları sade cümlelerle söyler.
AB'deki müşterileriniz Peppol istiyorsa normal satış faturasını Peppol BIS 3'e çevirir.
Alıcının Peppol adresi gibi bilinmeyen bilgileri uydurmaz, sizden ister.
Ters yönde, Peppol faturasından imzalanıp gönderilmek üzere bir e-Fatura taslağı çıkarır.
Resmî doğrulayıcı değildir; göndermeden önce entegratörünüzün kontrolünden geçirin.

## License
MIT
