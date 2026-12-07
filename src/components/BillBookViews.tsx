import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Check,
  ChevronRight,
  Download,
  Edit3,
  Eye,
  FileText,
  Loader2,
  Mic,
  MicOff,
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
  computeAqtAdjustedSaleRate,
  findStockItemByNameOrId,
  getAqtStandardRate,
  isAqtItemName,
  isAqtLinkedItemName,
} from '../utils/stockRates.ts';
import { AmountInput } from './AmountInput.tsx';
import { PartyPickerField } from './PartyPickerModal.tsx';

export interface BillMutationPayload {
  bill_number?: string;
  bill_type: 'BILL' | 'PURCHASE_BILL';
  bill_date: string;
  party_id?: number | null;
  mill_name?: string;
  vehicle_number?: string;
  labour_amount?: number;
  cutting_amount?: number;
  previous_balance?: number;
  total_override?: number;
  notes?: string;
  items: Array<{
    stock_item_id?: number | null;
    item_name: string;
    qty: number;
    rate: number;
    rate_unit: 'KG' | 'MANN';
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
  onClearInitialCreate?: () => void;
  onBackHome: () => void;
  onOpenStockBook: () => void;
  onOpenSteelMills?: () => void;
  onCreateBill: (payload: BillMutationPayload) => Promise<void>;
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

interface DraftBillItem {
  stock_item_id: number | null;
  item_name: string;
  qty: string; // weight in kg
  rate: string;
  rate_unit: 'KG' | 'MANN';
}

function formatDisplayDate(isoDate: string): string {
  if (!isoDate) return '';
  const parts = isoDate.split('-');
  if (parts.length === 3) {
    return `${parts[2]}-${parts[1]}-${parts[0]}`;
  }
  return isoDate;
}

function getBillLabel(billType: BillView['bill_type']): string {
  if (billType === 'PURCHASE_BILL') return 'Purchase Bill';
  return 'Sale Bill';
}

function getBillLabelUrdu(billType: BillView['bill_type']): string {
  if (billType === 'PURCHASE_BILL') return 'خریداری بل';
  return 'فروخت بل';
}

const DEFAULT_CUTTING_RATE_PER_MANN = 150;
const CUTTING_RATE_PRESETS = [100, 150] as const;
const KG_PER_MANN = 37.324;

function computeLineAmount(weightKg: number, rate: number, rateUnit: 'KG' | 'MANN'): number {
  const effectiveQty = rateUnit === 'MANN' ? weightKg / KG_PER_MANN : weightKg;
  return Math.round(effectiveQty * rate);
}

function calculateCuttingAmount(totalWeightKg: number, ratePerMann: number): number {
  if (!(totalWeightKg > 0) || !(ratePerMann > 0)) return 0;
  return Math.round((totalWeightKg / KG_PER_MANN) * ratePerMann);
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

  const editingBill = useMemo(
    () => (editingBillId !== null ? bills.find((b) => b.id === editingBillId) ?? null : null),
    [bills, editingBillId],
  );

  const filteredBills = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bills.filter((b) => {
      if (billTab === 'PURCHASE_BILL' && b.bill_type !== 'PURCHASE_BILL') return false;
      if (billTab === 'BILL' && b.bill_type === 'PURCHASE_BILL') return false;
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
  }, [bills, billTab, selectedMonth, startDate, endDate, search]);

  const totalSales = useMemo(
    () => filteredBills.reduce((acc, b) => acc + b.total, 0),
    [filteredBills],
  );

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
          ),
        0,
      ),
    );
  }, [items, manualAmount]);

  const formLabour = useMemo(
    () => Math.round(Math.max(0, Number(labourAmount || 0) || 0)),
    [labourAmount],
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
    () => (includeCutting ? Math.round(Math.max(0, Number(cuttingAmount || 0) || 0)) : 0),
    [includeCutting, cuttingAmount],
  );

  const formCurrentBillTotal = useMemo(
    () => Math.round(formItemsSubtotal + formLabour + formCutting),
    [formItemsSubtotal, formLabour, formCutting],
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

  const effectiveSaleAqtRate = useMemo(() => {
    if (billType !== 'BILL') return null;
    const aqtRow = items.find((it) => isAqtItemName(it.item_name));
    if (aqtRow) {
      const parsedRowRate = Number(aqtRow.rate || 0) || 0;
      if (parsedRowRate > 0) return parsedRowRate;
    }
    const parsedBillAqt = Number(billAqtRate || 0) || 0;
    if (parsedBillAqt > 0) return parsedBillAqt;
    if (activeAqtRate && activeAqtRate > 0) return activeAqtRate;
    return aqtStandardRate;
  }, [billType, items, billAqtRate, activeAqtRate, aqtStandardRate]);

  const billAqtDelta =
    billType === 'BILL' && effectiveSaleAqtRate !== null
      ? effectiveSaleAqtRate - aqtStandardRate
      : 0;

  const hasAqtOrLinkedStock = useMemo(
    () => stockItems.some((s) => isAqtItemName(s.name) || isAqtLinkedItemName(s.name)),
    [stockItems],
  );

  const applySaleAqtRate = (nextRateVal: string, editedAqtIdx?: number) => {
    setBillAqtRate(nextRateVal);
    if (billType !== 'BILL') return;
    const parsed = Number(nextRateVal || 0) || 0;
    const targetAqt = parsed > 0 ? parsed : aqtStandardRate;
    setItems((prev) =>
      prev.map((row, idx) => {
        if (editedAqtIdx !== undefined && idx === editedAqtIdx) {
          return { ...row, rate: nextRateVal };
        }
        if (isAqtItemName(row.item_name) && editedAqtIdx === undefined) {
          return { ...row, rate: nextRateVal };
        }
        if (isAqtLinkedItemName(row.item_name)) {
          const adjusted = computeAqtAdjustedSaleRate(
            row.item_name,
            stockItems,
            targetAqt,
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
    if (mode !== 'form') return;
    if (!matchedSteelMill || !autoMillLabour || labourManuallyEdited) return;
    const nextStr = String(autoMillLabour.labour);
    if (labourAmount !== nextStr) {
      setLabourAmount(nextStr);
    }
  }, [mode, matchedSteelMill, autoMillLabour, labourManuallyEdited, labourAmount]);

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
    if (mode !== 'form' || !includeCutting || cuttingManuallyEdited) return;
    const nextStr = String(autoCuttingAmount);
    if (cuttingAmount !== nextStr) {
      setCuttingAmount(nextStr);
    }
  }, [mode, includeCutting, cuttingManuallyEdited, autoCuttingAmount, cuttingAmount]);

  const openCreate = (targetType?: 'BILL' | 'PURCHASE_BILL') => {
    const chosenType = targetType ?? billTab;
    const initialAqt =
      chosenType === 'BILL' && activeAqtRate && activeAqtRate > 0
        ? activeAqtRate
        : getAqtStandardRate(stockItems);
    setEditingBillId(null);
    setBillTab(chosenType);
    setBillNumber(String(bills.length + 1));
    setBillType(chosenType);
    setBillDate(today);
    setPartyId('');
    setMillName('');
    setMillDropdownOpen(false);
    setVehicleNumber('');
    setItems([]);
    setBillAqtRate(String(initialAqt));
    setShowItemAdder(false);
    setLabourAmount('0');
    setLabourManuallyEdited(false);
    setIncludeCutting(false);
    setCuttingRate(String(DEFAULT_CUTTING_RATE_PER_MANN));
    setCuttingAmount('0');
    setCuttingManuallyEdited(false);
    setPrevBalMode('ADD');
    setPrevBalAmount('0');
    setManualAmount('');
    setNotes('');
    setAttachmentLabel('');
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
    setEditingBillId(bill.id);
    setViewingBillId(bill.id);
    setBillTab(normalizedType);
    setBillNumber(bill.bill_number);
    setBillType(normalizedType);
    setBillDate(bill.bill_date);
    setPartyId(bill.party_id ? String(bill.party_id) : '');
    setMillName(bill.mill_name || '');
    setMillDropdownOpen(false);
    setVehicleNumber(bill.vehicle_number || '');
    setItems(
      bill.items.map((it) => ({
        stock_item_id: it.stock_item_id ?? null,
        item_name: it.item_name,
        qty: String(it.qty),
        rate: String(it.rate),
        rate_unit: it.rate_unit === 'MANN' ? 'MANN' : 'KG',
      })),
    );
    const savedAqtRow = bill.items.find((it) => isAqtItemName(it.item_name));
    setBillAqtRate(
      savedAqtRow && savedAqtRow.rate > 0
        ? String(savedAqtRow.rate)
        : String(getAqtStandardRate(stockItems)),
    );
    setShowItemAdder(bill.items.length === 0);
    const savedLabour = Math.round(bill.labour_amount ?? 0);
    setLabourAmount(String(savedLabour));
    const existingMill = findMatchingSteelMill(bill.mill_name || '', steelMills);
    const existingAuto = existingMill
      ? calculateSteelMillLabour(existingMill.standard_labour, bill.total_weight)
      : null;
    setLabourManuallyEdited(
      existingAuto ? savedLabour !== existingAuto.labour : false,
    );
    const savedCutting = Math.round(bill.cutting_amount ?? 0);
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
    const savedPrev = Number(bill.previous_balance ?? 0);
    setPrevBalMode(savedPrev < 0 ? 'DEDUCT' : 'ADD');
    setPrevBalAmount(String(Math.round(Math.abs(savedPrev))));
    setManualAmount(
      bill.items.length === 0
        ? String(
            Math.max(
              0,
              bill.subtotal ||
                bill.total - (bill.labour_amount || 0) - (bill.cutting_amount || 0),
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
    openCreate(initialCreateBillType);
    onClearInitialCreate?.();
  }, [initialCreateBillType]);

  const handlePartyChange = (nextPartyId: string, nextBillType = billType) => {
    setPartyId(nextPartyId);
    const selected = allParties.find((p) => String(p.id) === nextPartyId);
    const prevCalc = computePartyPrevBalance(selected, nextBillType, editingBill);
    setPrevBalMode(prevCalc.mode);
    setPrevBalAmount(prevCalc.absAmount);
  };

  const handleBillTypeChange = (nextType: 'BILL' | 'PURCHASE_BILL') => {
    setBillType(nextType);
    const selected = allParties.find((p) => String(p.id) === partyId);
    const prevCalc = computePartyPrevBalance(selected, nextType, editingBill);
    setPrevBalMode(prevCalc.mode);
    setPrevBalAmount(prevCalc.absAmount);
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
      setPartyId(String(created.id));
      const prevCalc = computePartyPrevBalance(created, billType, editingBill);
      setPrevBalMode(prevCalc.mode);
      setPrevBalAmount(prevCalc.absAmount);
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
    const unitRate =
      billType === 'PURCHASE_BILL'
        ? stock.purchase_price || stock.sale_price
        : computeAqtAdjustedSaleRate(
            stock.name,
            stockItems,
            effectiveSaleAqtRate,
            stock.id,
          );
    setItems((prev) => [
      ...prev,
      {
        stock_item_id: stock.id,
        item_name: stock.name,
        qty: '1',
        rate: unitRate > 0 ? String(unitRate) : '',
        rate_unit: 'KG',
      },
    ]);
    setShowItemAdder(false);
  };

  const addBlankLine = () => {
    setItems((prev) => [
      ...prev,
      { stock_item_id: null, item_name: '', qty: '1', rate: '', rate_unit: 'KG' },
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
              qty: String(it.qty || 1),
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

  const handleSaveBill = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (formCurrentBillTotal <= 0) {
      setError('Enter bill weight/rate items or bill amount greater than zero.');
      return;
    }
    setSaving(true);
    try {
      const payload: BillMutationPayload = {
        bill_number: billNumber.trim(),
        bill_type: billType,
        bill_date: billDate,
        party_id: partyId ? Number(partyId) : null,
        mill_name: millName.trim(),
        vehicle_number: vehicleNumber.trim(),
        labour_amount: formLabour,
        cutting_amount: formCutting,
        previous_balance: formSignedPrevBalance,
        total_override: items.length === 0 ? formItemsSubtotal : undefined,
        notes: notes.trim(),
        items: items
          .filter((it) => it.item_name.trim())
          .map((it) => ({
            stock_item_id: it.stock_item_id,
            item_name: it.item_name.trim(),
            qty: Number(it.qty || 1) || 1,
            rate: Number(it.rate || 0) || 0,
            rate_unit: it.rate_unit,
          })),
      };

      if (editingBillId !== null) {
        await onUpdateBill(editingBillId, payload);
        setBillTab(billType);
        setViewingBillId(editingBillId);
        setEditingBillId(null);
        setMode('view');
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

  // ---------- DETAILED BILL REWATCHER (On-Screen Preview + Always-Urdu Print Sheet) ----------
  if (mode === 'view' && viewingBill) {
    const docTitle = getBillLabel(viewingBill.bill_type);
    const docTitleUrdu = getBillLabelUrdu(viewingBill.bill_type);
    const partyLabel = viewingBill.bill_type === 'PURCHASE_BILL' ? 'Purchase From:' : 'Bill To:';
    const partyLabelUrdu = viewingBill.bill_type === 'PURCHASE_BILL' ? 'سپلائر کا نام:' : 'پارٹی کا نام:';
    const itemsSubtotal = Math.round(
      viewingBill.subtotal > 0
        ? viewingBill.subtotal
        : Math.max(
            0,
            viewingBill.total -
              viewingBill.labour_amount -
              (viewingBill.cutting_amount || 0),
          ),
    );
    const totalWeight = viewingBill.items.reduce((acc, it) => acc + Number(it.qty || 0), 0);
    const prevBal = Math.round(Number(viewingBill.previous_balance || 0));
    const grandTotal = Math.round(viewingBill.total + prevBal);

    const displayRows =
      viewingBill.items.length > 0
        ? viewingBill.items.map((it, idx) => ({
            index: idx + 1,
            name: it.item_name,
            weight: it.qty,
            rate: it.rate,
            rateUnit: it.rate_unit === 'MANN' ? 'MANN' : ('KG' as const),
            amount: it.amount,
          }))
        : [
            {
              index: 1,
              name: viewingBill.notes || `${docTitle} #${viewingBill.bill_number}`,
              weight: 0,
              rate: itemsSubtotal,
              rateUnit: 'KG' as const,
              amount: itemsSubtotal,
            },
          ];

    return (
      <div className="space-y-4 pb-24 lg:pb-8">
        {/* Top Action Bar */}
        <div className="rounded-2xl overflow-hidden bg-white border border-slate-200 shadow-xs no-print">
          <div className="khata-gradient text-white px-4 py-3.5 flex flex-wrap items-center justify-between gap-2">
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
                className="h-9 px-3.5 rounded-full bg-white text-[#D9381E] font-bold text-xs inline-flex items-center gap-1.5 hover:bg-orange-50 cursor-pointer"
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

        {/* Screen Invoice Preview */}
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
                        {row.weight > 0 ? `${Number(row.weight.toFixed(3))} kg` : '—'}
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
                      {Number(totalWeight.toFixed(3))} kg
                    </td>
                    <td className="py-2.5 px-3 text-right">Items Total</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatRs(itemsSubtotal, profile.currency)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Labour, Current Bill, Previous Balance & Grand Total */}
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

        {/* Dedicated Always-Urdu A4 Print Sheet (Shown automatically on Print!) */}
        <article
          dir="rtl"
          lang="ur"
          className="hidden print-only-urdu font-urdu bg-white border border-[#FCD6C6] rounded-xl overflow-hidden"
        >
          <div className="h-2.5 bg-[#EE5A24]" />
          <div className="p-6 space-y-5">
            <div className="text-center">
              <span className="inline-block px-6 py-1 rounded-full bg-[#FFF6F2] border border-[#FCD6C6] text-lg font-bold text-[#D9381E]">
                {docTitleUrdu}
              </span>
            </div>

            <div className="flex justify-between items-start gap-4 text-sm">
              <div className="space-y-0.5">
                <p className="text-xs font-bold text-slate-600">{partyLabelUrdu}</p>
                <p className="text-base font-bold text-slate-950">{viewingBill.party_name}</p>
                {viewingBill.mill_name && (
                  <p className="text-sm font-bold text-slate-900">
                    مل کا نام: {viewingBill.mill_name}
                  </p>
                )}
                {viewingBill.vehicle_number && (
                  <p className="text-sm font-bold text-slate-900">
                    گاڑی نمبر: <span dir="ltr">{viewingBill.vehicle_number}</span>
                  </p>
                )}
              </div>
              <div className="text-left">
                <p className="text-xs text-slate-600">
                  بل نمبر # <span dir="ltr">{viewingBill.bill_number}</span>
                </p>
                <p dir="ltr" className="text-sm font-bold text-slate-900">
                  {formatDisplayDate(viewingBill.bill_date)}
                </p>
              </div>
            </div>

            <table className="w-full text-xs border-collapse border border-[#FCD6C6] leading-relaxed">
              <thead>
                <tr className="bg-[#EE5A24] text-white">
                  <th className="p-2 border border-[#EE5A24] text-center">نمبر</th>
                  <th className="p-2 border border-[#EE5A24] text-right">آئٹم کا نام</th>
                  <th className="p-2 border border-[#EE5A24] text-left">وزن (کلو)</th>
                  <th className="p-2 border border-[#EE5A24] text-left">ریٹ</th>
                  <th className="p-2 border border-[#EE5A24] text-left">رقم</th>
                </tr>
              </thead>
              <tbody>
                {displayRows.map((row, idx) => (
                  <tr key={idx} className={idx % 2 === 1 ? 'bg-[#FFF6F2]' : 'bg-white'}>
                    <td className="p-2 border border-[#FCD6C6] text-center">{row.index}</td>
                    <td className="p-2 border border-[#FCD6C6] font-bold">{row.name}</td>
                    <td className="p-2 border border-[#FCD6C6] text-left">
                      {row.weight > 0 ? (
                        <>
                          <span dir="ltr" className="font-bold">{Number(row.weight.toFixed(3))}</span> کلو
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="p-2 border border-[#FCD6C6] text-left">
                      <span dir="ltr" className="font-bold">{formatMoney(row.rate)}</span>{' '}
                      {row.rateUnit === 'MANN' ? 'فی من' : 'فی کلو'}
                    </td>
                    <td dir="ltr" className="p-2 border border-[#FCD6C6] text-left font-bold">
                      {formatMoney(row.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-[#FFEEE6] font-bold text-[#D9381E]">
                  <td colSpan={2} className="p-2 border border-[#FCD6C6]">
                    کل وزن
                  </td>
                  <td className="p-2 border border-[#FCD6C6] text-left">
                    <span dir="ltr">{Number(totalWeight.toFixed(3))}</span> کلو
                  </td>
                  <td className="p-2 border border-[#FCD6C6]">مال کی کل رقم</td>
                  <td dir="ltr" className="p-2 border border-[#FCD6C6] text-left">
                    {formatRs(itemsSubtotal, profile.currency)}
                  </td>
                </tr>
              </tfoot>
            </table>

            <div className="border-t-2 border-[#EE5A24] pt-3 space-y-1.5 text-sm">
              {viewingBill.labour_amount > 0 && (
                <div className="flex justify-between">
                  <span>مزدوری</span>
                  <span dir="ltr" className="font-bold">
                    + {formatRs(viewingBill.labour_amount, profile.currency)}
                  </span>
                </div>
              )}
              {(viewingBill.cutting_amount ?? 0) > 0 && (
                <div className="flex justify-between">
                  <span>کٹنگ</span>
                  <span dir="ltr" className="font-bold">
                    + {formatRs(viewingBill.cutting_amount, profile.currency)}
                  </span>
                </div>
              )}
              <div className="flex justify-between font-bold border-b border-[#FCD6C6] pb-1.5">
                <span>موجودہ بل ٹوٹل</span>
                <span dir="ltr">{formatRs(viewingBill.total, profile.currency)}</span>
              </div>
              {prevBal !== 0 && (
                <div className="flex justify-between">
                  <span>پچھلا بقایا ({prevBal > 0 ? 'جمع' : 'منفی'})</span>
                  <span dir="ltr" className="font-bold">
                    {prevBal > 0 ? '+' : '-'} {formatRs(Math.abs(prevBal), profile.currency)}
                  </span>
                </div>
              )}
              <div className="flex justify-between items-center bg-[#FFF6F2] border border-[#FCD6C6] rounded-lg px-3 py-2 font-bold text-[#D9381E] text-base">
                <span>کل مجموعی رقم</span>
                <span dir="ltr">
                  {grandTotal < 0 ? '-' : ''}
                  {formatRs(Math.abs(grandTotal), profile.currency)}
                </span>
              </div>
              <p className="text-xs font-semibold text-[#D9381E] text-right pt-1">
                رقم لفظوں میں: {grandTotal < 0 ? 'منفی ' : ''}
                {amountToUrduWords(grandTotal)}
              </p>
            </div>

            <div>
              <p className="text-xs font-bold text-[#D9381E] border-b border-[#EE5A24] pb-1">
                نوٹ / تفصیل
              </p>
              <p className="text-xs pt-1.5">{viewingBill.notes || '—'}</p>
            </div>
          </div>
        </article>

        {/* Bottom Action Buttons */}
        <div className="max-w-2xl mx-auto grid grid-cols-3 gap-2.5 no-print">
          <button
            type="button"
            onClick={() => openEditBill(viewingBill)}
            className="h-11 rounded-full bg-white border border-[#EE5A24] text-[#D9381E] hover:bg-[#FFF6F2] font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Edit3 className="w-4 h-4" />
            Edit Bill
          </button>
          <button
            type="button"
            disabled={downloadingPdf}
            onClick={() => void triggerPdfDownload(() => downloadBillPdf(profile, viewingBill))}
            className="h-11 rounded-full khata-gradient text-white font-bold text-xs shadow-sm hover:brightness-95 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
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

  // ---------- CREATE / EDIT BILL FORM (Weight in kg, Rate /kg or /Mann, Labour, Previous Balance) ----------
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
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs pb-6">
        <div className="khata-gradient text-white px-4 py-4 flex flex-wrap items-center justify-between gap-2">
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
                ? `Edit ${getBillLabel(billType)} #${billNumber}`
                : isPurchase
                  ? 'Create Purchase Bill'
                  : 'Create Sale Bill'}
            </h2>
          </div>

          <div className="flex items-center gap-1 bg-white/15 p-1 rounded-xl text-xs font-semibold">
            <button
              type="button"
              onClick={() => handleBillTypeChange('BILL')}
              className={`px-3 py-1 rounded-lg whitespace-nowrap cursor-pointer ${
                billType === 'BILL' ? 'bg-white text-[#D9381E]' : 'text-white'
              }`}
            >
              Sale Bill
            </button>
            <button
              type="button"
              onClick={() => handleBillTypeChange('PURCHASE_BILL')}
              className={`px-3 py-1 rounded-lg whitespace-nowrap cursor-pointer ${
                billType === 'PURCHASE_BILL' ? 'bg-white text-[#D9381E]' : 'text-white'
              }`}
            >
              Purchase Bill
            </button>
          </div>
        </div>

        <form onSubmit={handleSaveBill} className="p-4 sm:p-6 space-y-4">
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

          {/* Mill Name & Vehicle Number */}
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

          {/* Weight & Rate Items Editor */}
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
                {!isPurchase && hasAqtOrLinkedStock && (
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-[#FCD6C6] rounded-xl px-3 py-2">
                    <div className="text-[11px] text-slate-600">
                      <span className="font-bold text-[#D9381E]">AQT Sale Rate</span>{' '}
                      <span>(Std {formatRs(aqtStandardRate, profile.currency)})</span>
                      {billAqtDelta !== 0 && (
                        <span
                          className={`ml-1.5 font-mono font-bold ${
                            billAqtDelta > 0 ? 'text-[#0E8A3E]' : 'text-[#C62828]'
                          }`}
                        >
                          {billAqtDelta > 0
                            ? `+${formatMoney(billAqtDelta)} on linked items`
                            : `-${formatMoney(Math.abs(billAqtDelta))} on linked items`}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <AmountInput
                        value={billAqtRate}
                        onValueChange={(nextVal) => applySaleAqtRate(nextVal)}
                        placeholder={formatMoney(aqtStandardRate)}
                        className="w-28 h-8 px-2.5 text-right text-xs font-mono font-bold bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#EE5A24]"
                      />
                      {billAqtDelta !== 0 && (
                        <button
                          type="button"
                          onClick={() => applySaleAqtRate(String(aqtStandardRate))}
                          className="h-8 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-700 cursor-pointer"
                        >
                          Std
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap gap-1.5">
                  {stockItems.map((st) => {
                    const price = isPurchase
                      ? st.purchase_price || st.sale_price
                      : computeAqtAdjustedSaleRate(
                          st.name,
                          stockItems,
                          effectiveSaleAqtRate,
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
                <div className="hidden sm:grid sm:grid-cols-12 gap-2 px-1 text-[11px] font-semibold text-slate-500">
                  <span className="col-span-4">Item Name</span>
                  <span className="col-span-2 text-right">Weight (kg)</span>
                  <span className="col-span-2 text-right">Rate</span>
                  <span className="col-span-2 text-center">Per</span>
                  <span className="col-span-1 text-right">Amount</span>
                  <span className="col-span-1" />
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
                      className="grid grid-cols-12 gap-2 items-center bg-white sm:bg-transparent p-2.5 sm:p-0 rounded-xl border sm:border-0 border-slate-200"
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
                                billType === 'BILL' &&
                                curRateNum <= 0 &&
                                (isAqtItemName(nextName) || isAqtLinkedItemName(nextName) || matched)
                              ) {
                                const autoRate = computeAqtAdjustedSaleRate(
                                  nextName,
                                  stockItems,
                                  effectiveSaleAqtRate,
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
                        className="col-span-11 sm:col-span-4 h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#EE5A24]"
                      />
                      <button
                        type="button"
                        onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                        aria-label="Remove item"
                        className="col-span-1 sm:hidden flex justify-center text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>

                      <div className="col-span-4 sm:col-span-2 relative">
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
                          if (billType === 'BILL' && isAqtItemName(it.item_name)) {
                            applySaleAqtRate(nextVal, idx);
                            return;
                          }
                          setItems((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, rate: nextVal } : row)),
                          );
                        }}
                        placeholder="Rate"
                        className="col-span-3 sm:col-span-2 h-9 px-2 text-right text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#EE5A24]"
                      />

                      <div className="col-span-3 sm:col-span-2 flex rounded-lg border border-slate-300 overflow-hidden bg-white h-9">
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

                      <span className="col-span-2 sm:col-span-1 text-right text-xs font-mono tabular-nums font-bold text-slate-800 truncate">
                        {formatMoney(rowAmt)}
                      </span>

                      <button
                        type="button"
                        onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                        aria-label="Remove item"
                        className="hidden sm:flex sm:col-span-1 justify-center text-slate-400 hover:text-red-600 cursor-pointer"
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

          {/* Direct Amount Input if 0 items */}
          {items.length === 0 && (
            <div className="flex items-center justify-between gap-4 py-1">
              <span className="text-sm font-medium text-slate-600">Goods / Bill Amount</span>
              <AmountInput
                value={manualAmount}
                onValueChange={setManualAmount}
                placeholder="Enter Amount"
                className="w-48 h-11 px-4 text-right text-base font-bold font-mono bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#EE5A24]"
              />
            </div>
          )}

          {/* Labour + Cutting + Previous Balance (Replaces Discount & Tax) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-start">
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
          <div className="rounded-xl bg-[#FFF6F2] border border-[#FCD6C6] p-3.5 space-y-1.5 text-xs">
            {items.length > 0 && (
              <div className="flex justify-between text-slate-700 font-medium">
                <span>Total Weight</span>
                <span className="font-mono tabular-nums font-bold text-[#D9381E]">
                  {formTotalWeight} kg
                </span>
              </div>
            )}
            <div className="flex justify-between text-slate-600">
              <span>Items Subtotal</span>
              <span className="font-mono tabular-nums font-medium text-slate-900">
                {formatRs(formItemsSubtotal, profile.currency)}
              </span>
            </div>
            {formLabour > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>Labour (+)</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  + {formatRs(formLabour, profile.currency)}
                </span>
              </div>
            )}
            {formCutting > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>Cutting (+)</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  + {formatRs(formCutting, profile.currency)}
                </span>
              </div>
            )}
            <div className="flex justify-between text-slate-800 font-semibold pt-1 border-t border-[#FCE6DC]">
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
            <div className="flex justify-between items-center pt-1.5 border-t border-[#FCD6C6]">
              <span className="text-sm font-bold text-[#D9381E]">Grand Total</span>
              <span className="text-lg font-bold font-mono tabular-nums text-[#D9381E]">
                {formGrandTotal < 0 ? '-' : ''}
                {formatRs(Math.abs(formGrandTotal), profile.currency)}
              </span>
            </div>
            <p className="text-right text-[11px] font-medium text-[#D9381E]">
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

          {error && <p className="text-xs font-medium text-red-700">{error}</p>}

          <button
            type="submit"
            disabled={saving || formCurrentBillTotal <= 0}
            className="w-full h-12 rounded-full khata-gradient hover:brightness-95 text-white font-bold text-sm tracking-wide shadow-md cursor-pointer disabled:opacity-35 transition-all"
          >
            {saving ? (isEditing ? 'UPDATING BILL...' : 'SAVING BILL...') : isEditing ? 'UPDATE BILL' : 'SAVE'}
          </button>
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
    const tabLabel = billTab === 'PURCHASE_BILL' ? 'Purchase Bills' : 'Sale Bills';
    void triggerPdfDownload(() => downloadBillBookPdf(profile, filteredBills, tabLabel));
  };

  return (
    <div className="space-y-4 pb-24 lg:pb-6">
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

        {/* Floating Summary + Month & Date Filters */}
        <div className="px-4 -mt-8 pb-4 space-y-3">
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 flex items-center justify-between gap-3">
            <span className="text-sm text-slate-600">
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
              {billTab === 'PURCHASE_BILL' ? 'No purchase bills recorded' : 'No bills recorded'}
            </p>
            <p className="text-xs text-slate-500">
              {billTab === 'PURCHASE_BILL'
                ? 'Tap Create Purchase Bill below to record a supplier purchase and update Stock Book.'
                : 'Tap Create New Bill below to generate a sale bill.'}
            </p>
          </div>
        ) : (
          filteredBills.map((b) => (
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
              className="w-full text-left px-4 py-3.5 hover:bg-[#FFF6F2]/60 transition-colors cursor-pointer"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-sm font-bold text-slate-900">
                      {b.bill_type === 'PURCHASE_BILL' ? 'Purchase Bill' : 'Bill'} # {b.bill_number}
                    </p>
                    {b.total_weight > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-orange-50 border border-orange-100 text-[10px] font-semibold text-[#D9381E] font-mono">
                        {b.total_weight} kg
                      </span>
                    )}
                    {b.labour_amount > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-[10px] font-semibold text-slate-600">
                        Labour +{formatRs(b.labour_amount, profile.currency)}
                      </span>
                    )}
                    {(b.cutting_amount ?? 0) > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-orange-50 border border-orange-100 text-[10px] font-semibold text-[#D9381E]">
                        Cutting +{formatRs(b.cutting_amount, profile.currency)}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500">
                    {formatKhataDate(b.bill_date)} · {b.bill_time}
                  </p>
                  <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#D9381E]">
                    <User className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{b.party_name}</span>
                  </div>
                  {(b.mill_name || b.vehicle_number) && (
                    <p className="text-[11px] text-slate-600 truncate">
                      {b.mill_name ? `Mill: ${b.mill_name}` : ''}
                      {b.mill_name && b.vehicle_number ? ' · ' : ''}
                      {b.vehicle_number ? `Vehicle: ${b.vehicle_number}` : ''}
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
                      className="h-7 px-2 rounded-lg bg-[#FFF6F2] border border-[#FCD6C6] text-[#D9381E] hover:bg-[#FFEEE6] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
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
                      className="w-7 h-7 rounded-lg bg-[#FFF6F2] border border-[#FCD6C6] text-[#D9381E] hover:bg-[#FFEEE6] flex items-center justify-center cursor-pointer disabled:opacity-60"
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
          ))
        )}
      </div>

      {/* Create New Bill CTA */}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => openCreate()}
          className="h-12 px-5 rounded-full khata-gradient text-white font-bold text-xs tracking-wide shadow-lg shadow-orange-600/25 inline-flex items-center gap-2 hover:brightness-95 active:scale-95 transition-all cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          {billTab === 'PURCHASE_BILL' ? 'CREATE PURCHASE BILL' : 'CREATE NEW BILL'}
        </button>
      </div>
    </div>
  );
};
