import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  Calendar,
  Download,
  Edit3,
  FileBarChart2,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { BusinessProfile, UnifiedTransaction } from '../types/accounting.ts';
import { formatKhataDate, formatMoney, formatRs } from '../utils/format.ts';
import { downloadAllTransactionsPdf } from '../utils/pdfReports.ts';

interface AllTransactionsViewProps {
  profile: BusinessProfile;
  transactions: UnifiedTransaction[];
  onBack: () => void;
  onOpenProfitLoss: () => void;
  onSelectParty: (partyId: number) => void;
  onUpdatePartyTx: (
    txId: number,
    payload: { direction: 'GAVE' | 'GOT'; amount: number; tx_date: string; memo: string },
  ) => Promise<void>;
  onDeletePartyTx: (txId: number) => Promise<void>;
  onUpdateCashbook: (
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
  onDeleteCashbook: (id: number) => Promise<void>;
  onEditBill: (billId: number) => void;
  onDeleteBill: (billId: number) => Promise<void>;
}

export const AllTransactionsView: React.FC<AllTransactionsViewProps> = ({
  profile,
  transactions,
  onBack,
  onOpenProfitLoss,
  onSelectParty,
  onUpdatePartyTx,
  onDeletePartyTx,
  onUpdateCashbook,
  onDeleteCashbook,
  onEditBill,
  onDeleteBill,
}) => {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'GAVE' | 'GOT' | 'BILL' | 'CASH'>('ALL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);

  const [editingPartyTx, setEditingPartyTx] = useState<{
    txId: number;
    partyName: string;
    direction: 'GAVE' | 'GOT';
    amount: string;
    tx_date: string;
    memo: string;
  } | null>(null);

  const [editingCashTx, setEditingCashTx] = useState<{
    id: number;
    direction: 'IN' | 'OUT';
    amount: string;
    category: string;
    payment_mode: 'CASH' | 'BANK' | 'QR' | 'POS';
    memo: string;
    entry_date: string;
  } | null>(null);

  const [savingEdit, setSavingEdit] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (typeFilter === 'GAVE' && tx.direction !== 'GAVE') return false;
      if (typeFilter === 'GOT' && tx.direction !== 'GOT') return false;
      if (typeFilter === 'BILL' && tx.source_type !== 'BILL') return false;
      if (typeFilter === 'CASH' && tx.source_type !== 'CASH') return false;
      if (startDate && tx.date < startDate) return false;
      if (endDate && tx.date > endDate) return false;
      if (!q) return true;
      return (
        tx.party_name.toLowerCase().includes(q) ||
        tx.memo.toLowerCase().includes(q) ||
        tx.tag.toLowerCase().includes(q)
      );
    });
  }, [transactions, typeFilter, startDate, endDate, search]);

  const totals = useMemo(() => {
    let gave = 0;
    let got = 0;
    for (const tx of filtered) {
      if (tx.direction === 'GAVE') gave += tx.amount;
      else got += tx.amount;
    }
    return { gave, got, net: got - gave };
  }, [filtered]);

  const exportPdf = () => {
    downloadAllTransactionsPdf(profile, filtered, totals);
  };

  const handleOpenEdit = (tx: UnifiedTransaction) => {
    if (tx.source_type === 'BILL' && tx.bill_id) {
      onEditBill(tx.bill_id);
      return;
    }
    if (tx.source_type === 'CASH' && tx.source_id) {
      setEditingCashTx({
        id: tx.source_id,
        direction: tx.direction === 'GOT' ? 'IN' : 'OUT',
        amount: String(tx.amount),
        category: tx.category || tx.party_name || 'Cash',
        payment_mode: (tx.payment_mode as 'CASH' | 'BANK' | 'QR' | 'POS') || 'CASH',
        memo: tx.memo,
        entry_date: tx.date,
      });
      return;
    }
    if (tx.source_id) {
      setEditingPartyTx({
        txId: tx.source_id,
        partyName: tx.party_name,
        direction: tx.direction,
        amount: String(tx.amount),
        tx_date: tx.date,
        memo: tx.memo,
      });
    }
  };

  const handleConfirmDelete = async (tx: UnifiedTransaction) => {
    setDeletingKey(tx.id);
    try {
      if (tx.source_type === 'BILL' && tx.bill_id) {
        await onDeleteBill(tx.bill_id);
      } else if (tx.source_type === 'CASH' && tx.source_id) {
        await onDeleteCashbook(tx.source_id);
      } else if (tx.source_id) {
        await onDeletePartyTx(tx.source_id);
      }
      setConfirmDeleteKey(null);
    } finally {
      setDeletingKey(null);
    }
  };

  const submitPartyEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPartyTx) return;
    const amt = parseFloat(editingPartyTx.amount);
    if (!Number.isFinite(amt) || amt <= 0) return;
    setSavingEdit(true);
    try {
      await onUpdatePartyTx(editingPartyTx.txId, {
        direction: editingPartyTx.direction,
        amount: amt,
        tx_date: editingPartyTx.tx_date,
        memo: editingPartyTx.memo.trim() || 'Ledger entry',
      });
      setEditingPartyTx(null);
    } finally {
      setSavingEdit(false);
    }
  };

  const submitCashEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCashTx) return;
    const amt = parseFloat(editingCashTx.amount);
    if (!Number.isFinite(amt) || amt <= 0) return;
    setSavingEdit(true);
    try {
      await onUpdateCashbook(editingCashTx.id, {
        direction: editingCashTx.direction,
        amount: amt,
        category: editingCashTx.category.trim() || (editingCashTx.direction === 'IN' ? 'Cash In' : 'Cash Out'),
        payment_mode: editingCashTx.payment_mode,
        memo: editingCashTx.memo.trim() || editingCashTx.category.trim() || 'Cashbook entry',
        entry_date: editingCashTx.entry_date,
      });
      setEditingCashTx(null);
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <div className="space-y-3 pb-24 lg:pb-6">
      {/* Orange-Red Header + Floating Profit & Loss Card */}
      <div className="rounded-2xl overflow-hidden bg-white border border-slate-200 shadow-xs">
        <div className="khata-gradient text-white px-4 pt-4 pb-10">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back"
              className="w-10 h-10 -ml-1 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h2 className="text-xl font-bold font-display">All Transactions</h2>
          </div>
        </div>

        <div className="px-4 -mt-6 pb-4 space-y-3">
          <button
            type="button"
            onClick={onOpenProfitLoss}
            className="w-full h-12 rounded-2xl bg-white border border-slate-200 shadow-sm hover:bg-slate-50 flex items-center justify-center gap-2 text-sm font-bold text-[#D9381E] transition-colors cursor-pointer"
          >
            <FileBarChart2 className="w-5 h-5" />
            Profit & Loss Report
          </button>

          {/* Search + Type Dropdown */}
          <div className="flex items-center bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="relative flex-1 flex items-center">
              <Search className="w-4 h-4 text-slate-400 ml-3.5 shrink-0" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search Entries"
                className="w-full h-11 px-3 text-sm bg-transparent focus:outline-none"
              />
            </div>
            <div className="h-6 w-px bg-slate-200" />
            <select
              value={typeFilter}
              onChange={(e) =>
                setTypeFilter(
                  e.target.value as 'ALL' | 'GAVE' | 'GOT' | 'BILL' | 'CASH',
                )
              }
              aria-label="Filter transactions"
              className="h-11 px-3 text-xs font-semibold text-[#D9381E] bg-transparent focus:outline-none cursor-pointer"
            >
              <option value="ALL">All</option>
              <option value="GAVE">You Gave</option>
              <option value="GOT">You Got</option>
              <option value="BILL">Bills</option>
              <option value="CASH">Cashbook</option>
            </select>
          </div>

          {/* Start Date | End Date */}
          <div className="grid grid-cols-2 bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <label className="px-3.5 py-2 flex items-center gap-2 border-r border-slate-200 cursor-pointer">
              <Calendar className="w-4 h-4 text-[#D9381E] shrink-0" />
              <div className="min-w-0 flex-1">
                <span className="block text-[10px] text-slate-400">Start Date</span>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full text-xs font-medium text-[#D9381E] bg-transparent focus:outline-none"
                />
              </div>
            </label>
            <label className="px-3.5 py-2 flex items-center gap-2 cursor-pointer">
              <Calendar className="w-4 h-4 text-[#D9381E] shrink-0" />
              <div className="min-w-0 flex-1">
                <span className="block text-[10px] text-slate-400">End Date</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full text-xs font-medium text-[#D9381E] bg-transparent focus:outline-none"
                />
              </div>
            </label>
          </div>
        </div>
      </div>

      {/* Net Balance & Totals Strip */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <span className="text-base font-bold text-slate-900">Net Balance</span>
          <span
            className={`text-lg font-bold font-mono tabular-nums ${
              totals.net >= 0 ? 'text-[#0E8A3E]' : 'text-[#C62828]'
            }`}
          >
            {formatRs(totals.net, profile.currency)}
          </span>
        </div>

        <div className="grid grid-cols-12 px-4 py-3 bg-slate-50/70 border-b border-slate-200 items-center">
          <div className="col-span-6 flex items-center gap-2">
            <ArrowUp className="w-4 h-4 text-[#D9381E]" />
            <div>
              <p className="text-[11px] text-slate-500">Entries</p>
              <p className="text-sm font-bold font-mono tabular-nums text-slate-900">
                {filtered.length}
              </p>
            </div>
          </div>
          <div className="col-span-3 text-right">
            <p className="text-[11px] text-slate-500">You Gave</p>
            <p className="text-xs sm:text-sm font-bold font-mono tabular-nums text-[#C62828]">
              {formatRs(totals.gave, profile.currency)}
            </p>
          </div>
          <div className="col-span-3 text-right">
            <p className="text-[11px] text-slate-500">You Got</p>
            <p className="text-xs sm:text-sm font-bold font-mono tabular-nums text-[#0E8A3E]">
              {formatRs(totals.got, profile.currency)}
            </p>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No transactions match your current filters.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map((tx) => {
              const balPos = tx.running_balance >= 0;
              const canMutate =
                (tx.source_type === 'BILL' && Boolean(tx.bill_id)) ||
                Boolean(tx.source_id);
              return (
                <div
                  key={tx.id}
                  onClick={() => {
                    if (tx.party_id) onSelectParty(tx.party_id);
                  }}
                  className={`grid grid-cols-12 items-stretch ${
                    tx.party_id ? 'cursor-pointer hover:bg-slate-50/60' : ''
                  }`}
                >
                  <div className="col-span-6 p-3.5 space-y-1">
                    <p className="text-[11px] text-slate-500">
                      {formatKhataDate(tx.date)} · {tx.time}
                    </p>
                    <p className="text-sm font-bold text-slate-900 leading-tight">{tx.party_name}</p>
                    <p className="text-xs text-slate-700 leading-snug">{tx.memo}</p>
                    <p className="text-[11px] text-slate-500">{tx.tag}</p>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <p
                        className={`inline-block px-1.5 py-0.5 rounded text-[11px] font-mono tabular-nums font-medium ${
                          balPos ? 'bg-emerald-50 text-[#0E8A3E]' : 'bg-red-50 text-[#C62828]'
                        }`}
                      >
                        Bal. {formatRs(tx.running_balance, profile.currency)}
                      </p>

                      {canMutate && (
                        <div
                          className="inline-flex items-center gap-1 no-print"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {confirmDeleteKey === tx.id ? (
                            <div className="inline-flex items-center gap-1 bg-red-50 border border-red-200 rounded-lg px-1.5 py-0.5">
                              <button
                                type="button"
                                disabled={deletingKey === tx.id}
                                onClick={() => void handleConfirmDelete(tx)}
                                className="text-[10px] font-bold text-white bg-red-600 px-1.5 py-0.5 rounded cursor-pointer"
                              >
                                Remove
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteKey(null)}
                                className="text-[10px] font-medium text-slate-600 px-1 cursor-pointer"
                              >
                                No
                              </button>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => handleOpenEdit(tx)}
                                aria-label={`Edit ${tx.party_name} entry`}
                                title={tx.source_type === 'BILL' ? 'Edit Bill' : 'Edit Entry'}
                                className="p-1 rounded-lg text-slate-400 hover:text-[#D9381E] hover:bg-orange-50 cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteKey(tx.id)}
                                aria-label={`Delete ${tx.party_name} entry`}
                                title="Remove Entry"
                                className="p-1 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="col-span-3 bg-[#FFF5F6] px-3 py-3.5 flex items-center justify-end font-mono tabular-nums text-sm font-semibold text-[#C62828]">
                    {tx.direction === 'GAVE' ? formatMoney(tx.amount) : ''}
                  </div>

                  <div className="col-span-3 px-3 py-3.5 flex items-center justify-end font-mono tabular-nums text-sm font-semibold text-[#0E8A3E]">
                    {tx.direction === 'GOT' ? formatMoney(tx.amount) : ''}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom PDF & Print Actions */}
      <div className="flex items-center gap-3 no-print">
        <button
          type="button"
          onClick={exportPdf}
          className="flex-1 h-12 rounded-full bg-white border-2 border-[#D9381E] text-[#D9381E] hover:bg-orange-50 font-bold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <Download className="w-4 h-4" />
          Download PDF Report
        </button>
        <button
          type="button"
          onClick={() => window.print()}
          aria-label="Print transactions"
          className="w-12 h-12 rounded-full bg-[#FDB913] text-slate-900 hover:brightness-95 flex items-center justify-center shadow-md cursor-pointer shrink-0"
        >
          <Printer className="w-5 h-5" />
        </button>
      </div>

      {/* Edit Party Transaction Modal */}
      {editingPartyTx && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={submitPartyEdit}
            className="w-full max-w-md bg-white rounded-3xl shadow-2xl overflow-hidden"
          >
            <div className="khata-gradient text-white px-5 py-4 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold">Edit Party Entry</h3>
                <p className="text-xs text-white/85">{editingPartyTx.partyName}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingPartyTx(null)}
                className="w-8 h-8 rounded-full hover:bg-white/15 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3.5">
              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => setEditingPartyTx({ ...editingPartyTx, direction: 'GAVE' })}
                  className={`h-9 rounded-lg text-xs font-bold cursor-pointer ${
                    editingPartyTx.direction === 'GAVE'
                      ? 'bg-[#D9381E] text-white shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  You Gave (Debit)
                </button>
                <button
                  type="button"
                  onClick={() => setEditingPartyTx({ ...editingPartyTx, direction: 'GOT' })}
                  className={`h-9 rounded-lg text-xs font-bold cursor-pointer ${
                    editingPartyTx.direction === 'GOT'
                      ? 'bg-[#0E8A3E] text-white shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  You Got (Credit)
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-600">Amount *</label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={editingPartyTx.amount}
                    onChange={(e) => setEditingPartyTx({ ...editingPartyTx, amount: e.target.value })}
                    className="mt-1 w-full h-11 px-3 rounded-xl border border-slate-300 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">Date *</label>
                  <input
                    type="date"
                    required
                    value={editingPartyTx.tx_date}
                    onChange={(e) => setEditingPartyTx({ ...editingPartyTx, tx_date: e.target.value })}
                    className="mt-1 w-full h-11 px-3 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600">Details / Memo</label>
                <input
                  type="text"
                  value={editingPartyTx.memo}
                  onChange={(e) => setEditingPartyTx({ ...editingPartyTx, memo: e.target.value })}
                  className="mt-1 w-full h-11 px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingPartyTx(null)}
                  className="flex-1 h-11 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="flex-1 h-11 rounded-xl khata-gradient text-white font-bold text-sm cursor-pointer disabled:opacity-60"
                >
                  {savingEdit ? 'Saving...' : 'Update Entry'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Edit Cashbook Entry Modal */}
      {editingCashTx && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={submitCashEdit}
            className="w-full max-w-md bg-white rounded-3xl shadow-2xl overflow-hidden"
          >
            <div className="khata-gradient text-white px-5 py-4 flex items-center justify-between">
              <h3 className="text-base font-bold">Edit Cashbook Entry</h3>
              <button
                type="button"
                onClick={() => setEditingCashTx(null)}
                className="w-8 h-8 rounded-full hover:bg-white/15 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3.5">
              <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => setEditingCashTx({ ...editingCashTx, direction: 'IN' })}
                  className={`h-9 rounded-lg text-xs font-bold cursor-pointer ${
                    editingCashTx.direction === 'IN'
                      ? 'bg-[#0E8A3E] text-white shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  Cash IN
                </button>
                <button
                  type="button"
                  onClick={() => setEditingCashTx({ ...editingCashTx, direction: 'OUT' })}
                  className={`h-9 rounded-lg text-xs font-bold cursor-pointer ${
                    editingCashTx.direction === 'OUT'
                      ? 'bg-[#D9381E] text-white shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  Cash OUT
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-600">Amount *</label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={editingCashTx.amount}
                    onChange={(e) => setEditingCashTx({ ...editingCashTx, amount: e.target.value })}
                    className="mt-1 w-full h-11 px-3 rounded-xl border border-slate-300 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">Date *</label>
                  <input
                    type="date"
                    required
                    value={editingCashTx.entry_date}
                    onChange={(e) => setEditingCashTx({ ...editingCashTx, entry_date: e.target.value })}
                    className="mt-1 w-full h-11 px-3 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-600">Category</label>
                  <input
                    type="text"
                    value={editingCashTx.category}
                    onChange={(e) => setEditingCashTx({ ...editingCashTx, category: e.target.value })}
                    className="mt-1 w-full h-11 px-3 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600">Payment Mode</label>
                  <select
                    value={editingCashTx.payment_mode}
                    onChange={(e) =>
                      setEditingCashTx({
                        ...editingCashTx,
                        payment_mode: e.target.value as 'CASH' | 'BANK' | 'QR' | 'POS',
                      })
                    }
                    className="mt-1 w-full h-11 px-2.5 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    <option value="CASH">Cash</option>
                    <option value="BANK">Bank Transfer</option>
                    <option value="QR">QR Pay</option>
                    <option value="POS">POS / Card</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600">Memo</label>
                <input
                  type="text"
                  value={editingCashTx.memo}
                  onChange={(e) => setEditingCashTx({ ...editingCashTx, memo: e.target.value })}
                  className="mt-1 w-full h-11 px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingCashTx(null)}
                  className="flex-1 h-11 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="flex-1 h-11 rounded-xl khata-gradient text-white font-bold text-sm cursor-pointer disabled:opacity-60"
                >
                  {savingEdit ? 'Saving...' : 'Update Cash Entry'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

