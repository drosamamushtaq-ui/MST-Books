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
  if (t === 'BOTH') return 'گاہک و سپلائر';
  if (t === 'OTHER') return 'دیگر';
  if (t === 'INVESTOR') return 'سرمایہ کار';
  if (t === 'EXPENSE') return 'اخراجات';
  if (t === 'BANK') return 'بینک';
  return 'گاہک';
}

function accountTypeUrdu(t: string): string {
  if (t === 'ASSET') return 'اثاثہ';
  if (t === 'LIABILITY') return 'واجب الادا';
  if (t === 'EQUITY') return 'سرمایہ';
  if (t === 'REVENUE') return 'آمدنی';
  if (t === 'EXPENSE') return 'اخراجات';
  return t;
}

function billTypeUrdu(t: BillView['bill_type']): string {
  if (t === 'PURCHASE_BILL') return 'خریداری بل';
  return 'بل';
}

function buildUrduDocumentHtml(opts: {
  profile: BusinessProfile;
  title: string;
  meta?: {
    rightLabel?: string;
    rightValue?: string;
    rightSub?: string;
    rightSubLines?: string[];
    leftLabel?: string;
    leftValue?: string;
    leftSub?: string;
  };
  bodyHtml: string;
  detailsNote?: string;
}): string {
  const generated = new Date().toLocaleDateString('en-GB');
  const { profile, title, meta, bodyHtml, detailsNote } = opts;

  return `<!doctype html>
<html lang="ur" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Noto+Naskh+Arabic:wght@500;600;700&display=swap" rel="stylesheet" />
  <style>
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: 794px;
      background: #FFFFFF;
      color: #000000;
      font-family: "Noto Naskh Arabic", Tahoma, Arial, sans-serif;
      font-weight: 600;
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
      height: 14px;
      background: linear-gradient(135deg, #D9381E 0%, #EE5A24 60%, #F47920 100%);
      width: 100%;
    }
    .content {
      padding: 24px 36px 20px 36px;
      flex: 1;
    }
    .biz-header {
      border-bottom: 2px solid #F7B59B;
      padding-bottom: 12px;
      text-align: right;
    }
    .biz-name {
      margin: 0;
      font-size: 24px;
      font-weight: 700;
      color: #C82D14;
      line-height: 1.5;
    }
    .biz-phone {
      margin: 2px 0 0 0;
      font-size: 15px;
      font-weight: 700;
      color: #000000;
      direction: ltr;
      text-align: right;
      unicode-bidi: isolate;
    }
    .biz-address {
      margin: 3px 0 0 0;
      font-size: 14px;
      font-weight: 600;
      color: #1E293B;
      line-height: 1.6;
    }
    .doc-title-wrap {
      text-align: center;
      margin: 16px 0 14px 0;
    }
    .doc-title {
      display: inline-block;
      background: #FFF4EE;
      border: 2px solid #EE5A24;
      color: #C82D14;
      font-size: 21px;
      font-weight: 700;
      padding: 5px 28px;
      border-radius: 999px;
    }
    .meta-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 20px;
      margin-bottom: 16px;
      padding: 10px 14px;
      background: #FFF9F6;
      border: 1.5px solid #F7B59B;
      border-radius: 10px;
    }
    .meta-box {
      min-width: 0;
    }
    .meta-box.left {
      text-align: left;
    }
    .meta-label {
      font-size: 13px;
      font-weight: 700;
      color: #475569;
      margin: 0 0 2px 0;
    }
    .meta-value {
      font-size: 18px;
      font-weight: 700;
      color: #000000;
      margin: 0;
      line-height: 1.45;
    }
    .meta-sub {
      font-size: 14px;
      font-weight: 700;
      color: #1E293B;
      margin: 3px 0 0 0;
      line-height: 1.5;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 6px;
      font-size: 14.5px;
      font-weight: 600;
    }
    thead th {
      background: #EE5A24;
      color: #FFFFFF;
      font-weight: 700;
      font-size: 14.5px;
      padding: 9px 10px;
      border: 1.5px solid #D9381E;
      text-align: right;
    }
    thead th.center { text-align: center; }
    thead th.left { text-align: left; }
    tbody td {
      padding: 8px 10px;
      border: 1.5px solid #F7B59B;
      color: #000000;
      font-weight: 600;
      vertical-align: middle;
    }
    tbody tr:nth-child(even) {
      background: #FFF6F2;
    }
    tfoot td {
      padding: 9px 10px;
      border: 1.5px solid #EE5A24;
      background: #FFEEE6;
      font-weight: 700;
      font-size: 14.5px;
      color: #C82D14;
    }
    .num {
      direction: ltr;
      unicode-bidi: isolate;
      text-align: left;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      font-weight: 700;
    }
    .center { text-align: center; }
    .green { color: #0B6E31; font-weight: 700; }
    .red { color: #B71C1C; font-weight: 700; }
    .bold { font-weight: 700; }
    .totals-box {
      margin-top: 14px;
      border-top: 2px solid #EE5A24;
      padding-top: 8px;
    }
    .total-line {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 6px 8px;
      font-size: 15px;
      font-weight: 700;
      color: #000000;
      border-bottom: 1.5px solid #F7B59B;
    }
    .grand-bar {
      margin-top: 8px;
      background: #FFF2EC;
      border: 2px solid #EE5A24;
      border-radius: 8px;
      padding: 10px 14px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 18px;
      font-weight: 700;
      color: #C82D14;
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
      font-size: 14px;
      font-weight: 600;
      color: #000000;
      border-bottom: 1.5px solid #F7B59B;
      padding-bottom: 8px;
      margin: 0;
      min-height: 22px;
      line-height: 1.65;
    }
    .footer-bar {
      padding: 10px 36px 16px 36px;
      border-top: 1.5px solid #F7B59B;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12px;
      font-weight: 600;
      color: #334155;
    }
    .section-row td {
      background: #FFE5D8 !important;
      color: #C82D14;
      font-weight: 700;
      font-size: 15px;
    }
  </style>
</head>
<body>
  <div class="page-wrap">
    <div>
      <div class="top-bar"></div>
      <div class="content">
        <div class="biz-header">
          <h1 class="biz-name">${esc(profile.business_name || 'کاروباری کھاتہ')}</h1>
          ${profile.phone ? `<p class="biz-phone">${esc(profile.phone)}</p>` : ''}
          ${profile.address ? `<p class="biz-address">${esc(profile.address)}</p>` : ''}
        </div>

        <div class="doc-title-wrap">
          <span class="doc-title">${esc(title)}</span>
        </div>

        ${
          meta && (meta.rightLabel || meta.leftLabel)
            ? `<div class="meta-row">
                <div class="meta-box">
                  ${meta.rightLabel ? `<p class="meta-label">${esc(meta.rightLabel)}</p>` : ''}
                  ${meta.rightValue ? `<p class="meta-value">${esc(meta.rightValue)}</p>` : ''}
                  ${meta.rightSub ? `<p class="meta-sub">${esc(meta.rightSub)}</p>` : ''}
                  ${
                    meta.rightSubLines && meta.rightSubLines.length > 0
                      ? meta.rightSubLines
                          .map((line) => `<p class="meta-sub">${esc(line)}</p>`)
                          .join('')
                      : ''
                  }
                </div>
                <div class="meta-box left">
                  ${meta.leftLabel ? `<p class="meta-label">${esc(meta.leftLabel)}</p>` : ''}
                  ${meta.leftValue ? `<p class="meta-value num">${esc(meta.leftValue)}</p>` : ''}
                  ${meta.leftSub ? `<p class="meta-sub num">${esc(meta.leftSub)}</p>` : ''}
                </div>
              </div>`
            : ''
        }

        ${bodyHtml}

        ${
          detailsNote !== undefined
            ? `<div class="details-box">
                <p class="details-title">تفصیلات</p>
                <p class="details-text">${esc(detailsNote.trim() || '—')}</p>
              </div>`
            : ''
        }
      </div>
    </div>

    <div class="footer-bar">
      <span>${esc(profile.business_name)} · تاریخ اجراء: <span class="num">${esc(generated)}</span></span>
      <span>اورنج و وائٹ اردو لیجر رپورٹ</span>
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

    // Wait for fonts & layout to settle (with safe fallback timeout)
    await Promise.race([
      (async () => {
        await new Promise((r) => setTimeout(r, 80));
        if (doc.fonts?.ready) {
          await doc.fonts.ready;
        }
      })(),
      new Promise((r) => setTimeout(r, 1200)),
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
  const partyLabel = bill.bill_type === 'PURCHASE_BILL' ? 'خریداری از:' : 'بل بنام:';

  const rows =
    bill.items.length > 0
      ? bill.items.map((it, idx) => ({
          idx: idx + 1,
          name: it.item_name,
          weight: it.qty,
          rateText: `${formatMoney(it.rate)} ${it.rate_unit === 'MANN' ? 'فی من' : 'فی کلو'}`,
          amount: it.amount,
        }))
      : [
          {
            idx: 1,
            name: bill.notes || `${docTitle} #${bill.bill_number}`,
            weight: bill.total_weight || 0,
            rateText: formatMoney(bill.total),
            amount: bill.total,
          },
        ];

  const totalWeight = bill.items.reduce((acc, it) => acc + Number(it.qty || 0), 0);
  const itemsSubtotal = Math.round(
    bill.subtotal > 0 ? bill.subtotal : Math.max(0, bill.total - bill.labour_amount),
  );
  const prevBal = Math.round(Number(bill.previous_balance || 0));
  const grandTotal = Math.round(bill.total + prevBal);

  const bodyHtml = `
    <table>
      <thead>
        <tr>
          <th class="center" style="width:44px;">#</th>
          <th>آئٹم / تفصیل</th>
          <th class="left" style="width:110px;">وزن (کلو)</th>
          <th class="left" style="width:150px;">ریٹ</th>
          <th class="left" style="width:120px;">رقم</th>
        </tr>
      </thead>
      <tbody>
        ${rows
          .map(
            (r) => `
          <tr>
            <td class="center num">${r.idx}</td>
            <td class="bold">${esc(r.name)}</td>
            <td class="num">${r.weight > 0 ? `${esc(Number(r.weight.toFixed(3)))} کلو` : '—'}</td>
            <td class="num">${esc(r.rateText)}</td>
            <td class="num bold">${esc(formatMoney(r.amount))}</td>
          </tr>`,
          )
          .join('')}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="2">کل وزن (تمام آئٹمز)</td>
          <td class="num">${esc(Number(totalWeight.toFixed(3)))} کلو</td>
          <td>اشیاء کا کل</td>
          <td class="num">${esc(formatRs(itemsSubtotal, currency))}</td>
        </tr>
      </tfoot>
    </table>

    <div class="totals-box">
      ${
        bill.labour_amount > 0
          ? `<div class="total-line">
              <span>مزدوری (Labour)</span>
              <span class="num bold">+ ${esc(formatRs(bill.labour_amount, currency))}</span>
            </div>`
          : ''
      }
      <div class="total-line">
        <span class="bold">موجودہ بل ٹوٹل</span>
        <span class="num bold">${esc(formatRs(bill.total, currency))}</span>
      </div>
      ${
        prevBal !== 0
          ? `<div class="total-line">
              <span>سابقہ بیلنس (${prevBal > 0 ? 'جمع' : 'منفی / کٹوتی'})</span>
              <span class="num ${prevBal > 0 ? 'red' : 'green'}">${prevBal > 0 ? '+' : '-'} ${esc(
                formatRs(Math.abs(prevBal), currency),
              )}</span>
            </div>`
          : ''
      }
      <div class="grand-bar">
        <span>کل میزان (Grand Total)</span>
        <span class="num">${grandTotal < 0 ? '-' : ''}${esc(formatRs(Math.abs(grandTotal), currency))}</span>
      </div>
      <div style="margin-top: 6px; padding: 2px 6px; font-size: 13px; font-weight: 600; color: #D9381E; text-align: right;">
        کل میزان لفظوں میں: ${esc(grandTotal < 0 ? 'منفی ' : '')}${esc(amountToUrduWords(grandTotal))}
      </div>
    </div>
  `;

  const partySubLines: string[] = [];
  if (bill.mill_name?.trim()) {
    partySubLines.push(`مل کا نام: ${bill.mill_name.trim()}`);
  }
  if (bill.vehicle_number?.trim()) {
    partySubLines.push(`گاڑی نمبر: ${bill.vehicle_number.trim()}`);
  }

  const html = buildUrduDocumentHtml({
    profile,
    title: docTitle,
    meta: {
      rightLabel: partyLabel,
      rightValue: bill.party_name,
      rightSubLines: partySubLines,
      leftLabel: `${docTitle} نمبر # ${bill.bill_number}`,
      leftValue: formatPdfDate(bill.bill_date),
      leftSub: bill.bill_time || undefined,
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
          <th style="width:120px;">تاریخ</th>
          <th>تفصیل</th>
          <th style="width:90px;">حوالہ</th>
          <th class="left" style="width:95px;">آپ نے دیے</th>
          <th class="left" style="width:95px;">آپ نے لیے</th>
          <th class="left" style="width:115px;">بیلنس</th>
        </tr>
      </thead>
      <tbody>
        ${orderedRows
          .map(
            (t) => `
          <tr>
            <td class="num">${esc(formatPdfDate(t.tx_date))} ${esc(t.tx_time)}</td>
            <td>${esc(t.memo || '—')}</td>
            <td>${esc(t.source_ref || (t.source_type === 'BILL' ? 'بل' : 'اندراج'))}</td>
            <td class="num red">${t.direction === 'GAVE' ? esc(formatMoney(t.amount)) : ''}</td>
            <td class="num green">${t.direction === 'GOT' ? esc(formatMoney(t.amount)) : ''}</td>
            <td class="num bold">${esc(formatRs(t.running_balance, currency))} (${t.running_balance >= 0 ? 'دینا' : 'لینا'})</td>
          </tr>`,
          )
          .join('')}
      </tbody>
    </table>
    <div class="totals-box">
      <div class="total-line">
        <span>کل آپ نے دیے</span>
        <span class="num red">${esc(formatRs(party.total_gave, currency))}</span>
      </div>
      <div class="total-line">
        <span>کل آپ نے لیے</span>
        <span class="num green">${esc(formatRs(party.total_got, currency))}</span>
      </div>
      <div class="grand-bar">
        <span>موجودہ بیلنس (${balDir})</span>
        <span class="num">${esc(formatRs(party.balance, currency))}</span>
      </div>
    </div>
  `;

  const html = buildUrduDocumentHtml({
    profile,
    title: 'پارٹی کھاتہ بیان',
    meta: {
      rightLabel: 'پارٹی اکاؤنٹ:',
      rightValue: party.name,
      rightSub: `${partyTypeUrdu(party.party_type)}${party.phone ? ` · ${party.phone}` : ''}`,
      leftLabel: `موجودہ بیلنس (${balDir})`,
      leftValue: formatRs(party.balance, currency),
      leftSub: `تاریخ: ${formatPdfDate(new Date().toISOString().slice(0, 10))}`,
    },
    bodyHtml,
    detailsNote: `کل دیے: ${formatRs(party.total_gave, currency)}  |  کل لیے: ${formatRs(party.total_got, currency)}  |  موجودہ بیلنس: ${formatRs(party.balance, currency)}`,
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
          <th class="center" style="width:40px;">#</th>
          <th>پارٹی کا نام</th>
          <th style="width:80px;">قسم</th>
          <th style="width:110px;">فون</th>
          <th class="left" style="width:115px;">آپ نے دینے ہیں</th>
          <th class="left" style="width:115px;">آپ نے لینے ہیں</th>
        </tr>
      </thead>
      <tbody>
        ${parties
          .map(
            (p, idx) => `
          <tr>
            <td class="center num">${idx + 1}</td>
            <td class="bold">${esc(p.name)}</td>
            <td>${esc(partyTypeUrdu(p.party_type))}</td>
            <td class="num">${esc(p.phone || '—')}</td>
            <td class="num green">${p.balance >= 0 ? esc(formatMoney(p.balance)) : ''}</td>
            <td class="num red">${p.balance < 0 ? esc(formatMoney(Math.abs(p.balance))) : ''}</td>
          </tr>`,
          )
          .join('')}
      </tbody>
    </table>
    <div class="totals-box">
      <div class="total-line">
        <span>کل آپ نے دینے ہیں</span>
        <span class="num green">${esc(formatRs(give, currency))}</span>
      </div>
      <div class="total-line">
        <span>کل آپ نے لینے ہیں</span>
        <span class="num red">${esc(formatRs(get, currency))}</span>
      </div>
    </div>
  `;

  const html = buildUrduDocumentHtml({
    profile,
    title: 'پارٹی بیلنس رپورٹ',
    meta: {
      rightLabel: 'زمرہ:',
      rightValue: scopeLabel,
      rightSub: `کل ${parties.length} پارٹیاں`,
      leftLabel: 'خلاصہ',
      leftValue: `دینا: ${formatRs(give, currency)}`,
      leftSub: `لینا: ${formatRs(get, currency)}`,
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
      ? 'خریداری بل بک رپورٹ'
      : tabLabel.includes('Counter')
        ? 'کاؤنٹر سیل رپورٹ'
        : 'بل بک رپورٹ';

  const bodyHtml = `
    <table>
      <thead>
        <tr>
          <th class="center" style="width:40px;">#</th>
          <th style="width:80px;">بل نمبر</th>
          <th style="width:95px;">تاریخ</th>
          <th>پارٹی / اکاؤنٹ</th>
          <th class="left" style="width:90px;">وزن (کلو)</th>
          <th class="left" style="width:85px;">مزدوری</th>
          <th class="left" style="width:110px;">موجودہ بل</th>
        </tr>
      </thead>
      <tbody>
        ${bills
          .map(
            (b, idx) => `
          <tr>
            <td class="center num">${idx + 1}</td>
            <td class="num bold">${esc(b.bill_number)}</td>
            <td class="num">${esc(formatPdfDate(b.bill_date))}</td>
            <td>
              <div class="bold">${esc(b.party_name)}</div>
              ${b.mill_name ? `<div style="font-size:12px;color:#334155;">مل: ${esc(b.mill_name)}</div>` : ''}
              ${b.vehicle_number ? `<div style="font-size:12px;color:#334155;">گاڑی: ${esc(b.vehicle_number)}</div>` : ''}
            </td>
            <td class="num">${b.total_weight > 0 ? `${esc(Number(b.total_weight.toFixed(3)))} کلو` : '—'}</td>
            <td class="num">${b.labour_amount > 0 ? esc(formatMoney(b.labour_amount)) : '—'}</td>
            <td class="num bold">${esc(formatRs(b.total, currency))}</td>
          </tr>`,
          )
          .join('')}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="4">کل میزان (${bills.length} بل)</td>
          <td class="num">${esc(Number(totalWeight.toFixed(3)))} کلو</td>
          <td>—</td>
          <td class="num">${esc(formatRs(total, currency))}</td>
        </tr>
      </tfoot>
    </table>
  `;

  const html = buildUrduDocumentHtml({
    profile,
    title: urduTitle,
    meta: {
      rightLabel: 'رپورٹ کی قسم:',
      rightValue: urduTitle,
      rightSub: `کل ${bills.length} بل`,
      leftLabel: 'مجموعی رقم',
      leftValue: formatRs(total, currency),
      leftSub: formatPdfDate(new Date().toISOString().slice(0, 10)),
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
          <th style="width:90px;">تاریخ</th>
          <th>پارٹی / عنوان</th>
          <th>تفصیل</th>
          <th class="left" style="width:95px;">آپ نے دیے</th>
          <th class="left" style="width:95px;">آپ نے لیے</th>
          <th class="left" style="width:105px;">بیلنس</th>
        </tr>
      </thead>
      <tbody>
        ${orderedTransactions
          .map(
            (t) => `
          <tr>
            <td class="num">${esc(formatPdfDate(t.date))}</td>
            <td class="bold">${esc(t.party_name)}</td>
            <td>${esc(t.memo || '—')}</td>
            <td class="num red">${t.direction === 'GAVE' ? esc(formatMoney(t.amount)) : ''}</td>
            <td class="num green">${t.direction === 'GOT' ? esc(formatMoney(t.amount)) : ''}</td>
            <td class="num bold">${t.running_balance < 0 ? '-' : ''}${esc(formatRs(t.running_balance, currency))}</td>
          </tr>`,
          )
          .join('')}
      </tbody>
    </table>
    <div class="totals-box">
      <div class="total-line">
        <span>کل آپ نے دیے</span>
        <span class="num red">${esc(formatRs(totals.gave, currency))}</span>
      </div>
      <div class="total-line">
        <span>کل آپ نے لیے</span>
        <span class="num green">${esc(formatRs(totals.got, currency))}</span>
      </div>
      <div class="grand-bar">
        <span>خالص بیلنس</span>
        <span class="num">${totals.net < 0 ? '-' : ''}${esc(formatRs(totals.net, currency))}</span>
      </div>
    </div>
  `;

  const html = buildUrduDocumentHtml({
    profile,
    title: 'تمام اندراجات کی رپورٹ',
    meta: {
      rightLabel: 'شامل اندراجات:',
      rightValue: `${transactions.length} اندراجات`,
      leftLabel: 'خالص بیلنس',
      leftValue: `${totals.net < 0 ? '-' : ''}${formatRs(totals.net, currency)}`,
      leftSub: formatPdfDate(new Date().toISOString().slice(0, 10)),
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
          <th style="width:140px;">زمرہ</th>
          <th>اکاؤنٹ / تفصیل</th>
          <th class="left" style="width:150px;">رقم</th>
        </tr>
      </thead>
      <tbody>
        <tr class="section-row"><td colspan="3">ماہانہ فروخت اور خریداری (${esc(monthLabel)})</td></tr>
        <tr>
          <td>فروخت</td>
          <td class="bold">ماہانہ فروخت (Sale Bills)</td>
          <td class="num green">${esc(formatRs(pl.total_sales, currency))}</td>
        </tr>
        <tr>
          <td>خریداری</td>
          <td class="bold">ماہانہ خریداری (Purchase Bills)</td>
          <td class="num red">- ${esc(formatRs(pl.total_purchases, currency))}</td>
        </tr>
        <tr>
          <td class="bold">ذیلی کل</td>
          <td class="bold">خام منافع (فروخت − خریداری)</td>
          <td class="num ${pl.gross_profit >= 0 ? 'green' : 'red'}">${pl.gross_profit < 0 ? '-' : ''}${esc(formatRs(pl.gross_profit, currency))}</td>
        </tr>

        <tr class="section-row"><td colspan="3">ماہانہ اخراجات از پارٹی (Expense Category from Party)</td></tr>
        ${
          pl.party_expenses.length === 0
            ? `<tr>
                <td>اخراجات</td>
                <td>اس مہینے کوئی پارٹی اخراجات درج نہیں ہیں</td>
                <td class="num">${esc(formatRs(0, currency))}</td>
              </tr>`
            : pl.party_expenses
                .map(
                  (e) => `
                <tr>
                  <td>پارٹی اخراجات</td>
                  <td class="bold">${esc(e.name)}</td>
                  <td class="num red">${esc(formatRs(e.amount, currency))}</td>
                </tr>`,
                )
                .join('')
        }
        <tr>
          <td class="bold">ذیلی کل</td>
          <td class="bold">کل پارٹی اخراجات (Expense Party)</td>
          <td class="num red">- ${esc(formatRs(pl.total_party_expenses, currency))}</td>
        </tr>
      </tbody>
    </table>
    <div class="totals-box">
      <div class="total-line">
        <span>ماہانہ فروخت (${esc(monthLabel)})</span>
        <span class="num green">${esc(formatRs(pl.total_sales, currency))}</span>
      </div>
      <div class="total-line">
        <span>ماہانہ خریداری (${esc(monthLabel)})</span>
        <span class="num red">- ${esc(formatRs(pl.total_purchases, currency))}</span>
      </div>
      <div class="total-line">
        <span>ماہانہ پارٹی اخراجات</span>
        <span class="num red">- ${esc(formatRs(pl.total_party_expenses, currency))}</span>
      </div>
      <div class="grand-bar">
        <span>${pl.net_income >= 0 ? 'ماہانہ خالص منافع' : 'ماہانہ خالص نقصان'}</span>
        <span class="num">${pl.net_income < 0 ? '-' : ''}${esc(formatRs(pl.net_income, currency))}</span>
      </div>
    </div>
  `;

  const html = buildUrduDocumentHtml({
    profile,
    title: 'ماہانہ نفع و نقصان کی رپورٹ',
    meta: {
      rightLabel: 'مہینہ:',
      rightValue: monthLabel,
      rightSub: 'ہر مہینے کی فروخت اور خریداری صفر سے شروع ہوتی ہے',
      leftLabel: pl.net_income >= 0 ? 'خالص منافع' : 'خالص نقصان',
      leftValue: `${pl.net_income < 0 ? '-' : ''}${formatRs(pl.net_income, currency)}`,
      leftSub: formatPdfDate(new Date().toISOString().slice(0, 10)),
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
          <th class="left" style="width:140px;">رقم</th>
        </tr>
      </thead>
      <tbody>
        <tr class="section-row"><td colspan="3">اثاثہ جات (Assets)</td></tr>
        ${bs.assets
          .map(
            (a) => `
          <tr>
            <td>اثاثہ</td>
            <td>${esc(a.name)}</td>
            <td class="num bold">${esc(formatRs(a.amount, currency))}</td>
          </tr>`,
          )
          .join('')}
        <tr>
          <td class="bold">کل</td>
          <td class="bold">کل اثاثہ جات</td>
          <td class="num bold">${esc(formatRs(bs.total_assets, currency))}</td>
        </tr>
        <tr class="section-row"><td colspan="3">واجبات (Liabilities)</td></tr>
        ${bs.liabilities
          .map(
            (l) => `
          <tr>
            <td>واجب الادا</td>
            <td>${esc(l.name)}</td>
            <td class="num bold">${esc(formatRs(l.amount, currency))}</td>
          </tr>`,
          )
          .join('')}
        <tr>
          <td class="bold">کل</td>
          <td class="bold">کل واجبات</td>
          <td class="num bold">${esc(formatRs(bs.total_liabilities, currency))}</td>
        </tr>
        <tr class="section-row"><td colspan="3">مالک کا سرمایہ (Equity)</td></tr>
        ${bs.equities
          .map(
            (eq) => `
          <tr>
            <td>سرمایہ</td>
            <td>${esc(eq.name)}</td>
            <td class="num bold">${esc(formatRs(eq.amount, currency))}</td>
          </tr>`,
          )
          .join('')}
        <tr>
          <td>سرمایہ</td>
          <td>موجودہ خالص منافع</td>
          <td class="num bold">${esc(formatRs(bs.current_net_income, currency))}</td>
        </tr>
        <tr>
          <td class="bold">کل میزان</td>
          <td class="bold">کل واجبات اور سرمایہ</td>
          <td class="num bold">${esc(formatRs(bs.total_liabilities_and_equity, currency))}</td>
        </tr>
      </tbody>
    </table>
  `;

  const html = buildUrduDocumentHtml({
    profile,
    title: 'بیلنس شیٹ',
    meta: {
      rightLabel: 'تاریخ:',
      rightValue: formatPdfDate(new Date().toISOString().slice(0, 10)),
      leftLabel: 'کل اثاثہ جات',
      leftValue: formatRs(bs.total_assets, currency),
      leftSub: `واجبات + سرمایہ: ${formatRs(bs.total_liabilities_and_equity, currency)}`,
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
          <th class="left" style="width:120px;">ڈیبٹ</th>
          <th class="left" style="width:120px;">کریڈٹ</th>
        </tr>
      </thead>
      <tbody>
        ${tb.rows
          .map(
            (r) => `
          <tr>
            <td class="num">${esc(r.code)}</td>
            <td class="bold">${esc(r.name)}</td>
            <td>${esc(accountTypeUrdu(r.type))}</td>
            <td class="num">${r.debit > 0 ? esc(formatMoney(r.debit)) : ''}</td>
            <td class="num">${r.credit > 0 ? esc(formatMoney(r.credit)) : ''}</td>
          </tr>`,
          )
          .join('')}
      </tbody>
      <tfoot>
        <tr>
          <td colspan="3">کل میزان</td>
          <td class="num">${esc(formatRs(tb.total_debit, currency))}</td>
          <td class="num">${esc(formatRs(tb.total_credit, currency))}</td>
        </tr>
      </tfoot>
    </table>
  `;

  const html = buildUrduDocumentHtml({
    profile,
    title: 'ٹرائل بیلنس',
    meta: {
      rightLabel: 'فعال اکاؤنٹس:',
      rightValue: `${tb.rows.length} اکاؤنٹس`,
      leftLabel: 'کل ڈیبٹ / کریڈٹ',
      leftValue: formatRs(tb.total_debit, currency),
      leftSub: formatPdfDate(new Date().toISOString().slice(0, 10)),
    },
    bodyHtml,
  });

  await renderHtmlToPdfAndSave(html, 'trial-balance-urdu.pdf');
}

export async function downloadGeneralLedgerPdf(
  profile: BusinessProfile,
  entries: JournalEntryView[],
): Promise<void> {
  const orderedEntries = [...entries].reverse();
  const rowsHtml: string[] = [];
  for (const e of orderedEntries) {
    e.lines.forEach((l, idx) => {
      rowsHtml.push(`
        <tr>
          <td class="num">${idx === 0 ? `#${e.id}` : ''}</td>
          <td class="num">${idx === 0 ? esc(formatPdfDate(e.date)) : ''}</td>
          <td>${idx === 0 ? esc(e.description) : ''}</td>
          <td>${esc(l.code)} ${esc(l.name)}</td>
          <td class="num">${l.debit > 0 ? esc(formatMoney(l.debit)) : ''}</td>
          <td class="num">${l.credit > 0 ? esc(formatMoney(l.credit)) : ''}</td>
        </tr>`);
    });
  }

  const bodyHtml = `
    <table>
      <thead>
        <tr>
          <th style="width:55px;">نمبر</th>
          <th style="width:90px;">تاریخ</th>
          <th>تفصیل</th>
          <th>اکاؤنٹ</th>
          <th class="left" style="width:90px;">ڈیبٹ</th>
          <th class="left" style="width:90px;">کریڈٹ</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml.join('')}
      </tbody>
    </table>
  `;

  const html = buildUrduDocumentHtml({
    profile,
    title: 'جنرل جرنل لیجر',
    meta: {
      rightLabel: 'اندراجات:',
      rightValue: `${entries.length} اندراجات`,
      leftLabel: 'تاریخ رپورٹ',
      leftValue: formatPdfDate(new Date().toISOString().slice(0, 10)),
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
          <th class="center" style="width:38px;">#</th>
          <th>آئٹم کا نام</th>
          <th class="center" style="width:75px;">یونٹ</th>
          <th class="left" style="width:140px;">کل خریداری</th>
          <th class="left" style="width:140px;">کل فروخت</th>
          <th class="left" style="width:110px;">موجودہ اسٹاک</th>
        </tr>
      </thead>
      <tbody>
        ${itemDetails
          .map(
            ({ item, purchasedQty, purchasedAmt, soldQty, soldAmt }, idx) => `
          <tr>
            <td class="center num">${idx + 1}</td>
            <td class="bold">${esc(item.name)}</td>
            <td class="center">${esc(item.unit)}</td>
            <td class="num green">${Number(purchasedQty.toFixed(2))} (${esc(formatRs(purchasedAmt, currency))})</td>
            <td class="num red">${Number(soldQty.toFixed(2))} (${esc(formatRs(soldAmt, currency))})</td>
            <td class="num bold">${esc(Number(item.quantity.toFixed(2)))} ${esc(item.unit)}</td>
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
        <span>کل خریداری</span>
        <span class="num green">${esc(formatRs(grandPurchasedAmt, currency))}</span>
      </div>
      <div class="total-line">
        <span>کل فروخت</span>
        <span class="num red">${esc(formatRs(grandSoldAmt, currency))}</span>
      </div>
      <div class="grand-bar">
        <span>کل اسٹاک آئٹمز</span>
        <span class="num">${items.length}</span>
      </div>
    </div>
  `;

  const html = buildUrduDocumentHtml({
    profile,
    title: 'اسٹاک بک رپورٹ',
    meta: {
      rightLabel: 'کل اشیاء:',
      rightValue: `${items.length} آئٹمز`,
      leftLabel: 'تاریخ رپورٹ',
      leftValue: formatPdfDate(new Date().toISOString().slice(0, 10)),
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
          <th class="left" style="width:140px;">مقدار / وزن</th>
          <th class="left" style="width:150px;">کل رقم</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td class="bold">کل خریداری</td>
          <td class="num green">${Number(purchasedQty.toFixed(2))} کلو</td>
          <td class="num green bold">${esc(formatRs(purchasedAmt, currency))}</td>
        </tr>
        <tr>
          <td class="bold">کل فروخت</td>
          <td class="num red">${Number(soldQty.toFixed(2))} کلو</td>
          <td class="num red bold">${esc(formatRs(soldAmt, currency))}</td>
        </tr>
      </tbody>
    </table>
    <div class="totals-box">
      <div class="total-line">
        <span>آئٹم کا نام</span>
        <span class="bold">${esc(item.name)} (${esc(item.unit)})</span>
      </div>
      <div class="grand-bar">
        <span>موجودہ اسٹاک</span>
        <span class="num">${esc(Number(item.quantity.toFixed(2)))} ${esc(item.unit)}</span>
      </div>
    </div>
  `;

  const html = buildUrduDocumentHtml({
    profile,
    title: `اسٹاک آئٹم رپورٹ — ${item.name}`,
    meta: {
      rightLabel: 'آئٹم / یونٹ:',
      rightValue: `${item.name} (${item.unit})`,
      leftLabel: 'موجودہ اسٹاک',
      leftValue: `${Number(item.quantity.toFixed(2))} ${item.unit}`,
      leftSub: formatPdfDate(new Date().toISOString().slice(0, 10)),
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
          <th class="center" style="width:36px;">#</th>
          <th>پارٹی اکاؤنٹ</th>
          <th>تفصیل</th>
          <th class="left" style="width:125px;">بنام (آپ نے دیے)</th>
          <th class="left" style="width:125px;">جمع (آپ نے لیے)</th>
        </tr>
      </thead>
      <tbody>
        ${voucher.rows
          .map(
            (r, idx) => `
          <tr>
            <td class="center num">${idx + 1}</td>
            <td class="bold">${esc(r.party_name)}</td>
            <td>${esc(r.memo || '—')}</td>
            <td class="num red">${r.direction === 'GAVE' ? esc(formatRs(r.amount, currency)) : '—'}</td>
            <td class="num green">${r.direction === 'GOT' ? esc(formatRs(r.amount, currency)) : '—'}</td>
          </tr>`,
          )
          .join('')}
      </tbody>
    </table>
    <div class="totals-box">
      <div class="total-line">
        <span>کل بنام (آپ نے دیے)</span>
        <span class="num red">${esc(formatRs(voucher.totalDebit, currency))}</span>
      </div>
      <div class="total-line">
        <span>کل جمع (آپ نے لیے)</span>
        <span class="num green">${esc(formatRs(voucher.totalCredit, currency))}</span>
      </div>
      ${
        hasBf
          ? `<div class="total-line">
        <span>${net === 0 ? 'خالص فرق (برابر)' : net > 0 ? 'خالص جمع (وصولی)' : 'خالص بنام (ادائیگی)'}</span>
        <span class="num ${net >= 0 ? 'green' : 'red'}">${esc(fmtSigned(net))}</span>
      </div>
      <div class="total-line">
        <span>پرانا بی ایف (Old B.F)</span>
        <span class="num">${esc(fmtSigned(voucher.oldBf!))}</span>
      </div>
      <div class="grand-bar">
        <span>نیا بی ایف (New BF)</span>
        <span class="num">${esc(fmtSigned(voucher.newBf!))}</span>
      </div>`
          : `<div class="grand-bar">
        <span>${net === 0 ? 'خالص فرق (برابر)' : net > 0 ? 'خالص جمع (وصولی)' : 'خالص بنام (ادائیگی)'}</span>
        <span class="num">${esc(formatRs(Math.abs(net), currency))}</span>
      </div>`
      }
    </div>
  `;

  const html = buildUrduDocumentHtml({
    profile,
    title: `نیو انٹری واؤچر — ${voucher.batchRef}`,
    meta: {
      rightLabel: 'واؤچر نمبر:',
      rightValue: voucher.batchRef,
      rightSub: `کل اندراجات: ${voucher.rows.length}`,
      leftLabel: 'تاریخ',
      leftValue: formatPdfDate(voucher.txDate),
      leftSub: hasBf ? `Old B.F: ${fmtSigned(voucher.oldBf!)}` : undefined,
    },
    bodyHtml,
  });

  const safeRef = voucher.batchRef.toLowerCase().replace(/[^a-z0-9]+/gi, '-') || 'voucher';
  await renderHtmlToPdfAndSave(html, `voucher-${safeRef}-urdu.pdf`);
}
