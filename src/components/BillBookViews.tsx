import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Check,
  ChevronRight,
  CopyCheck,
  Download,
  Edit3,
  Eye,
  FileText,
  Loader2,
  Mic,
  MicOff,
  Package,
  Paperclip,
  Plus,
  Printer,
  Scale,
  Search,
  Sparkles,
  Trash2,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  AiExtractedTransaction,
  BillCategory,
  BillView,
  BusinessProfile,
  PartySummary,
  PartyType,
  SteelMill,
  StockItem,
} from '../types/accounting.ts';
import {
  amountToUrduWords,
  amountToWords,
  formatKhataDate,
  formatMoney,
  formatMonthLabel,
  formatRs,
} from '../utils/format.ts';
import { downloadBillBookPdf, downloadBillPdf } from '../utils/pdfReports.ts';
import {
  calculateSteelMillLabour,
  findMatchingSteelMill,
  MILL_MAX_STANDARD_WEIGHT_KG,
  MILL_MIN_STANDARD_WEIGHT_KG,
  normalizeMillName,
} from '../utils/steelMills.ts';
import {
  computeAqtAdjustedBillRate,
  findStockItemByNameOrId,
  formatBillItemDisplayName,
  getAqtPurchaseOrStdRate,
  getAqtStandardRate,
  getSteelProductOrderIndex,
  isAqtItemName,
  isAqtLinkedItemName,
  isScrapStockName,
} from '../utils/stockRates.ts';
import { getUrduText, resolveUrduTexts } from '../utils/urduText.ts';
import { AmountInput } from './AmountInput.tsx';
import { AutoSaleBillSection, type AutoSaleMirrorItem } from './AutoSaleBillSection.tsx';
import { PartyPickerField } from './PartyPickerModal.tsx';

export interface BillMutationPayload {
  bill_number?: string;
  bill_type: 'BILL' | 'PURCHASE_BILL';
  bill_category: BillCategory;
  bill_date: string;
  party_id?: number | null;
  mill_name?: string;
  vehicle_number?: string;
  labour_amount?: number;
  cutting_amount?: number;
  qty_loading_amount?: number;
  weight_loading_amount?: number;
  discount_amount?: number;
  previous_balance?: number;
  total_override?: number;
  notes?: string;
  items: Array<{
    stock_item_id?: number | null;
    item_name: string;
    item_detail?: string;
    piece_qty?: number;
    qty: number;
    unit?: string;
    rate: number;
    rate_unit: 'KG' | 'MANN' | 'UNIT';
  }>;
}

interface BillBookViewsProps {
  profile: BusinessProfile;
  bills: BillView[];
  parties: PartySummary[];
  stockItems: StockItem[];
  steelMills?: SteelMill[];
  activeAqtRate?: number | null;
  initialEditBillId?: number | null;
  onClearInitialEdit?: () => void;
  initialViewBillId?: number | null;
  onClearInitialView?: () => void;
  initialCreateBillType?: 'BILL' | 'PURCHASE_BILL' | null;
  initialCreateBillCategory?: BillCategory | null;
  initialAutoSale?: boolean;
  onClearInitialCreate?: () => void;
  onBackHome: () => void;
  onOpenStockBook: () => void;
  onOpenSteelMills?: () => void;
  onCreateBill: (payload: BillMutationPayload) => Promise<BillView | void>;
  onUpdateBill: (id: number, payload: BillMutationPayload) => Promise<void>;
  onDeleteBill: (id: number) => Promise<void>;
  onCreateParty?: (payload: {
    name: string;
    phone?: string;
    party_type: PartyType;
  }) => Promise<PartySummary>;
}

const PARTY_CATEGORY_OPTIONS: Array<{ value: PartyType; label: string; groupLabel: string }> = [
  { value: 'CUSTOMER', label: 'Customer', groupLabel: 'Customers' },
  { value: 'SUPPLIER', label: 'Supplier', groupLabel: 'Suppliers' },
  { value: 'BOTH', label: 'Cust & Sup', groupLabel: 'Both (Customers & Suppliers)' },
  { value: 'OTHER', label: 'Other Person', groupLabel: 'Other Persons' },
  { value: 'INVESTOR', label: 'Investor', groupLabel: 'Investors' },
  { value: 'EXPENSE', label: 'Expense', groupLabel: 'Expense' },
  { value: 'BANK', label: 'Bank', groupLabel: 'Banks' },
];

const DEFAULT_QTY_LOADING_RATE = 18;
const QTY_LOADING_RATE_PRESETS = [18, 20] as const;
const DEFAULT_WEIGHT_LOADING_RATE = 500;
const WEIGHT_LOADING_RATE_PRESETS = [500, 600] as const;
const KG_PER_TON = 1000;

function isKgProductUnit(unit?: string): boolean {
  return String(unit || '').trim().toLowerCase() === 'kg';
}

function summarizeNewProductTotals(
  items: Array<{ piece_qty?: number | string; qty: number | string; unit?: string }>,
): {
  qtyTotal: number;
  kgTotal: number;
  excludedWeightKg: number;
  weightForLoadingKg: number;
} {
  let qtyTotal = 0;
  let kgTotal = 0;
  let excludedWeightKg = 0;
  let weightForLoadingKg = 0;
  for (const it of items) {
    const pQtyRaw = Number(it.piece_qty || 0) || 0;
    const wtRaw = Number(it.qty || 0) || 0;
    const isLegacyQtyOnly =
      it.piece_qty === undefined && wtRaw > 0 && it.unit !== undefined && !isKgProductUnit(it.unit);
    const effectivePieceQty = pQtyRaw > 0 ? pQtyRaw : isLegacyQtyOnly ? wtRaw : 0;
    const effectiveWeightKg = pQtyRaw > 0 ? wtRaw : isLegacyQtyOnly ? 0 : wtRaw;

    if (effectivePieceQty > 0) {
      qtyTotal += effectivePieceQty;
      excludedWeightKg += effectiveWeightKg;
    } else {
      weightForLoadingKg += effectiveWeightKg;
    }
    kgTotal += effectiveWeightKg;
  }
  return {
    qtyTotal: Number(qtyTotal.toFixed(3)),
    kgTotal: Number(kgTotal.toFixed(3)),
    excludedWeightKg: Number(excludedWeightKg.toFixed(3)),
    weightForLoadingKg: Number(weightForLoadingKg.toFixed(3)),
  };
}

function formatNewProductBreakdown(qtyTotal: number, kgTotal: number): string {
  const parts: string[] = [];
  if (qtyTotal > 0) parts.push(`${Number(qtyTotal.toFixed(3))} Qty`);
  if (kgTotal > 0) parts.push(`${Number(kgTotal.toFixed(3))} kg`);
  return parts.length > 0 ? parts.join(' · ') : '0 Qty';
}

function formatNewProductBreakdownUrdu(qtyTotal: number, kgTotal: number): string {
  const parts: string[] = [];
  if (qtyTotal > 0) parts.push(`${Number(qtyTotal.toFixed(3))} عدد`);
  if (kgTotal > 0) parts.push(`${Number(kgTotal.toFixed(3))} کلو`);
  return parts.length > 0 ? parts.join(' · ') : '0 عدد';
}

interface DraftBillItem {
  stock_item_id: number | null;
  item_name: string;
  item_detail: string;
  piece_qty: string; // product quantity written before product name (NEW_PRODUCT)
  qty: string; // weight in kg
  unit: string;
  rate: string;
  rate_unit: 'KG' | 'MANN' | 'UNIT';
}

function formatDisplayDate(isoDate: string): string {
  if (!isoDate) return '';
  const parts = isoDate.split('-');
  if (parts.length === 3) {
    return `${parts[2]}-${parts[1]}-${parts[0]}`;
  }
  return isoDate;
}

function getBillLabel(
  billType: BillView['bill_type'],
  billCategory: BillCategory = 'SCRAP',
): string {
  if (billCategory === 'NEW_PRODUCT') {
    return billType === 'PURCHASE_BILL'
      ? 'New Product Purchase Bill'
      : 'New Product Sale Bill';
  }
  return billType === 'PURCHASE_BILL' ? 'Scrap Purchase Bill' : 'Scrap Sale Bill';
}

function getBillLabelUrdu(
  billType: BillView['bill_type'],
  billCategory: BillCategory = 'SCRAP',
): string {
  if (billCategory === 'NEW_PRODUCT') {
    return billType === 'PURCHASE_BILL'
      ? 'نئی پروڈکٹ — خریداری کا بل'
      : 'نئی پروڈکٹ — فروخت کا بل';
  }
  return billType === 'PURCHASE_BILL' ? 'سکریپ خریداری کا بل' : 'سکریپ فروخت کا بل';
}

const DEFAULT_CUTTING_RATE_PER_MANN = 150;
const CUTTING_RATE_PRESETS = [100, 150] as const;
const KG_PER_MANN = 37.324;

function computeLineAmount(
  qty: number,
  rate: number,
  rateUnit: 'KG' | 'MANN' | 'UNIT',
  billCategory: BillCategory = 'SCRAP',
): number {
  if (billCategory === 'NEW_PRODUCT') {
    return Math.round(qty * rate);
  }
  const effectiveQty = rateUnit === 'MANN' ? qty / KG_PER_MANN : qty;
  return Math.round(effectiveQty * rate);
}

function calculateCuttingAmount(totalWeightKg: number, ratePerMann: number): number {
  if (!(totalWeightKg > 0) || !(ratePerMann > 0)) return 0;
  return Math.round((totalWeightKg / KG_PER_MANN) * ratePerMann);
}

function calculateQtyLoadingAmount(totalQtyCount: number, ratePerQty: number): number {
  if (!(totalQtyCount > 0) || !(ratePerQty > 0)) return 0;
  return Math.round(totalQtyCount * ratePerQty);
}

function calculateWeightLoadingAmount(remainingWeightKg: number, ratePerTon: number): number {
  if (!(remainingWeightKg > 0) || !(ratePerTon > 0)) return 0;
  return Math.round((remainingWeightKg / KG_PER_TON) * ratePerTon);
}

function getPriorPartyBalance(party: PartySummary | undefined, editingBill: BillView | null): number {
  if (!party) return 0;
  if (editingBill && editingBill.party_id === party.id) {
    return editingBill.bill_type === 'PURCHASE_BILL'
      ? party.balance - editingBill.total
      : party.balance + editingBill.total;
  }
  return party.balance;
}

function computePartyPrevBalance(
  party: PartySummary | undefined,
  bType: 'BILL' | 'PURCHASE_BILL',
  editingBill: BillView | null = null,
): { mode: 'ADD' | 'DEDUCT'; absAmount: string; autoLabel: string } {
  if (!party) {
    return { mode: 'ADD', absAmount: '0', autoLabel: '' };
  }
  const effectiveBalance = getPriorPartyBalance(party, editingBill);
  // Party balance convention: > 0 means "You will give" (We owe party / customer already paid us advance);
  // < 0 means "You will get" (Party owes us / supplier holds our advance).
  const signedAdjustment = bType === 'PURCHASE_BILL' ? effectiveBalance : -effectiveBalance;
  const roundedAbs = Math.round(Math.abs(signedAdjustment));
  if (roundedAbs === 0) {
    return { mode: 'ADD', absAmount: '0', autoLabel: `No previous balance for ${party.name}` };
  }
  if (signedAdjustment < 0) {
    return {
      mode: 'DEDUCT',
      absAmount: String(roundedAbs),
      autoLabel:
        bType === 'PURCHASE_BILL'
          ? 'Auto-deducted: Advance payment already paid to this party'
          : 'Auto-deducted: Customer already paid advance amount',
    };
  }
  return {
    mode: 'ADD',
    absAmount: String(roundedAbs),
    autoLabel:
      bType === 'PURCHASE_BILL'
        ? 'Auto-added: Previous payable balance owed to this party'
        : 'Auto-added: Previous balance due from this party',
  };
}

export const BillBookViews: React.FC<BillBookViewsProps> = ({
  profile,
  bills,
  parties,
  stockItems,
  steelMills = [],
  activeAqtRate,
  initialEditBillId,
  onClearInitialEdit,
  initialViewBillId,
  onClearInitialView,
  initialCreateBillType,
  initialCreateBillCategory,
  initialAutoSale,
  onClearInitialCreate,
  onBackHome,
  onOpenStockBook,
  onOpenSteelMills,
  onCreateBill,
  onUpdateBill,
  onDeleteBill,
  onCreateParty,
}) => {
  const [mode, setMode] = useState<'list' | 'view' | 'form'>('list');
  const [billTab, setBillTab] = useState<'BILL' | 'PURCHASE_BILL'>('BILL');
  const [billCategoryFilter, setBillCategoryFilter] = useState<'ALL' | BillCategory>('ALL');
  const [search, setSearch] = useState('');
  const [selectedMonth, setSelectedMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [viewingBillId, setViewingBillId] = useState<number | null>(null);
  const [editingBillId, setEditingBillId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  // Create / Edit Bill form state
  const today = new Date().toISOString().slice(0, 10);
  const [billNumber, setBillNumber] = useState(String(bills.length + 1));
  const [billDate, setBillDate] = useState(today);
  const [billType, setBillType] = useState<'BILL' | 'PURCHASE_BILL'>('BILL');
  const [billCategory, setBillCategory] = useState<BillCategory>('SCRAP');
  const [partyId, setPartyId] = useState<string>('');
  const [millName, setMillName] = useState('');
  const [millDropdownOpen, setMillDropdownOpen] = useState(false);
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [items, setItems] = useState<DraftBillItem[]>([]);
  const [billAqtRate, setBillAqtRate] = useState<string>('');
  const [showItemAdder, setShowItemAdder] = useState(false);
  const [labourAmount, setLabourAmount] = useState('0');
  const [labourManuallyEdited, setLabourManuallyEdited] = useState(false);
  const [includeCutting, setIncludeCutting] = useState(false);
  const [cuttingRate, setCuttingRate] = useState(String(DEFAULT_CUTTING_RATE_PER_MANN));
  const [cuttingAmount, setCuttingAmount] = useState('0');
  const [cuttingManuallyEdited, setCuttingManuallyEdited] = useState(false);
  const [includeQtyLoading, setIncludeQtyLoading] = useState(false);
  const [qtyLoadingRate, setQtyLoadingRate] = useState(String(DEFAULT_QTY_LOADING_RATE));
  const [qtyLoadingAmount, setQtyLoadingAmount] = useState('0');
  const [qtyLoadingManuallyEdited, setQtyLoadingManuallyEdited] = useState(false);
  const [includeWeightLoading, setIncludeWeightLoading] = useState(false);
  const [weightLoadingRate, setWeightLoadingRate] = useState(String(DEFAULT_WEIGHT_LOADING_RATE));
  const [weightLoadingAmount, setWeightLoadingAmount] = useState('0');
  const [weightLoadingManuallyEdited, setWeightLoadingManuallyEdited] = useState(false);
  const [discountAmount, setDiscountAmount] = useState('0');
  const [prevBalMode, setPrevBalMode] = useState<'ADD' | 'DEDUCT'>('ADD');
  const [prevBalAmount, setPrevBalAmount] = useState('0');
  const [manualAmount, setManualAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [listening, setListening] = useState(false);
  const [scanningImg, setScanningImg] = useState(false);
  const [attachmentLabel, setAttachmentLabel] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const millPickerRef = useRef<HTMLDivElement | null>(null);

  // Quick Add Party modal state
  const [addPartyOpen, setAddPartyOpen] = useState(false);
  const [newPartyName, setNewPartyName] = useState('');
  const [newPartyPhone, setNewPartyPhone] = useState('');
  const [newPartyType, setNewPartyType] = useState<PartyType>('CUSTOMER');
  const [creatingParty, setCreatingParty] = useState(false);
  const [partyError, setPartyError] = useState<string | null>(null);
  const [localParties, setLocalParties] = useState<PartySummary[]>([]);
  const [addPartyTarget, setAddPartyTarget] = useState<'purchase' | 'autoSale'>('purchase');

  // Auto-generated Sale Bill state (right below Purchase Bill form)
  const [autoSaleEnabled, setAutoSaleEnabled] = useState(false);
  const [salePartyId, setSalePartyId] = useState<string>('');
  const [saleBillNumber, setSaleBillNumber] = useState(String(bills.length + 2));
  const [saleBillDate, setSaleBillDate] = useState(today);
  const [saleDateTouched, setSaleDateTouched] = useState(false);
  const [saleMillName, setSaleMillName] = useState('');
  const [saleVehicleNumber, setSaleVehicleNumber] = useState('');
  const [saleVehicleTouched, setSaleVehicleTouched] = useState(false);
  const [saleRates, setSaleRates] = useState<Record<number, string>>({});
  const [saleRateUnits, setSaleRateUnits] = useState<Record<number, 'KG' | 'MANN'>>({});
  const [saleLabourAmount, setSaleLabourAmount] = useState('0');
  const [saleCuttingAmount, setSaleCuttingAmount] = useState('0');
  const [saleDiscountAmount, setSaleDiscountAmount] = useState('0');
  const [salePrevBalMode, setSalePrevBalMode] = useState<'ADD' | 'DEDUCT'>('ADD');
  const [salePrevBalAmount, setSalePrevBalAmount] = useState('0');
  const [saleNotes, setSaleNotes] = useState('');
  const [linkedSaveBanner, setLinkedSaveBanner] = useState<{
    purchase: BillView | null;
    sale: BillView | null;
    purchaseNo: string;
    saleNo: string;
  } | null>(null);

  const allParties = useMemo(() => {
    const map = new Map<number, PartySummary>();
    for (const p of parties) map.set(p.id, p);
    for (const p of localParties) {
      if (!map.has(p.id)) map.set(p.id, p);
    }
    return Array.from(map.values());
  }, [parties, localParties]);

  const viewingBill = useMemo(
    () => (viewingBillId !== null ? bills.find((b) => b.id === viewingBillId) ?? null : null),
    [bills, viewingBillId],
  );
  const [printUrduMap, setPrintUrduMap] = useState<Map<string, string>>(() => new Map());

  useEffect(() => {
    if (mode !== 'view' || !viewingBill) return;
    let cancelled = false;
    const isNp = viewingBill.bill_category === 'NEW_PRODUCT';
    const veh = (viewingBill.vehicle_number || '').trim();
    const isVehPlate = !veh || /\d/.test(veh) || veh.length <= 5;
    void resolveUrduTexts([
      viewingBill.party_name,
      !isNp ? viewingBill.mill_name : '',
      !isVehPlate ? veh : '',
      viewingBill.notes,
      ...viewingBill.items.flatMap((it) => [it.item_name, it.item_detail]),
    ]).then((map) => {
      if (!cancelled) setPrintUrduMap(map);
    });
    return () => {
      cancelled = true;
    };
  }, [mode, viewingBill]);

  const editingBill = useMemo(
    () => (editingBillId !== null ? bills.find((b) => b.id === editingBillId) ?? null : null),
    [bills, editingBillId],
  );

  const filteredBills = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bills.filter((b) => {
      if (billTab === 'PURCHASE_BILL' && b.bill_type !== 'PURCHASE_BILL') return false;
      if (billTab === 'BILL' && b.bill_type === 'PURCHASE_BILL') return false;
      const cat = b.bill_category === 'NEW_PRODUCT' ? 'NEW_PRODUCT' : 'SCRAP';
      if (billCategoryFilter !== 'ALL' && cat !== billCategoryFilter) return false;
      if (selectedMonth && !startDate && !endDate && b.bill_date.slice(0, 7) !== selectedMonth) {
        return false;
      }
      if (startDate && b.bill_date < startDate) return false;
      if (endDate && b.bill_date > endDate) return false;
      if (!q) return true;
      return (
        b.bill_number.toLowerCase().includes(q) ||
        b.party_name.toLowerCase().includes(q) ||
        b.mill_name.toLowerCase().includes(q) ||
        b.vehicle_number.toLowerCase().includes(q) ||
        b.notes.toLowerCase().includes(q)
      );
    });
  }, [bills, billTab, billCategoryFilter, selectedMonth, startDate, endDate, search]);

  const totalSales = useMemo(
    () => filteredBills.reduce((acc, b) => acc + b.total, 0),
    [filteredBills],
  );

  const isNewProductForm = billCategory === 'NEW_PRODUCT';

  const orderedStockItems = useMemo(() => {
    const list = [...stockItems];
    if (isNewProductForm) {
      return list.sort((a, b) => {
        const aIdx = getSteelProductOrderIndex(a.name);
        const bIdx = getSteelProductOrderIndex(b.name);
        if (aIdx !== -1 && bIdx !== -1) return aIdx - bIdx;
        if (aIdx !== -1) return -1;
        if (bIdx !== -1) return 1;
        const aScrap = isScrapStockName(a.name);
        const bScrap = isScrapStockName(b.name);
        if (aScrap !== bScrap) return aScrap ? 1 : -1;
        return b.id - a.id;
      });
    }
    return list.sort((a, b) => {
      const aScrap = isScrapStockName(a.name);
      const bScrap = isScrapStockName(b.name);
      if (aScrap !== bScrap) return aScrap ? -1 : 1;
      return b.id - a.id;
    });
  }, [stockItems, isNewProductForm]);

  const formTotalWeight = useMemo(
    () =>
      Number(
        items.reduce((acc, it) => acc + (Number(it.qty || 0) || 0), 0).toFixed(3),
      ),
    [items],
  );

  const formItemsSubtotal = useMemo(() => {
    if (items.length === 0) {
      return Math.round(Math.max(0, Number(manualAmount || 0) || 0));
    }
    return Math.round(
      items.reduce(
        (acc, it) =>
          acc +
          computeLineAmount(
            Number(it.qty || 0) || 0,
            Number(it.rate || 0) || 0,
            it.rate_unit,
            billCategory,
          ),
        0,
      ),
    );
  }, [items, manualAmount, billCategory]);

  const {
    qtyTotal: formNewProductQtyTotal,
    kgTotal: formNewProductKgTotal,
    excludedWeightKg: formExcludedWeightKg,
    weightForLoadingKg: formWeightForLoadingKg,
  } = useMemo(() => summarizeNewProductTotals(items), [items]);

  const effectiveQtyLoadingRate = useMemo(
    () => Math.max(0, Number(qtyLoadingRate || 0) || 0),
    [qtyLoadingRate],
  );

  const autoQtyLoadingAmount = useMemo(
    () => calculateQtyLoadingAmount(formNewProductQtyTotal, effectiveQtyLoadingRate),
    [formNewProductQtyTotal, effectiveQtyLoadingRate],
  );

  const formQtyLoading = useMemo(
    () =>
      isNewProductForm && includeQtyLoading
        ? Math.round(Math.max(0, Number(qtyLoadingAmount || 0) || 0))
        : 0,
    [isNewProductForm, includeQtyLoading, qtyLoadingAmount],
  );

  const effectiveWeightLoadingRate = useMemo(
    () => Math.max(0, Number(weightLoadingRate || 0) || 0),
    [weightLoadingRate],
  );

  const autoWeightLoadingAmount = useMemo(
    () => calculateWeightLoadingAmount(formWeightForLoadingKg, effectiveWeightLoadingRate),
    [formWeightForLoadingKg, effectiveWeightLoadingRate],
  );

  const formWeightLoading = useMemo(
    () =>
      isNewProductForm && includeWeightLoading
        ? Math.round(Math.max(0, Number(weightLoadingAmount || 0) || 0))
        : 0,
    [isNewProductForm, includeWeightLoading, weightLoadingAmount],
  );

  const formLabour = useMemo(
    () =>
      isNewProductForm
        ? formQtyLoading + formWeightLoading
        : Math.round(Math.max(0, Number(labourAmount || 0) || 0)),
    [isNewProductForm, formQtyLoading, formWeightLoading, labourAmount],
  );

  const effectiveCuttingRate = useMemo(
    () => Math.max(0, Number(cuttingRate || 0) || 0),
    [cuttingRate],
  );

  const autoCuttingAmount = useMemo(
    () => calculateCuttingAmount(formTotalWeight, effectiveCuttingRate),
    [formTotalWeight, effectiveCuttingRate],
  );

  const formCutting = useMemo(
    () =>
      !isNewProductForm && includeCutting
        ? Math.round(Math.max(0, Number(cuttingAmount || 0) || 0))
        : 0,
    [isNewProductForm, includeCutting, cuttingAmount],
  );

  const formDiscount = useMemo(() => {
    if (!isNewProductForm) return 0;
    const raw = Math.round(Math.max(0, Number(discountAmount || 0) || 0));
    return Math.min(formItemsSubtotal, raw);
  }, [isNewProductForm, discountAmount, formItemsSubtotal]);

  const formCurrentBillTotal = useMemo(
    () => Math.round(Math.max(0, formItemsSubtotal - formDiscount) + formLabour + formCutting),
    [formItemsSubtotal, formDiscount, formLabour, formCutting],
  );

  const formSignedPrevBalance = useMemo(() => {
    const amt = Math.round(Math.max(0, Number(prevBalAmount || 0) || 0));
    if (amt === 0) return 0;
    return prevBalMode === 'DEDUCT' ? -amt : amt;
  }, [prevBalAmount, prevBalMode]);

  const formGrandTotal = useMemo(
    () => Math.round(formCurrentBillTotal + formSignedPrevBalance),
    [formCurrentBillTotal, formSignedPrevBalance],
  );

  // Sync Auto-Sale Date & Vehicle from Purchase until manually edited
  useEffect(() => {
    if (!saleDateTouched) setSaleBillDate(billDate);
  }, [billDate, saleDateTouched]);

  useEffect(() => {
    if (!saleVehicleTouched) setSaleVehicleNumber(vehicleNumber);
  }, [vehicleNumber, saleVehicleTouched]);

  const autoSaleMirrorItems = useMemo<AutoSaleMirrorItem[]>(() => {
    const out: AutoSaleMirrorItem[] = [];
    items.forEach((it, idx) => {
      if (!it.item_name.trim()) return;
      const pQty = isNewProductForm ? Math.max(0, Number(it.piece_qty || 0) || 0) : 0;
      const wtKg = isNewProductForm
        ? Math.max(0, Number(it.qty || 0) || 0)
        : Number(it.qty || 1) || 1;
      const effectiveRateUnit: 'KG' | 'MANN' | 'UNIT' = isNewProductForm
        ? 'KG'
        : (saleRateUnits[idx] ?? (it.rate_unit === 'MANN' ? 'MANN' : 'KG'));
      const rawRate = (saleRates[idx] ?? '').trim();
      const parsedRate = rawRate === '' ? 0 : Number(rawRate);
      const saleRate = Number.isFinite(parsedRate) && parsedRate > 0 ? parsedRate : 0;
      const saleAmount = computeLineAmount(wtKg, saleRate, effectiveRateUnit, billCategory);
      out.push({
        index: idx,
        stock_item_id: it.stock_item_id,
        item_name: it.item_name.trim(),
        item_detail: it.item_detail.trim(),
        piece_qty: pQty,
        qty: wtKg,
        unit: isNewProductForm
          ? wtKg > 0 && pQty > 0
            ? 'Qty+kg'
            : pQty > 0
              ? 'Qty'
              : 'kg'
          : 'kg',
        rate_unit: effectiveRateUnit,
        sale_rate: saleRate,
        sale_amount: saleAmount,
      });
    });
    return out;
  }, [items, isNewProductForm, billCategory, saleRates, saleRateUnits]);

  const saleItemsSubtotal = useMemo(
    () => autoSaleMirrorItems.reduce((sum, r) => sum + r.sale_amount, 0),
    [autoSaleMirrorItems],
  );

  const saleFormLabour = useMemo(
    () => Math.round(Math.max(0, Number(saleLabourAmount || 0) || 0)),
    [saleLabourAmount],
  );

  const saleFormCutting = useMemo(
    () => (isNewProductForm ? 0 : Math.round(Math.max(0, Number(saleCuttingAmount || 0) || 0))),
    [isNewProductForm, saleCuttingAmount],
  );

  const saleFormDiscount = useMemo(() => {
    if (!isNewProductForm) return 0;
    return Math.min(saleItemsSubtotal, Math.round(Math.max(0, Number(saleDiscountAmount || 0) || 0)));
  }, [isNewProductForm, saleDiscountAmount, saleItemsSubtotal]);

  const saleCurrentBillTotal = useMemo(
    () => Math.round(Math.max(0, saleItemsSubtotal - saleFormDiscount) + saleFormLabour + saleFormCutting),
    [saleItemsSubtotal, saleFormDiscount, saleFormLabour, saleFormCutting],
  );

  const saleSignedPrevBalance = useMemo(() => {
    const amt = Math.round(Math.max(0, Number(salePrevBalAmount || 0) || 0));
    if (amt === 0) return 0;
    return salePrevBalMode === 'DEDUCT' ? -amt : amt;
  }, [salePrevBalAmount, salePrevBalMode]);

  const saleGrandTotal = useMemo(
    () => Math.round(saleCurrentBillTotal + saleSignedPrevBalance),
    [saleCurrentBillTotal, saleSignedPrevBalance],
  );

  const triggerPdfDownload = async (fn: () => Promise<void>) => {
    setDownloadingPdf(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate Urdu PDF.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const aqtStandardRate = useMemo(() => getAqtStandardRate(stockItems), [stockItems]);
  const aqtBaseRate = useMemo(
    () =>
      billType === 'PURCHASE_BILL'
        ? getAqtPurchaseOrStdRate(stockItems)
        : aqtStandardRate,
    [billType, stockItems, aqtStandardRate],
  );

  const effectiveSaleAqtRate = useMemo(() => {
    if (isNewProductForm) return null;
    const aqtRow = items.find((it) => isAqtItemName(it.item_name));
    if (aqtRow) {
      const parsedRowRate = Number(aqtRow.rate || 0) || 0;
      if (parsedRowRate > 0) return parsedRowRate;
    }
    const parsedBillAqt = Number(billAqtRate || 0) || 0;
    if (parsedBillAqt > 0) return parsedBillAqt;
    if (activeAqtRate && activeAqtRate > 0) return activeAqtRate;
    return aqtBaseRate;
  }, [isNewProductForm, items, billAqtRate, activeAqtRate, aqtBaseRate]);

  const billAqtDelta =
    !isNewProductForm && effectiveSaleAqtRate !== null
      ? effectiveSaleAqtRate - aqtBaseRate
      : 0;

  const hasAqtOrLinkedStock = useMemo(
    () => stockItems.some((s) => isAqtItemName(s.name) || isAqtLinkedItemName(s.name)),
    [stockItems],
  );

  const applySaleAqtRate = (nextRateVal: string, editedAqtIdx?: number) => {
    setBillAqtRate(nextRateVal);
    if (isNewProductForm) return;
    const parsed = Number(nextRateVal || 0) || 0;
    const targetAqt = parsed > 0 ? parsed : aqtBaseRate;
    setItems((prev) =>
      prev.map((row, idx) => {
        if (editedAqtIdx !== undefined && idx === editedAqtIdx) {
          return { ...row, rate: nextRateVal };
        }
        if (isAqtItemName(row.item_name) && editedAqtIdx === undefined) {
          return { ...row, rate: nextRateVal };
        }
        if (isAqtLinkedItemName(row.item_name)) {
          const adjusted = computeAqtAdjustedBillRate(
            row.item_name,
            stockItems,
            targetAqt,
            billType,
            row.stock_item_id,
          );
          if (adjusted > 0) {
            return { ...row, rate: String(adjusted) };
          }
        }
        return row;
      }),
    );
  };

  const matchedSteelMill = useMemo(
    () => findMatchingSteelMill(millName, steelMills),
    [millName, steelMills],
  );

  const autoMillLabour = useMemo(
    () =>
      matchedSteelMill
        ? calculateSteelMillLabour(matchedSteelMill.standard_labour, formTotalWeight)
        : null,
    [matchedSteelMill, formTotalWeight],
  );

  const filteredSteelMillOptions = useMemo(() => {
    const q = normalizeMillName(millName);
    if (!q || (matchedSteelMill && normalizeMillName(matchedSteelMill.name) === q)) {
      return steelMills;
    }
    return steelMills.filter((m) => m.name.toLowerCase().includes(q));
  }, [millName, steelMills, matchedSteelMill]);

  useEffect(() => {
    if (!millDropdownOpen) return;
    const onDocDown = (ev: MouseEvent) => {
      if (millPickerRef.current && !millPickerRef.current.contains(ev.target as Node)) {
        setMillDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [millDropdownOpen]);

  useEffect(() => {
    if (mode !== 'form' || isNewProductForm) return;
    if (!matchedSteelMill || !autoMillLabour || labourManuallyEdited) return;
    const nextStr = String(autoMillLabour.labour);
    if (labourAmount !== nextStr) {
      setLabourAmount(nextStr);
    }
  }, [mode, isNewProductForm, matchedSteelMill, autoMillLabour, labourManuallyEdited, labourAmount]);

  const handleMillNameInput = (nextVal: string) => {
    const prevMatchedId = matchedSteelMill?.id ?? null;
    setMillName(nextVal);
    const nextMatched = findMatchingSteelMill(nextVal, steelMills);
    if (nextMatched) {
      if (nextMatched.id !== prevMatchedId) {
        setLabourManuallyEdited(false);
      }
    } else if (!nextVal.trim() && prevMatchedId !== null && !labourManuallyEdited) {
      setLabourAmount('0');
    }
  };

  const handleSelectSteelMill = (mill: SteelMill) => {
    setMillName(mill.name);
    setMillDropdownOpen(false);
    setLabourManuallyEdited(false);
    const calc = calculateSteelMillLabour(mill.standard_labour, formTotalWeight);
    setLabourAmount(String(calc.labour));
  };

  useEffect(() => {
    if (mode !== 'form' || isNewProductForm || !includeCutting || cuttingManuallyEdited) return;
    const nextStr = String(autoCuttingAmount);
    if (cuttingAmount !== nextStr) {
      setCuttingAmount(nextStr);
    }
  }, [mode, isNewProductForm, includeCutting, cuttingManuallyEdited, autoCuttingAmount, cuttingAmount]);

  useEffect(() => {
    if (mode !== 'form' || !isNewProductForm || !includeQtyLoading || qtyLoadingManuallyEdited) {
      return;
    }
    const nextStr = String(autoQtyLoadingAmount);
    if (qtyLoadingAmount !== nextStr) {
      setQtyLoadingAmount(nextStr);
    }
  }, [
    mode,
    isNewProductForm,
    includeQtyLoading,
    qtyLoadingManuallyEdited,
    autoQtyLoadingAmount,
    qtyLoadingAmount,
  ]);

  useEffect(() => {
    if (mode !== 'form' || !isNewProductForm || !includeWeightLoading || weightLoadingManuallyEdited) {
      return;
    }
    const nextStr = String(autoWeightLoadingAmount);
    if (weightLoadingAmount !== nextStr) {
      setWeightLoadingAmount(nextStr);
    }
  }, [
    mode,
    isNewProductForm,
    includeWeightLoading,
    weightLoadingManuallyEdited,
    autoWeightLoadingAmount,
    weightLoadingAmount,
  ]);

  const openCreate = (
    targetType?: 'BILL' | 'PURCHASE_BILL',
    targetCategory?: BillCategory,
    enableAutoSale = false,
  ) => {
    const chosenType = targetType ?? billTab;
    const chosenCategory: BillCategory =
      targetCategory ?? (billCategoryFilter === 'NEW_PRODUCT' ? 'NEW_PRODUCT' : 'SCRAP');
    const initialAqt =
      chosenCategory === 'SCRAP' && activeAqtRate && activeAqtRate > 0
        ? activeAqtRate
        : chosenType === 'PURCHASE_BILL'
          ? getAqtPurchaseOrStdRate(stockItems)
          : getAqtStandardRate(stockItems);
    setEditingBillId(null);
    setBillTab(chosenType);
    setBillNumber(String(bills.length + 1));
    setBillType(chosenType);
    setBillCategory(chosenCategory);
    setBillDate(today);
    setPartyId('');
    setMillName('');
    setMillDropdownOpen(false);
    setVehicleNumber('');
    setItems([]);
    setBillAqtRate(String(initialAqt));
    setShowItemAdder(chosenCategory === 'NEW_PRODUCT');
    setLabourAmount('0');
    setLabourManuallyEdited(false);
    setIncludeCutting(false);
    setCuttingRate(String(DEFAULT_CUTTING_RATE_PER_MANN));
    setCuttingAmount('0');
    setCuttingManuallyEdited(false);
    setIncludeQtyLoading(false);
    setQtyLoadingRate(String(DEFAULT_QTY_LOADING_RATE));
    setQtyLoadingAmount('0');
    setQtyLoadingManuallyEdited(false);
    setIncludeWeightLoading(false);
    setWeightLoadingRate(String(DEFAULT_WEIGHT_LOADING_RATE));
    setWeightLoadingAmount('0');
    setWeightLoadingManuallyEdited(false);
    setDiscountAmount('0');
    setPrevBalMode('ADD');
    setPrevBalAmount('0');
    setManualAmount('');
    setNotes('');
    setAttachmentLabel('');
    // Reset auto-generated sale bill state
    setAutoSaleEnabled(chosenType === 'PURCHASE_BILL' ? enableAutoSale : false);
    setSalePartyId('');
    setSaleBillNumber(String(bills.length + 2));
    setSaleBillDate(today);
    setSaleDateTouched(false);
    setSaleMillName('');
    setSaleVehicleNumber('');
    setSaleVehicleTouched(false);
    setSaleRates({});
    setSaleRateUnits({});
    setSaleLabourAmount('0');
    setSaleCuttingAmount('0');
    setSaleDiscountAmount('0');
    setSalePrevBalMode('ADD');
    setSalePrevBalAmount('0');
    setSaleNotes('');
    setError(null);
    setMode('form');
  };

  const openViewBill = (bill: BillView) => {
    setViewingBillId(bill.id);
    setConfirmDeleteId(null);
    setError(null);
    setMode('view');
  };

  const openEditBill = (bill: BillView) => {
    const normalizedType: 'BILL' | 'PURCHASE_BILL' =
      bill.bill_type === 'PURCHASE_BILL' ? 'PURCHASE_BILL' : 'BILL';
    const normalizedCategory: BillCategory =
      bill.bill_category === 'NEW_PRODUCT' ? 'NEW_PRODUCT' : 'SCRAP';
    setEditingBillId(bill.id);
    setViewingBillId(bill.id);
    setBillTab(normalizedType);
    setBillNumber(bill.bill_number);
    setBillType(normalizedType);
    setBillCategory(normalizedCategory);
    setBillDate(bill.bill_date);
    setPartyId(bill.party_id ? String(bill.party_id) : '');
    setMillName(normalizedCategory === 'NEW_PRODUCT' ? '' : bill.mill_name || '');
    setMillDropdownOpen(false);
    setVehicleNumber(bill.vehicle_number || '');
    setItems(
      bill.items.map((it) => {
        const pieceQtyNum = Number(it.piece_qty || 0) || 0;
        const weightNum = Number(it.qty || 0) || 0;
        return {
          stock_item_id: it.stock_item_id ?? null,
          item_name: it.item_name,
          item_detail: it.item_detail || '',
          piece_qty:
            normalizedCategory === 'NEW_PRODUCT'
              ? pieceQtyNum > 0
                ? String(pieceQtyNum)
                : ''
              : '',
          qty: weightNum > 0 ? String(weightNum) : normalizedCategory === 'NEW_PRODUCT' ? '' : '0',
          unit:
            normalizedCategory === 'NEW_PRODUCT'
              ? weightNum > 0 && pieceQtyNum > 0
                ? 'Qty+kg'
                : pieceQtyNum > 0
                  ? 'Qty'
                  : 'kg'
              : it.unit || 'kg',
          rate: String(it.rate),
          rate_unit:
            normalizedCategory === 'NEW_PRODUCT'
              ? 'KG'
              : it.rate_unit === 'MANN'
                ? 'MANN'
                : 'KG',
        };
      }),
    );
    const savedAqtRow = bill.items.find((it) => isAqtItemName(it.item_name));
    const fallbackAqtBase =
      bill.bill_type === 'PURCHASE_BILL'
        ? getAqtPurchaseOrStdRate(stockItems)
        : getAqtStandardRate(stockItems);
    setBillAqtRate(
      savedAqtRow && savedAqtRow.rate > 0
        ? String(savedAqtRow.rate)
        : String(fallbackAqtBase),
    );
    setShowItemAdder(bill.items.length === 0);
    const savedLabour = Math.round(bill.labour_amount ?? 0);
    setLabourAmount(String(savedLabour));
    const existingMill =
      normalizedCategory === 'SCRAP'
        ? findMatchingSteelMill(bill.mill_name || '', steelMills)
        : null;
    const existingAuto = existingMill
      ? calculateSteelMillLabour(existingMill.standard_labour, bill.total_weight)
      : null;
    setLabourManuallyEdited(
      existingAuto ? savedLabour !== existingAuto.labour : false,
    );
    const savedCutting =
      normalizedCategory === 'NEW_PRODUCT' ? 0 : Math.round(bill.cutting_amount ?? 0);
    const hasCutting = savedCutting > 0;
    setIncludeCutting(hasCutting);
    setCuttingAmount(hasCutting ? String(savedCutting) : '0');
    if (hasCutting) {
      if (savedCutting === calculateCuttingAmount(bill.total_weight, 150)) {
        setCuttingRate('150');
        setCuttingManuallyEdited(false);
      } else if (savedCutting === calculateCuttingAmount(bill.total_weight, 100)) {
        setCuttingRate('100');
        setCuttingManuallyEdited(false);
      } else if (bill.total_weight > 0) {
        const inferred = Math.round((savedCutting * KG_PER_MANN) / bill.total_weight);
        if (inferred > 0 && calculateCuttingAmount(bill.total_weight, inferred) === savedCutting) {
          setCuttingRate(String(inferred));
          setCuttingManuallyEdited(false);
        } else {
          setCuttingRate(String(DEFAULT_CUTTING_RATE_PER_MANN));
          setCuttingManuallyEdited(true);
        }
      } else {
        setCuttingRate(String(DEFAULT_CUTTING_RATE_PER_MANN));
        setCuttingManuallyEdited(true);
      }
    } else {
      setCuttingRate(String(DEFAULT_CUTTING_RATE_PER_MANN));
      setCuttingManuallyEdited(false);
    }

    if (normalizedCategory === 'NEW_PRODUCT') {
      const { qtyTotal: savedQtyTotal, weightForLoadingKg: savedKgTotal } =
        summarizeNewProductTotals(bill.items);
      const savedQtyLoad = Math.round(bill.qty_loading_amount ?? 0);
      const savedWtLoad = Math.round(bill.weight_loading_amount ?? 0);
      const hasLegacyFreight = savedQtyLoad === 0 && savedWtLoad === 0 && savedLabour > 0;

      if (savedQtyLoad > 0) {
        setIncludeQtyLoading(true);
        setQtyLoadingAmount(String(savedQtyLoad));
        if (savedQtyLoad === calculateQtyLoadingAmount(savedQtyTotal, 18)) {
          setQtyLoadingRate('18');
          setQtyLoadingManuallyEdited(false);
        } else if (savedQtyLoad === calculateQtyLoadingAmount(savedQtyTotal, 20)) {
          setQtyLoadingRate('20');
          setQtyLoadingManuallyEdited(false);
        } else if (savedQtyTotal > 0) {
          const inferredQtyRate = Math.round(savedQtyLoad / savedQtyTotal);
          if (
            inferredQtyRate > 0 &&
            calculateQtyLoadingAmount(savedQtyTotal, inferredQtyRate) === savedQtyLoad
          ) {
            setQtyLoadingRate(String(inferredQtyRate));
            setQtyLoadingManuallyEdited(false);
          } else {
            setQtyLoadingRate(String(DEFAULT_QTY_LOADING_RATE));
            setQtyLoadingManuallyEdited(true);
          }
        } else {
          setQtyLoadingRate(String(DEFAULT_QTY_LOADING_RATE));
          setQtyLoadingManuallyEdited(true);
        }
      } else {
        setIncludeQtyLoading(false);
        setQtyLoadingRate(String(DEFAULT_QTY_LOADING_RATE));
        setQtyLoadingAmount('0');
        setQtyLoadingManuallyEdited(false);
      }

      if (savedWtLoad > 0) {
        setIncludeWeightLoading(true);
        setWeightLoadingAmount(String(savedWtLoad));
        if (savedWtLoad === calculateWeightLoadingAmount(savedKgTotal, 500)) {
          setWeightLoadingRate('500');
          setWeightLoadingManuallyEdited(false);
        } else if (savedWtLoad === calculateWeightLoadingAmount(savedKgTotal, 600)) {
          setWeightLoadingRate('600');
          setWeightLoadingManuallyEdited(false);
        } else if (savedKgTotal > 0) {
          const inferredWtRate = Math.round((savedWtLoad * KG_PER_TON) / savedKgTotal);
          if (
            inferredWtRate > 0 &&
            calculateWeightLoadingAmount(savedKgTotal, inferredWtRate) === savedWtLoad
          ) {
            setWeightLoadingRate(String(inferredWtRate));
            setWeightLoadingManuallyEdited(false);
          } else {
            setWeightLoadingRate(String(DEFAULT_WEIGHT_LOADING_RATE));
            setWeightLoadingManuallyEdited(true);
          }
        } else {
          setWeightLoadingRate(String(DEFAULT_WEIGHT_LOADING_RATE));
          setWeightLoadingManuallyEdited(true);
        }
      } else if (hasLegacyFreight) {
        setIncludeWeightLoading(true);
        setWeightLoadingRate(String(DEFAULT_WEIGHT_LOADING_RATE));
        setWeightLoadingAmount(String(savedLabour));
        setWeightLoadingManuallyEdited(true);
      } else {
        setIncludeWeightLoading(false);
        setWeightLoadingRate(String(DEFAULT_WEIGHT_LOADING_RATE));
        setWeightLoadingAmount('0');
        setWeightLoadingManuallyEdited(false);
      }
    } else {
      setIncludeQtyLoading(false);
      setQtyLoadingRate(String(DEFAULT_QTY_LOADING_RATE));
      setQtyLoadingAmount('0');
      setQtyLoadingManuallyEdited(false);
      setIncludeWeightLoading(false);
      setWeightLoadingRate(String(DEFAULT_WEIGHT_LOADING_RATE));
      setWeightLoadingAmount('0');
      setWeightLoadingManuallyEdited(false);
    }

    setDiscountAmount(
      normalizedCategory === 'NEW_PRODUCT'
        ? String(Math.round(bill.discount_amount ?? 0))
        : '0',
    );
    const savedPrev = Number(bill.previous_balance ?? 0);
    setPrevBalMode(savedPrev < 0 ? 'DEDUCT' : 'ADD');
    setPrevBalAmount(String(Math.round(Math.abs(savedPrev))));
    setManualAmount(
      bill.items.length === 0
        ? String(
            Math.max(
              0,
              bill.subtotal ||
                bill.total +
                  (bill.discount_amount || 0) -
                  (bill.labour_amount || 0) -
                  (bill.cutting_amount || 0),
            ),
          )
        : '',
    );
    setNotes(bill.notes || '');
    setAttachmentLabel('');
    setConfirmDeleteId(null);
    setError(null);
    setMode('form');
  };

  useEffect(() => {
    if (!initialEditBillId) return;
    const match = bills.find((b) => b.id === initialEditBillId);
    if (match) {
      openEditBill(match);
      onClearInitialEdit?.();
    }
  }, [initialEditBillId, bills]);

  useEffect(() => {
    if (!initialViewBillId) return;
    const match = bills.find((b) => b.id === initialViewBillId);
    if (match) {
      setBillTab(match.bill_type === 'PURCHASE_BILL' ? 'PURCHASE_BILL' : 'BILL');
      openViewBill(match);
      onClearInitialView?.();
    }
  }, [initialViewBillId, bills]);

  useEffect(() => {
    if (!initialCreateBillType) return;
    openCreate(
      initialCreateBillType,
      initialCreateBillCategory ?? undefined,
      Boolean(initialAutoSale),
    );
    onClearInitialCreate?.();
  }, [initialCreateBillType, initialCreateBillCategory, initialAutoSale]);

  const handlePartyChange = (nextPartyId: string, nextBillType = billType) => {
    setPartyId(nextPartyId);
    const selected = allParties.find((p) => String(p.id) === nextPartyId);
    const prevCalc = computePartyPrevBalance(selected, nextBillType, editingBill);
    setPrevBalMode(prevCalc.mode);
    setPrevBalAmount(prevCalc.absAmount);
  };

  const handleBillTypeChange = (nextType: 'BILL' | 'PURCHASE_BILL') => {
    setBillType(nextType);
    if (nextType !== 'PURCHASE_BILL') {
      setAutoSaleEnabled(false);
    }
    const selected = allParties.find((p) => String(p.id) === partyId);
    const prevCalc = computePartyPrevBalance(selected, nextType, editingBill);
    setPrevBalMode(prevCalc.mode);
    setPrevBalAmount(prevCalc.absAmount);
  };

  const handleAutoSalePartyChange = (nextPartyId: string) => {
    setSalePartyId(nextPartyId);
    const buyer = allParties.find((p) => String(p.id) === nextPartyId);
    const prevCalc = computePartyPrevBalance(buyer, 'BILL', null);
    setSalePrevBalMode(prevCalc.mode);
    setSalePrevBalAmount(prevCalc.absAmount);
  };

  const handleAutoSaleRateChange = (idx: number, val: string) => {
    setSaleRates((prev) => ({ ...prev, [idx]: val }));
  };

  const handleAutoSaleRateUnitChange = (idx: number, unit: 'KG' | 'MANN') => {
    setSaleRateUnits((prev) => ({ ...prev, [idx]: unit }));
  };

  const handleBillCategoryChange = (nextCategory: BillCategory) => {
    if (nextCategory === billCategory) return;
    setBillCategory(nextCategory);
    if (nextCategory === 'NEW_PRODUCT') {
      setMillName('');
      setMillDropdownOpen(false);
      setIncludeCutting(false);
      setCuttingManuallyEdited(false);
      setCuttingAmount('0');
      setLabourAmount('0');
      setLabourManuallyEdited(false);
      setItems((prev) =>
        prev.map((row) => ({
          ...row,
          piece_qty: row.piece_qty || '',
          rate_unit: 'KG',
          unit: 'Qty+kg',
        })),
      );
    } else {
      setDiscountAmount('0');
      setIncludeQtyLoading(false);
      setQtyLoadingManuallyEdited(false);
      setQtyLoadingAmount('0');
      setIncludeWeightLoading(false);
      setWeightLoadingManuallyEdited(false);
      setWeightLoadingAmount('0');
      setItems((prev) =>
        prev.map((row) => ({
          ...row,
          piece_qty: '',
          rate_unit: 'KG',
          unit: 'kg',
        })),
      );
    }
  };

  const handleDeleteBill = async (billId: number) => {
    setDeleting(true);
    setError(null);
    try {
      await onDeleteBill(billId);
      setConfirmDeleteId(null);
      setViewingBillId(null);
      setMode('list');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete bill.');
    } finally {
      setDeleting(false);
    }
  };

  const handleCreateNewParty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreateParty) return;
    setPartyError(null);
    if (!newPartyName.trim()) {
      setPartyError('Party / Account name is required.');
      return;
    }
    setCreatingParty(true);
    try {
      const created = await onCreateParty({
        name: newPartyName.trim(),
        phone: newPartyPhone.trim(),
        party_type: newPartyType,
      });
      setLocalParties((prev) => [created, ...prev]);
      if (addPartyTarget === 'autoSale') {
        setSalePartyId(String(created.id));
        const prevCalc = computePartyPrevBalance(created, 'BILL', null);
        setSalePrevBalMode(prevCalc.mode);
        setSalePrevBalAmount(prevCalc.absAmount);
      } else {
        setPartyId(String(created.id));
        const prevCalc = computePartyPrevBalance(created, billType, editingBill);
        setPrevBalMode(prevCalc.mode);
        setPrevBalAmount(prevCalc.absAmount);
      }
      setNewPartyName('');
      setNewPartyPhone('');
      setAddPartyOpen(false);
    } catch (err) {
      setPartyError(err instanceof Error ? err.message : 'Failed to create party.');
    } finally {
      setCreatingParty(false);
    }
  };

  const addStockLine = (stock: StockItem) => {
    if (isNewProductForm) {
      const unitRate =
        billType === 'PURCHASE_BILL'
          ? stock.purchase_price || stock.sale_price
          : stock.sale_price || stock.purchase_price;
      setItems((prev) => [
        ...prev,
        {
          stock_item_id: stock.id,
          item_name: stock.name,
          item_detail: '',
          piece_qty: '',
          qty: '',
          unit: 'Qty+kg',
          rate: unitRate > 0 ? String(unitRate) : '',
          rate_unit: 'KG',
        },
      ]);
      setShowItemAdder(false);
      return;
    }

    const unitRate = computeAqtAdjustedBillRate(
      stock.name,
      stockItems,
      effectiveSaleAqtRate,
      billType,
      stock.id,
    );
    setItems((prev) => [
      ...prev,
      {
        stock_item_id: stock.id,
        item_name: stock.name,
        item_detail: '',
        piece_qty: '',
        qty: '1',
        unit: 'kg',
        rate: unitRate > 0 ? String(unitRate) : '',
        rate_unit: 'KG',
      },
    ]);
    setShowItemAdder(false);
  };

  const addBlankLine = () => {
    setItems((prev) => [
      ...prev,
      isNewProductForm
        ? {
            stock_item_id: null,
            item_name: '',
            item_detail: '',
            piece_qty: '',
            qty: '',
            unit: 'Qty+kg',
            rate: '',
            rate_unit: 'KG',
          }
        : {
            stock_item_id: null,
            item_name: '',
            item_detail: '',
            piece_qty: '',
            qty: '1',
            unit: 'kg',
            rate: '',
            rate_unit: 'KG',
          },
    ]);
    setShowItemAdder(false);
  };

  const handleVoiceNote = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        onstart: (() => void) | null;
        onend: (() => void) | null;
        onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        onstart: (() => void) | null;
        onend: (() => void) | null;
        onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
        start: () => void;
      };
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      setError('Speech recognition is unavailable in this browser.');
      return;
    }
    const rec = new SR();
    rec.lang = 'en-PK';
    rec.onstart = () => setListening(true);
    rec.onend = () => setListening(false);
    rec.onresult = (ev) => {
      const txt = ev.results[0]?.[0]?.transcript || '';
      if (txt) setNotes((p) => (p ? `${p} ${txt}` : txt));
    };
    rec.start();
  };

  const handleImageAttachAndScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAttachmentLabel(file.name);
    if (!file.type.startsWith('image/')) return;

    setScanningImg(true);
    setError(null);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const str = String(reader.result || '');
          resolve(str.includes(',') ? str.split(',')[1] : str);
        };
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsDataURL(file);
      });

      const res = await fetch('/api/ai/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'image',
          imageBase64: base64,
          mimeType: file.type,
        }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        const ext = data.extracted as AiExtractedTransaction;
        if (ext.memo) setNotes(ext.memo);
        if (ext.date) setBillDate(ext.date);
        if (ext.reference) setBillNumber(ext.reference);
        if (ext.items && ext.items.length > 0) {
          setItems(
            ext.items.map((it) => ({
              stock_item_id: null,
              item_name: it.item_name,
              item_detail: '',
              piece_qty: '',
              qty: String(it.qty || 1),
              unit: isNewProductForm ? 'Qty+kg' : 'kg',
              rate: String(it.rate || 0),
              rate_unit: 'KG',
            })),
          );
        } else if (ext.amount > 0) {
          setManualAmount(String(ext.amount));
        }
      }
    } catch {
      // keep attachment label even if scan fails
    } finally {
      setScanningImg(false);
    }
  };

  const saveBillFlow = async (includeAutoSale: boolean) => {
    setError(null);
    if (formCurrentBillTotal <= 0) {
      setError('Enter bill items or bill amount greater than zero.');
      return;
    }
    const shouldCreateAutoSale =
      editingBillId === null &&
      billType === 'PURCHASE_BILL' &&
      includeAutoSale &&
      autoSaleEnabled;

    if (shouldCreateAutoSale) {
      if (autoSaleMirrorItems.length === 0) {
        setError('Add at least one item in the Purchase Bill to auto-generate the Sale Bill.');
        return;
      }
      if (saleCurrentBillTotal <= 0) {
        setError('Auto-Generated Sale Bill total must be greater than zero.');
        return;
      }
    }

    setSaving(true);
    try {
      const payload: BillMutationPayload = {
        bill_number: billNumber.trim(),
        bill_type: billType,
        bill_category: billCategory,
        bill_date: billDate,
        party_id: partyId ? Number(partyId) : null,
        mill_name: isNewProductForm ? '' : millName.trim(),
        vehicle_number: vehicleNumber.trim(),
        labour_amount: formLabour,
        cutting_amount: isNewProductForm ? 0 : formCutting,
        qty_loading_amount: isNewProductForm ? formQtyLoading : 0,
        weight_loading_amount: isNewProductForm ? formWeightLoading : 0,
        discount_amount: isNewProductForm ? formDiscount : 0,
        previous_balance: formSignedPrevBalance,
        total_override: items.length === 0 ? formItemsSubtotal : undefined,
        notes: notes.trim(),
        items: items
          .filter((it) => it.item_name.trim())
          .map((it) => {
            const pQty = isNewProductForm ? Math.max(0, Number(it.piece_qty || 0) || 0) : 0;
            const wtKg = isNewProductForm
              ? Math.max(0, Number(it.qty || 0) || 0)
              : Number(it.qty || 1) || 1;
            const effectiveRateUnit: 'KG' | 'MANN' | 'UNIT' = isNewProductForm
              ? 'KG'
              : it.rate_unit === 'MANN'
                ? 'MANN'
                : 'KG';
            return {
              stock_item_id: it.stock_item_id,
              item_name: it.item_name.trim(),
              item_detail: it.item_detail.trim(),
              piece_qty: pQty,
              qty: wtKg,
              unit: isNewProductForm
                ? wtKg > 0 && pQty > 0
                  ? 'Qty+kg'
                  : pQty > 0
                    ? 'Qty'
                    : 'kg'
                : 'kg',
              rate: Number(it.rate || 0) || 0,
              rate_unit: effectiveRateUnit,
            };
          }),
      };

      if (editingBillId !== null) {
        await onUpdateBill(editingBillId, payload);
        setBillTab(billType);
        setViewingBillId(editingBillId);
        setEditingBillId(null);
        setMode('view');
      } else if (shouldCreateAutoSale) {
        const createdPurchase = await onCreateBill(payload);
        const salePayload: BillMutationPayload = {
          bill_number: saleBillNumber.trim() || String(bills.length + 2),
          bill_type: 'BILL',
          bill_category: billCategory,
          bill_date: saleBillDate || billDate,
          party_id: salePartyId ? Number(salePartyId) : null,
          mill_name: isNewProductForm ? '' : saleMillName.trim(),
          vehicle_number: (saleVehicleNumber || vehicleNumber).trim(),
          labour_amount: saleFormLabour,
          cutting_amount: isNewProductForm ? 0 : saleFormCutting,
          qty_loading_amount: 0,
          weight_loading_amount: 0,
          discount_amount: isNewProductForm ? saleFormDiscount : 0,
          previous_balance: saleSignedPrevBalance,
          notes: saleNotes.trim(),
          items: autoSaleMirrorItems.map((row) => ({
            stock_item_id: row.stock_item_id,
            item_name: row.item_name,
            item_detail: row.item_detail,
            piece_qty: row.piece_qty,
            qty: row.qty,
            unit: row.unit,
            rate: row.sale_rate,
            rate_unit: row.rate_unit,
          })),
        };
        const createdSale = await onCreateBill(salePayload);
        setLinkedSaveBanner({
          purchase: createdPurchase ?? null,
          sale: createdSale ?? null,
          purchaseNo: payload.bill_number || '—',
          saleNo: salePayload.bill_number || '—',
        });
        setBillTab('BILL');
        setMode('list');
      } else {
        await onCreateBill(payload);
        setBillTab(billType);
        setMode('list');
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : editingBillId !== null
            ? 'Failed to update bill.'
            : 'Failed to create bill.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBill = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveBillFlow(true);
  };

  // ---------- DETAILED BILL REWATCHER (Scrap & New Product Designs + Always-Urdu Print Sheet) ----------
  if (mode === 'view' && viewingBill) {
    const isNewProduct = viewingBill.bill_category === 'NEW_PRODUCT';
    const docTitle = getBillLabel(viewingBill.bill_type, viewingBill.bill_category);
    const docTitleUrdu = getBillLabelUrdu(viewingBill.bill_type, viewingBill.bill_category);
    const partyLabel = viewingBill.bill_type === 'PURCHASE_BILL' ? 'Purchase From:' : 'Bill To:';
    const partyLabelUrdu = viewingBill.bill_type === 'PURCHASE_BILL' ? 'سپلائر کا نام:' : 'پارٹی کا نام:';
    const discountAmt = Math.round(Number(viewingBill.discount_amount || 0));
    const itemsSubtotal = Math.round(
      viewingBill.subtotal > 0
        ? viewingBill.subtotal
        : Math.max(
            0,
            viewingBill.total +
              discountAmt -
              viewingBill.labour_amount -
              (viewingBill.cutting_amount || 0),
          ),
    );
    const totalQty = viewingBill.items.reduce((acc, it) => acc + Number(it.qty || 0), 0);
    const { qtyTotal: npQtyTotal, kgTotal: npKgTotal } = summarizeNewProductTotals(
      viewingBill.items,
    );
    const npQtyLoading = isNewProduct
      ? Math.round(Number(viewingBill.qty_loading_amount || 0))
      : 0;
    const npWeightLoading = isNewProduct
      ? Math.round(Number(viewingBill.weight_loading_amount || 0))
      : 0;
    const npLegacyLoading =
      isNewProduct && npQtyLoading === 0 && npWeightLoading === 0
        ? Math.round(Number(viewingBill.labour_amount || 0))
        : 0;
    const prevBal = Math.round(Number(viewingBill.previous_balance || 0));
    const grandTotal = Math.round(viewingBill.total + prevBal);

    const displayRows =
      viewingBill.items.length > 0
        ? viewingBill.items.map((it, idx) => ({
            index: idx + 1,
            pieceQty: Number(it.piece_qty || 0),
            name: formatBillItemDisplayName(it.item_name, it.item_detail),
            qty: it.qty,
            unit: isNewProduct
              ? isKgProductUnit(it.unit)
                ? 'kg'
                : it.unit || 'Qty+kg'
              : it.unit || 'kg',
            rate: it.rate,
            rateUnit: isNewProduct
              ? ('KG' as const)
              : it.rate_unit === 'MANN'
                ? ('MANN' as const)
                : ('KG' as const),
            amount: it.amount,
          }))
        : [
            {
              index: 1,
              pieceQty: 0,
              name: viewingBill.notes || `${docTitle} #${viewingBill.bill_number}`,
              qty: 0,
              unit: isNewProduct ? 'Qty+kg' : 'kg',
              rate: itemsSubtotal,
              rateUnit: 'KG' as const,
              amount: itemsSubtotal,
            },
          ];

    return (
      <div className="space-y-4 pb-24 lg:pb-8">
        {/* Top Action Bar */}
        <div className="rounded-2xl overflow-hidden bg-white border border-slate-200 shadow-xs no-print">
          <div
            className={`${
              isNewProduct
                ? 'bg-gradient-to-r from-[#1E3A8A] via-[#1D4ED8] to-[#2563EB]'
                : 'khata-gradient'
            } text-white px-4 py-3.5 flex flex-wrap items-center justify-between gap-2`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteId(null);
                  setMode('list');
                }}
                aria-label="Back to Bill Book"
                className="w-10 h-10 -ml-1 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <h2 className="text-lg font-bold font-display truncate">
                  {docTitle} # {viewingBill.bill_number}
                </h2>
                <p className="text-[11px] text-white/80 truncate">
                  {viewingBill.party_name} · {formatKhataDate(viewingBill.bill_date)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => openEditBill(viewingBill)}
                className={`h-9 px-3.5 rounded-full bg-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer ${
                  isNewProduct
                    ? 'text-[#1E3A8A] hover:bg-blue-50'
                    : 'text-[#D9381E] hover:bg-orange-50'
                }`}
              >
                <Edit3 className="w-3.5 h-3.5" />
                Edit
              </button>
              <button
                type="button"
                disabled={downloadingPdf}
                onClick={() => void triggerPdfDownload(() => downloadBillPdf(profile, viewingBill))}
                className="h-9 px-3.5 rounded-full bg-[#FDB913] text-slate-900 font-bold text-xs inline-flex items-center gap-1.5 hover:brightness-95 cursor-pointer disabled:opacity-60"
              >
                {downloadingPdf ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                Urdu PDF
              </button>
              {confirmDeleteId === viewingBill.id ? (
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => void handleDeleteBill(viewingBill.id)}
                    className="h-9 px-3 rounded-full bg-red-900 text-white font-bold text-xs inline-flex items-center gap-1 hover:bg-red-950 cursor-pointer disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {deleting ? 'Deleting...' : 'Confirm'}
                  </button>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => setConfirmDeleteId(null)}
                    aria-label="Cancel delete"
                    className="w-8 h-8 rounded-full bg-white/15 text-white hover:bg-white/25 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(viewingBill.id)}
                  aria-label="Delete Bill"
                  className="w-9 h-9 rounded-full bg-white/15 text-white hover:bg-white/25 flex items-center justify-center cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>

        {error && (
          <div className="px-4 py-2.5 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700 no-print">
            {error}
          </div>
        )}

        {/* Screen Invoice Preview — Distinct New Product vs Scrap Invoice Layout */}
        {isNewProduct ? (
          <article className="max-w-2xl mx-auto bg-white rounded-2xl border border-[#BFDBFE] shadow-md overflow-hidden no-print">
            <div className="h-2 bg-gradient-to-r from-[#1E3A8A] via-[#1D4ED8] to-[#2563EB]" />

            <div className="p-6 sm:p-8 space-y-6">
              <header className="space-y-1 border-b border-[#DBEAFE] pb-4">
                <h3 className="text-lg sm:text-xl font-bold font-display text-[#1E3A8A]">
                  {profile.business_name}
                </h3>
                {profile.phone && (
                  <p className="text-sm font-bold font-mono text-slate-900">{profile.phone}</p>
                )}
                {profile.address && (
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed max-w-xl">
                    {profile.address}
                  </p>
                )}
              </header>

              <div className="text-center">
                <span className="inline-block px-5 py-1 rounded-full bg-[#EFF6FF] border border-[#BFDBFE] text-base sm:text-lg font-bold font-display text-[#1E3A8A]">
                  {docTitle}
                </span>
              </div>

              <div className="flex items-start justify-between gap-4 text-sm">
                <div className="space-y-0.5 min-w-0">
                  <p className="text-xs font-medium text-slate-500">{partyLabel}</p>
                  <p className="text-base font-bold text-slate-900 break-words">
                    {viewingBill.party_name}
                  </p>
                  {viewingBill.vehicle_number && (
                    <p className="text-xs font-semibold text-slate-700">
                      Vehicle / Bilty No.:{' '}
                      <span className="font-bold font-mono text-slate-900">
                        {viewingBill.vehicle_number}
                      </span>
                    </p>
                  )}
                </div>
                <div className="text-right space-y-0.5 shrink-0">
                  <p className="text-xs font-medium text-slate-500">
                    Invoice No.{' '}
                    <span className="font-bold text-slate-800"># {viewingBill.bill_number}</span>
                  </p>
                  <p className="text-sm font-bold font-mono text-slate-900">
                    {formatDisplayDate(viewingBill.bill_date)}
                  </p>
                  {viewingBill.bill_time && (
                    <p className="text-[11px] text-slate-500">{viewingBill.bill_time}</p>
                  )}
                </div>
              </div>

              {/* Quantity & Product Unit Blue/White Table */}
              <div className="rounded-xl border border-[#BFDBFE] overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="bg-[#1E3A8A] text-white text-xs font-bold">
                      <th className="py-2.5 px-3 text-center w-10">#</th>
                      <th className="py-2.5 px-3 text-right w-16">Qty</th>
                      <th className="py-2.5 px-3 text-left">Product</th>
                      <th className="py-2.5 px-3 text-right w-24">Weight (kg)</th>
                      <th className="py-2.5 px-3 text-right w-24">Rate</th>
                      <th className="py-2.5 px-3 text-right w-28">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DBEAFE]">
                    {displayRows.map((row, idx) => (
                      <tr
                        key={idx}
                        className={idx % 2 === 1 ? 'bg-[#F8FAFF]' : 'bg-white'}
                      >
                        <td className="py-2.5 px-3 text-center text-xs font-mono text-slate-600">
                          {row.index}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-[#1E3A8A]">
                          {row.pieceQty > 0 ? Number(row.pieceQty.toFixed(3)) : '—'}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-slate-900">{row.name}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                          {row.qty > 0 ? `${Number(row.qty.toFixed(3))} kg` : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                          {formatMoney(row.rate)}{' '}
                          <span className="text-[11px] text-slate-500">
                            /{row.rateUnit === 'MANN' ? 'Mann' : 'kg'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                          {formatMoney(row.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-[#EFF6FF] border-t-2 border-[#2563EB] text-xs font-bold text-[#1E3A8A]">
                      <td className="py-2.5 px-3 text-center">Tot</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {npQtyTotal > 0 ? Number(npQtyTotal.toFixed(3)) : '—'}
                      </td>
                      <td className="py-2.5 px-3">
                        {displayRows.length} {displayRows.length === 1 ? 'item' : 'items'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {npKgTotal > 0 ? `${Number(npKgTotal.toFixed(3))} kg` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right">Total</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {formatRs(itemsSubtotal, profile.currency)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {/* Discount, Split Loadings, Current Bill, Previous Balance & Grand Total */}
              <div className="border-t-2 border-[#2563EB] pt-3 space-y-2">
                {discountAmt > 0 && (
                  <div className="flex justify-between text-xs text-[#0E8A3E] px-2">
                    <span>Discount</span>
                    <span className="font-mono tabular-nums font-semibold">
                      − {formatRs(discountAmt, profile.currency)}
                    </span>
                  </div>
                )}
                {npQtyLoading > 0 && (
                  <div className="flex justify-between text-xs text-slate-700 px-2">
                    <span>Qty Loading (Qty items only)</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      + {formatRs(npQtyLoading, profile.currency)}
                    </span>
                  </div>
                )}
                {npWeightLoading > 0 && (
                  <div className="flex justify-between text-xs text-slate-700 px-2">
                    <span>Weight Loading (Kg weight only)</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      + {formatRs(npWeightLoading, profile.currency)}
                    </span>
                  </div>
                )}
                {npLegacyLoading > 0 && (
                  <div className="flex justify-between text-xs text-slate-700 px-2">
                    <span>Freight / Loading</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      + {formatRs(npLegacyLoading, profile.currency)}
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between px-2 pt-1 pb-2 border-b border-[#DBEAFE]">
                  <span className="text-sm font-bold text-slate-900">Current Bill Total</span>
                  <span className="text-sm font-bold font-mono tabular-nums text-slate-900">
                    {formatRs(viewingBill.total, profile.currency)}
                  </span>
                </div>

                {prevBal !== 0 && (
                  <div className="flex items-center justify-between px-2 text-xs">
                    <span className="text-slate-700">
                      Previous Balance ({prevBal > 0 ? 'Added' : 'Deducted'})
                    </span>
                    <span
                      className={`font-mono tabular-nums font-bold ${
                        prevBal > 0 ? 'text-[#C62828]' : 'text-[#0E8A3E]'
                      }`}
                    >
                      {prevBal > 0 ? '+' : '-'} {formatRs(Math.abs(prevBal), profile.currency)}
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between sm:justify-end sm:gap-10 px-3 py-2.5 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE]">
                  <span className="text-sm font-bold text-[#1E3A8A]">Grand Total</span>
                  <span className="text-base sm:text-lg font-bold font-mono tabular-nums text-[#1E3A8A]">
                    {grandTotal < 0 ? '-' : ''}
                    {formatRs(Math.abs(grandTotal), profile.currency)}
                  </span>
                </div>
                <p className="text-right text-[11px] font-medium text-[#1E3A8A] px-2">
                  In Words: {grandTotal < 0 ? 'Minus ' : ''}
                  {amountToWords(grandTotal)}
                </p>
              </div>

              <div className="pt-2 space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-[#1E3A8A] border-b border-[#2563EB] pb-1">
                  Details
                </p>
                <p className="text-sm text-slate-700 min-h-[24px] border-b border-[#DBEAFE] pb-2">
                  {viewingBill.notes || '—'}
                </p>
              </div>
            </div>
          </article>
        ) : (
          <article className="max-w-2xl mx-auto bg-white rounded-2xl border border-[#FCD6C6] shadow-md overflow-hidden no-print">
            <div className="h-2 khata-gradient" />

            <div className="p-6 sm:p-8 space-y-6">
              <header className="space-y-1 border-b border-[#FCD6C6] pb-4">
                <h3 className="text-lg sm:text-xl font-bold font-display text-[#D9381E]">
                  {profile.business_name}
                </h3>
                {profile.phone && (
                  <p className="text-sm font-bold font-mono text-slate-900">{profile.phone}</p>
                )}
                {profile.address && (
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed max-w-xl">
                    {profile.address}
                  </p>
                )}
              </header>

              <div className="text-center">
                <span className="inline-block px-5 py-1 rounded-full bg-[#FFF6F2] border border-[#FCD6C6] text-base sm:text-lg font-bold font-display text-[#D9381E]">
                  {docTitle}
                </span>
              </div>

              <div className="flex items-start justify-between gap-4 text-sm">
                <div className="space-y-0.5 min-w-0">
                  <p className="text-xs font-medium text-slate-500">{partyLabel}</p>
                  <p className="text-base font-bold text-slate-900 break-words">
                    {viewingBill.party_name}
                  </p>
                  {viewingBill.mill_name && (
                    <p className="text-xs font-semibold text-slate-700">
                      Mill Name: <span className="font-bold text-slate-900">{viewingBill.mill_name}</span>
                    </p>
                  )}
                  {viewingBill.vehicle_number && (
                    <p className="text-xs font-semibold text-slate-700">
                      Vehicle No.: <span className="font-bold font-mono text-slate-900">{viewingBill.vehicle_number}</span>
                    </p>
                  )}
                </div>
                <div className="text-right space-y-0.5 shrink-0">
                  <p className="text-xs font-medium text-slate-500">
                    {docTitle} No. <span className="font-bold text-slate-800"># {viewingBill.bill_number}</span>
                  </p>
                  <p className="text-sm font-bold font-mono text-slate-900">
                    {formatDisplayDate(viewingBill.bill_date)}
                  </p>
                  {viewingBill.bill_time && (
                    <p className="text-[11px] text-slate-500">{viewingBill.bill_time}</p>
                  )}
                </div>
              </div>

              {/* Weight-Based Orange & White Table */}
              <div className="rounded-xl border border-[#FCD6C6] overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="bg-[#EE5A24] text-white text-xs font-bold">
                      <th className="py-2.5 px-3 text-center w-10">#</th>
                      <th className="py-2.5 px-3 text-left">Name</th>
                      <th className="py-2.5 px-3 text-right w-24">Weight (kg)</th>
                      <th className="py-2.5 px-3 text-right w-28">Rate</th>
                      <th className="py-2.5 px-3 text-right w-28">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#FCE6DC]">
                    {displayRows.map((row, idx) => (
                      <tr
                        key={idx}
                        className={idx % 2 === 1 ? 'bg-[#FFF6F2]' : 'bg-white'}
                      >
                        <td className="py-2.5 px-3 text-center text-xs font-mono text-slate-600">
                          {row.index}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-slate-900">{row.name}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                          {row.qty > 0 ? `${Number(row.qty.toFixed(3))} kg` : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                          {formatMoney(row.rate)}{' '}
                          <span className="text-[11px] text-slate-500">
                            /{row.rateUnit === 'MANN' ? 'Mann' : 'kg'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                          {formatMoney(row.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-[#FFEEE6] border-t-2 border-[#EE5A24] text-xs font-bold text-[#D9381E]">
                      <td colSpan={2} className="py-2.5 px-3">
                        Total Weight
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {Number(totalQty.toFixed(3))} kg
                      </td>
                      <td className="py-2.5 px-3 text-right">Items Total</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {formatRs(itemsSubtotal, profile.currency)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {/* Labour, Cutting, Current Bill, Previous Balance & Grand Total */}
              <div className="border-t-2 border-[#EE5A24] pt-3 space-y-2">
                {viewingBill.labour_amount > 0 && (
                  <div className="flex justify-between text-xs text-slate-700 px-2">
                    <span>Labour</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      + {formatRs(viewingBill.labour_amount, profile.currency)}
                    </span>
                  </div>
                )}
                {(viewingBill.cutting_amount ?? 0) > 0 && (
                  <div className="flex justify-between text-xs text-slate-700 px-2">
                    <span>Cutting</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      + {formatRs(viewingBill.cutting_amount, profile.currency)}
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between px-2 pt-1 pb-2 border-b border-[#FCD6C6]">
                  <span className="text-sm font-bold text-slate-900">Current Bill Total</span>
                  <span className="text-sm font-bold font-mono tabular-nums text-slate-900">
                    {formatRs(viewingBill.total, profile.currency)}
                  </span>
                </div>

                {prevBal !== 0 && (
                  <div className="flex items-center justify-between px-2 text-xs">
                    <span className="text-slate-700">
                      Previous Balance ({prevBal > 0 ? 'Added' : 'Deducted'})
                    </span>
                    <span
                      className={`font-mono tabular-nums font-bold ${
                        prevBal > 0 ? 'text-[#C62828]' : 'text-[#0E8A3E]'
                      }`}
                    >
                      {prevBal > 0 ? '+' : '-'} {formatRs(Math.abs(prevBal), profile.currency)}
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between sm:justify-end sm:gap-10 px-3 py-2.5 rounded-xl bg-[#FFF6F2] border border-[#FCD6C6]">
                  <span className="text-sm font-bold text-[#D9381E]">Grand Total</span>
                  <span className="text-base sm:text-lg font-bold font-mono tabular-nums text-[#D9381E]">
                    {grandTotal < 0 ? '-' : ''}
                    {formatRs(Math.abs(grandTotal), profile.currency)}
                  </span>
                </div>
                <p className="text-right text-[11px] font-medium text-[#D9381E] px-2">
                  In Words: {grandTotal < 0 ? 'Minus ' : ''}
                  {amountToWords(grandTotal)}
                </p>
              </div>

              <div className="pt-2 space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-[#D9381E] border-b border-[#EE5A24] pb-1">
                  Details
                </p>
                <p className="text-sm text-slate-700 min-h-[24px] border-b border-[#FCE6DC] pb-2">
                  {viewingBill.notes || '—'}
                </p>
              </div>
            </div>
          </article>
        )}

        {/* Dedicated Always-Urdu A4 Print Sheet (Shown automatically on Print!) */}
        <article
          dir="rtl"
          lang="ur"
          className={`hidden print-only-urdu font-urdu bg-white border rounded-xl overflow-hidden ${
            isNewProduct ? 'border-[#93C5FD]' : 'border-[#FCD6C6]'
          }`}
        >
          <div className="p-6 space-y-5">
            <div className="text-center">
              <span
                className={`inline-block px-6 py-1 rounded-full border text-lg font-bold ${
                  isNewProduct
                    ? 'bg-[#EFF6FF] border-[#93C5FD] text-[#1E3A8A]'
                    : 'bg-[#FFF6F2] border-[#FCD6C6] text-[#D9381E]'
                }`}
              >
                {docTitleUrdu}
              </span>
            </div>

            <div className="flex justify-between items-start gap-4 text-sm">
              <div className="space-y-0.5">
                <p className="text-xs font-bold text-slate-600">{partyLabelUrdu}</p>
                <p className="text-base font-bold text-slate-950">
                  {getUrduText(printUrduMap, viewingBill.party_name)}
                </p>
                {!isNewProduct && viewingBill.mill_name && (
                  <p className="text-sm font-bold text-slate-900">
                    مل کا نام: {getUrduText(printUrduMap, viewingBill.mill_name)}
                  </p>
                )}
                {viewingBill.vehicle_number && (
                  <p className="text-sm font-bold text-slate-900">
                    {isNewProduct ? 'گاڑی / بلٹی نمبر:' : 'گاڑی نمبر:'}{' '}
                    {/\d/.test(viewingBill.vehicle_number) ||
                    viewingBill.vehicle_number.trim().length <= 5 ? (
                      <span dir="ltr">{viewingBill.vehicle_number}</span>
                    ) : (
                      <span>{getUrduText(printUrduMap, viewingBill.vehicle_number)}</span>
                    )}
                  </p>
                )}
              </div>
              <div className="text-left">
                <p className="text-xs text-slate-600">
                  بل نمبر: <span dir="ltr">{viewingBill.bill_number}</span>
                </p>
                <p dir="ltr" className="text-sm font-bold text-slate-900">
                  {formatDisplayDate(viewingBill.bill_date)}
                </p>
              </div>
            </div>

            <table
              className={`w-full text-xs border-collapse border leading-relaxed ${
                isNewProduct ? 'border-[#93C5FD]' : 'border-[#FCD6C6]'
              }`}
            >
              <thead>
                <tr className={`${isNewProduct ? 'bg-[#1E3A8A]' : 'bg-[#EE5A24]'} text-white`}>
                  <th
                    className={`p-2 border text-center whitespace-nowrap ${
                      isNewProduct ? 'border-[#1E3A8A]' : 'border-[#EE5A24]'
                    }`}
                  >
                    نمبر شمار
                  </th>
                  {isNewProduct && (
                    <th className="p-2 border border-[#1E3A8A] text-center">تعداد</th>
                  )}
                  <th
                    className={`p-2 border text-right ${
                      isNewProduct ? 'border-[#1E3A8A]' : 'border-[#EE5A24]'
                    }`}
                  >
                    {isNewProduct ? 'پروڈکٹ کا نام' : 'آئٹم کا نام'}
                  </th>
                  <th
                    className={`p-2 border text-left ${
                      isNewProduct ? 'border-[#1E3A8A]' : 'border-[#EE5A24]'
                    }`}
                  >
                    وزن (کلو)
                  </th>
                  <th
                    className={`p-2 border text-left ${
                      isNewProduct ? 'border-[#1E3A8A]' : 'border-[#EE5A24]'
                    }`}
                  >
                    ریٹ
                  </th>
                  <th
                    className={`p-2 border text-left ${
                      isNewProduct ? 'border-[#1E3A8A]' : 'border-[#EE5A24]'
                    }`}
                  >
                    رقم
                  </th>
                </tr>
              </thead>
              <tbody>
                {displayRows.map((row, idx) => (
                  <tr
                    key={idx}
                    className={
                      idx % 2 === 1
                        ? isNewProduct
                          ? 'bg-[#F8FAFF]'
                          : 'bg-[#FFF6F2]'
                        : 'bg-white'
                    }
                  >
                    <td
                      className={`p-2 border text-center ${
                        isNewProduct ? 'border-[#BFDBFE]' : 'border-[#FCD6C6]'
                      }`}
                    >
                      {row.index}
                    </td>
                    {isNewProduct && (
                      <td
                        dir="ltr"
                        className="p-2 border border-[#BFDBFE] text-center font-bold text-[#1E3A8A]"
                      >
                        {row.pieceQty > 0 ? Number(row.pieceQty.toFixed(3)) : '—'}
                      </td>
                    )}
                    <td
                      className={`p-2 border font-bold ${
                        isNewProduct ? 'border-[#BFDBFE]' : 'border-[#FCD6C6]'
                      }`}
                    >
                      {viewingBill.items.length > 0
                        ? formatBillItemDisplayName(
                            getUrduText(
                              printUrduMap,
                              viewingBill.items[idx]?.item_name ?? '',
                            ),
                            getUrduText(
                              printUrduMap,
                              viewingBill.items[idx]?.item_detail ?? '',
                            ),
                          )
                        : getUrduText(printUrduMap, row.name)}
                    </td>
                    <td
                      className={`p-2 border text-left ${
                        isNewProduct ? 'border-[#BFDBFE]' : 'border-[#FCD6C6]'
                      }`}
                    >
                      {row.qty > 0 ? (
                        <>
                          <span dir="ltr" className="font-bold">
                            {Number(row.qty.toFixed(3))}
                          </span>{' '}
                          کلو
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td
                      className={`p-2 border text-left ${
                        isNewProduct ? 'border-[#BFDBFE]' : 'border-[#FCD6C6]'
                      }`}
                    >
                      <span dir="ltr" className="font-bold">
                        {formatMoney(row.rate)}
                      </span>{' '}
                      {row.rateUnit === 'MANN' ? 'فی من' : 'فی کلو'}
                    </td>
                    <td
                      dir="ltr"
                      className={`p-2 border text-left font-bold ${
                        isNewProduct ? 'border-[#BFDBFE]' : 'border-[#FCD6C6]'
                      }`}
                    >
                      {formatMoney(row.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr
                  className={`font-bold ${
                    isNewProduct
                      ? 'bg-[#EFF6FF] text-[#1E3A8A]'
                      : 'bg-[#FFEEE6] text-[#D9381E]'
                  }`}
                >
                  {isNewProduct ? (
                    <>
                      <td className="p-2 border border-[#93C5FD] text-center">کل</td>
                      <td dir="ltr" className="p-2 border border-[#93C5FD] text-center">
                        {npQtyTotal > 0 ? Number(npQtyTotal.toFixed(3)) : '—'}
                      </td>
                      <td className="p-2 border border-[#93C5FD]">
                        <span dir="ltr">{displayRows.length}</span> آئٹم
                      </td>
                      <td className="p-2 border border-[#93C5FD] text-left">
                        {npKgTotal > 0 ? (
                          <>
                            <span dir="ltr">{Number(npKgTotal.toFixed(3))}</span> کلو
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                    </>
                  ) : (
                    <>
                      <td colSpan={2} className="p-2 border border-[#FCD6C6]">
                        کل وزن
                      </td>
                      <td className="p-2 border border-[#FCD6C6] text-left">
                        <span dir="ltr">{Number(totalQty.toFixed(3))}</span> کلو
                      </td>
                    </>
                  )}
                  <td
                    className={`p-2 border ${
                      isNewProduct ? 'border-[#93C5FD]' : 'border-[#FCD6C6]'
                    }`}
                  >
                    {isNewProduct ? 'سامان کی کل رقم' : 'مال کی کل رقم'}
                  </td>
                  <td
                    dir="ltr"
                    className={`p-2 border text-left ${
                      isNewProduct ? 'border-[#93C5FD]' : 'border-[#FCD6C6]'
                    }`}
                  >
                    {formatRs(itemsSubtotal, profile.currency)}
                  </td>
                </tr>
              </tfoot>
            </table>

            <div
              className={`border-t-2 pt-3 space-y-1.5 text-sm ${
                isNewProduct ? 'border-[#2563EB]' : 'border-[#EE5A24]'
              }`}
            >
              {isNewProduct && discountAmt > 0 && (
                <div className="flex justify-between text-[#0E8A3E]">
                  <span>رعایت</span>
                  <span dir="ltr" className="font-bold">
                    - {formatRs(discountAmt, profile.currency)}
                  </span>
                </div>
              )}
              {isNewProduct ? (
                <>
                  {npQtyLoading > 0 && (
                    <div className="flex justify-between">
                      <span>لوڈنگ (تعداد کے حساب سے)</span>
                      <span dir="ltr" className="font-bold">
                        + {formatRs(npQtyLoading, profile.currency)}
                      </span>
                    </div>
                  )}
                  {npWeightLoading > 0 && (
                    <div className="flex justify-between">
                      <span>لوڈنگ (وزن کے حساب سے)</span>
                      <span dir="ltr" className="font-bold">
                        + {formatRs(npWeightLoading, profile.currency)}
                      </span>
                    </div>
                  )}
                  {npLegacyLoading > 0 && (
                    <div className="flex justify-between">
                      <span>کرایہ اور لوڈنگ</span>
                      <span dir="ltr" className="font-bold">
                        + {formatRs(npLegacyLoading, profile.currency)}
                      </span>
                    </div>
                  )}
                </>
              ) : (
                viewingBill.labour_amount > 0 && (
                  <div className="flex justify-between">
                    <span>مزدوری</span>
                    <span dir="ltr" className="font-bold">
                      + {formatRs(viewingBill.labour_amount, profile.currency)}
                    </span>
                  </div>
                )
              )}
              {!isNewProduct && (viewingBill.cutting_amount ?? 0) > 0 && (
                <div className="flex justify-between">
                  <span>کٹنگ</span>
                  <span dir="ltr" className="font-bold">
                    + {formatRs(viewingBill.cutting_amount, profile.currency)}
                  </span>
                </div>
              )}
              <div
                className={`flex justify-between font-bold border-b pb-1.5 ${
                  isNewProduct ? 'border-[#BFDBFE]' : 'border-[#FCD6C6]'
                }`}
              >
                <span>موجودہ بل کی کل رقم</span>
                <span dir="ltr">{formatRs(viewingBill.total, profile.currency)}</span>
              </div>
              {prevBal !== 0 && (
                <div className="flex justify-between">
                  <span>
                    پچھلا بقایا ({prevBal > 0 ? 'شامل کیا گیا' : 'منہا کیا گیا'})
                  </span>
                  <span dir="ltr" className="font-bold">
                    {prevBal > 0 ? '+' : '-'} {formatRs(Math.abs(prevBal), profile.currency)}
                  </span>
                </div>
              )}
              <div
                className={`flex justify-between items-center border rounded-lg px-3 py-2 font-bold text-base ${
                  isNewProduct
                    ? 'bg-[#EFF6FF] border-[#93C5FD] text-[#1E3A8A]'
                    : 'bg-[#FFF6F2] border-[#FCD6C6] text-[#D9381E]'
                }`}
              >
                <span>
                  {grandTotal < 0 ? 'باقی جمع رقم (ایڈوانس)' : 'کل واجب الادا رقم'}
                </span>
                <span dir="ltr">
                  {grandTotal < 0 ? '-' : ''}
                  {formatRs(Math.abs(grandTotal), profile.currency)}
                </span>
              </div>
              <p
                className={`text-xs font-semibold text-right pt-1 ${
                  isNewProduct ? 'text-[#1E3A8A]' : 'text-[#D9381E]'
                }`}
              >
                رقم حروف میں: {amountToUrduWords(grandTotal)}
                {grandTotal < 0 ? ' (بقایا جمع)' : ''}
              </p>
            </div>

            <div>
              <p
                className={`text-xs font-bold border-b pb-1 ${
                  isNewProduct
                    ? 'text-[#1E3A8A] border-[#2563EB]'
                    : 'text-[#D9381E] border-[#EE5A24]'
                }`}
              >
                نوٹ اور تفصیل
              </p>
              <p className="text-xs pt-1.5">
                {viewingBill.notes ? getUrduText(printUrduMap, viewingBill.notes) : '—'}
              </p>
            </div>
          </div>
        </article>

        {/* Bottom Action Buttons */}
        <div className="max-w-2xl mx-auto grid grid-cols-3 gap-2.5 no-print">
          <button
            type="button"
            onClick={() => openEditBill(viewingBill)}
            className={`h-11 rounded-full bg-white border font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              isNewProduct
                ? 'border-[#2563EB] text-[#1E3A8A] hover:bg-[#EFF6FF]'
                : 'border-[#EE5A24] text-[#D9381E] hover:bg-[#FFF6F2]'
            }`}
          >
            <Edit3 className="w-4 h-4" />
            Edit Bill
          </button>
          <button
            type="button"
            disabled={downloadingPdf}
            onClick={() => void triggerPdfDownload(() => downloadBillPdf(profile, viewingBill))}
            className={`h-11 rounded-full text-white font-bold text-xs shadow-sm hover:brightness-95 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 ${
              isNewProduct
                ? 'bg-gradient-to-r from-[#1E3A8A] to-[#2563EB]'
                : 'khata-gradient'
            }`}
          >
            {downloadingPdf ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            Urdu PDF
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="h-11 rounded-full bg-slate-900 text-white hover:bg-slate-800 font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            Print (Urdu)
          </button>
        </div>
      </div>
    );
  }

  // ---------- CREATE / EDIT BILL FORM (Scrap Bill vs New Product Bill · Sale or Purchase) ----------
  if (mode === 'form') {
    const isEditing = editingBillId !== null;
    const isPurchase = billType === 'PURCHASE_BILL';
    const selectedPartyObj = allParties.find((p) => String(p.id) === partyId);
    const autoPrevCalc = computePartyPrevBalance(selectedPartyObj, billType, editingBill);
    const isPrevAutoSynced =
      selectedPartyObj !== undefined &&
      prevBalMode === autoPrevCalc.mode &&
      String(Math.round(Number(prevBalAmount || 0) || 0)) === autoPrevCalc.absAmount;

    return (
      <div className="space-y-5 pb-6">
        <form onSubmit={handleSaveBill} className="space-y-5">
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
        <div
          className={`${
            isNewProductForm
              ? 'bg-gradient-to-r from-[#1E3A8A] via-[#1D4ED8] to-[#2563EB]'
              : 'khata-gradient'
          } text-white px-4 py-4 space-y-3`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (isEditing && viewingBillId !== null) {
                    setEditingBillId(null);
                    setMode('view');
                  } else {
                    setMode('list');
                  }
                }}
                aria-label="Back"
                className="w-10 h-10 -ml-1 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <h2 className="text-lg font-bold font-display">
                {isEditing
                  ? `Edit ${getBillLabel(billType, billCategory)} #${billNumber}`
                  : `Create ${getBillLabel(billType, billCategory)}`}
              </h2>
            </div>

            <div className="flex items-center gap-1 bg-white/15 p-1 rounded-xl text-xs font-semibold">
              <button
                type="button"
                onClick={() => handleBillTypeChange('BILL')}
                className={`px-3 py-1 rounded-lg whitespace-nowrap shrink-0 cursor-pointer ${
                  billType === 'BILL'
                    ? isNewProductForm
                      ? 'bg-white text-[#1E3A8A]'
                      : 'bg-white text-[#D9381E]'
                    : 'text-white'
                }`}
              >
                Sale Bill
              </button>
              <button
                type="button"
                onClick={() => handleBillTypeChange('PURCHASE_BILL')}
                className={`px-3 py-1 rounded-lg whitespace-nowrap shrink-0 cursor-pointer ${
                  billType === 'PURCHASE_BILL'
                    ? isNewProductForm
                      ? 'bg-white text-[#1E3A8A]'
                      : 'bg-white text-[#D9381E]'
                    : 'text-white'
                }`}
              >
                Purchase Bill
              </button>
            </div>
          </div>

          {/* Bill Category Switcher: Scrap Bill vs New Product Bill */}
          <div className="flex items-center gap-1.5 bg-black/15 p-1 rounded-xl text-xs font-semibold w-full sm:w-fit">
            <button
              type="button"
              onClick={() => handleBillCategoryChange('SCRAP')}
              className={`flex-1 sm:flex-initial px-3.5 py-1.5 rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                billCategory === 'SCRAP'
                  ? 'bg-white text-[#D9381E] shadow-xs'
                  : 'text-white/90 hover:text-white'
              }`}
            >
              <Scale className="w-3.5 h-3.5" />
              <span>Scrap Bill</span>
            </button>
            <button
              type="button"
              onClick={() => handleBillCategoryChange('NEW_PRODUCT')}
              className={`flex-1 sm:flex-initial px-3.5 py-1.5 rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                billCategory === 'NEW_PRODUCT'
                  ? 'bg-white text-[#1E3A8A] shadow-xs'
                  : 'text-white/90 hover:text-white'
              }`}
            >
              <Package className="w-3.5 h-3.5" />
              <span>New Product Bill</span>
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-6 space-y-4">
          <div className="grid grid-cols-2 gap-3.5">
            <div className="relative">
              <label className="absolute -top-2 left-3 px-1.5 bg-white text-[11px] font-medium text-slate-500">
                {isPurchase ? 'Purchase Bill No.' : 'Bill Number'}
              </label>
              <input
                type="text"
                value={billNumber}
                onChange={(e) => setBillNumber(e.target.value)}
                className="w-full h-11 px-3.5 text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#EE5A24]"
              />
            </div>

            <div className="relative">
              <label className="absolute -top-2 left-3 px-1.5 bg-white text-[11px] font-medium text-slate-500">
                Date
              </label>
              <input
                type="date"
                value={billDate}
                onChange={(e) => setBillDate(e.target.value)}
                className="w-full h-11 px-3.5 text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#EE5A24]"
              />
            </div>
          </div>

          {/* Add / Select Party (All Accounts shown for both Purchase and Sale) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between px-0.5">
              <span className="text-[11px] font-medium text-slate-500">
                Party / Account (Optional for Cash)
              </span>
              {onCreateParty && (
                <button
                  type="button"
                  onClick={() => {
                    setAddPartyTarget('purchase');
                    setNewPartyType(isPurchase ? 'SUPPLIER' : 'CUSTOMER');
                    setPartyError(null);
                    setAddPartyOpen(true);
                  }}
                  className="h-7 px-2.5 rounded-lg bg-[#FFF6F2] border border-[#FCD6C6] text-[#D9381E] hover:bg-[#FFEEE6] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <UserPlus className="w-3 h-3" />
                  <span>New Party</span>
                </button>
              )}
            </div>
            <PartyPickerField
              parties={allParties}
              value={partyId}
              onChange={handlePartyChange}
              currency={profile.currency}
              placeholder={
                isPurchase
                  ? 'Cash Purchase (or Tap to Select Party)...'
                  : 'Cash Sale (or Tap to Select Party)...'
              }
              allowClear
              clearLabel={isPurchase ? 'Cash Purchase (No Party)' : 'Cash Sale (No Party)'}
              onRequestNewParty={
                onCreateParty
                  ? () => {
                      setAddPartyTarget('purchase');
                      setNewPartyType(isPurchase ? 'SUPPLIER' : 'CUSTOMER');
                      setPartyError(null);
                      setAddPartyOpen(true);
                    }
                  : undefined
              }
              ariaLabel="Select Bill Party Account"
            />
            {selectedPartyObj && (
              <p className="text-[11px] text-slate-600 px-0.5">
                Current Khata Balance:{' '}
                <span
                  className={`font-mono font-bold ${
                    selectedPartyObj.balance >= 0 ? 'text-[#0E8A3E]' : 'text-[#C62828]'
                  }`}
                >
                  {formatRs(Math.abs(selectedPartyObj.balance), profile.currency)}
                </span>{' '}
                ({selectedPartyObj.balance >= 0 ? 'You will give' : 'You will get'})
              </p>
            )}
          </div>

          {/* Scrap: Mill Name & Vehicle Number | New Product: Optional Transport / Bilty No. */}
          {isNewProductForm ? (
            <div className="relative">
              <label className="absolute -top-2 left-3 px-1.5 bg-white text-[11px] font-medium text-slate-500">
                Vehicle / Bilty No. (گاڑی / بلٹی نمبر · Optional)
              </label>
              <input
                type="text"
                value={vehicleNumber}
                onChange={(e) => setVehicleNumber(e.target.value)}
                placeholder="e.g. LEA-4512 or Bilty #204"
                className="w-full h-11 px-3.5 text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#2563EB]"
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div ref={millPickerRef} className="relative">
                <label className="absolute -top-2 left-3 px-1.5 bg-white text-[11px] font-medium text-slate-500 z-10">
                  Mill Name (مل کا نام)
                </label>
                <input
                  type="text"
                  value={millName}
                  onFocus={() => setMillDropdownOpen(true)}
                  onChange={(e) => {
                    handleMillNameInput(e.target.value);
                    setMillDropdownOpen(true);
                  }}
                  placeholder="Select or type Steel Mill..."
                  autoComplete="off"
                  className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#EE5A24]"
                />
                {matchedSteelMill && (
                  <span className="mt-1 block px-1 text-[11px] font-medium text-[#0E8A3E]">
                    Linked Mill · Standard Labour {formatRs(matchedSteelMill.standard_labour, profile.currency)} ({formatMoney(MILL_MIN_STANDARD_WEIGHT_KG)}–{formatMoney(MILL_MAX_STANDARD_WEIGHT_KG)} kg)
                  </span>
                )}
                {millDropdownOpen && (steelMills.length > 0 || onOpenSteelMills) && (
                  <div className="absolute left-0 right-0 top-12 z-30 bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden max-h-60 overflow-y-auto">
                    {filteredSteelMillOptions.length === 0 ? (
                      <div className="px-3.5 py-2.5 text-xs text-slate-500">
                        No matching Steel Mill. Typing custom mill name.
                      </div>
                    ) : (
                      filteredSteelMillOptions.map((m) => {
                        const active = matchedSteelMill?.id === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              handleSelectSteelMill(m);
                            }}
                            className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2 text-xs hover:bg-[#FFF6F2] cursor-pointer ${
                              active ? 'bg-[#FFF6F2] font-bold text-[#D9381E]' : 'text-slate-800'
                            }`}
                          >
                            <span className="truncate">{m.name}</span>
                            <span className="font-mono text-[11px] font-semibold text-slate-600 shrink-0">
                              {formatRs(m.standard_labour, profile.currency)}
                            </span>
                          </button>
                        );
                      })
                    )}
                    {onOpenSteelMills && (
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setMillDropdownOpen(false);
                          onOpenSteelMills();
                        }}
                        className="w-full px-3.5 py-2 text-left text-[11px] font-bold text-[#D9381E] bg-[#FFF6F2] border-t border-[#FCE6DC] hover:bg-[#FFEEE6] cursor-pointer"
                      >
                        + Add / Edit Steel Mills
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="relative">
                <label className="absolute -top-2 left-3 px-1.5 bg-white text-[11px] font-medium text-slate-500">
                  Vehicle Number (گاڑی نمبر)
                </label>
                <input
                  type="text"
                  value={vehicleNumber}
                  onChange={(e) => setVehicleNumber(e.target.value)}
                  placeholder="e.g. LEA-4512"
                  className="w-full h-11 px-3.5 text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#EE5A24]"
                />
              </div>
            </div>
          )}

          {/* Items Editor: Product Qty/Unit for New Product Bill OR Weight/Rate for Scrap Bill */}
          {isNewProductForm ? (
            <div className="rounded-xl border border-slate-300 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowItemAdder((v) => !v)}
                className="w-full px-3.5 py-3 flex items-center justify-between text-sm font-medium text-[#1E3A8A] hover:bg-[#EFF6FF] cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Package className="w-4 h-4" />
                  Add / Edit Products ({items.length})
                  {isPurchase ? ' · Stock In' : ''}
                </span>
                <ChevronRight
                  className={`w-4 h-4 transition-transform ${showItemAdder ? 'rotate-90' : ''}`}
                />
              </button>

              {showItemAdder && (
                <div className="p-3 bg-[#EFF6FF] border-t border-[#DBEAFE] space-y-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {orderedStockItems.map((st) => {
                      const price = isPurchase
                        ? st.purchase_price || st.sale_price
                        : st.sale_price || st.purchase_price;
                      return (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => addStockLine(st)}
                          className="px-2.5 py-1.5 text-xs bg-white border border-[#BFDBFE] hover:border-[#2563EB] rounded-lg text-slate-800 cursor-pointer"
                        >
                          + {st.name}
                          {price > 0 ? ` (${formatRs(price, profile.currency)})` : ''}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={addBlankLine}
                      className="px-2.5 py-1.5 text-xs bg-[#1E3A8A] text-white rounded-lg font-medium cursor-pointer"
                    >
                      + Custom Product
                    </button>
                  </div>
                </div>
              )}

              {items.length > 0 && (
                <div className="p-3 border-t border-slate-200 space-y-2.5 bg-slate-50/50">
                  <div className="hidden sm:grid sm:grid-cols-[64px_minmax(0,1.8fr)_minmax(0,1.35fr)_96px_112px_88px_26px] gap-2 px-1 text-[11px] font-semibold text-slate-500">
                    <span className="text-center">Qty</span>
                    <span>Product Name</span>
                    <span>Item Detail (PDF)</span>
                    <span className="text-right">Weight (kg)</span>
                    <span className="text-right">Rate (/kg)</span>
                    <span className="text-right">Amount</span>
                    <span />
                  </div>

                  {items.map((it, idx) => {
                    const rowAmt = computeLineAmount(
                      Number(it.qty || 0) || 0,
                      Number(it.rate || 0) || 0,
                      'KG',
                      'NEW_PRODUCT',
                    );
                    return (
                      <div
                        key={idx}
                        className="grid grid-cols-12 sm:grid-cols-[64px_minmax(0,1.8fr)_minmax(0,1.35fr)_96px_112px_88px_26px] gap-2 items-center bg-white sm:bg-transparent p-2.5 sm:p-0 rounded-xl border sm:border-0 border-slate-200"
                      >
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={it.piece_qty}
                          onChange={(e) => {
                            const nextPieceQty = e.target.value;
                            setItems((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? { ...row, piece_qty: nextPieceQty, rate_unit: 'KG' }
                                  : row,
                              ),
                            );
                          }}
                          placeholder="Qty"
                          aria-label="Product Quantity"
                          className="col-span-3 sm:col-auto h-9 px-2 text-center text-xs font-mono font-bold text-[#1E3A8A] bg-white border border-[#BFDBFE] rounded-lg focus:outline-none focus:border-[#2563EB]"
                        />

                        <input
                          type="text"
                          value={it.item_name}
                          onChange={(e) => {
                            const nextName = e.target.value;
                            const matched = findStockItemByNameOrId(stockItems, nextName);
                            setItems((prev) =>
                              prev.map((row, i) => {
                                if (i !== idx) return row;
                                const curRateNum = Number(row.rate || 0) || 0;
                                let nextRate = row.rate;
                                if (matched && curRateNum <= 0) {
                                  const autoR = isPurchase
                                    ? matched.purchase_price || matched.sale_price
                                    : matched.sale_price || matched.purchase_price;
                                  if (autoR > 0) nextRate = String(autoR);
                                }
                                return {
                                  ...row,
                                  item_name: nextName,
                                  stock_item_id: matched ? matched.id : null,
                                  rate: nextRate,
                                };
                              }),
                            );
                          }}
                          placeholder="Product name"
                          className="col-span-8 sm:col-auto h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#2563EB]"
                        />

                        <button
                          type="button"
                          onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                          aria-label="Remove product"
                          className="col-span-1 sm:hidden flex justify-center text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>

                        <input
                          type="text"
                          value={it.item_detail}
                          onChange={(e) => {
                            const nextDetail = e.target.value;
                            setItems((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, item_detail: nextDetail } : row,
                              ),
                            );
                          }}
                          placeholder="Detail (e.g. 20 ft)"
                          aria-label="Item detail"
                          className="col-span-6 sm:col-auto h-9 px-2.5 text-xs bg-white border border-[#BFDBFE] rounded-lg focus:outline-none focus:border-[#2563EB]"
                        />

                        <div className="col-span-6 sm:col-auto relative">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={it.qty}
                            onChange={(e) => {
                              const nextWt = e.target.value;
                              setItems((prev) =>
                                prev.map((row, i) =>
                                  i === idx
                                    ? { ...row, qty: nextWt, rate_unit: 'KG' }
                                    : row,
                                ),
                              );
                            }}
                            placeholder="kg"
                            aria-label="Product Weight in kg"
                            className="w-full h-9 pl-2 pr-6 text-right text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#2563EB]"
                          />
                          <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-semibold text-slate-400 pointer-events-none">
                            kg
                          </span>
                        </div>

                        <div className="col-span-6 sm:col-auto relative">
                          <AmountInput
                            value={it.rate}
                            onValueChange={(nextVal) =>
                              setItems((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, rate: nextVal, rate_unit: 'KG' } : row,
                                ),
                              )
                            }
                            placeholder="Rate"
                            className="w-full h-9 pl-2 pr-8 text-right text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#2563EB]"
                          />
                          <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-semibold text-slate-400 pointer-events-none">
                            /kg
                          </span>
                        </div>

                        <span className="col-span-6 sm:col-auto text-right text-xs font-mono tabular-nums font-bold text-slate-800 truncate">
                          {formatMoney(rowAmt)}
                        </span>

                        <button
                          type="button"
                          onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                          aria-label="Remove product"
                          className="hidden sm:flex justify-center text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}

                  {/* Split Qty & Weight Summary Underneath All Products */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 mt-1 border-t border-slate-200">
                    <button
                      type="button"
                      onClick={addBlankLine}
                      className="text-xs font-semibold text-[#1E3A8A] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Another Product
                    </button>
                    <div className="flex flex-wrap items-center gap-2">
                      {formNewProductQtyTotal > 0 && (
                        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] text-xs font-bold text-[#1E3A8A]">
                          <Package className="w-3.5 h-3.5" />
                          <span>Qty:</span>
                          <span className="font-mono tabular-nums">{formNewProductQtyTotal}</span>
                        </div>
                      )}
                      {formNewProductKgTotal > 0 && (
                        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] text-xs font-bold text-[#1E3A8A]">
                          <Scale className="w-3.5 h-3.5" />
                          <span>Total Weight:</span>
                          <span className="font-mono tabular-nums">{formNewProductKgTotal} kg</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-slate-300 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowItemAdder((v) => !v)}
                className="w-full px-3.5 py-3 flex items-center justify-between text-sm font-medium text-[#D9381E] hover:bg-[#FFF6F2] cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Scale className="w-4 h-4" />
                  Add / Edit Items by Weight ({items.length})
                  {isPurchase ? ' · Stock In' : ''}
                </span>
                <ChevronRight className={`w-4 h-4 transition-transform ${showItemAdder ? 'rotate-90' : ''}`} />
              </button>

              {showItemAdder && (
                <div className="p-3 bg-[#FFF6F2] border-t border-[#FCE6DC] space-y-2.5">
                  {hasAqtOrLinkedStock && (
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-[#FCD6C6] rounded-xl px-3 py-2">
                      <div className="text-[11px] text-slate-600">
                        <span className="font-bold text-[#D9381E]">
                          {isPurchase ? 'AQT Rate' : 'AQT Sale Rate'}
                        </span>{' '}
                        <span>(Std {formatRs(aqtBaseRate, profile.currency)})</span>
                        {billAqtDelta !== 0 && (
                          <span
                            className={`ml-1.5 font-mono font-bold ${
                              billAqtDelta > 0 ? 'text-[#0E8A3E]' : 'text-[#C62828]'
                            }`}
                          >
                            {billAqtDelta > 0
                              ? `+${formatMoney(billAqtDelta)} on AT, Nigger, Bora, Chaant`
                              : `-${formatMoney(Math.abs(billAqtDelta))} on AT, Nigger, Bora, Chaant`}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <AmountInput
                          value={billAqtRate}
                          onValueChange={(nextVal) => applySaleAqtRate(nextVal)}
                          placeholder={formatMoney(aqtBaseRate)}
                          className="w-28 h-8 px-2.5 text-right text-xs font-mono font-bold bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#EE5A24]"
                        />
                        {billAqtDelta !== 0 && (
                          <button
                            type="button"
                            onClick={() => applySaleAqtRate(String(aqtBaseRate))}
                            className="h-8 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-700 cursor-pointer"
                          >
                            Std
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-1.5">
                    {orderedStockItems.map((st) => {
                      const price = computeAqtAdjustedBillRate(
                        st.name,
                        stockItems,
                        effectiveSaleAqtRate,
                        billType,
                        st.id,
                      );
                      return (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => addStockLine(st)}
                          className="px-2.5 py-1.5 text-xs bg-white border border-[#FCD6C6] hover:border-[#EE5A24] rounded-lg text-slate-800 cursor-pointer"
                        >
                          + {st.name}{price > 0 ? ` (${formatRs(price, profile.currency)})` : ''}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={addBlankLine}
                      className="px-2.5 py-1.5 text-xs bg-[#D9381E] text-white rounded-lg font-medium cursor-pointer"
                    >
                      + Custom Line Item
                    </button>
                  </div>
                </div>
              )}

              {items.length > 0 && (
                <div className="p-3 border-t border-slate-200 space-y-2.5 bg-slate-50/50">
                  <div className="hidden sm:grid sm:grid-cols-[minmax(0,1.9fr)_minmax(0,1.5fr)_88px_88px_102px_84px_28px] gap-2 px-1 text-[11px] font-semibold text-slate-500">
                    <span>Item Name</span>
                    <span>Item Detail (PDF)</span>
                    <span className="text-right">Weight (kg)</span>
                    <span className="text-right">Rate</span>
                    <span className="text-center">Per</span>
                    <span className="text-right">Amount</span>
                    <span />
                  </div>

                  {items.map((it, idx) => {
                    const rowAmt = computeLineAmount(
                      Number(it.qty || 0) || 0,
                      Number(it.rate || 0) || 0,
                      it.rate_unit,
                    );
                    return (
                      <div
                        key={idx}
                        className="grid grid-cols-12 sm:grid-cols-[minmax(0,1.9fr)_minmax(0,1.5fr)_88px_88px_102px_84px_28px] gap-2 items-center bg-white sm:bg-transparent p-2.5 sm:p-0 rounded-xl border sm:border-0 border-slate-200"
                      >
                        <input
                          type="text"
                          value={it.item_name}
                          onChange={(e) => {
                            const nextName = e.target.value;
                            const matched = findStockItemByNameOrId(stockItems, nextName);
                            setItems((prev) =>
                              prev.map((row, i) => {
                                if (i !== idx) return row;
                                const curRateNum = Number(row.rate || 0) || 0;
                                let nextRate = row.rate;
                                if (
                                  curRateNum <= 0 &&
                                  (isAqtItemName(nextName) || isAqtLinkedItemName(nextName) || matched)
                                ) {
                                  const autoRate = computeAqtAdjustedBillRate(
                                    nextName,
                                    stockItems,
                                    effectiveSaleAqtRate,
                                    billType,
                                    matched?.id,
                                  );
                                  if (autoRate > 0) nextRate = String(autoRate);
                                }
                                return {
                                  ...row,
                                  item_name: nextName,
                                  stock_item_id: matched ? matched.id : null,
                                  rate: nextRate,
                                };
                              }),
                            );
                          }}
                          placeholder="Item name"
                          className="col-span-6 sm:col-auto h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#EE5A24]"
                        />

                        <input
                          type="text"
                          value={it.item_detail}
                          onChange={(e) => {
                            const nextDetail = e.target.value;
                            setItems((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, item_detail: nextDetail } : row,
                              ),
                            );
                          }}
                          placeholder="Item detail (optional)"
                          aria-label="Item detail"
                          className="col-span-5 sm:col-auto h-9 px-2.5 text-xs bg-white border border-[#FCD6C6] rounded-lg focus:outline-none focus:border-[#EE5A24]"
                        />

                        <button
                          type="button"
                          onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                          aria-label="Remove item"
                          className="col-span-1 sm:hidden flex justify-center text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>

                        <div className="col-span-4 sm:col-auto relative">
                          <input
                            type="number"
                            min="0.01"
                            step="0.01"
                            value={it.qty}
                            onChange={(e) =>
                              setItems((prev) =>
                                prev.map((row, i) => (i === idx ? { ...row, qty: e.target.value } : row)),
                              )
                            }
                            placeholder="kg"
                            className="w-full h-9 pl-2 pr-6 text-right text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#EE5A24]"
                          />
                          <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-semibold text-slate-400 pointer-events-none">
                            kg
                          </span>
                        </div>

                        <AmountInput
                          value={it.rate}
                          onValueChange={(nextVal) => {
                            if (isAqtItemName(it.item_name)) {
                              applySaleAqtRate(nextVal, idx);
                              return;
                            }
                            setItems((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, rate: nextVal } : row)),
                            );
                          }}
                          placeholder="Rate"
                          className="col-span-3 sm:col-auto h-9 px-2 text-right text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#EE5A24]"
                        />

                        <div className="col-span-3 sm:col-auto flex rounded-lg border border-slate-300 overflow-hidden bg-white h-9">
                          <button
                            type="button"
                            onClick={() =>
                              setItems((prev) =>
                                prev.map((row, i) => (i === idx ? { ...row, rate_unit: 'KG' } : row)),
                              )
                            }
                            className={`flex-1 text-[11px] font-bold cursor-pointer ${
                              it.rate_unit === 'KG'
                                ? 'bg-[#EE5A24] text-white'
                                : 'text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            /kg
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setItems((prev) =>
                                prev.map((row, i) => (i === idx ? { ...row, rate_unit: 'MANN' } : row)),
                              )
                            }
                            className={`flex-1 text-[11px] font-bold cursor-pointer ${
                              it.rate_unit === 'MANN'
                                ? 'bg-[#EE5A24] text-white'
                                : 'text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            /Mann
                          </button>
                        </div>

                        <span className="col-span-2 sm:col-auto text-right text-xs font-mono tabular-nums font-bold text-slate-800 truncate">
                          {formatMoney(rowAmt)}
                        </span>

                        <button
                          type="button"
                          onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                          aria-label="Remove item"
                          className="hidden sm:flex justify-center text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}

                  {/* Total Weight Underneath All Items */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 mt-1 border-t border-slate-200">
                    <button
                      type="button"
                      onClick={addBlankLine}
                      className="text-xs font-semibold text-[#D9381E] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Another Item
                    </button>
                    <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#FFF6F2] border border-[#FCD6C6] text-xs font-bold text-[#D9381E]">
                      <Scale className="w-3.5 h-3.5" />
                      <span>Total Weight:</span>
                      <span className="font-mono tabular-nums">{formTotalWeight} kg</span>
                      {formTotalWeight >= 37.324 && (
                        <span className="text-[11px] font-medium text-slate-600">
                          ({Math.floor(formTotalWeight / 37.324)} Mann{' '}
                          {Number((formTotalWeight % 37.324).toFixed(3))} kg)
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Direct Amount Input if 0 items */}
          {items.length === 0 && (
            <div className="flex items-center justify-between gap-4 py-1">
              <span className="text-sm font-medium text-slate-600">
                {isNewProductForm ? 'Products / Bill Amount' : 'Goods / Bill Amount'}
              </span>
              <AmountInput
                value={manualAmount}
                onValueChange={setManualAmount}
                placeholder="Enter Amount"
                className={`w-48 h-11 px-4 text-right text-base font-bold font-mono bg-white border border-slate-300 rounded-xl focus:outline-none ${
                  isNewProductForm ? 'focus:border-[#2563EB]' : 'focus:border-[#EE5A24]'
                }`}
              />
            </div>
          )}

          {/* Charges & Previous Balance */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-start">
            {isNewProductForm ? (
              <div className="space-y-3.5">
                <div className="relative">
                  <label className="absolute -top-2 left-3 px-1.5 bg-white text-[11px] font-medium text-slate-500">
                    Discount (رعایت · Optional)
                  </label>
                  <AmountInput
                    value={discountAmount}
                    onValueChange={setDiscountAmount}
                    placeholder="0"
                    className="w-full h-11 px-3.5 text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#2563EB]"
                  />
                </div>

                {/* 1. Qty Loading (Qty-unit items only: Rs 18, 20, or manual rate per Qty) */}
                <div className="space-y-1.5">
                  <div className="relative flex items-center gap-2">
                    <label className="absolute -top-2 left-3 px-1.5 bg-white text-[11px] font-medium text-slate-500 z-10">
                      Qty Loading (تعداد لوڈنگ · {profile.currency} {formatMoney(effectiveQtyLoadingRate)}/Qty)
                    </label>
                    <AmountInput
                      value={includeQtyLoading ? qtyLoadingAmount : ''}
                      onValueChange={(nextVal) => {
                        setIncludeQtyLoading(true);
                        setQtyLoadingAmount(nextVal);
                        setQtyLoadingManuallyEdited(true);
                      }}
                      placeholder={autoQtyLoadingAmount > 0 ? formatMoney(autoQtyLoadingAmount) : '0'}
                      className={`w-full h-11 px-3.5 text-sm font-mono border rounded-xl focus:outline-none focus:border-[#2563EB] ${
                        includeQtyLoading
                          ? 'bg-white border-slate-300 text-slate-900 font-semibold'
                          : 'bg-slate-50 border-slate-200 text-slate-500'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (includeQtyLoading) {
                          setIncludeQtyLoading(false);
                          setQtyLoadingManuallyEdited(false);
                          setQtyLoadingAmount('0');
                        } else {
                          setIncludeQtyLoading(true);
                          setQtyLoadingManuallyEdited(false);
                          setQtyLoadingAmount(String(autoQtyLoadingAmount));
                        }
                      }}
                      className={`h-11 px-3.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer ${
                        includeQtyLoading
                          ? 'bg-[#0E8A3E] border-[#0E8A3E] text-white hover:bg-[#0B7132]'
                          : 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1E3A8A] hover:bg-[#DBEAFE]'
                      }`}
                    >
                      {includeQtyLoading ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Added</span>
                        </>
                      ) : (
                        <>
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 px-1">
                    <span className="text-[11px] font-medium text-slate-500">Rate/Qty:</span>
                    {QTY_LOADING_RATE_PRESETS.map((preset) => {
                      const isSelected =
                        effectiveQtyLoadingRate === preset && !qtyLoadingManuallyEdited;
                      return (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => {
                            setQtyLoadingRate(String(preset));
                            setQtyLoadingManuallyEdited(false);
                            setIncludeQtyLoading(true);
                            setQtyLoadingAmount(
                              String(calculateQtyLoadingAmount(formNewProductQtyTotal, preset)),
                            );
                          }}
                          className={`h-7 px-2.5 rounded-lg border text-[11px] font-mono font-bold transition-colors cursor-pointer ${
                            isSelected && includeQtyLoading
                              ? 'bg-[#2563EB] border-[#2563EB] text-white'
                              : isSelected
                                ? 'bg-[#EFF6FF] border-[#2563EB] text-[#1E3A8A]'
                                : 'bg-white border-slate-300 text-slate-700 hover:border-[#2563EB]'
                          }`}
                        >
                          {preset}
                        </button>
                      );
                    })}
                    <div className="relative flex items-center">
                      <AmountInput
                        value={qtyLoadingRate}
                        onValueChange={(nextRate) => {
                          setQtyLoadingRate(nextRate);
                          setQtyLoadingManuallyEdited(false);
                          setIncludeQtyLoading(true);
                          const numRate = Math.max(0, Number(nextRate || 0) || 0);
                          setQtyLoadingAmount(
                            String(calculateQtyLoadingAmount(formNewProductQtyTotal, numRate)),
                          );
                        }}
                        placeholder="Rate"
                        aria-label="Custom Qty Loading Rate"
                        className="w-20 h-7 px-2 text-[11px] font-mono font-semibold bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 px-1 text-[11px]">
                    <span className="text-slate-500">
                      {formNewProductQtyTotal > 0
                        ? `${formNewProductQtyTotal} Qty × ${profile.currency} ${formatMoney(
                            effectiveQtyLoadingRate,
                          )} = ${formatRs(autoQtyLoadingAmount, profile.currency)}${
                            includeQtyLoading ? ' · Qty items only' : ' · Not added'
                          }`
                        : `Qty items only · ${profile.currency} ${formatMoney(
                            effectiveQtyLoadingRate,
                          )}/Qty`}
                    </span>
                    {includeQtyLoading && qtyLoadingManuallyEdited && (
                      <button
                        type="button"
                        onClick={() => {
                          setQtyLoadingManuallyEdited(false);
                          setQtyLoadingAmount(String(autoQtyLoadingAmount));
                        }}
                        className="text-[#1E3A8A] font-semibold hover:underline shrink-0 cursor-pointer"
                      >
                        Auto ({formatRs(autoQtyLoadingAmount, profile.currency)})
                      </button>
                    )}
                  </div>
                </div>

                {/* 2. Weight Loading (Remaining Kg-unit weight only, excluding Qty items: Rs 500, 600, or manual rate per Ton) */}
                <div className="space-y-1.5">
                  <div className="relative flex items-center gap-2">
                    <label className="absolute -top-2 left-3 px-1.5 bg-white text-[11px] font-medium text-slate-500 z-10">
                      Weight Loading (وزن لوڈنگ · {profile.currency} {formatMoney(effectiveWeightLoadingRate)}/Ton)
                    </label>
                    <AmountInput
                      value={includeWeightLoading ? weightLoadingAmount : ''}
                      onValueChange={(nextVal) => {
                        setIncludeWeightLoading(true);
                        setWeightLoadingAmount(nextVal);
                        setWeightLoadingManuallyEdited(true);
                      }}
                      placeholder={
                        autoWeightLoadingAmount > 0 ? formatMoney(autoWeightLoadingAmount) : '0'
                      }
                      className={`w-full h-11 px-3.5 text-sm font-mono border rounded-xl focus:outline-none focus:border-[#2563EB] ${
                        includeWeightLoading
                          ? 'bg-white border-slate-300 text-slate-900 font-semibold'
                          : 'bg-slate-50 border-slate-200 text-slate-500'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (includeWeightLoading) {
                          setIncludeWeightLoading(false);
                          setWeightLoadingManuallyEdited(false);
                          setWeightLoadingAmount('0');
                        } else {
                          setIncludeWeightLoading(true);
                          setWeightLoadingManuallyEdited(false);
                          setWeightLoadingAmount(String(autoWeightLoadingAmount));
                        }
                      }}
                      className={`h-11 px-3.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer ${
                        includeWeightLoading
                          ? 'bg-[#0E8A3E] border-[#0E8A3E] text-white hover:bg-[#0B7132]'
                          : 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1E3A8A] hover:bg-[#DBEAFE]'
                      }`}
                    >
                      {includeWeightLoading ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Added</span>
                        </>
                      ) : (
                        <>
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 px-1">
                    <span className="text-[11px] font-medium text-slate-500">Rate/Ton:</span>
                    {WEIGHT_LOADING_RATE_PRESETS.map((preset) => {
                      const isSelected =
                        effectiveWeightLoadingRate === preset && !weightLoadingManuallyEdited;
                      return (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => {
                            setWeightLoadingRate(String(preset));
                            setWeightLoadingManuallyEdited(false);
                            setIncludeWeightLoading(true);
                            setWeightLoadingAmount(
                              String(calculateWeightLoadingAmount(formWeightForLoadingKg, preset)),
                            );
                          }}
                          className={`h-7 px-2.5 rounded-lg border text-[11px] font-mono font-bold transition-colors cursor-pointer ${
                            isSelected && includeWeightLoading
                              ? 'bg-[#2563EB] border-[#2563EB] text-white'
                              : isSelected
                                ? 'bg-[#EFF6FF] border-[#2563EB] text-[#1E3A8A]'
                                : 'bg-white border-slate-300 text-slate-700 hover:border-[#2563EB]'
                          }`}
                        >
                          {preset}
                        </button>
                      );
                    })}
                    <div className="relative flex items-center">
                      <AmountInput
                        value={weightLoadingRate}
                        onValueChange={(nextRate) => {
                          setWeightLoadingRate(nextRate);
                          setWeightLoadingManuallyEdited(false);
                          setIncludeWeightLoading(true);
                          const numRate = Math.max(0, Number(nextRate || 0) || 0);
                          setWeightLoadingAmount(
                            String(calculateWeightLoadingAmount(formWeightForLoadingKg, numRate)),
                          );
                        }}
                        placeholder="Rate"
                        aria-label="Custom Weight Loading Rate per Ton"
                        className="w-20 h-7 px-2 text-[11px] font-mono font-semibold bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 px-1 text-[11px]">
                    <span className="text-slate-500">
                      {formWeightForLoadingKg > 0
                        ? `${formWeightForLoadingKg} kg${
                            formExcludedWeightKg > 0
                              ? ` (total ${formNewProductKgTotal} − ${formExcludedWeightKg} Qty wt)`
                              : ''
                          } · ${(formWeightForLoadingKg / KG_PER_TON).toFixed(3)} Ton × ${
                            profile.currency
                          } ${formatMoney(effectiveWeightLoadingRate)} = ${formatRs(
                            autoWeightLoadingAmount,
                            profile.currency,
                          )}${includeWeightLoading ? '' : ' · Not added'}`
                        : formExcludedWeightKg > 0
                          ? `0 kg remaining (all ${formExcludedWeightKg} kg has Qty provided → Qty loading only)`
                          : `Remaining Kg weight only (${KG_PER_TON} kg/Ton) · Excludes items with Qty`}
                    </span>
                    {includeWeightLoading && weightLoadingManuallyEdited && (
                      <button
                        type="button"
                        onClick={() => {
                          setWeightLoadingManuallyEdited(false);
                          setWeightLoadingAmount(String(autoWeightLoadingAmount));
                        }}
                        className="text-[#1E3A8A] font-semibold hover:underline shrink-0 cursor-pointer"
                      >
                        Auto ({formatRs(autoWeightLoadingAmount, profile.currency)})
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="space-y-1">
                  <div className="relative">
                    <label className="absolute -top-2 left-3 px-1.5 bg-white text-[11px] font-medium text-slate-500">
                      Labour (مزدوری)
                    </label>
                    <AmountInput
                      value={labourAmount}
                      onValueChange={(nextVal) => {
                        setLabourAmount(nextVal);
                        if (matchedSteelMill) {
                          setLabourManuallyEdited(true);
                        }
                      }}
                      placeholder="0"
                      className="w-full h-11 px-3.5 text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#EE5A24]"
                    />
                  </div>
                  {matchedSteelMill && autoMillLabour && (
                    <div className="flex items-center justify-between gap-2 px-1 text-[11px]">
                      <span className="text-slate-600">
                        {labourManuallyEdited ? (
                          'Custom labour (differs from mill auto-calc)'
                        ) : autoMillLabour.mode === 'STANDARD' ? (
                          `Auto: Standard (${formatMoney(MILL_MIN_STANDARD_WEIGHT_KG)}–${formatMoney(MILL_MAX_STANDARD_WEIGHT_KG)} kg)`
                        ) : autoMillLabour.mode === 'PRO_RATA' ? (
                          `Auto: ${formTotalWeight} kg × ${profile.currency} ${autoMillLabour.perKgRate.toFixed(2)}/kg (Std ÷ 12,000)`
                        ) : (
                          `Add item weight to auto-calc (${profile.currency} ${autoMillLabour.perKgRate.toFixed(2)}/kg)`
                        )}
                      </span>
                      {labourManuallyEdited && (
                        <button
                          type="button"
                          onClick={() => {
                            setLabourManuallyEdited(false);
                            setLabourAmount(String(autoMillLabour.labour));
                          }}
                          className="text-[#D9381E] font-semibold hover:underline shrink-0 cursor-pointer"
                        >
                          Auto ({formatRs(autoMillLabour.labour, profile.currency)})
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Cutting (کٹنگ - optional per Mann rate: 100, 150, or custom changeable rate) */}
                <div className="space-y-1.5">
                  <div className="relative flex items-center gap-2">
                    <label className="absolute -top-2 left-3 px-1.5 bg-white text-[11px] font-medium text-slate-500 z-10">
                      Cutting (کٹنگ · {profile.currency} {formatMoney(effectiveCuttingRate)}/Mann)
                    </label>
                    <AmountInput
                      value={includeCutting ? cuttingAmount : ''}
                      onValueChange={(nextVal) => {
                        setIncludeCutting(true);
                        setCuttingAmount(nextVal);
                        setCuttingManuallyEdited(true);
                      }}
                      placeholder={autoCuttingAmount > 0 ? formatMoney(autoCuttingAmount) : '0'}
                      className={`w-full h-11 px-3.5 text-sm font-mono border rounded-xl focus:outline-none focus:border-[#EE5A24] ${
                        includeCutting
                          ? 'bg-white border-slate-300 text-slate-900 font-semibold'
                          : 'bg-slate-50 border-slate-200 text-slate-500'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (includeCutting) {
                          setIncludeCutting(false);
                          setCuttingManuallyEdited(false);
                          setCuttingAmount('0');
                        } else {
                          setIncludeCutting(true);
                          setCuttingManuallyEdited(false);
                          setCuttingAmount(String(autoCuttingAmount));
                        }
                      }}
                      className={`h-11 px-3.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer ${
                        includeCutting
                          ? 'bg-[#0E8A3E] border-[#0E8A3E] text-white hover:bg-[#0B7132]'
                          : 'bg-[#FFF6F2] border-[#FCD6C6] text-[#D9381E] hover:bg-[#FFEEE6]'
                      }`}
                    >
                      {includeCutting ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Added</span>
                        </>
                      ) : (
                        <>
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Cutting Rate Selector: 100 / 150 presets + editable custom rate */}
                  <div className="flex flex-wrap items-center gap-1.5 px-1">
                    <span className="text-[11px] font-medium text-slate-500">Rate/Mann:</span>
                    {CUTTING_RATE_PRESETS.map((preset) => {
                      const isSelected = effectiveCuttingRate === preset && !cuttingManuallyEdited;
                      return (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => {
                            setCuttingRate(String(preset));
                            setCuttingManuallyEdited(false);
                            setIncludeCutting(true);
                            setCuttingAmount(String(calculateCuttingAmount(formTotalWeight, preset)));
                          }}
                          className={`h-7 px-2.5 rounded-lg border text-[11px] font-mono font-bold transition-colors cursor-pointer ${
                            isSelected && includeCutting
                              ? 'bg-[#EE5A24] border-[#EE5A24] text-white'
                              : isSelected
                                ? 'bg-[#FFF6F2] border-[#EE5A24] text-[#D9381E]'
                                : 'bg-white border-slate-300 text-slate-700 hover:border-[#EE5A24]'
                          }`}
                        >
                          {preset}
                        </button>
                      );
                    })}
                    <div className="relative flex items-center">
                      <AmountInput
                        value={cuttingRate}
                        onValueChange={(nextRate) => {
                          setCuttingRate(nextRate);
                          setCuttingManuallyEdited(false);
                          setIncludeCutting(true);
                          const numRate = Math.max(0, Number(nextRate || 0) || 0);
                          setCuttingAmount(String(calculateCuttingAmount(formTotalWeight, numRate)));
                        }}
                        placeholder="Rate"
                        aria-label="Custom Cutting Rate per Mann"
                        className="w-20 h-7 px-2 text-[11px] font-mono font-semibold bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#EE5A24]"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 px-1 text-[11px]">
                    <span className="text-slate-500">
                      {formTotalWeight > 0
                        ? `${(formTotalWeight / KG_PER_MANN).toFixed(2)} Mann × ${profile.currency} ${formatMoney(effectiveCuttingRate)} = ${formatRs(
                            autoCuttingAmount,
                            profile.currency,
                          )}${includeCutting ? '' : ' · Not added'}`
                        : `${profile.currency} ${formatMoney(effectiveCuttingRate)} per Mann (${KG_PER_MANN} kg) · Optional`}
                    </span>
                    {includeCutting && cuttingManuallyEdited && (
                      <button
                        type="button"
                        onClick={() => {
                          setCuttingManuallyEdited(false);
                          setCuttingAmount(String(autoCuttingAmount));
                        }}
                        className="text-[#D9381E] font-semibold hover:underline shrink-0 cursor-pointer"
                      >
                        Auto ({formatRs(autoCuttingAmount, profile.currency)})
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-1">
              <div className="relative flex items-center gap-2">
                <label className="absolute -top-2 left-3 px-1.5 bg-white text-[11px] font-medium text-slate-500 z-10">
                  Previous Balance (سابقہ بیلنس)
                </label>
                <div className="flex h-11 rounded-xl border border-slate-300 overflow-hidden shrink-0">
                  <button
                    type="button"
                    onClick={() => setPrevBalMode('ADD')}
                    className={`px-2.5 text-xs font-bold cursor-pointer ${
                      prevBalMode === 'ADD'
                        ? 'bg-[#C62828] text-white'
                        : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    + Add
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrevBalMode('DEDUCT')}
                    className={`px-2.5 text-xs font-bold cursor-pointer ${
                      prevBalMode === 'DEDUCT'
                        ? 'bg-[#0E8A3E] text-white'
                        : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    − Deduct
                  </button>
                </div>
                <AmountInput
                  allowDecimal={false}
                  value={prevBalAmount}
                  onValueChange={setPrevBalAmount}
                  placeholder="0"
                  className="w-full h-11 px-3 text-right text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#EE5A24]"
                />
              </div>
              {selectedPartyObj && (
                <div className="flex items-center justify-between gap-2 px-1 text-[11px]">
                  <span
                    className={
                      autoPrevCalc.absAmount === '0'
                        ? 'text-slate-500'
                        : prevBalMode === 'DEDUCT'
                          ? 'text-[#0E8A3E] font-medium'
                          : 'text-[#C62828] font-medium'
                    }
                  >
                    {isPrevAutoSynced
                      ? autoPrevCalc.autoLabel
                      : 'Custom adjustment (differs from party balance)'}
                  </span>
                  {!isPrevAutoSynced && (
                    <button
                      type="button"
                      onClick={() => {
                        setPrevBalMode(autoPrevCalc.mode);
                        setPrevBalAmount(autoPrevCalc.absAmount);
                      }}
                      className="text-[#D9381E] font-semibold hover:underline shrink-0 cursor-pointer"
                    >
                      Auto
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Live Bill Totals Breakdown */}
          <div
            className={`rounded-xl border p-3.5 space-y-1.5 text-xs ${
              isNewProductForm
                ? 'bg-[#EFF6FF] border-[#BFDBFE]'
                : 'bg-[#FFF6F2] border-[#FCD6C6]'
            }`}
          >
            {items.length > 0 && (
              <div className="flex justify-between text-slate-700 font-medium">
                <span>{isNewProductForm ? 'Total Qty / Weight' : 'Total Weight'}</span>
                <span
                  className={`font-mono tabular-nums font-bold ${
                    isNewProductForm ? 'text-[#1E3A8A]' : 'text-[#D9381E]'
                  }`}
                >
                  {isNewProductForm
                    ? `${formatNewProductBreakdown(formNewProductQtyTotal, formNewProductKgTotal)} (${items.length} items)`
                    : `${formTotalWeight} kg`}
                </span>
              </div>
            )}
            <div className="flex justify-between text-slate-600">
              <span>{isNewProductForm ? 'Products Subtotal' : 'Items Subtotal'}</span>
              <span className="font-mono tabular-nums font-medium text-slate-900">
                {formatRs(formItemsSubtotal, profile.currency)}
              </span>
            </div>
            {isNewProductForm && formDiscount > 0 && (
              <div className="flex justify-between text-[#0E8A3E]">
                <span>Discount (−)</span>
                <span className="font-mono tabular-nums font-semibold">
                  − {formatRs(formDiscount, profile.currency)}
                </span>
              </div>
            )}
            {isNewProductForm ? (
              <>
                {formQtyLoading > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>Qty Loading (+)</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      + {formatRs(formQtyLoading, profile.currency)}
                    </span>
                  </div>
                )}
                {formWeightLoading > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>Weight Loading (+)</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      + {formatRs(formWeightLoading, profile.currency)}
                    </span>
                  </div>
                )}
              </>
            ) : (
              formLabour > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>Labour (+)</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900">
                    + {formatRs(formLabour, profile.currency)}
                  </span>
                </div>
              )
            )}
            {!isNewProductForm && formCutting > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>Cutting (+)</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  + {formatRs(formCutting, profile.currency)}
                </span>
              </div>
            )}
            <div
              className={`flex justify-between text-slate-800 font-semibold pt-1 border-t ${
                isNewProductForm ? 'border-[#DBEAFE]' : 'border-[#FCE6DC]'
              }`}
            >
              <span>Current Bill Total</span>
              <span className="font-mono tabular-nums">
                {formatRs(formCurrentBillTotal, profile.currency)}
              </span>
            </div>
            {formSignedPrevBalance !== 0 && (
              <div className="flex justify-between">
                <span className="text-slate-600">
                  Previous Balance ({formSignedPrevBalance > 0 ? 'Added' : 'Deducted'})
                </span>
                <span
                  className={`font-mono tabular-nums font-bold ${
                    formSignedPrevBalance > 0 ? 'text-[#C62828]' : 'text-[#0E8A3E]'
                  }`}
                >
                  {formSignedPrevBalance > 0 ? '+' : '-'}{' '}
                  {formatRs(Math.abs(formSignedPrevBalance), profile.currency)}
                </span>
              </div>
            )}
            <div
              className={`flex justify-between items-center pt-1.5 border-t ${
                isNewProductForm ? 'border-[#BFDBFE]' : 'border-[#FCD6C6]'
              }`}
            >
              <span
                className={`text-sm font-bold ${
                  isNewProductForm ? 'text-[#1E3A8A]' : 'text-[#D9381E]'
                }`}
              >
                Grand Total
              </span>
              <span
                className={`text-lg font-bold font-mono tabular-nums ${
                  isNewProductForm ? 'text-[#1E3A8A]' : 'text-[#D9381E]'
                }`}
              >
                {formGrandTotal < 0 ? '-' : ''}
                {formatRs(Math.abs(formGrandTotal), profile.currency)}
              </span>
            </div>
            <p
              className={`text-right text-[11px] font-medium ${
                isNewProductForm ? 'text-[#1E3A8A]' : 'text-[#D9381E]'
              }`}
            >
              {formGrandTotal < 0 ? 'Minus ' : ''}
              {amountToWords(formGrandTotal)}
            </p>
          </div>

          {/* Attach Voice Note */}
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-slate-300">
            <span className="text-sm font-medium text-[#D9381E]">Attach Voice Note</span>
            <button
              type="button"
              onClick={handleVoiceNote}
              className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer ${
                listening ? 'bg-red-600 text-white' : 'text-[#D9381E] hover:bg-orange-50'
              }`}
            >
              {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
          </div>

          {/* Enter Details */}
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Enter details..."
            className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#EE5A24]"
          />

          {/* Attach Photos & PDF Files (AI Scan) */}
          <input
            ref={fileRef}
            type="file"
            accept="image/*,.pdf"
            onChange={handleImageAttachAndScan}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="w-full h-11 px-3.5 rounded-xl border border-slate-300 flex items-center justify-between text-sm text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            <span className="inline-flex items-center gap-2 truncate">
              {scanningImg ? (
                <Loader2 className="w-4 h-4 text-[#D9381E] animate-spin shrink-0" />
              ) : (
                <Paperclip className="w-4 h-4 text-[#D9381E] shrink-0" />
              )}
              {scanningImg
                ? 'Scanning bill with Gemini AI...'
                : attachmentLabel || 'Attach Photos & PDF Files (AI Auto-Scan)'}
            </span>
            <Sparkles className="w-4 h-4 text-orange-500 shrink-0" />
          </button>

          {(isEditing || !isPurchase) && (
            <>
              {error && <p className="text-xs font-medium text-red-700">{error}</p>}
              <button
                type="submit"
                disabled={saving || formCurrentBillTotal <= 0}
                className={`w-full h-12 rounded-full hover:brightness-95 text-white font-bold text-sm tracking-wide shadow-md cursor-pointer disabled:opacity-35 transition-all ${
                  isNewProductForm
                    ? 'bg-gradient-to-r from-[#1E3A8A] to-[#2563EB]'
                    : 'khata-gradient'
                }`}
              >
                {saving
                  ? isEditing
                    ? 'UPDATING BILL...'
                    : 'SAVING BILL...'
                  : isEditing
                    ? 'UPDATE BILL'
                    : `SAVE ${billCategory === 'NEW_PRODUCT' ? 'NEW PRODUCT' : 'SCRAP'} BILL`}
              </button>
            </>
          )}
        </div>
        </div>

        {/* Full-Width Matching Sale Bill Card Right Below Purchase Bill */}
        {!isEditing && isPurchase && (
          <AutoSaleBillSection
            enabled={autoSaleEnabled}
            onToggleEnabled={setAutoSaleEnabled}
            currency={profile.currency}
            isNewProduct={isNewProductForm}
            purchaseTotalWeight={formTotalWeight}
            parties={allParties}
            steelMills={steelMills}
            salePartyId={salePartyId}
            onChangeSalePartyId={handleAutoSalePartyChange}
            onRequestNewBuyer={
              onCreateParty
                ? () => {
                    setAddPartyTarget('autoSale');
                    setNewPartyType('CUSTOMER');
                    setPartyError(null);
                    setAddPartyOpen(true);
                  }
                : undefined
            }
            onOpenSteelMills={onOpenSteelMills}
            saleBillNumber={saleBillNumber}
            onChangeSaleBillNumber={setSaleBillNumber}
            saleBillDate={saleBillDate}
            onChangeSaleBillDate={(v) => {
              setSaleDateTouched(true);
              setSaleBillDate(v);
            }}
            saleMillName={saleMillName}
            onChangeSaleMillName={setSaleMillName}
            saleVehicleNumber={saleVehicleNumber}
            onChangeSaleVehicleNumber={(v) => {
              setSaleVehicleTouched(true);
              setSaleVehicleNumber(v);
            }}
            mirrorItems={autoSaleMirrorItems}
            saleRateInputs={saleRates}
            onChangeSaleRate={handleAutoSaleRateChange}
            onChangeSaleRateUnit={handleAutoSaleRateUnitChange}
            saleLabourAmount={saleLabourAmount}
            onChangeSaleLabourAmount={setSaleLabourAmount}
            saleCuttingAmount={saleCuttingAmount}
            onChangeSaleCuttingAmount={setSaleCuttingAmount}
            saleDiscountAmount={saleDiscountAmount}
            onChangeSaleDiscountAmount={setSaleDiscountAmount}
            salePrevBalMode={salePrevBalMode}
            onChangeSalePrevBalMode={setSalePrevBalMode}
            salePrevBalAmount={salePrevBalAmount}
            onChangeSalePrevBalAmount={setSalePrevBalAmount}
            saleNotes={saleNotes}
            onChangeSaleNotes={setSaleNotes}
            saleItemsSubtotal={saleItemsSubtotal}
            saleCurrentBillTotal={saleCurrentBillTotal}
            saleGrandTotal={saleGrandTotal}
          />
        )}

        {!isEditing && isPurchase && (
          <div className="space-y-2">
            {error && <p className="text-xs font-medium text-red-700 px-1">{error}</p>}
            {autoSaleEnabled ? (
              <>
                <button
                  type="submit"
                  disabled={saving || formCurrentBillTotal <= 0 || saleCurrentBillTotal <= 0}
                  className={`w-full h-12 rounded-full hover:brightness-95 text-white font-bold text-sm tracking-wide shadow-md cursor-pointer disabled:opacity-35 transition-all ${
                    isNewProductForm
                      ? 'bg-gradient-to-r from-[#1E3A8A] to-[#2563EB]'
                      : 'khata-gradient'
                  }`}
                >
                  {saving
                    ? 'SAVING PURCHASE + SALE BILLS...'
                    : 'SAVE PURCHASE + SALE BILLS'}
                </button>
                <button
                  type="button"
                  disabled={saving || formCurrentBillTotal <= 0}
                  onClick={() => void saveBillFlow(false)}
                  className="w-full h-10 rounded-full border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs cursor-pointer disabled:opacity-40 transition-colors"
                >
                  Save Purchase Bill Only
                </button>
              </>
            ) : (
              <button
                type="submit"
                disabled={saving || formCurrentBillTotal <= 0}
                className={`w-full h-12 rounded-full hover:brightness-95 text-white font-bold text-sm tracking-wide shadow-md cursor-pointer disabled:opacity-35 transition-all ${
                  isNewProductForm
                    ? 'bg-gradient-to-r from-[#1E3A8A] to-[#2563EB]'
                    : 'khata-gradient'
                }`}
              >
                {saving
                  ? 'SAVING BILL...'
                  : `SAVE ${billCategory === 'NEW_PRODUCT' ? 'NEW PRODUCT' : 'SCRAP'} BILL`}
              </button>
            )}
          </div>
        )}
        </form>

        {/* Quick Add Party Account Modal */}
        {addPartyOpen && (
          <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white w-full max-w-md rounded-3xl overflow-hidden shadow-xl">
              <div className="khata-gradient text-white px-5 py-4 flex items-center justify-between">
                <h3 className="text-base font-bold font-display">Add New Party Account</h3>
                <button
                  type="button"
                  onClick={() => setAddPartyOpen(false)}
                  aria-label="Close"
                  className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={handleCreateNewParty} className="p-5 space-y-3.5">
                <div className="flex flex-wrap gap-1.5">
                  {PARTY_CATEGORY_OPTIONS.map((pt) => (
                    <button
                      key={pt.value}
                      type="button"
                      onClick={() => setNewPartyType(pt.value)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                        newPartyType === pt.value
                          ? 'border-[#EE5A24] bg-[#FFF6F2] text-[#D9381E]'
                          : 'border-slate-200 text-slate-600'
                      }`}
                    >
                      {pt.label}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  required
                  value={newPartyName}
                  onChange={(e) => setNewPartyName(e.target.value)}
                  placeholder="Party / Account Name"
                  className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#EE5A24]"
                />
                <input
                  type="text"
                  value={newPartyPhone}
                  onChange={(e) => setNewPartyPhone(e.target.value)}
                  placeholder="Phone Number (Optional)"
                  className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#EE5A24]"
                />
                {partyError && <p className="text-xs font-medium text-red-700">{partyError}</p>}
                <button
                  type="submit"
                  disabled={creatingParty}
                  className="w-full h-11 rounded-full khata-gradient text-white font-bold text-sm shadow-md cursor-pointer disabled:opacity-50"
                >
                  {creatingParty ? 'Adding Account...' : 'Save & Select Account'}
                </button>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ---------- BILL BOOK LIST ----------
  const exportBillsPdf = () => {
    const categoryPrefix =
      billCategoryFilter === 'NEW_PRODUCT'
        ? 'New Product '
        : billCategoryFilter === 'SCRAP'
          ? 'Scrap '
          : '';
    const tabLabel = `${categoryPrefix}${billTab === 'PURCHASE_BILL' ? 'Purchase Bills' : 'Sale Bills'}`;
    void triggerPdfDownload(() => downloadBillBookPdf(profile, filteredBills, tabLabel));
  };

  return (
    <div className="space-y-4 pb-24 lg:pb-6">
      {linkedSaveBanner && (
        <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <CopyCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-emerald-950">
                Purchase Bill #{linkedSaveBanner.purchaseNo} &amp; Auto Sale Bill #
                {linkedSaveBanner.saleNo} Saved!
              </p>
              <p className="text-xs text-emerald-800 mt-0.5">
                Both bills were saved with matching items and weights. Open or download their Urdu PDFs below.
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {linkedSaveBanner.purchase && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        openViewBill(linkedSaveBanner.purchase!);
                      }}
                      className="h-8 px-3 rounded-lg bg-white border border-emerald-300 text-emerald-900 hover:bg-emerald-100 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      View Purchase #{linkedSaveBanner.purchaseNo}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void triggerPdfDownload(() =>
                          downloadBillPdf(profile, linkedSaveBanner.purchase!),
                        )
                      }
                      className="h-8 px-3 rounded-lg bg-white border border-orange-300 text-[#D9381E] hover:bg-orange-50 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Purchase PDF
                    </button>
                  </>
                )}
                {linkedSaveBanner.sale && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        openViewBill(linkedSaveBanner.sale!);
                      }}
                      className="h-8 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      View Sale #{linkedSaveBanner.saleNo}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void triggerPdfDownload(() =>
                          downloadBillPdf(profile, linkedSaveBanner.sale!),
                        )
                      }
                      className="h-8 px-3 rounded-lg bg-white border border-emerald-400 text-emerald-800 hover:bg-emerald-100 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Sale PDF
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setLinkedSaveBanner(null)}
            aria-label="Dismiss"
            className="w-8 h-8 rounded-full flex items-center justify-center text-emerald-800 hover:bg-emerald-100 cursor-pointer shrink-0 self-end sm:self-start"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="rounded-2xl overflow-hidden bg-white border border-slate-200 shadow-xs">
        <div className="khata-gradient text-white px-4 pt-4 pb-12">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={onBackHome}
                aria-label="Back to Home"
                className="w-10 h-10 -ml-1 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <h2 className="text-xl font-bold font-display truncate">Bill Book</h2>
              <span className="hidden sm:inline-block px-3 py-1 rounded-full bg-white text-slate-900 font-mono text-xs font-semibold">
                {profile.phone}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {onOpenSteelMills && (
                <button
                  type="button"
                  onClick={onOpenSteelMills}
                  className="h-9 px-3.5 rounded-full bg-white text-[#D9381E] font-bold text-xs tracking-wide hover:bg-orange-50 cursor-pointer whitespace-nowrap"
                >
                  STEEL MILLS
                </button>
              )}
              <button
                type="button"
                onClick={onOpenStockBook}
                className="h-9 px-4 rounded-full bg-[#FDB913] text-slate-900 font-bold text-xs tracking-wide hover:brightness-95 cursor-pointer whitespace-nowrap"
              >
                STOCK BOOK
              </button>
            </div>
          </div>

          <div className="mt-4 flex items-center gap-6 overflow-x-auto text-sm font-medium">
            {[
              { id: 'BILL', label: 'Sale Bills' },
              { id: 'PURCHASE_BILL', label: 'Purchase Bills' },
            ].map((tab) => {
              const active = billTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setBillTab(tab.id as 'BILL' | 'PURCHASE_BILL')}
                  className={`pb-2 whitespace-nowrap shrink-0 border-b-3 transition-colors cursor-pointer ${
                    active
                      ? 'border-[#FDB913] text-white font-semibold'
                      : 'border-transparent text-white/80 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Floating Summary + Bill Category Filter + Month & Date Filters */}
        <div className="px-4 -mt-8 pb-4 space-y-3">
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 flex items-center justify-between gap-3">
            <span className="text-sm text-slate-600">
              {billCategoryFilter === 'SCRAP'
                ? 'Scrap '
                : billCategoryFilter === 'NEW_PRODUCT'
                  ? 'New Product '
                  : ''}
              {billTab === 'PURCHASE_BILL' ? 'Total purchase' : 'Total sale'}
              {selectedMonth && !startDate && !endDate
                ? ` (${formatMonthLabel(selectedMonth)})`
                : ' (All)'}
            </span>
            <span
              className={`text-xl font-bold font-mono tabular-nums ${
                billTab === 'PURCHASE_BILL' ? 'text-[#0E8A3E]' : 'text-[#C62828]'
              }`}
            >
              {formatRs(totalSales, profile.currency)}
            </span>
          </div>

          {/* Bill Category Filter: All / Scrap / New Product */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
            {(
              [
                { id: 'ALL', label: 'All Bills' },
                { id: 'SCRAP', label: 'Scrap Bills' },
                { id: 'NEW_PRODUCT', label: 'New Product Bills' },
              ] as const
            ).map((opt) => {
              const active = billCategoryFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setBillCategoryFilter(opt.id)}
                  className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? opt.id === 'NEW_PRODUCT'
                        ? 'bg-[#1E3A8A] text-white shadow-xs'
                        : opt.id === 'SCRAP'
                          ? 'bg-[#EE5A24] text-white shadow-xs'
                          : 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2 bg-white rounded-2xl border border-slate-200 px-3.5 py-2">
            <label className="flex items-center gap-2 flex-1 min-w-0 cursor-pointer">
              <Calendar className="w-4 h-4 text-[#D9381E] shrink-0" />
              <span className="text-xs text-slate-500 shrink-0">Month</span>
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => {
                  setSelectedMonth(e.target.value);
                  setStartDate('');
                  setEndDate('');
                }}
                className="text-xs font-semibold text-[#D9381E] bg-transparent focus:outline-none cursor-pointer"
              />
            </label>
            <button
              type="button"
              onClick={() => {
                if (selectedMonth) {
                  setSelectedMonth('');
                } else {
                  setSelectedMonth(new Date().toISOString().slice(0, 7));
                  setStartDate('');
                  setEndDate('');
                }
              }}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer shrink-0 ${
                selectedMonth === '' && !startDate && !endDate
                  ? 'bg-[#D9381E] text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {selectedMonth === '' ? 'This Month' : 'All Months'}
            </button>
          </div>

          <div className="grid grid-cols-2 bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <label className="px-3.5 py-2.5 flex items-center gap-2 border-r border-slate-200 cursor-pointer">
              <Calendar className="w-4 h-4 text-[#D9381E] shrink-0" />
              <div className="min-w-0 flex-1">
                <span className="block text-[10px] text-slate-400">Start Date</span>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    if (e.target.value) setSelectedMonth('');
                  }}
                  className="w-full text-xs font-medium text-[#D9381E] bg-transparent focus:outline-none"
                />
              </div>
            </label>
            <label className="px-3.5 py-2.5 flex items-center gap-2 cursor-pointer">
              <Calendar className="w-4 h-4 text-[#D9381E] shrink-0" />
              <div className="min-w-0 flex-1">
                <span className="block text-[10px] text-slate-400">End Date</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => {
                    setEndDate(e.target.value);
                    if (e.target.value) setSelectedMonth('');
                  }}
                  className="w-full text-xs font-medium text-[#D9381E] bg-transparent focus:outline-none"
                />
              </div>
            </label>
          </div>
        </div>
      </div>

      {/* Search & Urdu PDF Export */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search bills..."
            className="w-full h-11 pl-10 pr-4 text-sm bg-white border border-slate-200 rounded-2xl focus:outline-none focus:border-[#EE5A24]"
          />
        </div>
        <button
          type="button"
          disabled={downloadingPdf}
          onClick={exportBillsPdf}
          className="h-11 px-3.5 rounded-2xl bg-[#FFF6F2] border border-[#FCD6C6] text-[#D9381E] hover:bg-[#FFEEE6] inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer shrink-0 disabled:opacity-60"
          aria-label="Download Urdu PDF Report"
          title="Download Urdu PDF Report"
        >
          {downloadingPdf ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <FileText className="w-4 h-4" />
          )}
          <span>Urdu PDF</span>
        </button>
      </div>

      {error && (
        <div className="px-4 py-2.5 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700">
          {error}
        </div>
      )}

      {/* Bills List */}
      <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
        {filteredBills.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-900">
              {billTab === 'PURCHASE_BILL' ? 'No purchase bills recorded' : 'No sale bills recorded'}
            </p>
            <p className="text-xs text-slate-500">
              Choose Scrap Bill or New Product Bill below to create a {billTab === 'PURCHASE_BILL' ? 'purchase' : 'sale'} bill.
            </p>
          </div>
        ) : (
          filteredBills.map((b) => {
            const isNp = b.bill_category === 'NEW_PRODUCT';
            const { qtyTotal: rowQtyTotal, kgTotal: rowKgTotal } = isNp
              ? summarizeNewProductTotals(b.items)
              : { qtyTotal: 0, kgTotal: 0 };
            const rowQtyLoad = isNp ? Math.round(Number(b.qty_loading_amount || 0)) : 0;
            const rowWtLoad = isNp ? Math.round(Number(b.weight_loading_amount || 0)) : 0;
            const rowLegacyFreight =
              isNp && rowQtyLoad === 0 && rowWtLoad === 0 ? Math.round(Number(b.labour_amount || 0)) : 0;
            return (
              <div
                key={b.id}
                role="button"
                tabIndex={0}
                onClick={() => openViewBill(b)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openViewBill(b);
                  }
                }}
                className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                  isNp ? 'hover:bg-[#EFF6FF]/60' : 'hover:bg-[#FFF6F2]/60'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-bold text-slate-900">
                        {getBillLabel(b.bill_type, b.bill_category)} # {b.bill_number}
                      </p>
                      <span
                        className={`text-[11px] font-semibold ${
                          isNp ? 'text-[#1E3A8A]' : 'text-[#D9381E]'
                        }`}
                      >
                        · {isNp ? 'New Product' : 'Scrap'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 font-mono tabular-nums">
                      {formatKhataDate(b.bill_date)} · {b.bill_time}
                      {!isNp && b.total_weight > 0 ? ` · ${b.total_weight} kg` : ''}
                      {isNp && b.items.length > 0
                        ? ` · ${formatNewProductBreakdown(rowQtyTotal, rowKgTotal)}`
                        : ''}
                      {!isNp && b.labour_amount > 0
                        ? ` · Labour +${formatRs(b.labour_amount, profile.currency)}`
                        : ''}
                      {isNp && rowQtyLoad > 0
                        ? ` · Qty Load +${formatRs(rowQtyLoad, profile.currency)}`
                        : ''}
                      {isNp && rowWtLoad > 0
                        ? ` · Wt Load +${formatRs(rowWtLoad, profile.currency)}`
                        : ''}
                      {isNp && rowLegacyFreight > 0
                        ? ` · Freight +${formatRs(rowLegacyFreight, profile.currency)}`
                        : ''}
                      {!isNp && (b.cutting_amount ?? 0) > 0
                        ? ` · Cutting +${formatRs(b.cutting_amount, profile.currency)}`
                        : ''}
                      {isNp && (b.discount_amount ?? 0) > 0
                        ? ` · Discount -${formatRs(b.discount_amount, profile.currency)}`
                        : ''}
                    </p>
                    <div
                      className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                        isNp ? 'text-[#1E3A8A]' : 'text-[#D9381E]'
                      }`}
                    >
                      <User className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{b.party_name}</span>
                    </div>
                    {((!isNp && b.mill_name) || b.vehicle_number) && (
                      <p className="text-[11px] text-slate-600 truncate">
                        {!isNp && b.mill_name ? `Mill: ${b.mill_name}` : ''}
                        {!isNp && b.mill_name && b.vehicle_number ? ' · ' : ''}
                        {b.vehicle_number
                          ? `${isNp ? 'Vehicle/Bilty' : 'Vehicle'}: ${b.vehicle_number}`
                          : ''}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col items-end gap-2 shrink-0">
                    <div className="text-right">
                      <p
                        className={`text-base font-bold font-mono tabular-nums ${
                          b.bill_type === 'PURCHASE_BILL' ? 'text-[#0E8A3E]' : 'text-[#C62828]'
                        }`}
                      >
                        {formatRs(b.total, profile.currency)}
                      </p>
                      {b.previous_balance !== 0 && (
                        <p className="text-[10px] font-mono text-slate-500">
                          Grand: {formatRs(b.grand_total, profile.currency)}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openViewBill(b);
                        }}
                        title="View Bill"
                        className={`h-7 px-2 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                          isNp
                            ? 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1E3A8A] hover:bg-[#DBEAFE]'
                            : 'bg-[#FFF6F2] border-[#FCD6C6] text-[#D9381E] hover:bg-[#FFEEE6]'
                        }`}
                      >
                        <Eye className="w-3 h-3" />
                        View
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditBill(b);
                        }}
                        title="Edit Bill"
                        className="h-7 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" />
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={downloadingPdf}
                        onClick={(e) => {
                          e.stopPropagation();
                          void triggerPdfDownload(() => downloadBillPdf(profile, b));
                        }}
                        title="Download Urdu PDF"
                        aria-label="Download Urdu PDF"
                        className={`w-7 h-7 rounded-lg border flex items-center justify-center cursor-pointer disabled:opacity-60 ${
                          isNp
                            ? 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1E3A8A] hover:bg-[#DBEAFE]'
                            : 'bg-[#FFF6F2] border-[#FCD6C6] text-[#D9381E] hover:bg-[#FFEEE6]'
                        }`}
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      {confirmDeleteId === b.id ? (
                        <div
                          className="inline-flex items-center gap-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            disabled={deleting}
                            onClick={() => void handleDeleteBill(b.id)}
                            className="h-7 px-2 rounded-lg bg-red-600 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                          >
                            {deleting ? '...' : 'Delete'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="h-7 px-1.5 text-[11px] text-slate-500 cursor-pointer"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmDeleteId(b.id);
                          }}
                          title="Delete Bill"
                          aria-label={`Delete Bill #${b.bill_number}`}
                          className="w-7 h-7 rounded-lg bg-red-50 hover:bg-red-100 text-[#C62828] flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Create Scrap Bill & Create New Product Bill CTAs */}
      <div className="flex flex-wrap items-center justify-end gap-2.5">
        <button
          type="button"
          onClick={() => openCreate(billTab, 'NEW_PRODUCT')}
          className="h-12 px-5 rounded-full bg-gradient-to-r from-[#1E3A8A] to-[#2563EB] text-white font-bold text-xs tracking-wide shadow-lg shadow-blue-700/25 inline-flex items-center gap-2 hover:brightness-105 active:scale-95 transition-all cursor-pointer whitespace-nowrap"
        >
          <Package className="w-4 h-4" />
          {billTab === 'PURCHASE_BILL' ? 'NEW PRODUCT PURCHASE' : 'NEW PRODUCT SALE'}
        </button>
        <button
          type="button"
          onClick={() => openCreate(billTab, 'SCRAP')}
          className="h-12 px-5 rounded-full khata-gradient text-white font-bold text-xs tracking-wide shadow-lg shadow-orange-600/25 inline-flex items-center gap-2 hover:brightness-95 active:scale-95 transition-all cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          {billTab === 'PURCHASE_BILL' ? 'SCRAP PURCHASE BILL' : 'SCRAP SALE BILL'}
        </button>
      </div>
    </div>
  );
};
