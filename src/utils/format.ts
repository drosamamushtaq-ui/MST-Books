export function formatMoney(amount: number | undefined | null): string {
  const num = Math.round(Number(amount ?? 0) || 0);
  return num.toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
}

export function formatRs(amount: number | undefined | null, currency = 'Rs'): string {
  const num = Math.round(Math.abs(Number(amount ?? 0) || 0));
  return `${currency} ${formatMoney(num)}`;
}

export function sanitizeAmountString(raw: string, allowDecimal = true): string {
  const noCommas = String(raw ?? '').replace(/,/g, '');
  if (!allowDecimal) {
    return noCommas.replace(/\D/g, '');
  }
  let result = '';
  let seenDot = false;
  for (const ch of noCommas) {
    if (ch >= '0' && ch <= '9') {
      result += ch;
    } else if (ch === '.' && !seenDot) {
      seenDot = true;
      result += ch;
    }
  }
  return result;
}

export function formatIndianNumberString(raw: string): string {
  const str = String(raw ?? '').replace(/,/g, '').trim();
  if (!str) return '';

  const sign = str.startsWith('-') ? '-' : '';
  const unsigned = sign ? str.slice(1) : str;
  const dotIdx = unsigned.indexOf('.');
  const intPart = dotIdx >= 0 ? unsigned.slice(0, dotIdx) : unsigned;
  const decPart = dotIdx >= 0 ? unsigned.slice(dotIdx) : '';

  if (intPart.length <= 3) {
    return `${sign}${intPart}${decPart}`;
  }

  const last3 = intPart.slice(-3);
  const rest = intPart.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${sign}${rest},${last3}${decPart}`;
}

export function formatExpressionWithCommas(expr: string): string {
  if (!expr) return '';
  return expr.replace(/\d+(?:\.\d*)?|\.\d+/g, (tok) => formatIndianNumberString(tok));
}

export function formatKhataDate(isoDate: string): string {
  if (!isoDate) return '';
  const d = new Date(`${isoDate}T12:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: '2-digit',
  });
}

export function formatMonthLabel(ym: string, style: 'short' | 'long' = 'short'): string {
  if (!/^\d{4}-\d{2}$/.test(ym || '')) return ym || '';
  const d = new Date(`${ym}-01T12:00:00`);
  if (Number.isNaN(d.getTime())) return ym;
  return d.toLocaleDateString('en-US', {
    month: style,
    year: 'numeric',
  });
}

export function getInitials(name: string): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'PT';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

const EN_ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const EN_TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function enBelow100(n: number): string {
  if (n < 20) return EN_ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return o > 0 ? `${EN_TENS[t]} ${EN_ONES[o]}` : EN_TENS[t];
}

function enBelow1000(n: number): string {
  const h = Math.floor(n / 100);
  const rem = n % 100;
  if (h > 0 && rem > 0) return `${EN_ONES[h]} Hundred ${enBelow100(rem)}`;
  if (h > 0) return `${EN_ONES[h]} Hundred`;
  return enBelow100(rem);
}

export function amountToWords(amount: number | undefined | null): string {
  const whole = Math.round(Math.abs(Number(amount ?? 0) || 0));
  if (whole === 0) return 'Zero Rupees';

  const parts: string[] = [];
  const crores = Math.floor(whole / 10000000);
  const lakhs = Math.floor((whole % 10000000) / 100000);
  const thousands = Math.floor((whole % 100000) / 1000);
  const rest = whole % 1000;

  if (crores > 0) parts.push(`${amountToWordsCount(crores)} Crore`);
  if (lakhs > 0) parts.push(`${enBelow100(lakhs)} Lakh`);
  if (thousands > 0) parts.push(`${enBelow100(thousands)} Thousand`);
  if (rest > 0) parts.push(enBelow1000(rest));

  return `${parts.join(' ')} Rupees`;
}

function amountToWordsCount(n: number): string {
  if (n < 1000) return enBelow1000(n);
  const thousands = Math.floor(n / 1000);
  const rem = n % 1000;
  return rem > 0 ? `${enBelow100(thousands)} Thousand ${enBelow1000(rem)}` : `${enBelow100(thousands)} Thousand`;
}

const URDU_0_TO_99 = [
  'صفر',
  'ایک',
  'دو',
  'تین',
  'چار',
  'پانچ',
  'چھ',
  'سات',
  'آٹھ',
  'نو',
  'دس',
  'گیارہ',
  'بارہ',
  'تیرہ',
  'چودہ',
  'پندرہ',
  'سولہ',
  'سترہ',
  'اٹھارہ',
  'انیس',
  'بیس',
  'اکیس',
  'بائیس',
  'تئیس',
  'چوبیس',
  'پچیس',
  'چھبیس',
  'ستائیس',
  'اٹھائیس',
  'انتیس',
  'تیس',
  'اکتیس',
  'بتیس',
  'تینتیس',
  'چونتیس',
  'پینتیس',
  'چھتیس',
  'سینتیس',
  'اڑتیس',
  'انتالیس',
  'چالیس',
  'اکتالیس',
  'بیالیس',
  'تینتالیس',
  'چوالیس',
  'پینتالیس',
  'چھیالیس',
  'سینتالیس',
  'اڑتالیس',
  'انچاس',
  'پچاس',
  'اکاون',
  'باون',
  'ترپن',
  'چون',
  'پچپن',
  'چھپن',
  'ستاون',
  'اٹھاون',
  'انسٹھ',
  'ساٹھ',
  'اکسٹھ',
  'باسٹھ',
  'تریسٹھ',
  'چونسٹھ',
  'پینسٹھ',
  'چھیاسٹھ',
  'سڑسٹھ',
  'اڑسٹھ',
  'انہتر',
  'ستر',
  'اکہتر',
  'بہتر',
  'تہتر',
  'چوہتر',
  'پچہتر',
  'چھہتر',
  'ستتر',
  'اٹھتر',
  'اناسی',
  'اسی',
  'اکیاسی',
  'بیاسی',
  'تراسی',
  'چوراسی',
  'پچاسی',
  'چھیاسی',
  'ستاسی',
  'اٹھاسی',
  'نواسی',
  'نوے',
  'اکیانوے',
  'بانوے',
  'ترانوے',
  'چورانوے',
  'پچانوے',
  'چھیانوے',
  'ستانوے',
  'اٹھانوے',
  'ننانوے',
];

function urduBelow1000(n: number): string {
  const h = Math.floor(n / 100);
  const rem = n % 100;
  if (h > 0 && rem > 0) return `${URDU_0_TO_99[h]} سو ${URDU_0_TO_99[rem]}`;
  if (h > 0) return `${URDU_0_TO_99[h]} سو`;
  return URDU_0_TO_99[rem];
}

export function amountToUrduWords(amount: number | undefined | null): string {
  const whole = Math.round(Math.abs(Number(amount ?? 0) || 0));
  if (whole === 0) return 'صفر روپے';

  const parts: string[] = [];
  const crores = Math.floor(whole / 10000000);
  const lakhs = Math.floor((whole % 10000000) / 100000);
  const thousands = Math.floor((whole % 100000) / 1000);
  const rest = whole % 1000;

  if (crores > 0) {
    const cText = crores < 1000 ? urduBelow1000(crores) : `${urduBelow1000(Math.floor(crores / 1000))} ہزار ${crores % 1000 > 0 ? urduBelow1000(crores % 1000) : ''}`.trim();
    parts.push(`${cText} کروڑ`);
  }
  if (lakhs > 0) parts.push(`${URDU_0_TO_99[lakhs]} لاکھ`);
  if (thousands > 0) parts.push(`${URDU_0_TO_99[thousands]} ہزار`);
  if (rest > 0) parts.push(urduBelow1000(rest));

  return `${parts.join(' ')} روپے صرف`;
}
