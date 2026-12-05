import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CreditCard,
  Download,
  Edit3,
  FileText,
  Package,
  QrCode,
  Receipt,
  Search,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type {
  AccountBalance,
  BillView,
  BusinessProfile,
  CashbookEntry,
  ExpenseEntry,
  StaffMember,
  StaffPayment,
  StockItem,
} from '../types/accounting.ts';
import { formatKhataDate, formatRs } from '../utils/format.ts';
import {
  downloadCashbookPdf,
  downloadStockItemPdf,
  downloadStockPdf,
  getStockBillAssociations,
} from '../utils/pdfReports.ts';

// ---------------- CASHBOOK ----------------
interface CashbookViewProps {
  profile: BusinessProfile;
  entries: CashbookEntry[];
  cashInHand: number;
  embedded?: boolean;
  onOpenFullCashbook?: () => void;
  onBackHome: () => void;
  onAddEntry: (payload: {
    direction: 'IN' | 'OUT';
    amount: number;
    category: string;
    payment_mode: 'CASH' | 'BANK' | 'QR' | 'POS';
    account_code: string;
    memo: string;
    entry_date: string;
  }) => Promise<void>;
  onUpdateEntry: (
    id: number,
    payload: {
      direction: 'IN' | 'OUT';
      amount: number;
      category: string;
      payment_mode: 'CASH' | 'BANK' | 'QR' | 'POS';
      memo: string;
      entry_date: string;
    },
  ) => Promise<void>;
  onDeleteEntry: (id: number) => Promise<void>;
}

export const CashbookView: React.FC<CashbookViewProps> = ({
  profile,
  entries,
  cashInHand,
  embedded = false,
  onOpenFullCashbook,
  onBackHome,
  onAddEntry,
  onUpdateEntry,
  onDeleteEntry,
}) => {
  const [modalDir, setModalDir] = useState<'IN' | 'OUT' | null>(null);
  const [editingEntryId, setEditingEntryId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [amount, setAmount] = useState('');
  const [memo, setMemo] = useState('');
  const [entryDate, setEntryDate] = useState(new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);

  const totals = useMemo(() => {
    let cashIn = 0;
    let cashOut = 0;
    for (const e of entries) {
      if (e.direction === 'IN') cashIn += e.amount;
      else cashOut += e.amount;
    }
    return { cashIn, cashOut, net: cashIn - cashOut };
  }, [entries]);

  const cashBal = cashInHand;

  const openModal = (dir: 'IN' | 'OUT') => {
    setEditingEntryId(null);
    setModalDir(dir);
    setAmount('');
    setMemo('');
    setEntryDate(new Date().toISOString().slice(0, 10));
  };

  const openEditModal = (entry: CashbookEntry) => {
    setEditingEntryId(entry.id);
    setModalDir(entry.direction);
    setAmount(String(entry.amount));
    setMemo(entry.memo);
    setEntryDate(entry.entry_date);
  };

  const handleConfirmDelete = async (id: number) => {
    setDeletingId(id);
    try {
      await onDeleteEntry(id);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalDir || !(Number(amount) > 0)) return;
    const defaultLabel = modalDir === 'IN' ? 'Cash In' : 'Cash Out';
    setSaving(true);
    try {
      if (editingEntryId !== null) {
        await onUpdateEntry(editingEntryId, {
          direction: modalDir,
          amount: Number(amount),
          category: defaultLabel,
          payment_mode: 'CASH',
          memo: memo.trim() || defaultLabel,
          entry_date: entryDate,
        });
      } else {
        await onAddEntry({
          direction: modalDir,
          amount: Number(amount),
          category: defaultLabel,
          payment_mode: 'CASH',
          account_code: modalDir === 'IN' ? '4000' : '5400',
          memo: memo.trim() || defaultLabel,
          entry_date: entryDate,
        });
      }
      setModalDir(null);
      setEditingEntryId(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={embedded ? 'space-y-3' : 'space-y-4 pb-20 lg:pb-6'}>
      <div className="rounded-2xl overflow-hidden bg-white border border-slate-200 shadow-xs">
        <div
          className={`khata-gradient text-white px-4 flex items-center justify-between gap-2 ${
            embedded ? 'pt-3.5 pb-10' : 'pt-4 pb-12'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {!embedded && (
              <button
                type="button"
                onClick={onBackHome}
                className="w-10 h-10 -ml-1 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            )}
            <div className="flex items-center gap-2 min-w-0">
              {embedded && <Wallet className="w-5 h-5 shrink-0 text-white/95" />}
              <h2 className={`${embedded ? 'text-base sm:text-lg' : 'text-xl'} font-bold font-display truncate`}>
                Cashbook
              </h2>
            </div>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="text-right">
              <p className="text-[11px] text-white/80">Cash in Hand</p>
              <p className="text-sm font-bold font-mono tabular-nums">{formatRs(cashBal, profile.currency)}</p>
            </div>
            <button
              type="button"
              onClick={() => downloadCashbookPdf(profile, entries, totals)}
              className="h-9 px-3.5 rounded-full bg-white text-[#D9381E] font-bold text-xs inline-flex items-center gap-1.5 hover:bg-orange-50 cursor-pointer shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              PDF
            </button>
            {embedded && onOpenFullCashbook && (
              <button
                type="button"
                onClick={onOpenFullCashbook}
                className="h-9 px-3 rounded-full bg-white/15 hover:bg-white/25 text-white font-semibold text-xs cursor-pointer shrink-0"
              >
                Full View
              </button>
            )}
          </div>
        </div>

        <div className="px-4 -mt-7 pb-3.5">
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-3 sm:p-3.5 grid grid-cols-3 gap-2 text-center">
            <div>
              <p className="text-[11px] text-slate-500">Cash In</p>
              <p className="text-sm sm:text-base font-bold font-mono tabular-nums text-[#0E8A3E]">
                {formatRs(totals.cashIn, profile.currency)}
              </p>
            </div>
            <div className="border-x border-slate-200">
              <p className="text-[11px] text-slate-500">Cash Out</p>
              <p className="text-sm sm:text-base font-bold font-mono tabular-nums text-[#C62828]">
                {formatRs(totals.cashOut, profile.currency)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Net Cashbook</p>
              <p className="text-sm sm:text-base font-bold font-mono tabular-nums text-slate-900">
                {formatRs(totals.net, profile.currency)}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => openModal('OUT')}
          className={`${embedded ? 'h-11' : 'h-12'} rounded-full bg-[#C62828] hover:bg-[#A61E1E] text-white font-bold text-sm shadow-sm cursor-pointer`}
        >
          − CASH OUT
        </button>
        <button
          type="button"
          onClick={() => openModal('IN')}
          className={`${embedded ? 'h-11' : 'h-12'} rounded-full bg-[#0E8A3E] hover:bg-[#0B7132] text-white font-bold text-sm shadow-sm cursor-pointer`}
        >
          + CASH IN
        </button>
      </div>

      <div
        className={`bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 ${
          embedded ? 'max-h-[360px] overflow-y-auto' : 'overflow-hidden'
        }`}
      >
        {entries.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">No cashbook entries yet.</div>
        ) : (
          entries.map((c) => {
            const isConfirming = confirmDeleteId === c.id;
            return (
              <div key={c.id} className="px-4 py-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 truncate">{c.memo}</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {formatKhataDate(c.entry_date)} · {c.entry_time}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <div className="text-right">
                    <p
                      className={`text-sm font-bold font-mono tabular-nums ${
                        c.direction === 'IN' ? 'text-[#0E8A3E]' : 'text-[#C62828]'
                      }`}
                    >
                      {c.direction === 'IN' ? '+' : '-'} {formatRs(c.amount, profile.currency)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditModal(c)}
                      title="Edit Cashbook Entry"
                      className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    {isConfirming ? (
                      <>
                        <button
                          type="button"
                          disabled={deletingId === c.id}
                          onClick={() => void handleConfirmDelete(c.id)}
                          className="h-8 px-2 rounded-lg bg-red-600 text-white text-[11px] font-bold cursor-pointer"
                        >
                          {deletingId === c.id ? '...' : 'Delete'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="h-8 px-1.5 text-[11px] text-slate-500 cursor-pointer"
                        >
                          No
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(c.id)}
                        title="Delete Cashbook Entry"
                        className="w-8 h-8 rounded-lg bg-red-50 hover:bg-red-100 text-[#C62828] flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {modalDir && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => {
            setModalDir(null);
            setEditingEntryId(null);
          }}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={submit}
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
          >
            <div
              className={`px-5 py-4 text-white flex items-center justify-between ${
                modalDir === 'IN' ? 'bg-[#0E8A3E]' : 'bg-[#C62828]'
              }`}
            >
              <h3 className="text-base font-bold font-display">
                {editingEntryId !== null
                  ? modalDir === 'IN'
                    ? 'Edit Cash In Entry'
                    : 'Edit Cash Out Entry'
                  : modalDir === 'IN'
                    ? 'Record Cash In'
                    : 'Record Cash Out'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setModalDir(null);
                  setEditingEntryId(null);
                }}
                className="cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Amount ({profile.currency})</label>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    required
                    className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Date</label>
                  <input
                    type="date"
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-xl"
                  />
                </div>
              </div>
              {editingEntryId !== null && (
                <div className="grid grid-cols-2 gap-2">
                  {(['IN', 'OUT'] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setModalDir(d)}
                      className={`h-9 rounded-xl text-xs font-bold border cursor-pointer ${
                        modalDir === d
                          ? d === 'IN'
                            ? 'bg-[#0E8A3E] border-[#0E8A3E] text-white'
                            : 'bg-[#C62828] border-[#C62828] text-white'
                          : 'bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      {d === 'IN' ? 'Cash In (+)' : 'Cash Out (−)'}
                    </button>
                  ))}
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Memo</label>
                <input
                  type="text"
                  value={memo}
                  onChange={(e) => setMemo(e.target.value)}
                  placeholder="Enter details..."
                  className="w-full h-10 px-3 text-sm border border-slate-300 rounded-xl"
                />
              </div>
              <button
                type="submit"
                disabled={saving}
                className={`w-full h-11 rounded-full text-white text-xs font-bold cursor-pointer ${
                  modalDir === 'IN' ? 'bg-[#0E8A3E]' : 'bg-[#C62828]'
                }`}
              >
                {saving ? 'SAVING...' : editingEntryId !== null ? 'UPDATE ENTRY' : 'SAVE ENTRY'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

// ---------------- STOCK BOOK ----------------
interface StockBookViewProps {
  profile: BusinessProfile;
  items: StockItem[];
  bills: BillView[];
  onBackHome: () => void;
  onCreateItem: (payload: {
    name: string;
    sku?: string;
    unit: string;
    sale_price?: number;
    purchase_price?: number;
    quantity?: number;
  }) => Promise<void>;
  onDeleteItem: (id: number) => Promise<void>;
}

export const StockBookView: React.FC<StockBookViewProps> = ({
  profile,
  items,
  bills,
  onBackHome,
  onCreateItem,
  onDeleteItem,
}) => {
  const [search, setSearch] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('Pcs');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [downloadingPdfKey, setDownloadingPdfKey] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) => i.name.toLowerCase().includes(q) || i.sku.toLowerCase().includes(q),
    );
  }, [items, search]);

  const itemBillSummary = useMemo(() => {
    let totalPurchasedAmt = 0;
    let totalSoldAmt = 0;
    const byItemId = new Map<
      number,
      {
        links: ReturnType<typeof getStockBillAssociations>;
        purchasedQty: number;
        purchasedAmt: number;
        soldQty: number;
        soldAmt: number;
      }
    >();

    for (const item of items) {
      const links = getStockBillAssociations(item, bills);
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
      totalPurchasedAmt += purchasedAmt;
      totalSoldAmt += soldAmt;
      byItemId.set(item.id, { links, purchasedQty, purchasedAmt, soldQty, soldAmt });
    }

    return { totalPurchasedAmt, totalSoldAmt, byItemId };
  }, [items, bills]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await onCreateItem({
      name: name.trim(),
      unit: unit.trim() || 'Pcs',
    });
    setName('');
    setUnit('Pcs');
    setAddOpen(false);
  };

  const handleConfirmDelete = async (id: number) => {
    setDeletingId(id);
    try {
      await onDeleteItem(id);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

  const handleDownloadAllUrduPdf = async () => {
    setDownloadingPdfKey('all');
    try {
      await downloadStockPdf(profile, filtered, bills);
    } finally {
      setDownloadingPdfKey(null);
    }
  };

  const handleDownloadItemUrduPdf = async (item: StockItem) => {
    const info = itemBillSummary.byItemId.get(item.id);
    setDownloadingPdfKey(`item-${item.id}`);
    try {
      await downloadStockItemPdf(profile, item, info?.links ?? []);
    } finally {
      setDownloadingPdfKey(null);
    }
  };

  return (
    <div className="space-y-4 pb-20 lg:pb-6">
      <div className="rounded-2xl overflow-hidden bg-white border border-slate-200 shadow-xs">
        <div className="khata-gradient text-white px-4 pt-4 pb-12 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onBackHome}
              className="w-10 h-10 -ml-1 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h2 className="text-xl font-bold font-display truncate">Stock Book</h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={downloadingPdfKey === 'all'}
              onClick={() => void handleDownloadAllUrduPdf()}
              className="h-9 px-3.5 rounded-full bg-white text-[#D9381E] font-bold text-xs inline-flex items-center gap-1.5 hover:bg-orange-50 cursor-pointer disabled:opacity-60"
            >
              <FileText className="w-3.5 h-3.5" />
              {downloadingPdfKey === 'all' ? 'PDF...' : 'Urdu PDF'}
            </button>
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="h-9 px-4 rounded-full bg-[#FDB913] text-slate-900 font-bold text-xs cursor-pointer"
            >
              + ADD ITEM
            </button>
          </div>
        </div>

        <div className="px-4 -mt-8 pb-4">
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 grid grid-cols-3 gap-2 text-center">
            <div>
              <p className="text-[11px] text-slate-500">Total Items</p>
              <p className="text-base sm:text-xl font-bold font-mono tabular-nums text-slate-900">
                {items.length}
              </p>
            </div>
            <div className="border-x border-slate-200">
              <p className="text-[11px] text-slate-500">Total Purchased</p>
              <p className="text-sm sm:text-lg font-bold font-mono tabular-nums text-[#0E8A3E]">
                {formatRs(itemBillSummary.totalPurchasedAmt, profile.currency)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Total Sold</p>
              <p className="text-sm sm:text-lg font-bold font-mono tabular-nums text-[#C62828]">
                {formatRs(itemBillSummary.totalSoldAmt, profile.currency)}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search stock items..."
          className="w-full h-11 pl-10 pr-4 text-sm bg-white border border-slate-200 rounded-2xl focus:outline-none focus:border-[#EE5A24]"
        />
      </div>

      <div className="space-y-3">
        {filtered.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
            {items.length === 0 ? 'No stock items yet. Tap + ADD ITEM to add one.' : 'No matching stock items.'}
          </div>
        ) : (
          filtered.map((item) => {
            const isConfirming = confirmDeleteId === item.id;
            const info = itemBillSummary.byItemId.get(item.id);
            const purchasedQty = info?.purchasedQty ?? 0;
            const purchasedAmt = info?.purchasedAmt ?? 0;
            const soldQty = info?.soldQty ?? 0;
            const soldAmt = info?.soldAmt ?? 0;

            return (
              <div
                key={item.id}
                className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs"
              >
                <div className="px-4 py-3.5 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-orange-50 text-[#D9381E] flex items-center justify-center shrink-0 mt-0.5">
                      <Package className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm sm:text-base font-bold text-slate-900 truncate">
                          {item.name}
                        </p>
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-[11px] font-semibold text-slate-700">
                          {item.unit}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-orange-50 text-[11px] font-mono font-bold text-[#D9381E]">
                          Stock: {Number(item.quantity.toFixed(2))} {item.unit}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 mt-1">
                        <span>
                          Purchased:{' '}
                          <strong className="font-mono text-[#0E8A3E]">
                            {Number(purchasedQty.toFixed(2))} kg ({formatRs(purchasedAmt, profile.currency)})
                          </strong>
                        </span>
                        <span>
                          Sold:{' '}
                          <strong className="font-mono text-[#C62828]">
                            {Number(soldQty.toFixed(2))} kg ({formatRs(soldAmt, profile.currency)})
                          </strong>
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={downloadingPdfKey === `item-${item.id}`}
                      onClick={() => void handleDownloadItemUrduPdf(item)}
                      title="Download Item Urdu PDF"
                      className="h-8 px-2.5 rounded-lg bg-[#FFF6F2] border border-[#FCD6C6] hover:bg-[#FFEEE6] text-[#D9381E] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      {downloadingPdfKey === `item-${item.id}` ? '...' : 'Urdu PDF'}
                    </button>
                    {isConfirming ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={deletingId === item.id}
                          onClick={() => void handleConfirmDelete(item.id)}
                          className="h-8 px-2 rounded-lg bg-red-600 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                        >
                          {deletingId === item.id ? '...' : 'Delete'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="h-8 px-1.5 text-[11px] text-slate-500 cursor-pointer"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(item.id)}
                        aria-label={`Delete ${item.name}`}
                        title="Delete Item"
                        className="w-8 h-8 rounded-lg bg-red-50 hover:bg-red-100 text-[#C62828] flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {addOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setAddOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleAdd}
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
          >
            <div className="khata-gradient text-white px-5 py-4 flex items-center justify-between">
              <h3 className="text-base font-bold font-display">Add Stock Item</h3>
              <button type="button" onClick={() => setAddOpen(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Item Name</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  className="w-full h-10 px-3 text-sm border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Unit</label>
                <input
                  type="text"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  placeholder="Bag, Ctn, Pcs"
                  required
                  className="w-full h-10 px-3 text-sm border border-slate-300 rounded-xl"
                />
              </div>
              <button
                type="submit"
                className="w-full h-11 rounded-full khata-gradient text-white text-xs font-bold cursor-pointer"
              >
                SAVE ITEM
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

// ---------------- STAFF & PAYROLL ----------------
interface StaffViewProps {
  profile: BusinessProfile;
  staff: StaffMember[];
  payments: StaffPayment[];
  onBackHome: () => void;
  onAddStaff: (payload: { name: string; role: string; phone: string; monthly_salary: number }) => Promise<void>;
  onPayStaff: (staffId: number, payload: { amount: number; payment_type: 'SALARY' | 'ADVANCE' | 'BONUS'; memo: string }) => Promise<void>;
}

export const StaffView: React.FC<StaffViewProps> = ({
  profile,
  staff,
  payments,
  onBackHome,
  onAddStaff,
  onPayStaff,
}) => {
  const [addOpen, setAddOpen] = useState(false);
  const [payTarget, setPayTarget] = useState<StaffMember | null>(null);
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [phone, setPhone] = useState('');
  const [salary, setSalary] = useState('');

  const [payAmt, setPayAmt] = useState('');
  const [payType, setPayType] = useState<'SALARY' | 'ADVANCE' | 'BONUS'>('SALARY');
  const [payMemo, setPayMemo] = useState('');

  const totalMonthlyPayroll = staff.reduce((acc, s) => acc + s.monthly_salary, 0);

  return (
    <div className="space-y-4 pb-20 lg:pb-6">
      <div className="rounded-2xl overflow-hidden bg-white border border-slate-200 shadow-xs">
        <div className="khata-gradient text-white px-4 pt-4 pb-12 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onBackHome}
              className="w-10 h-10 -ml-1 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h2 className="text-xl font-bold font-display">Staff & Payroll</h2>
          </div>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="h-9 px-4 rounded-full bg-[#FDB913] text-slate-900 font-bold text-xs cursor-pointer"
          >
            + ADD STAFF
          </button>
        </div>

        <div className="px-4 -mt-8 pb-4">
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 flex items-center justify-between">
            <div>
              <p className="text-xs text-slate-500">Active Staff</p>
              <p className="text-xl font-bold font-mono text-slate-900">{staff.length}</p>
            </div>
            <div className="text-right">
              <p className="text-xs text-slate-500">Monthly Salary Commitment</p>
              <p className="text-xl font-bold font-mono text-[#D9381E]">
                {formatRs(totalMonthlyPayroll, profile.currency)}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
        {staff.map((s) => (
          <div key={s.id} className="px-4 py-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-full bg-orange-50 text-[#D9381E] flex items-center justify-center shrink-0">
                <Users className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 truncate">{s.name}</p>
                <p className="text-xs text-slate-500">
                  {s.role} · Salary {formatRs(s.monthly_salary, profile.currency)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setPayTarget(s);
                setPayAmt(String(s.monthly_salary));
                setPayType('SALARY');
                setPayMemo(`Salary payment to ${s.name}`);
              }}
              className="h-9 px-3.5 rounded-full bg-[#0E8A3E] hover:bg-[#0B7132] text-white text-xs font-bold cursor-pointer shrink-0"
            >
              Pay Salary
            </button>
          </div>
        ))}
      </div>

      {payments.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
            Recent Salary & Advance Payments
          </div>
          <div className="divide-y divide-slate-100">
            {payments.map((p) => (
              <div key={p.id} className="px-4 py-3 flex items-center justify-between text-xs">
                <div>
                  <p className="font-semibold text-slate-900">{p.staff_name}</p>
                  <p className="text-slate-500">
                    {formatKhataDate(p.pay_date)} · {p.payment_type}
                  </p>
                </div>
                <span className="font-mono font-bold text-[#C62828]">
                  {formatRs(p.amount, profile.currency)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {addOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setAddOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              await onAddStaff({
                name: name.trim(),
                role: role.trim() || 'Staff',
                phone: phone.trim(),
                monthly_salary: Number(salary || 0) || 0,
              });
              setName('');
              setRole('');
              setPhone('');
              setSalary('');
              setAddOpen(false);
            }}
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
          >
            <div className="khata-gradient text-white px-5 py-4 flex items-center justify-between">
              <h3 className="text-base font-bold font-display">Add Staff Member</h3>
              <button type="button" onClick={() => setAddOpen(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Full Name"
                required
                className="w-full h-10 px-3 text-sm border border-slate-300 rounded-xl"
              />
              <input
                type="text"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                placeholder="Role (e.g. Salesman)"
                className="w-full h-10 px-3 text-sm border border-slate-300 rounded-xl"
              />
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Phone"
                className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-xl"
              />
              <input
                type="number"
                value={salary}
                onChange={(e) => setSalary(e.target.value)}
                placeholder="Monthly Salary (Rs)"
                required
                className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-xl"
              />
              <button
                type="submit"
                className="w-full h-11 rounded-full khata-gradient text-white text-xs font-bold cursor-pointer"
              >
                SAVE STAFF
              </button>
            </div>
          </form>
        </div>
      )}

      {payTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setPayTarget(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              await onPayStaff(payTarget.id, {
                amount: Number(payAmt),
                payment_type: payType,
                memo: payMemo,
              });
              setPayTarget(null);
            }}
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
          >
            <div className="bg-[#0E8A3E] text-white px-5 py-4 flex items-center justify-between">
              <h3 className="text-base font-bold font-display">Pay {payTarget.name}</h3>
              <button type="button" onClick={() => setPayTarget(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <select
                value={payType}
                onChange={(e) => setPayType(e.target.value as 'SALARY' | 'ADVANCE' | 'BONUS')}
                className="w-full h-10 px-3 text-xs bg-white border border-slate-300 rounded-xl"
              >
                <option value="SALARY">Monthly Salary</option>
                <option value="ADVANCE">Cash Advance</option>
                <option value="BONUS">Bonus</option>
              </select>
              <input
                type="number"
                min="1"
                value={payAmt}
                onChange={(e) => setPayAmt(e.target.value)}
                required
                className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-xl"
              />
              <input
                type="text"
                value={payMemo}
                onChange={(e) => setPayMemo(e.target.value)}
                className="w-full h-10 px-3 text-sm border border-slate-300 rounded-xl"
              />
              <button
                type="submit"
                className="w-full h-11 rounded-full bg-[#0E8A3E] text-white text-xs font-bold cursor-pointer"
              >
                POST SALARY PAYMENT
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

// ---------------- EXPENSE BOOK ----------------
interface ExpenseViewProps {
  profile: BusinessProfile;
  expenses: ExpenseEntry[];
  accounts: AccountBalance[];
  onBackHome: () => void;
  onAddExpense: (payload: {
    expense_date: string;
    category: string;
    account_code: string;
    amount: number;
    payment_mode: 'CASH' | 'BANK';
    memo: string;
  }) => Promise<void>;
}

export const ExpenseView: React.FC<ExpenseViewProps> = ({
  profile,
  expenses,
  accounts,
  onBackHome,
  onAddExpense,
}) => {
  const [addOpen, setAddOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [expDate, setExpDate] = useState(new Date().toISOString().slice(0, 10));
  const [accountCode, setAccountCode] = useState('5000');
  const [payMode, setPayMode] = useState<'CASH' | 'BANK'>('CASH');
  const [memo, setMemo] = useState('');

  const expenseAccounts = accounts.filter((a) => a.type === 'EXPENSE');
  const totalExp = expenses.reduce((acc, e) => acc + e.amount, 0);

  return (
    <div className="space-y-4 pb-20 lg:pb-6">
      <div className="rounded-2xl overflow-hidden bg-white border border-slate-200 shadow-xs">
        <div className="khata-gradient text-white px-4 pt-4 pb-12 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onBackHome}
              className="w-10 h-10 -ml-1 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h2 className="text-xl font-bold font-display">Expense Book</h2>
          </div>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="h-9 px-4 rounded-full bg-[#FDB913] text-slate-900 font-bold text-xs cursor-pointer"
          >
            + ADD EXPENSE
          </button>
        </div>

        <div className="px-4 -mt-8 pb-4">
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 flex items-center justify-between">
            <span className="text-sm text-slate-600">Total Business Expenses</span>
            <span className="text-xl font-bold font-mono tabular-nums text-[#C62828]">
              {formatRs(totalExp, profile.currency)}
            </span>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
        {expenses.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">No expenses recorded yet.</div>
        ) : (
          expenses.map((ex) => (
            <div key={ex.id} className="px-4 py-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-red-50 text-[#C62828] flex items-center justify-center shrink-0">
                  <Receipt className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 truncate">{ex.memo}</p>
                  <p className="text-xs text-slate-500">
                    {formatKhataDate(ex.expense_date)} · {ex.account_name} · {ex.payment_mode}
                  </p>
                </div>
              </div>
              <span className="font-mono font-bold text-sm text-[#C62828] shrink-0">
                {formatRs(ex.amount, profile.currency)}
              </span>
            </div>
          ))
        )}
      </div>

      {addOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setAddOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              const selectedAcc = expenseAccounts.find((a) => a.code === accountCode);
              await onAddExpense({
                expense_date: expDate,
                category: selectedAcc?.name || 'General Expense',
                account_code: accountCode,
                amount: Number(amount),
                payment_mode: payMode,
                memo: memo.trim() || selectedAcc?.name || 'Expense',
              });
              setAmount('');
              setMemo('');
              setAddOpen(false);
            }}
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
          >
            <div className="khata-gradient text-white px-5 py-4 flex items-center justify-between">
              <h3 className="text-base font-bold font-display">Add Business Expense</h3>
              <button type="button" onClick={() => setAddOpen(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Expense Category</label>
                <select
                  value={accountCode}
                  onChange={(e) => setAccountCode(e.target.value)}
                  className="w-full h-10 px-3 text-xs bg-white border border-slate-300 rounded-xl"
                >
                  {expenseAccounts.map((a) => (
                    <option key={a.code} value={a.code}>
                      {a.code} — {a.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Amount ({profile.currency})</label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    required
                    className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Date</label>
                  <input
                    type="date"
                    value={expDate}
                    onChange={(e) => setExpDate(e.target.value)}
                    className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-xl"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(['CASH', 'BANK'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPayMode(m)}
                    className={`h-9 rounded-xl text-xs font-semibold border cursor-pointer ${
                      payMode === m
                        ? 'bg-[#EE5A24] border-[#EE5A24] text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-700'
                    }`}
                  >
                    Paid via {m === 'CASH' ? 'Cash' : 'Bank'}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
                placeholder="Description / Memo..."
                className="w-full h-10 px-3 text-sm border border-slate-300 rounded-xl"
              />
              <button
                type="submit"
                className="w-full h-11 rounded-full khata-gradient text-white text-xs font-bold cursor-pointer"
              >
                SAVE EXPENSE
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

// ---------------- POS & QR PAYMENT MODALS ----------------
interface PaymentCollectModalProps {
  mode: 'POS' | 'QR' | null;
  profile: BusinessProfile;
  onClose: () => void;
  onRecordPayment: (payload: {
    direction: 'IN';
    amount: number;
    category: string;
    payment_mode: 'QR' | 'POS';
    account_code: string;
    memo: string;
    entry_date: string;
  }) => Promise<void>;
}

export const PaymentCollectModal: React.FC<PaymentCollectModalProps> = ({
  mode,
  profile,
  onClose,
  onRecordPayment,
}) => {
  const [amount, setAmount] = useState('');
  const [memo, setMemo] = useState('');
  const [saving, setSaving] = useState(false);

  if (!mode) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!(Number(amount) > 0)) return;
    setSaving(true);
    try {
      await onRecordPayment({
        direction: 'IN',
        amount: Number(amount),
        category: mode === 'QR' ? 'QR Collection' : 'POS Card Sale',
        payment_mode: mode,
        account_code: '4000',
        memo: memo.trim() || `${mode} Payment received`,
        entry_date: new Date().toISOString().slice(0, 10),
      });
      setAmount('');
      setMemo('');
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={submit}
        className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
      >
        <div className="khata-card-dark text-white px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            {mode === 'QR' ? <QrCode className="w-5 h-5 text-[#FDB913]" /> : <CreditCard className="w-5 h-5 text-[#FDB913]" />}
            <h3 className="text-base font-bold font-display">
              {mode === 'QR' ? 'QR Payment Collect' : 'POS Card Payment'}
            </h3>
          </div>
          <button type="button" onClick={onClose} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-4">
          {mode === 'QR' && (
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col items-center text-center gap-2">
              <div className="w-28 h-28 rounded-xl bg-white border border-slate-300 flex items-center justify-center">
                <QrCode className="w-20 h-20 text-slate-900" />
              </div>
              <p className="text-sm font-bold text-slate-900">{profile.business_name}</p>
              <p className="text-xs font-mono text-slate-500">{profile.phone}</p>
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Amount Received ({profile.currency})
            </label>
            <input
              type="number"
              min="1"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              required
              className="w-full h-11 px-3.5 text-base font-mono font-bold border border-slate-300 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Customer / Reference</label>
            <input
              type="text"
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="e.g. Counter customer card tap"
              className="w-full h-10 px-3 text-sm border border-slate-300 rounded-xl"
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="w-full h-11 rounded-full khata-gradient text-white text-xs font-bold cursor-pointer"
          >
            {saving ? 'RECORDING...' : `RECORD ${mode} PAYMENT`}
          </button>
        </div>
      </form>
    </div>
  );
};

// ---------------- BUSINESS PROFILE MODAL ----------------
interface BusinessProfileModalProps {
  isOpen: boolean;
  profile: BusinessProfile;
  onClose: () => void;
  onSave: (profile: Partial<BusinessProfile>) => Promise<void>;
}

export const BusinessProfileModal: React.FC<BusinessProfileModalProps> = ({
  isOpen,
  profile,
  onClose,
  onSave,
}) => {
  const [businessName, setBusinessName] = useState(profile.business_name);
  const [ownerName, setOwnerName] = useState(profile.owner_name);
  const [phone, setPhone] = useState(profile.phone);
  const [currency, setCurrency] = useState(profile.currency);
  const [address, setAddress] = useState(profile.address);
  const [saving, setSaving] = useState(false);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={async (e) => {
          e.preventDefault();
          setSaving(true);
          try {
            await onSave({
              business_name: businessName,
              owner_name: ownerName,
              phone,
              currency,
              address,
            });
            onClose();
          } finally {
            setSaving(false);
          }
        }}
        className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
      >
        <div className="khata-gradient text-white px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Wallet className="w-5 h-5" />
            <h3 className="text-base font-bold font-display">Business Profile</h3>
          </div>
          <button type="button" onClick={onClose} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Business Name</label>
            <input
              type="text"
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              required
              className="w-full h-10 px-3 text-sm border border-slate-300 rounded-xl"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Owner Name</label>
              <input
                type="text"
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                required
                className="w-full h-10 px-3 text-sm border border-slate-300 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Currency Symbol</label>
              <input
                type="text"
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-xl"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Phone</label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Address</label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full h-10 px-3 text-sm border border-slate-300 rounded-xl"
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="w-full h-11 rounded-full khata-gradient text-white text-xs font-bold cursor-pointer"
          >
            {saving ? 'SAVING...' : 'UPDATE BUSINESS'}
          </button>
        </div>
      </form>
    </div>
  );
};
