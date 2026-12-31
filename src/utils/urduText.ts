const CACHE_STORAGE_KEY = 'ledgervoice_urdu_cache_v3';
const MAX_CACHE_ENTRIES = 1500;

const memoryCache = new Map<string, string>();
let cacheLoaded = false;

function loadLocalCache(): void {
  if (cacheLoaded) return;
  cacheLoaded = true;
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    // Drop older caches so refined Urdu spellings take effect immediately
    window.localStorage.removeItem('ledgervoice_urdu_cache_v1');
    window.localStorage.removeItem('ledgervoice_urdu_cache_v2');
    const raw = window.localStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, string>;
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof k === 'string' && typeof v === 'string' && v.trim()) {
          memoryCache.set(k, v);
        }
      }
    }
  } catch {
    // ignore storage corruption
  }
}

function saveLocalCache(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const entries = Array.from(memoryCache.entries());
    const trimmed =
      entries.length > MAX_CACHE_ENTRIES
        ? entries.slice(entries.length - MAX_CACHE_ENTRIES)
        : entries;
    const obj: Record<string, string> = {};
    for (const [k, v] of trimmed) {
      obj[k] = v;
    }
    window.localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // ignore storage quota errors
  }
}

const EXACT_URDU_MAP: Record<string, string> = {
  aqt: 'آڑھت قینچی ٹوک',
  'arhat qainchi tok': 'آڑھت قینچی ٹوک',
  'arat qainchi tok': 'آڑھت قینچی ٹوک',
  'arhat kenchi tok': 'آڑھت قینچی ٹوک',
  at: 'آڑھت ٹوک',
  'arhat tok': 'آڑھت ٹوک',
  'arat tok': 'آڑھت ٹوک',
  nigger: 'نگر',
  naggar: 'نگر',
  nagar: 'نگر',
  bora: 'بورا',
  chaant: 'چھانٹ',
  chant: 'چھانٹ',
  deg: 'دیگ',
  daig: 'دیگ',
  'cash in hand': 'نقد رقم',
  'accounts receivable': 'قابلِ وصول کھاتہ',
  inventory: 'اسٹاک / مال',
  stock: 'اسٹاک',
  'accounts payable': 'قابلِ ادائیگی کھاتہ',
  'owner capital': 'مالک کا سرمایہ',
  'product sales': 'پروڈکٹ کی فروخت',
  'service revenue': 'سروس کی آمدنی',
  'scrap sales': 'سکریپ کی فروخت',
  'scrap purchases': 'سکریپ کی خریداری',
  purchases: 'خریداری',
  'rent expense': 'کرایہ کے اخراجات',
  'utilities expense': 'بجلی و یوٹیلیٹیز کے اخراجات',
  'salaries expense': 'تنخواہوں کے اخراجات',
  'marketing expense': 'مارکیٹنگ کے اخراجات',
  'general expense': 'عام اخراجات',
  pcs: 'عدد',
  pc: 'عدد',
  piece: 'عدد',
  pieces: 'عدد',
  qty: 'تعداد',
  'qty+kg': 'تعداد اور کلو',
  kg: 'کلو',
  kgs: 'کلو',
  mann: 'من',
  unit: 'عدد',
  ft: 'فٹ',
  feet: 'فٹ',
  inch: 'انچ',
  inches: 'انچ',
};

const WORD_URDU_MAP: Record<string, string> = {
  ...EXACT_URDU_MAP,
  tr: 'ٹی آر',
  g: 'جی',
  arhat: 'آڑھت',
  arat: 'آڑھت',
  qainchi: 'قینچی',
  kenchi: 'قینچی',
  tok: 'ٹوک',
  sarya: 'سریا',
  gardar: 'گارڈر',
  gadar: 'گارڈر',
  scrap: 'سکریپ',
  new: 'نئی',
  product: 'پروڈکٹ',
  steel: 'اسٹیل',
  mill: 'مل',
  mills: 'ملز',
  foundry: 'فاؤنڈری',
  furnace: 'فرنس',
  rolling: 'رولنگ',
  rerolling: 'ری رولنگ',
  casting: 'کاسٹنگ',
  engineering: 'انجینئرنگ',
  works: 'ورکس',
  hardware: 'ہارڈویئر',
  iron: 'آئرن',
  metal: 'میٹل',
  metals: 'میٹلز',
  loha: 'لوہا',
  tamba: 'تانبا',
  peetal: 'پیتل',
  pittal: 'پیتل',
  silver: 'سلور',
  aluminium: 'ایلومینیم',
  aluminum: 'ایلومینیم',
  traders: 'ٹریڈرز',
  trader: 'ٹریڈر',
  trading: 'ٹریڈنگ',
  store: 'اسٹور',
  stores: 'اسٹورز',
  brothers: 'برادرز',
  bros: 'برادرز',
  sons: 'سنز',
  enterprises: 'انٹرپرائزز',
  company: 'کمپنی',
  co: 'کمپنی',
  ltd: 'لمیٹڈ',
  heavy: 'ہیوی',
  light: 'لائٹ',
  big: 'بڑا',
  small: 'چھوٹا',
  medium: 'درمیانہ',
  bundle: 'بنڈل',
  bundles: 'بنڈل',
  bar: 'بار',
  bars: 'بار',
  pipe: 'پائپ',
  angle: 'اینگل',
  channel: 'چینل',
  sheet: 'شیٹ',
  plate: 'پلیٹ',
  wire: 'تار',
  number: 'نمبر',
  no: 'نمبر',
  and: 'اور',
  of: 'کا',
  for: 'کے لیے',
  to: 'کو',
  from: 'سے',
  with: 'کے ساتھ',
  by: 'بذریعہ',
  auto: 'خودکار',
  generated: 'تیار شدہ',
  payment: 'ادائیگی',
  received: 'وصولی',
  paid: 'ادا شدہ',
  cash: 'نقد',
  bank: 'بینک',
  bill: 'بل',
  sale: 'فروخت',
  sales: 'فروخت',
  purchase: 'خریداری',
  labour: 'مزدوری',
  loading: 'لوڈنگ',
  cutting: 'کٹنگ',
  discount: 'رعایت',
  opening: 'ابتدائی',
  balance: 'بیلنس',
  advance: 'پیشگی',
  rent: 'کرایہ',
  transport: 'ٹرانسپورٹ',
  freight: 'کرایہ',
  weight: 'وزن',
  rate: 'ریٹ',
  total: 'کل',
  remaining: 'بقایا',
  note: 'نوٹ',
  extra: 'اضافی',
  returned: 'واپسی',
  return: 'واپسی',
  muhammad: 'محمد',
  mohammad: 'محمد',
  mohammed: 'محمد',
  md: 'محمد',
  ahmad: 'احمد',
  ahmed: 'احمد',
  ali: 'علی',
  mushtaq: 'مشتاق',
  osama: 'اسامہ',
  usama: 'اسامہ',
  talha: 'طلحہ',
  bilal: 'بلال',
  usman: 'عثمان',
  umar: 'عمر',
  umer: 'عمر',
  hamza: 'حمزہ',
  hasan: 'حسن',
  hassan: 'حسن',
  hussain: 'حسین',
  imran: 'عمران',
  kamran: 'کامران',
  salman: 'سلمان',
  faisal: 'فیصل',
  tariq: 'طارق',
  farooq: 'فاروق',
  khalid: 'خالد',
  rashid: 'راشد',
  rasheed: 'رشید',
  zahid: 'زاہد',
  shahid: 'شاہد',
  wajid: 'واجد',
  majid: 'ماجد',
  sajid: 'ساجد',
  hamid: 'حامد',
  arif: 'عارف',
  asif: 'آصف',
  yasir: 'یاسر',
  nasir: 'ناصر',
  qasim: 'قاسم',
  nadeem: 'ندیم',
  saleem: 'سلیم',
  naeem: 'نعیم',
  karim: 'کریم',
  kareem: 'کریم',
  rahim: 'رحیم',
  raheem: 'رحیم',
  rehman: 'رحمان',
  rahman: 'رحمان',
  iqbal: 'اقبال',
  javed: 'جاوید',
  akram: 'اکرم',
  aslam: 'اسلم',
  ashraf: 'اشرف',
  anwar: 'انور',
  azhar: 'اظہر',
  mazhar: 'مظہر',
  afzal: 'افضل',
  arshad: 'ارشاد',
  irfan: 'عرفان',
  rizwan: 'رضوان',
  adnan: 'عدنان',
  waqas: 'وقاص',
  zeeshan: 'ذیشان',
  awais: 'اویس',
  owais: 'اویس',
  danish: 'دانش',
  fahad: 'فہد',
  saad: 'سعد',
  zain: 'زین',
  haider: 'حیدر',
  abbas: 'عباس',
  zulfiqar: 'ذوالفقار',
  sultan: 'سلطان',
  tayyab: 'طیب',
  tahir: 'طاہر',
  latif: 'لطیف',
  shafiq: 'شفیق',
  rafiq: 'رفیق',
  hanif: 'حنیف',
  shabbir: 'شبیر',
  bashir: 'بشیر',
  nazeer: 'نذیر',
  nazir: 'نذیر',
  munir: 'منیر',
  muneer: 'منیر',
  ramzan: 'رمضان',
  ghulam: 'غلام',
  abdul: 'عبدال',
  abdullah: 'عبداللہ',
  manzoor: 'منظور',
  maqsood: 'مقصود',
  mehmood: 'محمود',
  mahmood: 'محمود',
  mustafa: 'مصطفیٰ',
  murtaza: 'مرتضیٰ',
  mujtaba: 'مجتبیٰ',
  sadiq: 'صادق',
  yousaf: 'یوسف',
  yusuf: 'یوسف',
  yaqoob: 'یعقوب',
  ibrahim: 'ابراہیم',
  ismail: 'اسماعیل',
  ayub: 'ایوب',
  ilyas: 'الیاس',
  zubair: 'زبیر',
  sohail: 'سہیل',
  naveed: 'نوید',
  jawad: 'جواد',
  fawad: 'فواد',
  shoaib: 'شعیب',
  umair: 'عمیر',
  haris: 'حارث',
  ahsan: 'احسن',
  shahzaib: 'شاہ زیب',
  shahbaz: 'شہباز',
  nawaz: 'نواز',
  sarwar: 'سرور',
  safdar: 'صفدر',
  sikandar: 'سکندر',
  amjad: 'امجد',
  asghar: 'اصغر',
  akbar: 'اکبر',
  habib: 'حبیب',
  aziz: 'عزیز',
  hafeez: 'حفیظ',
  jameel: 'جمیل',
  jamil: 'جمیل',
  kaleem: 'کلیم',
  waheed: 'وحید',
  saeed: 'سعید',
  zahoor: 'ظہور',
  zaheer: 'ظہیر',
  tanveer: 'تنویر',
  qadir: 'قادر',
  farhan: 'فرحان',
  furqan: 'فرقان',
  mohsin: 'محسن',
  mudassar: 'مدثر',
  mubashir: 'مبشر',
  waseem: 'وسیم',
  aleem: 'علیم',
  fayyaz: 'فیاض',
  riaz: 'ریاض',
  ejaz: 'اعجاز',
  ijaz: 'اعجاز',
  imtiaz: 'امتیاز',
  noman: 'نعمان',
  subhan: 'سبحان',
  sufyan: 'سفیان',
  rehmat: 'رحمت',
  barkat: 'برکت',
  liaquat: 'لیاقت',
  shaukat: 'شوکت',
  hidayat: 'ہدایت',
  inayat: 'عنایت',
  sakhawat: 'سخاوت',
  qurban: 'قربان',
  khan: 'خان',
  malik: 'ملک',
  sheikh: 'شیخ',
  butt: 'بٹ',
  chaudhry: 'چوہدری',
  ch: 'چوہدری',
  raja: 'راجہ',
  sardar: 'سردار',
  mian: 'میاں',
  mehar: 'مہر',
  mehr: 'مہر',
  haji: 'حاجی',
  chacha: 'چاچا',
  ustad: 'استاد',
  seth: 'سیٹھ',
  bhai: 'بھائی',
  sahab: 'صاحب',
  saab: 'صاحب',
  munshi: 'منشی',
  al: 'ال',
  ittefaq: 'اتفاق',
  madina: 'مدینہ',
  noor: 'نور',
  bismillah: 'بسم اللہ',
  mashallah: 'ماشاء اللہ',
  pak: 'پاک',
  pakistan: 'پاکستان',
  lahore: 'لاہور',
  karachi: 'کراچی',
  gujranwala: 'گوجرانوالہ',
  faisalabad: 'فیصل آباد',
  multan: 'ملتان',
  sialkot: 'سیالکوٹ',
  islamabad: 'اسلام آباد',
  rawalpindi: 'راولپنڈی',
  peshawar: 'پشاور',
  sargodha: 'سرگودھا',
  sheikhupura: 'شیخوپورہ',
  kasur: 'قصور',
  okara: 'اوکاڑہ',
  sahiwal: 'ساہیوال',
  bahawalpur: 'بہاولپور',
  gujrat: 'گجرات',
  jhang: 'جھنگ',
};

export function tryDeterministicTradeUrdu(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (!/[A-Za-z]/.test(trimmed)) return normalizeUrduSpacing(trimmed);

  const lower = trimmed.toLowerCase().replace(/\s+/g, ' ');
  if (EXACT_URDU_MAP[lower]) {
    return EXACT_URDU_MAP[lower];
  }

  const trMatch = trimmed.match(/^tr\s*(\d+(?:\.\d+)?)\s*g$/i);
  if (trMatch) {
    return `ٹی آر ${trMatch[1]} جی`;
  }

  const saryaInchMatch = trimmed.match(/^sarya\s+(\d+(?:\/\d+)?)"?\s*(?:inch|in)?$/i);
  if (saryaInchMatch) {
    return /inch|in$/i.test(trimmed) || trimmed.includes('"')
      ? `سریا ${saryaInchMatch[1]} انچ`
      : `سریا ${saryaInchMatch[1]}`;
  }

  const gardarMatch = trimmed.match(/^g(?:ar)?dar\s+([0-9.*x×/\-]+)$/i);
  if (gardarMatch) {
    return `گارڈر ${gardarMatch[1]}`;
  }

  const autoPurchaseMatch = trimmed.match(/^auto[- ]generated from purchase bill\s*#?\s*(.+)$/i);
  if (autoPurchaseMatch) {
    return `خریداری بل نمبر ${autoPurchaseMatch[1].trim()} سے خودکار طور پر تیار کردہ`;
  }

  const autoSaleMatch = trimmed.match(/^auto[- ]linked sale bill\s*#?\s*(.+)$/i);
  if (autoSaleMatch) {
    return `فروخت کے بل نمبر ${autoSaleMatch[1].trim()} سے منسلک`;
  }

  return null;
}

export function normalizeUrduSpacing(input: string): string {
  return String(input ?? '')
    .replace(/\u200c\s+/g, ' ')
    .replace(/\s+\u200c/g, ' ')
    .replace(/خودکار\s+تیار\s+شدہ/g, 'خودکار طور پر تیار کردہ')
    .replace(/\s+([،۔؟!:؛])/g, '$1')
    .replace(/([،۔؟!؛])(?=[^\s])/g, '$1 ')
    .replace(/:(?![\s])/g, (match, offset, str) => {
      const prev = offset > 0 ? str[offset - 1] : '';
      const next = offset + 1 < str.length ? str[offset + 1] : '';
      if (/\d/.test(prev) && /\d/.test(next)) return match;
      return ': ';
    })
    .replace(/\s*\(\s*/g, ' (')
    .replace(/\s*\)\s*/g, ') ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function transliterateLatinWordPhonetic(word: string): string {
  const clean = word.trim();
  if (!clean || !/[A-Za-z]/.test(clean)) return clean;

  const lower = clean.toLowerCase();
  if (WORD_URDU_MAP[lower]) {
    return WORD_URDU_MAP[lower];
  }

  if (/^([a-z])\1*$/i.test(lower)) {
    return WORD_URDU_MAP[lower] || clean;
  }

  let s = lower;
  let suffix = '';
  if (s.endsWith('tion')) {
    s = s.slice(0, -4);
    suffix = 'شن';
  } else if (s.endsWith('sion')) {
    s = s.slice(0, -4);
    suffix = 'ژن';
  } else if (s.endsWith('ment')) {
    s = s.slice(0, -4);
    suffix = 'منٹ';
  }

  let out = '';
  let i = 0;
  while (i < s.length) {
    const rest = s.slice(i);
    if (i === 0) {
      if (rest.startsWith('aa')) { out += 'آ'; i += 2; continue; }
      if (rest.startsWith('ai') || rest.startsWith('ay')) { out += 'ای'; i += 2; continue; }
      if (rest.startsWith('au') || rest.startsWith('aw')) { out += 'او'; i += 2; continue; }
      if (rest.startsWith('ee') || rest.startsWith('ea') || rest.startsWith('ei')) { out += 'ای'; i += 2; continue; }
      if (rest.startsWith('oo') || rest.startsWith('ou')) { out += 'او'; i += 2; continue; }
      if (rest.startsWith('a')) { out += 'ا'; i += 1; continue; }
      if (rest.startsWith('e')) { out += 'اے'; i += 1; continue; }
      if (rest.startsWith('i')) { out += 'ا'; i += 1; continue; }
      if (rest.startsWith('o')) { out += 'او'; i += 1; continue; }
      if (rest.startsWith('u')) { out += 'ا'; i += 1; continue; }
    }

    if (rest.startsWith('sh')) { out += 'ش'; i += 2; continue; }
    if (rest.startsWith('ch')) { out += 'چ'; i += 2; continue; }
    if (rest.startsWith('kh')) { out += 'خ'; i += 2; continue; }
    if (rest.startsWith('gh')) { out += 'غ'; i += 2; continue; }
    if (rest.startsWith('ph')) { out += 'ف'; i += 2; continue; }
    if (rest.startsWith('th')) { out += 'تھ'; i += 2; continue; }
    if (rest.startsWith('dh')) { out += 'دھ'; i += 2; continue; }
    if (rest.startsWith('bh')) { out += 'بھ'; i += 2; continue; }
    if (rest.startsWith('zh')) { out += 'ژ'; i += 2; continue; }
    if (rest.startsWith('rh')) { out += 'ڑھ'; i += 2; continue; }
    if (rest.startsWith('ck')) { out += 'ک'; i += 2; continue; }
    if (rest.startsWith('qu')) { out += 'ق'; i += 2; continue; }
    if (rest.startsWith('aa')) { out += 'ا'; i += 2; continue; }
    if (rest.startsWith('ee') || rest.startsWith('ii') || rest.startsWith('ea')) { out += 'ی'; i += 2; continue; }
    if (rest.startsWith('oo') || rest.startsWith('ou') || rest.startsWith('au') || rest.startsWith('aw')) { out += 'و'; i += 2; continue; }
    if (rest.startsWith('ai') || rest.startsWith('ay') || rest.startsWith('ei') || rest.startsWith('ey')) {
      out += i + 2 >= s.length ? 'ے' : 'ی';
      i += 2;
      continue;
    }

    const ch = s[i];
    const atEnd = i === s.length - 1;
    // Skip duplicate consecutive consonants (e.g., "ll", "mm", "tt") for cleaner Urdu
    if (i > 0 && ch === s[i - 1] && !'aeio'.includes(ch)) {
      i += 1;
      continue;
    }
    switch (ch) {
      case 'a':
        if (atEnd) out += 'ا';
        else if (i + 1 < s.length && 'aeiou'.includes(s[i + 1])) out += 'ا';
        break;
      case 'b': out += 'ب'; break;
      case 'c': {
        const next = s[i + 1] || '';
        out += next === 'e' || next === 'i' || next === 'y' ? 'س' : 'ک';
        break;
      }
      case 'd': out += 'د'; break;
      case 'e': out += atEnd ? 'ے' : ''; break;
      case 'f': out += 'ف'; break;
      case 'g': out += 'گ'; break;
      case 'h': out += atEnd ? 'ہ' : 'ہ'; break;
      case 'i': out += atEnd ? 'ی' : 'ی'; break;
      case 'j': out += 'ج'; break;
      case 'k': out += 'ک'; break;
      case 'l': out += 'ل'; break;
      case 'm': out += 'م'; break;
      case 'n': out += 'ن'; break;
      case 'o': out += 'و'; break;
      case 'p': out += 'پ'; break;
      case 'q': out += 'ق'; break;
      case 'r': out += 'ر'; break;
      case 's': out += 'س'; break;
      case 't': out += 'ت'; break;
      case 'u': out += atEnd ? 'و' : 'و'; break;
      case 'v': out += 'و'; break;
      case 'w': out += 'و'; break;
      case 'x': out += 'کس'; break;
      case 'y': out += atEnd ? 'ی' : 'ی'; break;
      case 'z': out += 'ز'; break;
      default: out += ch;
    }
    i += 1;
  }

  return `${out}${suffix}` || clean;
}

export function fallbackEnglishToUrdu(input: string): string {
  const det = tryDeterministicTradeUrdu(input);
  if (det !== null) return det;

  const converted = input.replace(/[A-Za-z]+/g, (token) => transliterateLatinWordPhonetic(token));
  return normalizeUrduSpacing(converted);
}

export async function resolveUrduTexts(
  texts: Array<string | null | undefined>,
): Promise<Map<string, string>> {
  loadLocalCache();
  const result = new Map<string, string>();
  const toTranslate: string[] = [];
  const queued = new Set<string>();

  for (const raw of texts) {
    const trimmed = String(raw ?? '').trim();
    if (!trimmed) continue;

    if (!/[A-Za-z]/.test(trimmed)) {
      result.set(trimmed, normalizeUrduSpacing(trimmed));
      continue;
    }

    const det = tryDeterministicTradeUrdu(trimmed);
    if (det !== null) {
      result.set(trimmed, det);
      continue;
    }

    const cached = memoryCache.get(trimmed);
    if (cached) {
      result.set(trimmed, normalizeUrduSpacing(cached));
      continue;
    }

    if (!queued.has(trimmed)) {
      queued.add(trimmed);
      toTranslate.push(trimmed);
    }
  }

  if (toTranslate.length > 0 && typeof fetch === 'function') {
    try {
      const resp = await fetch('/api/ai/to-urdu', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ texts: toTranslate }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          ok?: boolean;
          translations?: Record<string, string>;
        };
        if (data?.ok && data.translations && typeof data.translations === 'object') {
          let updatedCache = false;
          for (const [src, urdu] of Object.entries(data.translations)) {
            const cleanSrc = src.trim();
            const cleanUrdu = normalizeUrduSpacing(String(urdu ?? ''));
            if (cleanSrc && cleanUrdu) {
              memoryCache.set(cleanSrc, cleanUrdu);
              result.set(cleanSrc, cleanUrdu);
              updatedCache = true;
            }
          }
          if (updatedCache) {
            saveLocalCache();
          }
        }
      }
    } catch {
      // Offline / network error: fall back cleanly below
    }
  }

  for (const raw of toTranslate) {
    if (!result.has(raw)) {
      result.set(raw, fallbackEnglishToUrdu(raw));
    }
  }

  return result;
}

export function getUrduText(
  urduMap: Map<string, string>,
  raw: string | null | undefined,
): string {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return '';
  return (
    urduMap.get(trimmed) ??
    (/[A-Za-z]/.test(trimmed) ? fallbackEnglishToUrdu(trimmed) : normalizeUrduSpacing(trimmed))
  );
}

function escHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function urduMixedHtml(value: unknown): string {
  const text = normalizeUrduSpacing(String(value ?? ''));
  if (!text) return '';
  const tokenRegex = /(\d+(?:[.,/*×xX\-]\d+)*(?:"|%)?)/g;
  let lastIndex = 0;
  let out = '';
  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      out += escHtml(text.slice(lastIndex, match.index));
    }
    out += `<span class="num">${escHtml(match[0])}</span>`;
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) {
    out += escHtml(text.slice(lastIndex));
  }
  return out;
}
