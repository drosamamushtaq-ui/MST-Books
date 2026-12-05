import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarPlus,
  Check,
  ChevronRight,
  Download,
  Edit3,
  FileDown,
  Filter,
  MessageCircle,
  MoreVertical,
  Search,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  BusinessProfile,
  PartySummary,
  PartyTransaction,
  PartyType,
} from '../types/accounting.ts';
import { formatKhataDate, formatMoney, formatRs, getInitials } from '../utils/format.ts';
import { downloadPartiesListPdf, downloadPartyLedgerPdf } from '../utils/pdfReports.ts';

interface PartyViewsProps {
  profile: BusinessProfile;
  parties: PartySummary[];
  transactions: PartyTransaction[];
  selectedPartyId: number | null;
  onSelectParty: (id: number | null) => void;
  onBackHome: () => void;
  onOpenAllTransactions: () => void;
  onOpenChoiceSheet: (party: PartySummary, direction: 'GAVE' | 'GOT') => void;
  onCreateParty: (payload: {
    name: string;
    phone?: string;
    party_type: PartyType;
    opening_balance?: number;
    opening_direction?: 'GAVE' | 'GOT';
  }) => Promise<PartySummary>;
  onUpdateParty: (
    id: number,
    payload: { name?: string; phone?: string; party_type?: PartyType; due_date?: string; notes?: string },
  ) => Promise<void>;
  onDeleteParty: (id: number) => Promise<void>;
  onUpdateTransaction: (
    txId: number,
    payload: { direction: 'GAVE' | 'GOT'; amount: number; tx_date: string; memo: string },
  ) => Promise<void>;
  onDeleteTransaction: (txId: number) => Promise<void>;
  onEditBill: (billId: number) => void;
}

const PARTY_TABS: Array<{ id: PartyType | 'ALL'; label: string }> = [
  { id: 'CUSTOMER', label: 'Customers' },
  { id: 'SUPPLIER', label: 'Suppliers' },
  { id: 'BOTH', label: 'Cust & Sup' },
  { id: 'OTHER', label: 'Other Persons' },
  { id: 'INVESTOR', label: 'Investors' },
  { id: 'EXPENSE', label: 'Expense' },
  { id: 'BANK', label: 'Banks' },
  { id: 'ALL', label: 'All' },
];

const PARTY_TYPE_LABELS: Record<PartyType, string> = {
  CUSTOMER: 'Customer',
  SUPPLIER: 'Supplier',
  BOTH: 'Cust & Sup',
  OTHER: 'Other Person',
  INVESTOR: 'Investor',
  EXPENSE: 'Expense',
  BANK: 'Bank',
};

const ALL_PARTY_TYPES: PartyType[] = [
  'CUSTOMER',
  'SUPPLIER',
  'BOTH',
  'OTHER',
  'INVESTOR',
  'EXPENSE',
  'BANK',
];

export const PartyViews: React.FC<PartyViewsProps> = ({
  profile,
  parties,
  transactions,
  selectedPartyId,
  onSelectParty,
  onBackHome,
  onOpenAllTransactions,
  onOpenChoiceSheet,
  onCreateParty,
  onUpdateParty,
  onDeleteParty,
  onUpdateTransaction,
  onDeleteTransaction,
  onEditBill,
}) => {
  const [activeTab, setActiveTab] = useState<PartyType | 'ALL'>('CUSTOMER');
  const [search, setSearch] = useState('');
  const [hideBalance, setHideBalance] = useState(false);
  const [balanceFilter, setBalanceFilter] = useState<'ALL' | 'GIVE' | 'GET'>('ALL');
  const [showFilterBar, setShowFilterBar] = useState(false);

  // Add Party Modal
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newType, setNewType] = useState<PartyType>('CUSTOMER');
  const [newOpeningBal, setNewOpeningBal] = useState('');
  const [newOpeningDir, setNewOpeningDir] = useState<'GOT' | 'GAVE'>('GOT');
  const [savingParty, setSavingParty] = useState(false);
  const [partyError, setPartyError] = useState<string | null>(null);

  // Party Detail states
  const [detailSearch, setDetailSearch] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editType, setEditType] = useState<PartyType>('CUSTOMER');
  const [editDueDate, setEditDueDate] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [copiedReminder, setCopiedReminder] = useState(false);

  // Edit / Delete Transaction state
  const [editingTx, setEditingTx] = useState<PartyTransaction | null>(null);
  const [txEditDir, setTxEditDir] = useState<'GAVE' | 'GOT'>('GOT');
  const [txEditAmt, setTxEditAmt] = useState('');
  const [txEditDate, setTxEditDate] = useState('');
  const [txEditMemo, setTxEditMemo] = useState('');
  const [txSaving, setTxSaving] = useState(false);
  const [txError, setTxError] = useState<string | null>(null);
  const [confirmDeleteTxId, setConfirmDeleteTxId] = useState<number | null>(null);
  const [deletingTxId, setDeletingTxId] = useState<number | null>(null);

  // Delete Party confirmation modal state
  const [partyToDelete, setPartyToDelete] = useState<PartySummary | null>(null);
  const [deletingParty, setDeletingParty] = useState(false);
  const [deletePartyError, setDeletePartyError] = useState<string | null>(null);

  const selectedParty = useMemo(
    () => parties.find((p) => p.id === selectedPartyId) ?? null,
    [parties, selectedPartyId],
  );

  const filteredParties = useMemo(() => {
    const q = search.trim().toLowerCase();
    return parties.filter((p) => {
      if (activeTab !== 'ALL' && p.party_type !== activeTab) return false;
      if (balanceFilter === 'GIVE' && p.balance <= 0) return false;
      if (balanceFilter === 'GET' && p.balance >= 0) return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || p.phone.toLowerCase().includes(q);
    });
  }, [parties, activeTab, balanceFilter, search]);

  const totals = useMemo(() => {
    let willGive = 0;
    let willGet = 0;
    for (const p of filteredParties) {
      if (p.balance >= 0) willGive += p.balance;
      else willGet += Math.abs(p.balance);
    }
    return { willGive, willGet };
  }, [filteredParties]);

  const partyLedgerRows = useMemo(() => {
    if (!selectedParty) return [];
    const q = detailSearch.trim().toLowerCase();
    return transactions.filter((t) => {
      if (t.party_id !== selectedParty.id) return false;
      if (!q) return true;
      return (
        t.memo.toLowerCase().includes(q) ||
        t.source_ref.toLowerCase().includes(q) ||
        t.tx_date.includes(q)
      );
    });
  }, [selectedParty, transactions, detailSearch]);

  const handleAddPartySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPartyError(null);
    if (!newName.trim()) {
      setPartyError('Party name is required.');
      return;
    }
    setSavingParty(true);
    try {
      const created = await onCreateParty({
        name: newName.trim(),
        phone: newPhone.trim(),
        party_type: newType,
        opening_balance: Number(newOpeningBal || 0) || 0,
        opening_direction: newOpeningDir,
      });
      setNewName('');
      setNewPhone('');
      setNewOpeningBal('');
      setAddModalOpen(false);
      onSelectParty(created.id);
    } catch (err) {
      setPartyError(err instanceof Error ? err.message : 'Failed to create party.');
    } finally {
      setSavingParty(false);
    }
  };

  const openPartySettings = (party: PartySummary) => {
    setEditName(party.name);
    setEditPhone(party.phone);
    setEditType(party.party_type);
    setEditDueDate(party.due_date);
    setEditNotes(party.notes);
    setSettingsOpen(true);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedParty) return;
    await onUpdateParty(selectedParty.id, {
      name: editName.trim(),
      phone: editPhone.trim(),
      party_type: editType,
      due_date: editDueDate,
      notes: editNotes.trim(),
    });
    setSettingsOpen(false);
  };

  const openEditTxModal = (tx: PartyTransaction) => {
    if (tx.source_type === 'BILL' && tx.bill_id) {
      onEditBill(tx.bill_id);
      return;
    }
    setEditingTx(tx);
    setTxEditDir(tx.direction);
    setTxEditAmt(String(tx.amount));
    setTxEditDate(tx.tx_date);
    setTxEditMemo(tx.memo);
    setTxError(null);
  };

  const handleSaveTxEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTx) return;
    const amt = Number(txEditAmt);
    if (!Number.isFinite(amt) || amt <= 0) {
      setTxError('Amount must be greater than zero.');
      return;
    }
    setTxSaving(true);
    setTxError(null);
    try {
      await onUpdateTransaction(editingTx.id, {
        direction: txEditDir,
        amount: amt,
        tx_date: txEditDate,
        memo: txEditMemo.trim(),
      });
      setEditingTx(null);
    } catch (err) {
      setTxError(err instanceof Error ? err.message : 'Failed to update entry.');
    } finally {
      setTxSaving(false);
    }
  };

  const handleConfirmDeleteTx = async (txId: number) => {
    setDeletingTxId(txId);
    try {
      await onDeleteTransaction(txId);
      setConfirmDeleteTxId(null);
    } finally {
      setDeletingTxId(null);
    }
  };

  const handleConfirmDeleteParty = async () => {
    if (!partyToDelete) return;
    setDeletingParty(true);
    setDeletePartyError(null);
    try {
      await onDeleteParty(partyToDelete.id);
      setPartyToDelete(null);
      setSettingsOpen(false);
    } catch (err) {
      setDeletePartyError(err instanceof Error ? err.message : 'Failed to delete party.');
    } finally {
      setDeletingParty(false);
    }
  };

  const handleCopyReminder = async (party: PartySummary) => {
    const dirText = party.balance >= 0 ? 'credit balance payable to you' : 'receivable balance due';
    const msg = `Assalam-o-Alaikum ${party.name}, your current ledger balance with ${profile.business_name} is ${formatRs(party.balance, profile.currency)} (${dirText}).${party.due_date ? ` Due Date: ${party.due_date}.` : ''} Thank you!`;
    try {
      await navigator.clipboard.writeText(msg);
      setCopiedReminder(true);
      setTimeout(() => setCopiedReminder(false), 2200);
    } catch {
      // Ignore clipboard failures
    }
  };

  // ---------- PARTY LEDGER DETAIL (Screenshots 2 & 5) ----------
  if (selectedParty) {
    const isGive = selectedParty.balance >= 0;
    const exportPartyPdf = () => {
      downloadPartyLedgerPdf(profile, selectedParty, partyLedgerRows);
    };

    return (
      <div className="space-y-3 pb-24 lg:pb-6">
        {/* Orange-Red Header + Floating Balance Card */}
        <div className="rounded-2xl overflow-hidden bg-white border border-slate-200 shadow-xs">
          <div className="khata-gradient text-white px-4 pt-4 pb-12">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => onSelectParty(null)}
                  aria-label="Back to Party List"
                  className="w-10 h-10 -ml-1 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer shrink-0"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => openPartySettings(selectedParty)}
                  className="text-left min-w-0 cursor-pointer group"
                >
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-bold truncate font-display">
                      {selectedParty.name}
                    </h2>
                    <span className="px-2 py-0.5 rounded-full bg-white/20 text-[11px] font-medium shrink-0">
                      {PARTY_TYPE_LABELS[selectedParty.party_type]}
                    </span>
                  </div>
                  <p className="text-xs text-white/85 group-hover:underline">
                    {selectedParty.due_date
                      ? `Due: ${formatKhataDate(selectedParty.due_date)} · Tap for settings`
                      : 'Click here to view settings'}
                  </p>
                </button>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setDeletePartyError(null);
                    setPartyToDelete(selectedParty);
                  }}
                  aria-label={`Delete ${selectedParty.name}`}
                  title="Delete Party"
                  className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => openPartySettings(selectedParty)}
                  aria-label="Party settings"
                  className="w-10 h-10 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer shrink-0"
                >
                  <MoreVertical className="w-5 h-5" />
                </button>
              </div>
            </div>
          </div>

          <div className="px-4 -mt-8 pb-4">
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4">
              <p
                className={`text-2xl font-bold font-mono tabular-nums ${
                  isGive ? 'text-[#0E8A3E]' : 'text-[#C62828]'
                }`}
              >
                {formatRs(selectedParty.balance, profile.currency)}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                {isGive ? 'You will give' : 'You will get'}
              </p>
            </div>

            {/* 3 Quick Action Cards */}
            <div className="grid grid-cols-3 gap-2 mt-3">
              <button
                type="button"
                onClick={exportPartyPdf}
                className="p-2.5 rounded-2xl bg-slate-50 hover:bg-slate-100 border border-slate-200/80 flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <FileDown className="w-5 h-5 text-[#F59E0B]" />
                <span className="text-xs font-medium text-slate-800">PDF Report</span>
              </button>
              <button
                type="button"
                onClick={() => openPartySettings(selectedParty)}
                className="p-2.5 rounded-2xl bg-slate-50 hover:bg-slate-100 border border-slate-200/80 flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <CalendarPlus className="w-5 h-5 text-[#F59E0B]" />
                <span className="text-xs font-medium text-slate-800">Set Date</span>
              </button>
              <button
                type="button"
                onClick={() => void handleCopyReminder(selectedParty)}
                className="p-2.5 rounded-2xl bg-slate-50 hover:bg-slate-100 border border-slate-200/80 flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                {copiedReminder ? (
                  <Check className="w-5 h-5 text-[#0E8A3E]" />
                ) : (
                  <MessageCircle className="w-5 h-5 text-[#0E8A3E]" />
                )}
                <span className="text-xs font-medium text-slate-800">
                  {copiedReminder ? 'Copied' : 'Reminder'}
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={detailSearch}
            onChange={(e) => setDetailSearch(e.target.value)}
            placeholder="Search entries..."
            className="w-full h-11 pl-10 pr-4 text-sm bg-white border border-slate-200 rounded-2xl focus:outline-none focus:border-[#EE5A24]"
          />
        </div>

        {/* Entries Table Header + Rows matching Screenshot 5 */}
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="grid grid-cols-12 px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500">
            <div className="col-span-6">Entries</div>
            <div className="col-span-3 text-right">You Gave</div>
            <div className="col-span-3 text-right">You Got</div>
          </div>

          {partyLedgerRows.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-900">No entries yet</p>
              <p className="text-xs text-slate-500">
                Tap You Gave or You Got below to record your first entry with {selectedParty.name}.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {partyLedgerRows.map((tx) => {
                const balPositive = tx.running_balance >= 0;
                const isConfirming = confirmDeleteTxId === tx.id;
                const canEdit = tx.source_type !== 'BILL' || Boolean(tx.bill_id);
                return (
                  <div key={tx.id} className="grid grid-cols-12 items-stretch">
                    <div className="col-span-6 p-3.5 space-y-1.5">
                      <p className="text-[11px] text-slate-500">
                        {formatKhataDate(tx.tx_date)} · {tx.tx_time}
                      </p>
                      <p className="text-sm font-semibold text-slate-900 leading-snug">
                        {tx.memo}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        <span>
                          {tx.source_type === 'BILL'
                            ? 'Bill'
                            : tx.source_type === 'NEW_ENTRY'
                              ? tx.source_ref || 'New Entry'
                              : 'Entry'}
                        </span>
                        {tx.item_count ? (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span>{tx.item_count} {tx.item_count === 1 ? 'Item' : 'Items'}</span>
                          </>
                        ) : null}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <p
                          className={`inline-block px-1.5 py-0.5 rounded text-[11px] font-mono tabular-nums font-medium ${
                            balPositive
                              ? 'bg-emerald-50 text-[#0E8A3E]'
                              : 'bg-red-50 text-[#C62828]'
                          }`}
                        >
                          Bal. {formatRs(tx.running_balance, profile.currency)}
                        </p>

                        <div className="inline-flex items-center gap-1 no-print">
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openEditTxModal(tx)}
                              title={tx.source_type === 'BILL' ? 'Edit Bill' : 'Edit Entry'}
                              className="h-6 px-2 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" />
                              Edit
                            </button>
                          )}
                          {isConfirming ? (
                            <>
                              <button
                                type="button"
                                disabled={deletingTxId === tx.id}
                                onClick={() => void handleConfirmDeleteTx(tx.id)}
                                className="h-6 px-2 rounded-md bg-red-600 text-white text-[10px] font-bold cursor-pointer"
                              >
                                {deletingTxId === tx.id ? '...' : 'Delete'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteTxId(null)}
                                className="h-6 px-1.5 rounded-md text-slate-500 text-[10px] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteTxId(tx.id)}
                              title="Remove Entry"
                              className="h-6 w-6 rounded-md bg-red-50 hover:bg-red-100 text-[#C62828] flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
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

        {/* Sticky Bottom Dual CTA Bar matching Screenshot 5 */}
        <div className="fixed lg:static bottom-0 left-0 right-0 z-30 p-3 lg:p-0 bg-white/95 lg:bg-transparent backdrop-blur-md border-t lg:border-t-0 border-slate-200 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => onOpenChoiceSheet(selectedParty, 'GAVE')}
            className="h-12 rounded-full bg-[#C62828] hover:bg-[#A61E1E] text-white font-bold text-sm tracking-wide shadow-md active:scale-[0.98] transition-all cursor-pointer"
          >
            YOU GAVE {profile.currency}
          </button>
          <button
            type="button"
            onClick={() => onOpenChoiceSheet(selectedParty, 'GOT')}
            className="h-12 rounded-full bg-[#0E8A3E] hover:bg-[#0B7132] text-white font-bold text-sm tracking-wide shadow-md active:scale-[0.98] transition-all cursor-pointer"
          >
            YOU GOT {profile.currency}
          </button>
        </div>

        {/* Party Settings / Set Date Modal */}
        {settingsOpen && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
            onClick={() => setSettingsOpen(false)}
          >
            <form
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleSaveSettings}
              className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
            >
              <div className="khata-gradient text-white px-5 py-4 flex items-center justify-between">
                <h3 className="text-base font-bold font-display">Party Settings & Due Date</h3>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Category</label>
                  <select
                    value={editType}
                    onChange={(e) => setEditType(e.target.value as PartyType)}
                    className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-xl"
                  >
                    {ALL_PARTY_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {PARTY_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Party Name</label>
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    required
                    className="w-full h-10 px-3 text-sm border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Phone Number</label>
                  <input
                    type="text"
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Payment Due Date</label>
                  <input
                    type="date"
                    value={editDueDate}
                    onChange={(e) => setEditDueDate(e.target.value)}
                    className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Notes</label>
                  <input
                    type="text"
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    className="w-full h-10 px-3 text-sm border border-slate-300 rounded-xl"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDeletePartyError(null);
                      setPartyToDelete(selectedParty);
                    }}
                    className="h-10 px-3.5 rounded-xl text-xs font-bold text-[#C62828] bg-red-50 hover:bg-red-100 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete Party
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSettingsOpen(false)}
                      className="h-10 px-4 rounded-xl text-xs font-semibold text-slate-600 bg-slate-100 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="h-10 px-5 rounded-xl text-xs font-bold text-white khata-gradient cursor-pointer"
                    >
                      Save Settings
                    </button>
                  </div>
                </div>
              </div>
            </form>
          </div>
        )}

        {/* Delete Party Confirmation Modal (Detail View) */}
        {partyToDelete && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4"
            onClick={() => !deletingParty && setPartyToDelete(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
            >
              <div className="bg-[#C62828] text-white px-5 py-4 flex items-center justify-between">
                <h3 className="text-base font-bold font-display">Delete Party?</h3>
                <button
                  type="button"
                  disabled={deletingParty}
                  onClick={() => setPartyToDelete(null)}
                  className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 space-y-3.5">
                <p className="text-sm text-slate-700 leading-relaxed">
                  Are you sure you want to permanently delete{' '}
                  <span className="font-bold text-slate-900">{partyToDelete.name}</span>? This will also remove all ledger entries and bills linked to this party.
                </p>
                {deletePartyError && <p className="text-xs text-red-700">{deletePartyError}</p>}
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={deletingParty}
                    onClick={() => setPartyToDelete(null)}
                    className="h-10 px-4 rounded-xl text-xs font-semibold text-slate-600 bg-slate-100 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={deletingParty}
                    onClick={() => void handleConfirmDeleteParty()}
                    className="h-10 px-5 rounded-xl text-xs font-bold text-white bg-[#C62828] hover:bg-[#A61E1E] cursor-pointer disabled:opacity-50"
                  >
                    {deletingParty ? 'Deleting...' : 'Delete Party'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Edit Entry Modal */}
        {editingTx && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
            onClick={() => setEditingTx(null)}
          >
            <form
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleSaveTxEdit}
              className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
            >
              <div className="khata-gradient text-white px-5 py-4 flex items-center justify-between">
                <h3 className="text-base font-bold font-display">Edit Entry</h3>
                <button
                  type="button"
                  onClick={() => setEditingTx(null)}
                  className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 space-y-3.5">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setTxEditDir('GAVE')}
                    className={`h-10 rounded-xl text-xs font-bold border cursor-pointer ${
                      txEditDir === 'GAVE'
                        ? 'bg-[#C62828] border-[#C62828] text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-700'
                    }`}
                  >
                    You Gave (Debit)
                  </button>
                  <button
                    type="button"
                    onClick={() => setTxEditDir('GOT')}
                    className={`h-10 rounded-xl text-xs font-bold border cursor-pointer ${
                      txEditDir === 'GOT'
                        ? 'bg-[#0E8A3E] border-[#0E8A3E] text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-700'
                    }`}
                  >
                    You Got (Credit)
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Amount ({profile.currency})
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="0.01"
                      value={txEditAmt}
                      onChange={(e) => setTxEditAmt(e.target.value)}
                      required
                      className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Date</label>
                    <input
                      type="date"
                      value={txEditDate}
                      onChange={(e) => setTxEditDate(e.target.value)}
                      required
                      className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-xl"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Details / Memo</label>
                  <input
                    type="text"
                    value={txEditMemo}
                    onChange={(e) => setTxEditMemo(e.target.value)}
                    className="w-full h-10 px-3 text-sm border border-slate-300 rounded-xl"
                  />
                </div>

                {txError && <p className="text-xs text-red-700">{txError}</p>}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditingTx(null)}
                    className="h-10 px-4 rounded-xl text-xs font-semibold text-slate-600 bg-slate-100 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={txSaving}
                    className="h-10 px-5 rounded-xl text-xs font-bold text-white khata-gradient cursor-pointer disabled:opacity-50"
                  >
                    {txSaving ? 'Saving...' : 'Update Entry'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  // ---------- PARTY LIST (Screenshot 6) ----------
  const exportPartiesPdf = () => {
    const tabLabel =
      PARTY_TABS.find((t) => t.id === activeTab)?.label ?? 'All Parties';
    downloadPartiesListPdf(profile, filteredParties, tabLabel);
  };

  return (
    <div className="space-y-4 pb-36 lg:pb-24">
      <div className="rounded-2xl overflow-hidden bg-white border border-slate-200 shadow-xs">
        <div className="khata-gradient text-white px-4 pt-4 pb-12">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onBackHome}
                aria-label="Back to Home"
                className="w-10 h-10 -ml-1 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <h2 className="text-xl font-bold font-display">Party</h2>
            </div>

            <button
              type="button"
              onClick={onOpenAllTransactions}
              className="h-9 px-4 rounded-full bg-slate-900/90 hover:bg-slate-900 text-white font-bold text-xs tracking-wide cursor-pointer whitespace-nowrap shrink-0"
            >
              COLLECTION
            </button>
          </div>

          <div className="mt-4 flex items-center gap-6 overflow-x-auto text-sm font-medium">
            {PARTY_TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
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

        {/* Floating Summary Card matching Screenshot 6 */}
        <div className="px-4 -mt-8 pb-4">
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4">
            <div className="flex items-center justify-between mb-2">
              <button
                type="button"
                onClick={() => setHideBalance((v) => !v)}
                className="text-xs font-semibold text-[#D9381E] hover:underline cursor-pointer"
              >
                {hideBalance ? 'Show Balance' : 'Hide Balance'}
              </button>
            </div>
            <div className="flex items-center justify-between gap-3">
              <div className="flex-1 text-center border-r border-slate-200 pr-2">
                <p className="text-lg sm:text-xl font-bold font-mono tabular-nums text-[#0E8A3E]">
                  {hideBalance ? 'Rs ••••••' : formatRs(totals.willGive, profile.currency)}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">You will give</p>
              </div>
              <div className="flex-1 text-center pl-2">
                <p className="text-lg sm:text-xl font-bold font-mono tabular-nums text-[#C62828]">
                  {hideBalance ? 'Rs ••••••' : formatRs(totals.willGet, profile.currency)}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">You will get</p>
              </div>
              <button
                type="button"
                onClick={onOpenAllTransactions}
                aria-label="Open All Transactions"
                className="w-9 h-9 rounded-full flex items-center justify-center text-[#D9381E] hover:bg-orange-50 cursor-pointer shrink-0"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Search + Filter + PDF Row */}
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${filteredParties.length} ${PARTY_TABS.find((t) => t.id === activeTab)?.label ?? 'Parties'}...`}
              className="w-full h-11 pl-10 pr-4 text-sm bg-white border border-slate-200 rounded-2xl focus:outline-none focus:border-[#EE5A24]"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowFilterBar((v) => !v)}
            aria-label="Filter balance"
            className={`w-11 h-11 rounded-2xl border flex items-center justify-center cursor-pointer shrink-0 ${
              balanceFilter !== 'ALL'
                ? 'bg-orange-50 border-[#EE5A24] text-[#D9381E]'
                : 'bg-white border-slate-200 text-[#D9381E] hover:bg-slate-50'
            }`}
          >
            <Filter className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={exportPartiesPdf}
            aria-label="Download party balances PDF"
            title="Download PDF Report"
            className="w-11 h-11 rounded-2xl bg-white border border-slate-200 text-[#D9381E] hover:bg-slate-50 flex items-center justify-center cursor-pointer shrink-0"
          >
            <Download className="w-4 h-4" />
          </button>
        </div>

        {showFilterBar && (
          <div className="flex items-center gap-1.5 p-1 bg-white border border-slate-200 rounded-xl w-fit">
            {[
              { id: 'ALL', label: 'All Balances' },
              { id: 'GIVE', label: "You'll Give" },
              { id: 'GET', label: "You'll Get" },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setBalanceFilter(f.id as 'ALL' | 'GIVE' | 'GET')}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer ${
                  balanceFilter === f.id
                    ? 'bg-[#EE5A24] text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Party List Rows matching Screenshot 6 */}
      <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
        {filteredParties.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-900">No parties found</p>
            <p className="text-xs text-slate-500">Add a customer, supplier, or bank account to start tracking balances.</p>
          </div>
        ) : (
          filteredParties.map((p) => {
            const isGive = p.balance >= 0;
            return (
              <div
                key={p.id}
                className="flex items-center justify-between gap-2 px-4 py-3.5 hover:bg-slate-50 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onSelectParty(p.id)}
                  className="flex-1 min-w-0 flex items-center justify-between gap-3 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-full bg-slate-100 text-[#D9381E] font-bold text-sm flex items-center justify-center shrink-0">
                      {getInitials(p.name)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="text-sm font-semibold text-slate-900 truncate">{p.name}</p>
                        <span className="px-1.5 py-0.5 rounded bg-orange-50 text-[10px] font-semibold text-[#D9381E] shrink-0">
                          {PARTY_TYPE_LABELS[p.party_type]}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 truncate mt-0.5">{p.last_activity}</p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p
                      className={`text-sm font-bold font-mono tabular-nums ${
                        isGive ? 'text-[#0E8A3E]' : 'text-[#C62828]'
                      }`}
                    >
                      {hideBalance ? 'Rs ••••' : formatRs(p.balance, profile.currency)}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {isGive ? "You'll Give" : "You'll Get"}
                    </p>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDeletePartyError(null);
                    setPartyToDelete(p);
                  }}
                  aria-label={`Delete ${p.name}`}
                  title="Delete Party"
                  className="w-9 h-9 rounded-xl bg-red-50 hover:bg-red-100 text-[#C62828] flex items-center justify-center shrink-0 cursor-pointer no-print"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            );
          })
        )}
      </div>

      {/* Fixed Add Customer / Party CTA (Always accessible while scrolling) */}
      <button
        type="button"
        onClick={() => {
          setNewType(activeTab === 'ALL' ? 'CUSTOMER' : activeTab);
          setAddModalOpen(true);
        }}
        className="fixed bottom-20 right-3 lg:bottom-6 lg:right-24 z-30 h-12 px-5 rounded-full khata-gradient text-white font-bold text-xs tracking-wide shadow-lg shadow-orange-600/30 inline-flex items-center gap-2 hover:brightness-95 active:scale-95 transition-all cursor-pointer no-print"
      >
        <UserPlus className="w-4 h-4" />
        ADD {activeTab === 'ALL' ? 'PARTY' : PARTY_TYPE_LABELS[activeTab].toUpperCase()}
      </button>

      {/* Add Party Modal */}
      {addModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setAddModalOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleAddPartySubmit}
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
          >
            <div className="khata-gradient text-white px-5 py-4 flex items-center justify-between">
              <h3 className="text-base font-bold font-display">Add New Party</h3>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">Party Category</label>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_PARTY_TYPES.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setNewType(t)}
                      className={`px-3 h-9 rounded-xl text-xs font-semibold border cursor-pointer ${
                        newType === t
                          ? 'bg-[#EE5A24] border-[#EE5A24] text-white'
                          : 'bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      {PARTY_TYPE_LABELS[t]}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Name</label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Bilal Electronics"
                  required
                  className="w-full h-10 px-3 text-sm border border-slate-300 rounded-xl"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Phone (Optional)</label>
                <input
                  type="text"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="0300-1234567"
                  className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-xl"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Opening Balance
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={newOpeningBal}
                    onChange={(e) => setNewOpeningBal(e.target.value)}
                    placeholder="0"
                    className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Direction</label>
                  <select
                    value={newOpeningDir}
                    onChange={(e) => setNewOpeningDir(e.target.value as 'GOT' | 'GAVE')}
                    className="w-full h-10 px-2.5 text-xs bg-white border border-slate-300 rounded-xl"
                  >
                    <option value="GOT">You Got (Give)</option>
                    <option value="GAVE">You Gave (Get)</option>
                  </select>
                </div>
              </div>

              {partyError && <p className="text-xs text-red-700">{partyError}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddModalOpen(false)}
                  className="h-10 px-4 rounded-xl text-xs font-semibold text-slate-600 bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingParty}
                  className="h-10 px-6 rounded-xl text-xs font-bold text-white khata-gradient cursor-pointer disabled:opacity-50"
                >
                  {savingParty ? 'Saving...' : 'Add Party'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Delete Party Confirmation Modal (List View) */}
      {partyToDelete && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4"
          onClick={() => !deletingParty && setPartyToDelete(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
          >
            <div className="bg-[#C62828] text-white px-5 py-4 flex items-center justify-between">
              <h3 className="text-base font-bold font-display">Delete Party?</h3>
              <button
                type="button"
                disabled={deletingParty}
                onClick={() => setPartyToDelete(null)}
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3.5">
              <p className="text-sm text-slate-700 leading-relaxed">
                Are you sure you want to permanently delete{' '}
                <span className="font-bold text-slate-900">{partyToDelete.name}</span>? This will also remove all ledger entries and bills linked to this party.
              </p>
              {deletePartyError && <p className="text-xs text-red-700">{deletePartyError}</p>}
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={deletingParty}
                  onClick={() => setPartyToDelete(null)}
                  className="h-10 px-4 rounded-xl text-xs font-semibold text-slate-600 bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deletingParty}
                  onClick={() => void handleConfirmDeleteParty()}
                  className="h-10 px-5 rounded-xl text-xs font-bold text-white bg-[#C62828] hover:bg-[#A61E1E] cursor-pointer disabled:opacity-50"
                >
                  {deletingParty ? 'Deleting...' : 'Delete Party'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
