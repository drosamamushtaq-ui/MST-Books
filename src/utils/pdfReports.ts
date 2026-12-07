import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import type {
  BillView,
  BusinessProfile,
  FinancialReports,
  JournalEntryView,
  PartySummary,
  PartyTransaction,
  StockBillAssociation,
  StockItem,
  UnifiedTransaction,
} from '../types/accounting.ts';
import { amountToUrduWords, formatMoney, formatRs } from './format.ts';

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function numSpan(value: unknown, extraClass = ''): string {
  const cls = extraClass ? `num ${extraClass}` : 'num';
  return `<span class="${cls}">${esc(value)}</span>`;
}

function formatPdfDate(isoDate: string): string {
  if (!isoDate) return '';
  const parts = isoDate.split('-');
  if (parts.length === 3) {
    return `${parts[2]}-${parts[1]}-${parts[0]}`;
  }
  return isoDate;
}

function partyTypeUrdu(t: string): string {
  if (t === 'SUPPLIER') return 'سپلائر';
  if (t === 'BOTH') return 'گاہک اور سپلائر';
  if (t === 'OTHER') return 'دیگر';
  if (t === 'INVESTOR') return 'سرمایہ کار';
  if (t === 'EXPENSE') return 'خرچہ';
  if (t === 'BANK') return 'بینک';
  return 'گاہک';
}

function scopeLabelUrdu(scope: string): string {
  const s = scope.trim().toLowerCase();
  if (s === 'all' || s === 'all parties') return 'تمام پارٹیاں';
  if (s.includes('customer')) return 'گاہک';
  if (s.includes('supplier')) return 'سپلائر';
  if (s.includes('expense')) return 'اخراجات';
  if (s.includes('investor')) return 'سرمایہ کار';
  if (s.includes('bank')) return 'بینک';
  if (s.includes('other')) return 'دیگر';
  return scope;
}

function accountTypeUrdu(t: string): string {
  if (t === 'ASSET') return 'اثاثے';
  if (t === 'LIABILITY') return 'واجبات';
  if (t === 'EQUITY') return 'سرمایہ';
  if (t === 'REVENUE') return 'آمدنی';
  if (t === 'EXPENSE') return 'اخراجات';
  return t;
}

function billTypeUrdu(t: BillView['bill_type']): string {
  if (t === 'PURCHASE_BILL') return 'خریداری بل';
  return 'فروخت بل';
}

function buildUrduDocumentHtml(opts: {
  title: string;
  meta?: {
    rightLabel?: string;
    rightValueHtml?: string;
    rightSubHtml?: string;
    rightSubLinesHtml?: string[];
    leftLabel?: string;
    leftValueHtml?: string;
    leftSubHtml?: string;
  };
  bodyHtml: string;
  detailsNote?: string;
}): string {
  const generated = new Date().toLocaleDateString('en-GB');
  const { title, meta, bodyHtml, detailsNote } = opts;

  return `<!doctype html>
<html lang="ur" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@500;700&family=Noto+Naskh+Arabic:wght@400;700&display=swap" rel="stylesheet" />
  <style>
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: 794px;
      background: #FFFFFF;
      color: #0F172A;
      font-family: "Noto Naskh Arabic", "Segoe UI", Tahoma, Arial, sans-serif;
      font-weight: 400;
      font-size: 15.5px;
      line-height: 1.85;
      direction: rtl;
      -webkit-font-smoothing: antialiased;
    }
    .page-wrap {
      width: 794px;
      min-height: 1100px;
      background: #FFFFFF;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .top-bar {
      height: 12px;
      background: linear-gradient(135deg, #D9381E 0%, #EE5A24 60%, #F47920 100%);
      width: 100%;
    }
    .content {
      padding: 22px 34px 20px 34px;
      flex: 1;
    }
    .doc-title-wrap {
      text-align: center;
      margin: 4px 0 16px 0;
    }
    .doc-title {
      display: inline-block;
      background: #FFF4EE;
      border: 2px solid #EE5A24;
      color: #C82D14;
      font-size: 22px;
      font-weight: 700;
      line-height: 1.65;
      padding: 5px 30px;
      border-radius: 999px;
    }
    .meta-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 20px;
      margin-bottom: 18px;
      padding: 12px 16px;
      background: #FFF9F6;
      border: 1.5px solid #F7B59B;
      border-radius: 12px;
    }
    .meta-box {
      min-width: 0;
      direction: rtl;
    }
    .meta-box.left {
      text-align: left;
      direction: rtl;
    }
    .meta-label {
      font-size: 13.5px;
      font-weight: 700;
      color: #475569;
      margin: 0 0 2px 0;
      line-height: 1.65;
    }
    .meta-value {
      font-size: 18px;
      font-weight: 700;
      color: #0F172A;
      margin: 0;
      line-height: 1.65;
    }
    .meta-sub {
      font-size: 14px;
      font-weight: 400;
      color: #334155;
      margin: 3px 0 0 0;
      line-height: 1.7;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 8px;
      font-size: 15px;
      font-weight: 400;
    }
    thead th {
      background: #EE5A24;
      color: #FFFFFF;
      font-weight: 700;
      font-size: 14.5px;
      line-height: 1.75;
      padding: 9px 10px;
      border: 1.5px solid #D9381E;
      text-align: right;
    }
    thead th.center { text-align: center; }
    thead th.left { text-align: left; }
    tbody td {
      padding: 9px 10px;
      border: 1.5px solid #F7B59B;
      color: #0F172A;
      font-weight: 400;
      line-height: 1.8;
      vertical-align: middle;
    }
    tbody tr:nth-child(even) {
      background: #FFF8F4;
    }
    tfoot td {
      padding: 9px 10px;
      border: 1.5px solid #EE5A24;
      background: #FFEEE6;
      font-weight: 700;
      font-size: 15px;
      line-height: 1.75;
      color: #C82D14;
    }
    .num {
      font-family: "DM Sans", "Noto Naskh Arabic", Tahoma, Arial, sans-serif;
      direction: ltr;
      unicode-bidi: isolate;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      font-weight: 700;
    }
    .num-cell {
      text-align: left;
      white-space: nowrap;
    }
    .center { text-align: center; }
    .green { color: #0B6E31; font-weight: 700; }
    .red { color: #B71C1C; font-weight: 700; }
    .bold { font-weight: 700; }
    .muted { color: #475569; font-size: 13px; }
    .totals-box {
      margin-top: 16px;
      border-top: 2px solid #EE5A24;
      padding-top: 8px;
    }
    .total-line {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 7px 10px;
      font-size: 15.5px;
      line-height: 1.75;
      color: #0F172A;
      border-bottom: 1.5px solid #F7B59B;
    }
    .grand-bar {
      margin-top: 10px;
      background: #FFF2EC;
      border: 2px solid #EE5A24;
      border-radius: 10px;
      padding: 10px 14px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 18px;
      font-weight: 700;
      line-height: 1.7;
      color: #C82D14;
    }
    .words-line {
      margin-top: 8px;
      padding: 4px 8px;
      font-size: 14.5px;
      font-weight: 700;
      line-height: 1.85;
      color: #C82D14;
      text-align: right;
    }
    .details-box {
      margin-top: 18px;
    }
    .details-title {
      font-size: 15px;
      font-weight: 700;
      color: #C82D14;
      border-bottom: 2px solid #EE5A24;
      padding-bottom: 3px;
      margin: 0 0 6px 0;
    }
    .details-text {
      font-size: 14.5px;
      font-weight: 400;
      color: #0F172A;
      border-bottom: 1.5px solid #F7B59B;
      padding-bottom: 8px;
      margin: 0;
      min-height: 24px;
      line-height: 1.85;
    }
    .footer-bar {
      padding: 10px 34px 16px 34px;
      border-top: 1.5px solid #F7B59B;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12.5px;
      font-weight: 400;
      color: #475569;
    }
    .section-row td {
      background: #FFE5D8 !important;
      color: #C82D14;
      font-weight: 700;
      font-size: 15.5px;
    }
  </style>
</head>
<body>
  <div class="page-wrap">
    <div>
      <div class="top-bar"></div>
      <div class="content">
        <div class="doc-title-wrap">
          <span class="doc-title">${esc(title)}</span>
        </div>

        ${
          meta && (meta.rightLabel || meta.leftLabel)
            ? `<div class="meta-row">
                <div class="meta-box">
                  ${meta.rightLabel ? `<p class="meta-label">${esc(meta.rightLabel)}</p>` : ''}
                  ${meta.rightValueHtml ? `<p class="meta-value">${meta.rightValueHtml}</p>` : ''}
                  ${meta.rightSubHtml ? `<p class="meta-sub">${meta.rightSubHtml}</p>` : ''}
                  ${
                    meta.rightSubLinesHtml && meta.rightSubLinesHtml.length > 0
                      ? meta.rightSubLinesHtml
                          .map((lineHtml) => `<p class="meta-sub">${lineHtml}</p>`)
                          .join('')
                      : ''
                  }
                </div>
                <div class="meta-box left">
                  ${meta.leftLabel ? `<p class="meta-label">${esc(meta.leftLabel)}</p>` : ''}
                  ${meta.leftValueHtml ? `<p class="meta-value">${meta.leftValueHtml}</p>` : ''}
                  ${meta.leftSubHtml ? `<p class="meta-sub">${meta.leftSubHtml}</p>` : ''}
                </div>
              </div>`
            : ''
        }

        ${bodyHtml}

        ${
          detailsNote !== undefined
            ? `<div class="details-box">
                <p class="details-title">نوٹ / تفصیل</p>
                <p class="details-text">${esc(detailsNote.trim() || '—')}</p>
              </div>`
            : ''
        }
      </div>
    </div>

    <div class="footer-bar">
      <span>تاریخ: ${numSpan(generated)}</span>
      <span>کھاتہ رپورٹ</span>
    </div>
  </div>
</body>
</html>`;
}

async function renderHtmlToPdfAndSave(html: string, filename: string): Promise<void> {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.left = '-10000px';
  iframe.style.top = '0';
  iframe.style.width = '794px';
  iframe.style.height = '1200px';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  document.body.appendChild(iframe);

  try {
    const doc = iframe.contentDocument;
    if (!doc) throw new Error('Unable to initialize PDF renderer');
    doc.open();
    doc.write(html);
    doc.close();

    // Explicitly wait for Urdu & Latin fonts to be ready before rendering canvas
    await Promise.race([
      (async () => {
        await new Promise((r) => setTimeout(r, 100));
        if (doc.fonts) {
          await Promise.allSettled([
            doc.fonts.load('400 16px "Noto Naskh Arabic"'),
            doc.fonts.load('700 16px "Noto Naskh Arabic"'),
            doc.fonts.load('700 16px "DM Sans"'),
          ]);
          await doc.fonts.ready;
        }
      })(),
      new Promise((r) => setTimeout(r, 1800)),
    ]);

    const target = doc.querySelector('.page-wrap') as HTMLElement | null;
    if (!target) throw new Error('PDF container missing');

    const canvas = await html2canvas(target, {
      scale: 2,
      backgroundColor: '#FFFFFF',
      useCORS: true,
      logging: false,
      width: 794,
      windowWidth: 794,
    });

    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageWidthMm = pdf.internal.pageSize.getWidth(); // 210
    const pageHeightMm = pdf.internal.pageSize.getHeight(); // 297
    const pxPerMm = canvas.width / pageWidthMm;
    const pageHeightPx = Math.floor(pageHeightMm * pxPerMm);

    let yPx = 0;
    let pageIndex = 0;
    while (yPx < canvas.height) {
      const sliceHeightPx = Math.min(pageHeightPx, canvas.height - yPx);
      const sliceCanvas = document.createElement('canvas');
      sliceCanvas.width = canvas.width;
      sliceCanvas.height = sliceHeightPx;
      const ctx = sliceCanvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
        ctx.drawImage(canvas, 0, yPx, canvas.width, sliceHeightPx, 0, 0, canvas.width, sliceHeightPx);
      }

      if (pageIndex > 0) pdf.addPage();
      const sliceHeightMm = sliceHeightPx / pxPerMm;
      const imgData = sliceCanvas.toDataURL('image/png');
      pdf.addImage(imgData, 'PNG', 0, 0, pageWidthMm, sliceHeightMm, undefined, 'FAST');

      yPx += sliceHeightPx;
      pageIndex += 1;
    }

    pdf.save(filename);
  } finally {
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  }
}

export async function downloadBillPdf(profile: BusinessProfile, bill: BillView): Promise<void> {
  const currency = profile.currency || 'Rs';
  const docTitle = billTypeUrdu(bill.bill_type);
  const partyLabel = bill.bill_type === 'PURCHASE_BILL' ? 'سپلائر کا نام:' : 'پارٹی کا نام:';

  const rows =
    bill.items.length > 0
      ? bill.items.map((it, idx) => ({
          idx: idx + 1,
          name: it.item_name,
          weight: it.qty,
          rateNum: formatMoney(it.rate),
          rateUnitUrdu: it.rate_unit === 'MANN' ? 'فی من' : 'فی کلو',
          amount: it.amount,
        }))
      : [
          {
            idx: 1,
            name: bill.notes || `${docTitle} #${bill.bill_number}`,
            weight: bill.total_weight || 0,
            rateNum: formatMoney(bill.total),
            rateUnitUrdu: '',
            amount: bill.total,
          },
        ];

  const totalWeight = bill.items.reduce((acc, it) => acc + Number(it.qty || 0), 0);
  const itemsSubtotal = Math.round(
    bill.subtotal > 0
      ? bill.subtotal
      : Math.max(0, bill.total - bill.labour_amount - (bill.cutting_amount || 0)),
  );
  const prevBal = Math.round(Number(bill.previous_balance || 0));
  const grandTotal = Math.round(bill.total + prevBal);

  const bodyHtml = `
    <table>
      <thead>
        <tr>
          <th class="center" style="width:48px;">نمبر</th>
          <th>آئٹم کا نام</th>
          <th class="left" style="width:120px;">وزن (کلو)</th>
          <th class="left" style="width:145px;">ریٹ</th>
          <th class="left" style="width:125px;">رقم</th>
        </tr>
      </thead>
      <tbody>
        ${rows
          .map(
            (r) => `
          <tr>
            <td class="center">${numSpan(r.idx)}</td>
            <td class="bold">${esc(r.name)}</td>
            <td class="num-cell">${r.weight > 0 ? `${numSpan(Number(r.weight.toFixed(3)))} کلو` : '—'}</td>
            <td class="num-cell">${numSpan(r.rateNum)}${r.rateUnitUrdu ? ` ${esc(r.rateUnitUrdu)}` : ''}</td>
            <td class="num-cell">${numSpan(formatMoney(r.amount))}</td>
          </tr>`,
          )
          .join('')}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="2">کل وزن</td>
          <td class="num-cell">${numSpan(Number(totalWeight.toFixed(3)))} کلو</td>
          <td>مال کی کل رقم</td>
          <td class="num-cell">${numSpan(formatRs(itemsSubtotal, currency))}</td>
        </tr>
      </tfoot>
    </table>

    <div class="totals-box">
      ${
        bill.labour_amount > 0
          ? `<div class="total-line">
              <span class="bold">مزدوری</span>
              <span>${numSpan(`+ ${formatRs(bill.labour_amount, currency)}`)}</span>
            </div>`
          : ''
      }
      ${
        (bill.cutting_amount ?? 0) > 0
          ? `<div class="total-line">
              <span class="bold">کٹنگ</span>
              <span>${numSpan(`+ ${formatRs(bill.cutting_amount, currency)}`)}</span>
            </div>`
          : ''
      }
      <div class="total-line">
        <span class="bold">موجودہ بل ٹوٹل</span>
        <span>${numSpan(formatRs(bill.total, currency))}</span>
      </div>
      ${
        prevBal !== 0
          ? `<div class="total-line">
              <span class="bold">پچھلا بقایا (${prevBal > 0 ? 'جمع' : 'منفی'})</span>
              <span>${numSpan(
                `${prevBal > 0 ? '+' : '-'} ${formatRs(Math.abs(prevBal), currency)}`,
                prevBal > 0 ? 'red' : 'green',
              )}</span>
            </div>`
          : ''
      }
      <div class="grand-bar">
        <span>کل مجموعی رقم</span>
        <span>${numSpan(`${grandTotal < 0 ? '-' : ''}${formatRs(Math.abs(grandTotal), currency)}`)}</span>
      </div>
      <div class="words-line">
        رقم لفظوں میں: ${esc(grandTotal < 0 ? 'منفی ' : '')}${esc(amountToUrduWords(grandTotal))}
      </div>
    </div>
  `;

  const partySubLinesHtml: string[] = [];
  if (bill.mill_name?.trim()) {
    partySubLinesHtml.push(`مل کا نام: <span class="bold">${esc(bill.mill_name.trim())}</span>`);
  }
  if (bill.vehicle_number?.trim()) {
    partySubLinesHtml.push(`گاڑی نمبر: ${numSpan(bill.vehicle_number.trim())}`);
  }

  const html = buildUrduDocumentHtml({
    title: docTitle,
    meta: {
      rightLabel: partyLabel,
      rightValueHtml: esc(bill.party_name),
      rightSubLinesHtml: partySubLinesHtml,
      leftLabel: `بل نمبر # ${bill.bill_number}`,
      leftValueHtml: numSpan(formatPdfDate(bill.bill_date)),
      leftSubHtml: bill.bill_time ? numSpan(bill.bill_time) : undefined,
    },
    bodyHtml,
    detailsNote: bill.notes || '',
  });

  await renderHtmlToPdfAndSave(html, `${bill.bill_type.toLowerCase()}-${bill.bill_number || bill.id}-urdu.pdf`);
}

export async function downloadPartyLedgerPdf(
  profile: BusinessProfile,
  party: PartySummary,
  rows: PartyTransaction[],
): Promise<void> {
  const currency = profile.currency || 'Rs';
  const balDir = party.balance >= 0 ? 'آپ نے دینے ہیں' : 'آپ نے لینے ہیں';
  const orderedRows = [...rows].reverse();

  const bodyHtml = `
    <table>
      <thead>
        <tr>
          <th style="width:125px;">تاریخ</th>
          <th>تفصیل</th>
          <th style="width:95px;">بل / حوالہ</th>
          <th class="left" style="width:95px;">دیے (بنام)</th>
          <th class="left" style="width:95px;">لیے (جمع)</th>
          <th class="left" style="width:130px;">بقایا بیلنس</th>
        </tr>
      </thead>
      <tbody>
        ${orderedRows
          .map(
            (t) => `
          <tr>
            <td class="num-cell">${numSpan(formatPdfDate(t.tx_date))}${t.tx_time ? `<div class="muted">${numSpan(t.tx_time)}</div>` : ''}</td>
            <td>${esc(t.memo || '—')}</td>
            <td>${esc(t.source_ref || (t.source_type === 'BILL' ? 'بل' : 'اندراج'))}</td>
            <td class="num-cell">${t.direction === 'GAVE' ? numSpan(formatMoney(t.amount), 'red') : ''}</td>
            <td class="num-cell">${t.direction === 'GOT' ? numSpan(formatMoney(t.amount), 'green') : ''}</td>
            <td class="num-cell">
              ${numSpan(formatRs(t.running_balance, currency))}
              <span class="muted">(${t.running_balance >= 0 ? 'دینا' : 'لینا'})</span>
            </td>
          </tr>`,
          )
          .join('')}
      </tbody>
    </table>
    <div class="totals-box">
      <div class="total-line">
        <span class="bold">کل دیے (بنام)</span>
        <span>${numSpan(formatRs(party.total_gave, currency), 'red')}</span>
      </div>
      <div class="total-line">
        <span class="bold">کل لیے (جمع)</span>
        <span>${numSpan(formatRs(party.total_got, currency), 'green')}</span>
      </div>
      <div class="grand-bar">
        <span>موجودہ بیلنس (${esc(balDir)})</span>
        <span>${numSpan(formatRs(party.balance, currency))}</span>
      </div>
    </div>
  `;

  const html = buildUrduDocumentHtml({
    title: 'پارٹی کھاتہ تفصیل',
    meta: {
      rightLabel: 'پارٹی کا نام:',
      rightValueHtml: esc(party.name),
      rightSubHtml: `${esc(partyTypeUrdu(party.party_type))}${party.phone ? ` · ${numSpan(party.phone)}` : ''}`,
      leftLabel: `موجودہ بیلنس (${balDir})`,
      leftValueHtml: numSpan(formatRs(party.balance, currency)),
      leftSubHtml: `تاریخ: ${numSpan(formatPdfDate(new Date().toISOString().slice(0, 10)))}`,
    },
    bodyHtml,
  });

  await renderHtmlToPdfAndSave(
    html,
    `${party.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-statement-urdu.pdf`,
  );
}

export async function downloadPartiesListPdf(
  profile: BusinessProfile,
  parties: PartySummary[],
  scopeLabel: string,
): Promise<void> {
  const currency = profile.currency || 'Rs';
  let give = 0;
  let get = 0;
  for (const p of parties) {
    if (p.balance >= 0) give += p.balance;
    else get += Math.abs(p.balance);
  }

  const bodyHtml = `
    <table>
      <thead>
        <tr>
          <th class="center" style="width:45px;">نمبر</th>
          <th>پارٹی کا نام</th>
          <th style="width:95px;">قسم</th>
          <th style="width:115px;">فون نمبر</th>
          <th class="left" style="width:115px;">آپ نے دینے ہیں</th>
          <th class="left" style="width:115px;">آپ نے لینے ہیں</th>
        </tr>
      </thead>
      <tbody>
        ${parties
          .map(
            (p, idx) => `
          <tr>
            <td class="center">${numSpan(idx + 1)}</td>
            <td class="bold">${esc(p.name)}</td>
            <td>${esc(partyTypeUrdu(p.party_type))}</td>
            <td class="num-cell">${p.phone ? numSpan(p.phone) : '—'}</td>
            <td class="num-cell">${p.balance >= 0 ? numSpan(formatMoney(p.balance), 'green') : ''}</td>
            <td class="num-cell">${p.balance < 0 ? numSpan(formatMoney(Math.abs(p.balance)), 'red') : ''}</td>
          </tr>`,
          )
          .join('')}
      </tbody>
    </table>
    <div class="totals-box">
      <div class="total-line">
        <span class="bold">کل رقم جو آپ نے دینی ہے</span>
        <span>${numSpan(formatRs(give, currency), 'green')}</span>
      </div>
      <div class="total-line">
        <span class="bold">کل رقم جو آپ نے لینی ہے</span>
        <span>${numSpan(formatRs(get, currency), 'red')}</span>
      </div>
    </div>
  `;

  const html = buildUrduDocumentHtml({
    title: 'تمام پارٹیوں کا کھاتہ',
    meta: {
      rightLabel: 'فہرست:',
      rightValueHtml: esc(scopeLabelUrdu(scopeLabel)),
      rightSubHtml: `کل ${numSpan(parties.length)} پارٹیاں`,
      leftLabel: 'کل حساب خلاصہ',
      leftValueHtml: `دینا: ${numSpan(formatRs(give, currency), 'green')}`,
      leftSubHtml: `لینا: ${numSpan(formatRs(get, currency), 'red')}`,
    },
    bodyHtml,
  });

  await renderHtmlToPdfAndSave(html, 'party-balances-report-urdu.pdf');
}

export async function downloadBillBookPdf(
  profile: BusinessProfile,
  bills: BillView[],
  tabLabel: string,
): Promise<void> {
  const currency = profile.currency || 'Rs';
  const total = bills.reduce((sum, b) => sum + b.total, 0);
  const totalWeight = bills.reduce((sum, b) => sum + (b.total_weight || 0), 0);

  const urduTitle =
    tabLabel.includes('Purchase')
      ? 'خریداری بلوں کی رپورٹ'
      : tabLabel.includes('Counter')
        ? 'کاؤنٹر سیل رپورٹ'
        : 'فروخت بلوں کی رپورٹ';

  const bodyHtml = `
    <table>
      <thead>
        <tr>
          <th class="center" style="width:45px;">نمبر</th>
          <th style="width:85px;">بل نمبر</th>
          <th style="width:100px;">تاریخ</th>
          <th>پارٹی / تفصیل</th>
          <th class="left" style="width:95px;">وزن (کلو)</th>
          <th class="left" style="width:105px;">مزدوری / کٹنگ</th>
          <th class="left" style="width:115px;">بل کی رقم</th>
        </tr>
      </thead>
      <tbody>
        ${bills
          .map(
            (b, idx) => `
          <tr>
            <td class="center">${numSpan(idx + 1)}</td>
            <td class="num-cell">${numSpan(b.bill_number)}</td>
            <td class="num-cell">${numSpan(formatPdfDate(b.bill_date))}</td>
            <td>
              <div class="bold">${esc(b.party_name)}</div>
              ${b.mill_name ? `<div class="muted">مل: ${esc(b.mill_name)}</div>` : ''}
              ${b.vehicle_number ? `<div class="muted">گاڑی: ${numSpan(b.vehicle_number)}</div>` : ''}
            </td>
            <td class="num-cell">${b.total_weight > 0 ? `${numSpan(Number(b.total_weight.toFixed(3)))} کلو` : '—'}</td>
            <td class="num-cell">${
              b.labour_amount > 0 || (b.cutting_amount ?? 0) > 0
                ? `${b.labour_amount > 0 ? numSpan(formatMoney(b.labour_amount)) : ''}${
                    (b.cutting_amount ?? 0) > 0
                      ? `<div style="font-size:12px;color:#D9381E;">کٹنگ: ${numSpan(formatMoney(b.cutting_amount))}</div>`
                      : ''
                  }`
                : '—'
            }</td>
            <td class="num-cell">${numSpan(formatRs(b.total, currency))}</td>
          </tr>`,
          )
          .join('')}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="4">کل میزان (${numSpan(bills.length)} بل)</td>
          <td class="num-cell">${numSpan(Number(totalWeight.toFixed(3)))} کلو</td>
          <td>—</td>
          <td class="num-cell">${numSpan(formatRs(total, currency))}</td>
        </tr>
      </tfoot>
    </table>
  `;

  const html = buildUrduDocumentHtml({
    title: urduTitle,
    meta: {
      rightLabel: 'رپورٹ:',
      rightValueHtml: esc(urduTitle),
      rightSubHtml: `کل ${numSpan(bills.length)} بل`,
      leftLabel: 'کل رقم',
      leftValueHtml: numSpan(formatRs(total, currency)),
      leftSubHtml: numSpan(formatPdfDate(new Date().toISOString().slice(0, 10))),
    },
    bodyHtml,
    detailsNote: `کل بل: ${bills.length}  |  کل وزن: ${Number(totalWeight.toFixed(3))} کلو  |  کل رقم: ${formatRs(total, currency)}`,
  });

  await renderHtmlToPdfAndSave(html, 'bill-book-report-urdu.pdf');
}

export async function downloadAllTransactionsPdf(
  profile: BusinessProfile,
  transactions: UnifiedTransaction[],
  totals: { gave: number; got: number; net: number },
): Promise<void> {
  const currency = profile.currency || 'Rs';
  const orderedTransactions = [...transactions].reverse();

  const bodyHtml = `
    <table>
      <thead>
        <tr>
          <th style="width:95px;">تاریخ</th>
          <th>پارٹی / نام</th>
          <th>تفصیل</th>
          <th class="left" style="width:95px;">دیے (بنام)</th>
          <th class="left" style="width:95px;">لیے (جمع)</th>
          <th class="left" style="width:110px;">بیلنس</th>
        </tr>
      </thead>
      <tbody>
        ${orderedTransactions
          .map(
            (t) => `
          <tr>
            <td class="num-cell">${numSpan(formatPdfDate(t.date))}</td>
            <td class="bold">${esc(t.party_name)}</td>
            <td>${esc(t.memo || '—')}</td>
            <td class="num-cell">${t.direction === 'GAVE' ? numSpan(formatMoney(t.amount), 'red') : ''}</td>
            <td class="num-cell">${t.direction === 'GOT' ? numSpan(formatMoney(t.amount), 'green') : ''}</td>
            <td class="num-cell">${numSpan(`${t.running_balance < 0 ? '-' : ''}${formatRs(t.running_balance, currency)}`)}</td>
          </tr>`,
          )
          .join('')}
      </tbody>
    </table>
    <div class="totals-box">
      <div class="total-line">
        <span class="bold">کل دیے (بنام)</span>
        <span>${numSpan(formatRs(totals.gave, currency), 'red')}</span>
      </div>
      <div class="total-line">
        <span class="bold">کل لیے (جمع)</span>
        <span>${numSpan(formatRs(totals.got, currency), 'green')}</span>
      </div>
      <div class="grand-bar">
        <span>خالص بیلنس</span>
        <span>${numSpan(`${totals.net < 0 ? '-' : ''}${formatRs(totals.net, currency)}`)}</span>
      </div>
    </div>
  `;

  const html = buildUrduDocumentHtml({
    title: 'تمام کھاتہ اندراجات',
    meta: {
      rightLabel: 'کل اندراجات:',
      rightValueHtml: `${numSpan(transactions.length)} اندراجات`,
      leftLabel: 'خالص بیلنس',
      leftValueHtml: numSpan(`${totals.net < 0 ? '-' : ''}${formatRs(totals.net, currency)}`),
      leftSubHtml: numSpan(formatPdfDate(new Date().toISOString().slice(0, 10))),
    },
    bodyHtml,
  });

  await renderHtmlToPdfAndSave(html, 'all-transactions-report-urdu.pdf');
}

export async function downloadIncomeStatementPdf(
  profile: BusinessProfile,
  pl: FinancialReports['income_statement'],
): Promise<void> {
  const currency = profile.currency || 'Rs';
  const monthLabel = pl.month || new Date().toISOString().slice(0, 7);

  const bodyHtml = `
    <table>
      <thead>
        <tr>
          <th style="width:130px;">مد</th>
          <th>تفصیل</th>
          <th class="left" style="width:155px;">رقم</th>
        </tr>
      </thead>
      <tbody>
        <tr class="section-row"><td colspan="3">ماہانہ فروخت اور خریداری (${numSpan(monthLabel)})</td></tr>
        <tr>
          <td>فروخت</td>
          <td class="bold">اس مہینے کی کل فروخت (فروخت بل)</td>
          <td class="num-cell">${numSpan(formatRs(pl.total_sales, currency), 'green')}</td>
        </tr>
        <tr>
          <td>خریداری</td>
          <td class="bold">اس مہینے کی کل خریداری (خریداری بل)</td>
          <td class="num-cell">${numSpan(`- ${formatRs(pl.total_purchases, currency)}`, 'red')}</td>
        </tr>
        <tr>
          <td class="bold">ذیلی کل</td>
          <td class="bold">خام منافع (فروخت منفی خریداری)</td>
          <td class="num-cell">${numSpan(
            `${pl.gross_profit < 0 ? '-' : ''}${formatRs(pl.gross_profit, currency)}`,
            pl.gross_profit >= 0 ? 'green' : 'red',
          )}</td>
        </tr>

        <tr class="section-row"><td colspan="3">ماہانہ اخراجات (پارٹی کھاتہ)</td></tr>
        ${
          pl.party_expenses.length === 0
            ? `<tr>
                <td>اخراجات</td>
                <td>اس مہینے کوئی خرچہ درج نہیں ہے</td>
                <td class="num-cell">${numSpan(formatRs(0, currency))}</td>
              </tr>`
            : pl.party_expenses
                .map(
                  (e) => `
                <tr>
                  <td>خرچہ</td>
                  <td class="bold">${esc(e.name)}</td>
                  <td class="num-cell">${numSpan(formatRs(e.amount, currency), 'red')}</td>
                </tr>`,
                )
                .join('')
        }
        <tr>
          <td class="bold">ذیلی کل</td>
          <td class="bold">اس مہینے کے کل اخراجات</td>
          <td class="num-cell">${numSpan(`- ${formatRs(pl.total_party_expenses, currency)}`, 'red')}</td>
        </tr>
      </tbody>
    </table>
    <div class="totals-box">
      <div class="total-line">
        <span class="bold">کل فروخت (${numSpan(monthLabel)})</span>
        <span>${numSpan(formatRs(pl.total_sales, currency), 'green')}</span>
      </div>
      <div class="total-line">
        <span class="bold">کل خریداری (${numSpan(monthLabel)})</span>
        <span>${numSpan(`- ${formatRs(pl.total_purchases, currency)}`, 'red')}</span>
      </div>
      <div class="total-line">
        <span class="bold">کل اخراجات</span>
        <span>${numSpan(`- ${formatRs(pl.total_party_expenses, currency)}`, 'red')}</span>
      </div>
      <div class="grand-bar">
        <span>${pl.net_income >= 0 ? 'خالص منافع' : 'خالص نقصان'}</span>
        <span>${numSpan(`${pl.net_income < 0 ? '-' : ''}${formatRs(pl.net_income, currency)}`)}</span>
      </div>
    </div>
  `;

  const html = buildUrduDocumentHtml({
    title: 'ماہانہ نفع اور نقصان',
    meta: {
      rightLabel: 'مہینہ:',
      rightValueHtml: numSpan(monthLabel),
      rightSubHtml: 'صرف اس مہینے کی فروخت، خریداری اور اخراجات',
      leftLabel: pl.net_income >= 0 ? 'خالص منافع' : 'خالص نقصان',
      leftValueHtml: numSpan(`${pl.net_income < 0 ? '-' : ''}${formatRs(pl.net_income, currency)}`),
      leftSubHtml: numSpan(formatPdfDate(new Date().toISOString().slice(0, 10))),
    },
    bodyHtml,
  });

  await renderHtmlToPdfAndSave(html, `profit-and-loss-${monthLabel}-urdu.pdf`);
}

export async function downloadBalanceSheetPdf(
  profile: BusinessProfile,
  bs: FinancialReports['balance_sheet'],
): Promise<void> {
  const currency = profile.currency || 'Rs';

  const bodyHtml = `
    <table>
      <thead>
        <tr>
          <th style="width:130px;">سیکشن</th>
          <th>اکاؤنٹ</th>
          <th class="left" style="width:145px;">رقم</th>
        </tr>
      </thead>
      <tbody>
        <tr class="section-row"><td colspan="3">اثاثہ جات</td></tr>
        ${bs.assets
          .map(
            (a) => `
          <tr>
            <td>اثاثہ</td>
            <td>${esc(a.name)}</td>
            <td class="num-cell">${numSpan(formatRs(a.amount, currency))}</td>
          </tr>`,
          )
          .join('')}
        <tr>
          <td class="bold">کل</td>
          <td class="bold">کل اثاثہ جات</td>
          <td class="num-cell">${numSpan(formatRs(bs.total_assets, currency))}</td>
        </tr>
        <tr class="section-row"><td colspan="3">دین داریاں (واجبات)</td></tr>
        ${bs.liabilities
          .map(
            (l) => `
          <tr>
            <td>واجب الادا</td>
            <td>${esc(l.name)}</td>
            <td class="num-cell">${numSpan(formatRs(l.amount, currency))}</td>
          </tr>`,
          )
          .join('')}
        <tr>
          <td class="bold">کل</td>
          <td class="bold">کل واجبات</td>
          <td class="num-cell">${numSpan(formatRs(bs.total_liabilities, currency))}</td>
        </tr>
        <tr class="section-row"><td colspan="3">مالک کا سرمایہ</td></tr>
        ${bs.equities
          .map(
            (eq) => `
          <tr>
            <td>سرمایہ</td>
            <td>${esc(eq.name)}</td>
            <td class="num-cell">${numSpan(formatRs(eq.amount, currency))}</td>
          </tr>`,
          )
          .join('')}
        <tr>
          <td>سرمایہ</td>
          <td>موجودہ خالص منافع</td>
          <td class="num-cell">${numSpan(formatRs(bs.current_net_income, currency))}</td>
        </tr>
        <tr>
          <td class="bold">کل میزان</td>
          <td class="bold">کل واجبات اور سرمایہ</td>
          <td class="num-cell">${numSpan(formatRs(bs.total_liabilities_and_equity, currency))}</td>
        </tr>
      </tbody>
    </table>
  `;

  const html = buildUrduDocumentHtml({
    title: 'کاروباری اثاثے اور واجبات',
    meta: {
      rightLabel: 'تاریخ:',
      rightValueHtml: numSpan(formatPdfDate(new Date().toISOString().slice(0, 10))),
      leftLabel: 'کل اثاثہ جات',
      leftValueHtml: numSpan(formatRs(bs.total_assets, currency)),
      leftSubHtml: `واجبات و سرمایہ: ${numSpan(formatRs(bs.total_liabilities_and_equity, currency))}`,
    },
    bodyHtml,
  });

  await renderHtmlToPdfAndSave(html, 'balance-sheet-urdu.pdf');
}

export async function downloadTrialBalancePdf(
  profile: BusinessProfile,
  tb: FinancialReports['trial_balance'],
): Promise<void> {
  const currency = profile.currency || 'Rs';

  const bodyHtml = `
    <table>
      <thead>
        <tr>
          <th style="width:70px;">کوڈ</th>
          <th>اکاؤنٹ</th>
          <th style="width:100px;">قسم</th>
          <th class="left" style="width:120px;">بنام (ڈیبٹ)</th>
          <th class="left" style="width:120px;">جمع (کریڈٹ)</th>
        </tr>
      </thead>
      <tbody>
        ${tb.rows
          .map(
            (r) => `
          <tr>
            <td class="num-cell">${numSpan(r.code)}</td>
            <td class="bold">${esc(r.name)}</td>
            <td>${esc(accountTypeUrdu(r.type))}</td>
            <td class="num-cell">${r.debit > 0 ? numSpan(formatMoney(r.debit)) : ''}</td>
            <td class="num-cell">${r.credit > 0 ? numSpan(formatMoney(r.credit)) : ''}</td>
          </tr>`,
          )
          .join('')}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="3">کل میزان</td>
          <td class="num-cell">${numSpan(formatRs(tb.total_debit, currency))}</td>
          <td class="num-cell">${numSpan(formatRs(tb.total_credit, currency))}</td>
        </tr>
      </tfoot>
    </table>
  `;

  const html = buildUrduDocumentHtml({
    title: 'ٹرائل بیلنس',
    meta: {
      rightLabel: 'فعال اکاؤنٹس:',
      rightValueHtml: `${numSpan(tb.rows.length)} اکاؤنٹس`,
      leftLabel: 'کل بنام / جمع',
      leftValueHtml: numSpan(formatRs(tb.total_debit, currency)),
      leftSubHtml: numSpan(formatPdfDate(new Date().toISOString().slice(0, 10))),
    },
    bodyHtml,
  });

  await renderHtmlToPdfAndSave(html, 'trial-balance-urdu.pdf');
}

export async function downloadGeneralLedgerPdf(
  _profile: BusinessProfile,
  entries: JournalEntryView[],
): Promise<void> {
  const orderedEntries = [...entries].reverse();
  const rowsHtml: string[] = [];
  for (const e of orderedEntries) {
    e.lines.forEach((l, idx) => {
      rowsHtml.push(`
        <tr>
          <td class="num-cell">${idx === 0 ? numSpan(`#${e.id}`) : ''}</td>
          <td class="num-cell">${idx === 0 ? numSpan(formatPdfDate(e.date)) : ''}</td>
          <td>${idx === 0 ? esc(e.description) : ''}</td>
          <td>${numSpan(l.code)} ${esc(l.name)}</td>
          <td class="num-cell">${l.debit > 0 ? numSpan(formatMoney(l.debit)) : ''}</td>
          <td class="num-cell">${l.credit > 0 ? numSpan(formatMoney(l.credit)) : ''}</td>
        </tr>`);
    });
  }

  const bodyHtml = `
    <table>
      <thead>
        <tr>
          <th style="width:60px;">نمبر</th>
          <th style="width:95px;">تاریخ</th>
          <th>تفصیل</th>
          <th>اکاؤنٹ</th>
          <th class="left" style="width:95px;">بنام (ڈیبٹ)</th>
          <th class="left" style="width:95px;">جمع (کریڈٹ)</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml.join('')}
      </tbody>
    </table>
  `;

  const html = buildUrduDocumentHtml({
    title: 'روزنامچہ / جنرل لیجر',
    meta: {
      rightLabel: 'کل اندراجات:',
      rightValueHtml: `${numSpan(entries.length)} اندراجات`,
      leftLabel: 'تاریخ',
      leftValueHtml: numSpan(formatPdfDate(new Date().toISOString().slice(0, 10))),
    },
    bodyHtml,
  });

  await renderHtmlToPdfAndSave(html, 'general-ledger-urdu.pdf');
}

export function getStockBillAssociations(
  item: StockItem,
  bills: BillView[],
): StockBillAssociation[] {
  const itemNameNorm = item.name.trim().toLowerCase();
  const links: StockBillAssociation[] = [];

  for (const bill of bills) {
    for (const li of bill.items) {
      const idMatches = li.stock_item_id !== null && li.stock_item_id !== undefined && Number(li.stock_item_id) === item.id;
      const nameMatches =
        (li.stock_item_id === null || li.stock_item_id === undefined) &&
        li.item_name.trim().toLowerCase() === itemNameNorm;

      if (idMatches || nameMatches) {
        links.push({
          bill_id: bill.id,
          bill_number: bill.bill_number,
          bill_type: bill.bill_type === 'PURCHASE_BILL' ? 'PURCHASE_BILL' : 'BILL',
          bill_date: bill.bill_date,
          party_name: bill.party_name,
          qty: Number(li.qty || 0),
          rate: Number(li.rate || 0),
          rate_unit: li.rate_unit === 'MANN' ? 'MANN' : 'KG',
          amount: Number(li.amount || 0),
        });
      }
    }
  }

  return links;
}

export async function downloadStockPdf(
  profile: BusinessProfile,
  items: StockItem[],
  bills: BillView[] = [],
): Promise<void> {
  const currency = profile.currency || 'Rs';
  let grandPurchasedAmt = 0;
  let grandSoldAmt = 0;

  const itemDetails = items.map((it) => {
    const links = getStockBillAssociations(it, bills);
    let purchasedQty = 0;
    let purchasedAmt = 0;
    let soldQty = 0;
    let soldAmt = 0;
    for (const ln of links) {
      if (ln.bill_type === 'PURCHASE_BILL') {
        purchasedQty += ln.qty;
        purchasedAmt += ln.amount;
      } else {
        soldQty += ln.qty;
        soldAmt += ln.amount;
      }
    }
    grandPurchasedAmt += purchasedAmt;
    grandSoldAmt += soldAmt;
    return { item: it, links, purchasedQty, purchasedAmt, soldQty, soldAmt };
  });

  const summaryTableHtml = `
    <table>
      <thead>
        <tr>
          <th class="center" style="width:45px;">نمبر</th>
          <th>آئٹم کا نام</th>
          <th class="left" style="width:165px;">کل خریداری (کلو)</th>
          <th class="left" style="width:165px;">کل فروخت (کلو)</th>
          <th class="left" style="width:125px;">موجودہ اسٹاک</th>
        </tr>
      </thead>
      <tbody>
        ${itemDetails
          .map(
            ({ item, purchasedQty, purchasedAmt, soldQty, soldAmt }, idx) => `
          <tr>
            <td class="center">${numSpan(idx + 1)}</td>
            <td class="bold">${esc(item.name)}</td>
            <td class="num-cell">
              ${numSpan(Number(purchasedQty.toFixed(2)), 'green')} کلو
              <div class="muted">${numSpan(formatRs(purchasedAmt, currency))}</div>
            </td>
            <td class="num-cell">
              ${numSpan(Number(soldQty.toFixed(2)), 'red')} کلو
              <div class="muted">${numSpan(formatRs(soldAmt, currency))}</div>
            </td>
            <td class="num-cell">${numSpan(Number(item.quantity.toFixed(2)))} کلو</td>
          </tr>`,
          )
          .join('')}
      </tbody>
    </table>
  `;

  const bodyHtml = `
    ${summaryTableHtml}
    <div class="totals-box">
      <div class="total-line">
        <span class="bold">کل خریداری</span>
        <span>${numSpan(formatRs(grandPurchasedAmt, currency), 'green')}</span>
      </div>
      <div class="total-line">
        <span class="bold">کل فروخت</span>
        <span>${numSpan(formatRs(grandSoldAmt, currency), 'red')}</span>
      </div>
      <div class="grand-bar">
        <span>کل اسٹاک آئٹمز</span>
        <span>${numSpan(items.length)}</span>
      </div>
    </div>
  `;

  const html = buildUrduDocumentHtml({
    title: 'اسٹاک (مال) کی رپورٹ',
    meta: {
      rightLabel: 'کل آئٹمز:',
      rightValueHtml: `${numSpan(items.length)} آئٹمز`,
      leftLabel: 'تاریخ',
      leftValueHtml: numSpan(formatPdfDate(new Date().toISOString().slice(0, 10))),
    },
    bodyHtml,
  });

  await renderHtmlToPdfAndSave(html, 'stock-book-urdu.pdf');
}

export async function downloadStockItemPdf(
  profile: BusinessProfile,
  item: StockItem,
  links: StockBillAssociation[],
): Promise<void> {
  const currency = profile.currency || 'Rs';
  let purchasedQty = 0;
  let purchasedAmt = 0;
  let soldQty = 0;
  let soldAmt = 0;

  for (const ln of links) {
    if (ln.bill_type === 'PURCHASE_BILL') {
      purchasedQty += ln.qty;
      purchasedAmt += ln.amount;
    } else {
      soldQty += ln.qty;
      soldAmt += ln.amount;
    }
  }

  const bodyHtml = `
    <table>
      <thead>
        <tr>
          <th>تفصیل</th>
          <th class="left" style="width:150px;">وزن (کلو)</th>
          <th class="left" style="width:160px;">کل رقم</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td class="bold">کل خریداری</td>
          <td class="num-cell">${numSpan(Number(purchasedQty.toFixed(2)), 'green')} کلو</td>
          <td class="num-cell">${numSpan(formatRs(purchasedAmt, currency), 'green')}</td>
        </tr>
        <tr>
          <td class="bold">کل فروخت</td>
          <td class="num-cell">${numSpan(Number(soldQty.toFixed(2)), 'red')} کلو</td>
          <td class="num-cell">${numSpan(formatRs(soldAmt, currency), 'red')}</td>
        </tr>
      </tbody>
    </table>
    <div class="totals-box">
      <div class="total-line">
        <span class="bold">آئٹم کا نام</span>
        <span class="bold">${esc(item.name)}</span>
      </div>
      <div class="grand-bar">
        <span>موجودہ اسٹاک</span>
        <span>${numSpan(Number(item.quantity.toFixed(2)))} کلو</span>
      </div>
    </div>
  `;

  const html = buildUrduDocumentHtml({
    title: `اسٹاک آئٹم کی تفصیل — ${item.name}`,
    meta: {
      rightLabel: 'آئٹم کا نام:',
      rightValueHtml: esc(item.name),
      leftLabel: 'موجودہ اسٹاک',
      leftValueHtml: `${numSpan(Number(item.quantity.toFixed(2)))} کلو`,
      leftSubHtml: numSpan(formatPdfDate(new Date().toISOString().slice(0, 10))),
    },
    bodyHtml,
  });

  const safeSlug = item.name.toLowerCase().replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'item';
  await renderHtmlToPdfAndSave(html, `stock-${safeSlug}-urdu.pdf`);
}

export async function downloadNewEntryVoucherPdf(
  profile: BusinessProfile,
  voucher: {
    batchRef: string;
    txDate: string;
    totalDebit: number;
    totalCredit: number;
    oldBf?: number;
    newBf?: number;
    rows: Array<{
      party_name: string;
      memo: string;
      direction: 'GAVE' | 'GOT';
      amount: number;
    }>;
  },
): Promise<void> {
  const currency = profile.currency || 'Rs';
  const net = voucher.totalCredit - voucher.totalDebit;
  const hasBf = typeof voucher.oldBf === 'number' && typeof voucher.newBf === 'number';
  const fmtSigned = (n: number) => `${n < 0 ? '-' : ''}${formatRs(Math.abs(n), currency)}`;

  const bodyHtml = `
    <table>
      <thead>
        <tr>
          <th class="center" style="width:45px;">نمبر</th>
          <th>پارٹی کا نام</th>
          <th>تفصیل</th>
          <th class="left" style="width:130px;">دیے (بنام)</th>
          <th class="left" style="width:130px;">لیے (جمع)</th>
        </tr>
      </thead>
      <tbody>
        ${voucher.rows
          .map(
            (r, idx) => `
          <tr>
            <td class="center">${numSpan(idx + 1)}</td>
            <td class="bold">${esc(r.party_name)}</td>
            <td>${esc(r.memo || '—')}</td>
            <td class="num-cell">${r.direction === 'GAVE' ? numSpan(formatRs(r.amount, currency), 'red') : '—'}</td>
            <td class="num-cell">${r.direction === 'GOT' ? numSpan(formatRs(r.amount, currency), 'green') : '—'}</td>
          </tr>`,
          )
          .join('')}
      </tbody>
    </table>
    <div class="totals-box">
      <div class="total-line">
        <span class="bold">کل دیے (بنام)</span>
        <span>${numSpan(formatRs(voucher.totalDebit, currency), 'red')}</span>
      </div>
      <div class="total-line">
        <span class="bold">کل لیے (جمع)</span>
        <span>${numSpan(formatRs(voucher.totalCredit, currency), 'green')}</span>
      </div>
      ${
        hasBf
          ? `<div class="total-line">
        <span class="bold">${net === 0 ? 'آج کا خالص فرق (برابر)' : net > 0 ? 'آج کی خالص جمع' : 'آج کی خالص ادائیگی'}</span>
        <span>${numSpan(fmtSigned(net), net >= 0 ? 'green' : 'red')}</span>
      </div>
      <div class="total-line">
        <span class="bold">پرانا بیلنس (${numSpan('Old B.F')})</span>
        <span>${numSpan(fmtSigned(voucher.oldBf!))}</span>
      </div>
      <div class="grand-bar">
        <span>نیا بیلنس (${numSpan('New B.F')})</span>
        <span>${numSpan(fmtSigned(voucher.newBf!))}</span>
      </div>`
          : `<div class="grand-bar">
        <span>${net === 0 ? 'خالص فرق (برابر)' : net > 0 ? 'خالص جمع' : 'خالص ادائیگی'}</span>
        <span>${numSpan(formatRs(Math.abs(net), currency))}</span>
      </div>`
      }
    </div>
  `;

  const html = buildUrduDocumentHtml({
    title: `روزنامچہ واؤچر — ${voucher.batchRef}`,
    meta: {
      rightLabel: 'واؤچر نمبر:',
      rightValueHtml: numSpan(voucher.batchRef),
      rightSubHtml: `کل اندراجات: ${numSpan(voucher.rows.length)}`,
      leftLabel: 'تاریخ',
      leftValueHtml: numSpan(formatPdfDate(voucher.txDate)),
      leftSubHtml: hasBf ? `پرانا بیلنس: ${numSpan(fmtSigned(voucher.oldBf!))}` : undefined,
    },
    bodyHtml,
  });

  const safeRef = voucher.batchRef.toLowerCase().replace(/[^a-z0-9]+/gi, '-') || 'voucher';
  await renderHtmlToPdfAndSave(html, `voucher-${safeRef}-urdu.pdf`);
}
