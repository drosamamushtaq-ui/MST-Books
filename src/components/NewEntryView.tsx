import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Plus,
  RotateCcw,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  AccountBalance,
  BatchPartyEntryPayload,
  BusinessProfile,
  PartySummary,
  PartyTransaction,
  PartyType,
} from '../types/accounting.ts';
import { formatKhataDate, formatMoney, formatRs } from '../utils/format.ts';

interface NewEntryRow {
  uid: string;
  partyId: string;
  memo: string;
  debit: string;
  credit: string;
}

interface NewEntryViewProps {
  profile: BusinessProfile;
  parties: PartySummary[];
  accounts: AccountBalance[];
  partyTransactions: PartyTransaction[];
  onBackHome: () => void;
  onSelectParty: (partyId: number) => void;
  onOpenAllTransactions: () => void;
  onSaveBatch: (
    payload: BatchPartyEntryPayload,
  ) => Promise<{ batch_ref: string; count: number }>;
  onCreateParty: (payload: {
    name: string;
    phone?: string;
    party_type: PartyType;
    opening_balance?: number;
    opening_direction?: 'GAVE' | 'GOT';
  }) => Promise<PartySummary>;
}

function makeEmptyRow(index: number): NewEntryRow {
  return {
    uid: `row-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
    partyId: '',
    memo: '',
    debit: '',
    credit: '',
  };
}

export const NewEntryView: React.FC<NewEntryViewProps> = ({
  profile,
  parties,
  accounts,
  partyTransactions,
  onBackHome,
  onSelectParty,
  onOpenAllTransactions,
  onSaveBatch,
  onCreateParty,
}) => {
  const [txDate, setTxDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [reference, setReference] = useState('');
  const [counterAccount, setCounterAccount] = useState('');
  const [rows, setRows] = useState<NewEntryRow[]>([
    makeEmptyRow(1),
    makeEmptyRow(2),
    makeEmptyRow(3),
  ]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successInfo, setSuccessInfo] = useState<{ batchRef: string; count: number } | null>(null);

  // Quick Add Party Modal
  const [addPartyOpen, setAddPartyOpen] = useState(false);
  const [targetRowUid, setTargetRowUid] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newType, setNewType] = useState<PartyType>('CUSTOMER');
  const [creatingParty, setCreatingParty] = useState(false);
  const [partyError, setPartyError] = useState<string | null>(null);

  const partyMap = useMemo(() => {
    const map = new Map<number, PartySummary>();
    for (const p of parties) map.set(p.id, p);
    return map;
  }, [parties]);

  const groupedParties = useMemo(() => {
    return {
      CUSTOMER: parties.filter((p) => p.party_type === 'CUSTOMER'),
      SUPPLIER: parties.filter((p) => p.party_type === 'SUPPLIER'),
      BANK: parties.filter((p) => p.party_type === 'BANK'),
    };
  }, [parties]);

  const totals = useMemo(() => {
    let totalDebit = 0;
    let totalCredit = 0;
    let validCount = 0;

    for (const row of rows) {
      const dr = Number(row.debit || 0);
      const cr = Number(row.credit || 0);
      if (Number.isFinite(dr) && dr > 0) totalDebit += dr;
      if (Number.isFinite(cr) && cr > 0) totalCredit += cr;
      if (row.partyId && ((Number.isFinite(dr) && dr > 0) || (Number.isFinite(cr) && cr > 0))) {
        validCount++;
      }
    }

    const diff = totalCredit - totalDebit;
    return {
      totalDebit: Number(totalDebit.toFixed(2)),
      totalCredit: Number(totalCredit.toFixed(2)),
      diff: Number(diff.toFixed(2)),
      validCount,
    };
  }, [rows]);

  const recentEntries = useMemo(() => {
    const batchRows = partyTransactions.filter((t) => t.source_type === 'NEW_ENTRY');
    return (batchRows.length > 0 ? batchRows : partyTransactions).slice(0, 8);
  }, [partyTransactions]);

  const updateRow = (uid: string, patch: Partial<NewEntryRow>) => {
    setError(null);
    setSuccessInfo(null);
    setRows((prev) =>
      prev.map((row) => {
        if (row.uid !== uid) return row;
        const next = { ...row, ...patch };
        if (patch.debit !== undefined && patch.debit !== '') {
          next.credit = '';
        }
        if (patch.credit !== undefined && patch.credit !== '') {
          next.debit = '';
        }
        return next;
      }),
    );
  };

  const addRows = (count: number) => {
    setRows((prev) => [
      ...prev,
      ...Array.from({ length: count }, (_, i) => makeEmptyRow(prev.length + i + 1)),
    ]);
  };

  const removeRow = (uid: string) => {
    setRows((prev) => {
      if (prev.length <= 1) {
        return [makeEmptyRow(1)];
      }
      return prev.filter((r) => r.uid !== uid);
    });
  };

  const resetForm = () => {
    setReference('');
    setRows([makeEmptyRow(1), makeEmptyRow(2), makeEmptyRow(3)]);
    setError(null);
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);
    setSuccessInfo(null);

    const preparedRows: BatchPartyEntryPayload['rows'] = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const dr = Number(row.debit || 0);
      const cr = Number(row.credit || 0);
      const hasParty = Boolean(row.partyId);
      const hasAmount = (Number.isFinite(dr) && dr > 0) || (Number.isFinite(cr) && cr > 0);
      const hasMemo = Boolean(row.memo.trim());

      // Skip completely blank lines
      if (!hasParty && !hasAmount && !hasMemo) continue;

      if (!hasParty) {
        setError(`Row ${i + 1}: Select a party account.`);
        return;
      }
      if (!hasAmount) {
        const pName = partyMap.get(Number(row.partyId))?.name || 'selected party';
        setError(`Row ${i + 1} (${pName}): Enter a Debit or Credit amount greater than zero.`);
        return;
      }

      preparedRows.push({
        party_id: Number(row.partyId),
        direction: dr > 0 ? 'GAVE' : 'GOT',
        amount: dr > 0 ? dr : cr,
        memo: row.memo.trim() || undefined,
      });
    }

    if (preparedRows.length === 0) {
      setError('Enter at least one party row with an amount before saving.');
      return;
    }

    setSaving(true);
    try {
      const res = await onSaveBatch({
        tx_date: txDate,
        reference: reference.trim() || undefined,
        counter_account_code: counterAccount || undefined,
        rows: preparedRows,
      });
      setSuccessInfo({ batchRef: res.batch_ref, count: res.count });
      setReference('');
      setRows([makeEmptyRow(1), makeEmptyRow(2), makeEmptyRow(3)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save entries.');
    } finally {
      setSaving(false);
    }
  };

  const openQuickPartyModal = (rowUid: string | null = null) => {
    setTargetRowUid(rowUid);
    setNewName('');
    setNewPhone('');
    setNewType('CUSTOMER');
    setPartyError(null);
    setAddPartyOpen(true);
  };

  const handleQuickCreateParty = async (e: React.FormEvent) => {
    e.preventDefault();
    setPartyError(null);
    if (!newName.trim()) {
      setPartyError('Party name is required.');
      return;
    }
    setCreatingParty(true);
    try {
      const created = await onCreateParty({
        name: newName.trim(),
        phone: newPhone.trim(),
        party_type: newType,
      });
      setAddPartyOpen(false);
      setRows((prev) => {
        if (targetRowUid) {
          return prev.map((r) =>
            r.uid === targetRowUid ? { ...r, partyId: String(created.id) } : r,
          );
        }
        const firstEmpty = prev.find((r) => !r.partyId);
        if (firstEmpty) {
          return prev.map((r) =>
            r.uid === firstEmpty.uid ? { ...r, partyId: String(created.id) } : r,
          );
        }
        return [
          ...prev,
          { ...makeEmptyRow(prev.length + 1), partyId: String(created.id) },
        ];
      });
    } catch (err) {
      setPartyError(err instanceof Error ? err.message : 'Failed to create party.');
    } finally {
      setCreatingParty(false);
    }
  };

  const renderBalancePreview = (row: NewEntryRow) => {
    if (!row.partyId) return null;
    const party = partyMap.get(Number(row.partyId));
    if (!party) return null;

    const dr = Number(row.debit || 0);
    const cr = Number(row.credit || 0);
    const hasAmt = (Number.isFinite(dr) && dr > 0) || (Number.isFinite(cr) && cr > 0);
    const nextBal =
      dr > 0 ? party.balance - dr : cr > 0 ? party.balance + cr : party.balance;

    return (
      <p className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums truncate">
        <span>
          {party.party_type.charAt(0) + party.party_type.slice(1).toLowerCase()}
        </span>
        <span aria-hidden="true"> · </span>
        <span>
          Bal: {formatRs(party.balance, profile.currency)}{' '}
          {party.balance >= 0 ? 'Give' : 'Get'}
        </span>
        {hasAmt && (
          <>
            <span aria-hidden="true"> → </span>
            <span className={nextBal >= 0 ? 'text-[#0E8A3E] font-semibold' : 'text-[#C62828] font-semibold'}>
              {formatRs(nextBal, profile.currency)} {nextBal >= 0 ? 'Give' : 'Get'}
            </span>
          </>
        )}
      </p>
    );
  };

  const renderPartyOptions = () => (
    <>
      <option value="">Select party account...</option>
      {groupedParties.CUSTOMER.length > 0 && (
        <optgroup label="Customers">
          {groupedParties.CUSTOMER.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({formatRs(p.balance, profile.currency)} {p.balance >= 0 ? 'Give' : 'Get'})
            </option>
          ))}
        </optgroup>
      )}
      {groupedParties.SUPPLIER.length > 0 && (
        <optgroup label="Suppliers">
          {groupedParties.SUPPLIER.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({formatRs(p.balance, profile.currency)} {p.balance >= 0 ? 'Give' : 'Get'})
            </option>
          ))}
        </optgroup>
      )}
      {groupedParties.BANK.length > 0 && (
        <optgroup label="Banks">
          {groupedParties.BANK.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({formatRs(p.balance, profile.currency)} {p.balance >= 0 ? 'Give' : 'Get'})
            </option>
          ))}
        </optgroup>
      )}
    </>
  );

  return (
    <div className="space-y-4 pb-24 lg:pb-6">
      {/* Header + Batch Info Card matching DigiKhata UI */}
      <div className="rounded-2xl overflow-hidden bg-white border border-slate-200 shadow-xs">
        <div className="khata-gradient text-white px-4 pt-4 pb-10">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={onBackHome}
                aria-label="Back to Home"
                className="w-11 h-11 -ml-1 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <h2 className="text-xl font-bold font-display truncate">New Entry</h2>
                <p className="text-xs text-white/85 truncate">
                  Party accounts list · Debit (You Gave) & Credit (You Got)
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => openQuickPartyModal(null)}
              className="h-10 px-3.5 rounded-full bg-white/20 hover:bg-white/30 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-4 h-4" />
              New Party
            </button>
          </div>
        </div>

        {/* Floating Voucher Header Controls */}
        <div className="px-4 -mt-6 pb-4">
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-3.5 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block">
              <span className="text-[11px] font-medium text-slate-500 flex items-center gap-1 mb-1">
                <Calendar className="w-3.5 h-3.5 text-[#D9381E]" />
                Entry Date
              </span>
              <input
                type="date"
                value={txDate}
                onChange={(e) => setTxDate(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#EE5A24]"
              />
            </label>

            <label className="block">
              <span className="block text-[11px] font-medium text-slate-500 mb-1">
                Voucher / Ref No.
              </span>
              <input
                type="text"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="Auto (e.g. NE-0001)"
                className="w-full h-10 px-3 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#EE5A24]"
              />
            </label>

            <label className="block">
              <span className="block text-[11px] font-medium text-slate-500 mb-1">
                Settlement / Offset Account
              </span>
              <select
                value={counterAccount}
                onChange={(e) => setCounterAccount(e.target.value)}
                className="w-full h-10 px-3 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#EE5A24]"
              >
                <option value="">Auto (Smart Default)</option>
                {accounts.map((acc) => (
                  <option key={acc.code} value={acc.code}>
                    {acc.code} — {acc.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      </div>

      {/* Feedback Messages */}
      {error && (
        <div className="px-4 py-3 rounded-2xl bg-red-50 border border-red-200 text-xs sm:text-sm font-medium text-red-800">
          {error}
        </div>
      )}

      {successInfo && (
        <div className="px-4 py-3 rounded-2xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-emerald-900">
          <div className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 text-[#0E8A3E] shrink-0" />
            <span>
              Saved {successInfo.count} party {successInfo.count === 1 ? 'entry' : 'entries'} under{' '}
              <span className="font-mono font-bold">{successInfo.batchRef}</span>.
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenAllTransactions}
            className="text-xs font-bold text-[#0E8A3E] hover:underline cursor-pointer whitespace-nowrap"
          >
            View All Entries
          </button>
        </div>
      )}

      {/* List-Manner Debit & Credit Entry Sheet */}
      <form
        onSubmit={handleSave}
        className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs"
      >
        {/* Desktop Table Header */}
        <div className="hidden md:grid md:grid-cols-12 gap-2 px-4 py-3 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 items-center">
          <div className="col-span-1 text-center">#</div>
          <div className="col-span-4">Party Account</div>
          <div className="col-span-3">Details / Note</div>
          <div className="col-span-2 text-right text-[#C62828]">Debit (You Gave)</div>
          <div className="col-span-2 text-right text-[#0E8A3E]">Credit (You Got)</div>
        </div>

        {/* Rows List */}
        <div className="divide-y divide-slate-200">
          {rows.map((row, index) => {
            const hasDebit = Number(row.debit || 0) > 0;
            const hasCredit = Number(row.credit || 0) > 0;

            return (
              <div key={row.uid} className="p-3.5 md:px-4 md:py-3">
                {/* Desktop Row Layout */}
                <div className="hidden md:grid md:grid-cols-12 gap-2.5 items-start">
                  <div className="col-span-1 pt-2.5 flex flex-col items-center gap-1">
                    <span className="text-xs font-mono font-semibold text-slate-500">
                      {index + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeRow(row.uid)}
                      aria-label={`Remove row ${index + 1}`}
                      title="Remove row"
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="col-span-4 min-w-0">
                    <select
                      value={row.partyId}
                      onChange={(e) => updateRow(row.uid, { partyId: e.target.value })}
                      aria-label={`Party account for row ${index + 1}`}
                      className="w-full h-10 px-2.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#EE5A24]"
                    >
                      {renderPartyOptions()}
                    </select>
                    {renderBalancePreview(row)}
                  </div>

                  <div className="col-span-3">
                    <input
                      type="text"
                      value={row.memo}
                      onChange={(e) => updateRow(row.uid, { memo: e.target.value })}
                      placeholder="Narration / Bill # / Note"
                      className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#EE5A24]"
                    />
                  </div>

                  <div className="col-span-2">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={row.debit}
                      onChange={(e) => updateRow(row.uid, { debit: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && index === rows.length - 1) {
                          e.preventDefault();
                          addRows(1);
                        }
                      }}
                      placeholder="0"
                      aria-label={`Debit amount for row ${index + 1}`}
                      className={`w-full h-10 px-3 text-right text-sm font-mono tabular-nums font-semibold rounded-xl border focus:outline-none ${
                        hasDebit
                          ? 'bg-[#FFF5F6] border-[#C62828]/50 text-[#C62828]'
                          : 'bg-white border-slate-300 text-slate-900 focus:border-[#C62828]'
                      }`}
                    />
                  </div>

                  <div className="col-span-2">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={row.credit}
                      onChange={(e) => updateRow(row.uid, { credit: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && index === rows.length - 1) {
                          e.preventDefault();
                          addRows(1);
                        }
                      }}
                      placeholder="0"
                      aria-label={`Credit amount for row ${index + 1}`}
                      className={`w-full h-10 px-3 text-right text-sm font-mono tabular-nums font-semibold rounded-xl border focus:outline-none ${
                        hasCredit
                          ? 'bg-emerald-50/70 border-[#0E8A3E]/50 text-[#0E8A3E]'
                          : 'bg-white border-slate-300 text-slate-900 focus:border-[#0E8A3E]'
                      }`}
                    />
                  </div>
                </div>

                {/* Mobile Touch-Friendly Row Layout */}
                <div className="md:hidden space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono font-bold text-slate-500">
                      Entry #{index + 1}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openQuickPartyModal(row.uid)}
                        className="h-9 px-2.5 rounded-lg text-xs font-medium text-[#D9381E] hover:bg-orange-50 cursor-pointer"
                      >
                        + Party
                      </button>
                      <button
                        type="button"
                        onClick={() => removeRow(row.uid)}
                        aria-label={`Remove entry ${index + 1}`}
                        className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div>
                    <select
                      value={row.partyId}
                      onChange={(e) => updateRow(row.uid, { partyId: e.target.value })}
                      aria-label={`Party account for entry ${index + 1}`}
                      className="w-full h-11 px-3 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#EE5A24]"
                    >
                      {renderPartyOptions()}
                    </select>
                    {renderBalancePreview(row)}
                  </div>

                  <input
                    type="text"
                    value={row.memo}
                    onChange={(e) => updateRow(row.uid, { memo: e.target.value })}
                    placeholder="Details / Note (optional)"
                    className="w-full h-11 px-3 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#EE5A24]"
                  />

                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="block">
                      <span className="block text-[11px] font-semibold text-[#C62828] mb-1">
                        Debit (You Gave)
                      </span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        inputMode="decimal"
                        value={row.debit}
                        onChange={(e) => updateRow(row.uid, { debit: e.target.value })}
                        placeholder="0"
                        className={`w-full h-11 px-3 text-right text-sm font-mono tabular-nums font-semibold rounded-xl border focus:outline-none ${
                          hasDebit
                            ? 'bg-[#FFF5F6] border-[#C62828] text-[#C62828]'
                            : 'bg-white border-slate-300 text-slate-900'
                        }`}
                      />
                    </label>
                    <label className="block">
                      <span className="block text-[11px] font-semibold text-[#0E8A3E] mb-1">
                        Credit (You Got)
                      </span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        inputMode="decimal"
                        value={row.credit}
                        onChange={(e) => updateRow(row.uid, { credit: e.target.value })}
                        placeholder="0"
                        className={`w-full h-11 px-3 text-right text-sm font-mono tabular-nums font-semibold rounded-xl border focus:outline-none ${
                          hasCredit
                            ? 'bg-emerald-50 border-[#0E8A3E] text-[#0E8A3E]'
                            : 'bg-white border-slate-300 text-slate-900'
                        }`}
                      />
                    </label>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Add Rows Controls */}
        <div className="px-4 py-3 bg-slate-50/70 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => addRows(1)}
              className="h-10 px-3.5 rounded-xl bg-white border border-slate-300 hover:border-[#EE5A24] text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4 text-[#D9381E]" />
              Add Row
            </button>
            <button
              type="button"
              onClick={() => addRows(3)}
              className="h-10 px-3.5 rounded-xl bg-white border border-slate-300 hover:border-[#EE5A24] text-xs font-semibold text-slate-700 cursor-pointer whitespace-nowrap"
            >
              + 3 Rows
            </button>
          </div>

          <button
            type="button"
            onClick={resetForm}
            className="h-10 px-3.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-200/70 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Clear List
          </button>
        </div>

        {/* Totals Summary & Submit Footer */}
        <div className="p-4 bg-white border-t border-slate-200 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80">
            <div>
              <p className="text-[11px] text-slate-500">Entries Ready</p>
              <p className="text-base font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                {totals.validCount}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Total Debit (You Gave)</p>
              <p className="text-base font-bold font-mono tabular-nums text-[#C62828] mt-0.5">
                {formatRs(totals.totalDebit, profile.currency)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Total Credit (You Got)</p>
              <p className="text-base font-bold font-mono tabular-nums text-[#0E8A3E] mt-0.5">
                {formatRs(totals.totalCredit, profile.currency)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">
                {totals.diff === 0
                  ? 'Net Difference'
                  : totals.diff > 0
                    ? 'Net Credit (Got)'
                    : 'Net Debit (Gave)'}
              </p>
              <p
                className={`text-base font-bold font-mono tabular-nums mt-0.5 ${
                  totals.diff === 0
                    ? 'text-slate-900'
                    : totals.diff > 0
                      ? 'text-[#0E8A3E]'
                      : 'text-[#C62828]'
                }`}
              >
                {totals.diff === 0
                  ? `${profile.currency} 0 (Balanced)`
                  : formatRs(totals.diff, profile.currency)}
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <p className="text-xs text-slate-500">
              Each row updates the selected party balance and posts a double-entry ledger record.
            </p>
            <button
              type="submit"
              disabled={saving || totals.validCount === 0}
              className="h-12 px-7 rounded-full khata-gradient text-white font-bold text-sm tracking-wide shadow-md hover:brightness-95 active:scale-[0.99] transition-all cursor-pointer disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              {saving
                ? 'SAVING ENTRIES...'
                : `SAVE ${totals.validCount > 0 ? totals.validCount : ''} ${totals.validCount === 1 ? 'ENTRY' : 'ENTRIES'}`.trim()}
            </button>
          </div>
        </div>
      </form>

      {/* Recent Party Entries Feed */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">Recent Party Entries</h3>
          <button
            type="button"
            onClick={onOpenAllTransactions}
            className="text-xs font-semibold text-[#D9381E] hover:underline cursor-pointer"
          >
            See All
          </button>
        </div>

        {recentEntries.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            No party entries recorded yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {recentEntries.map((tx) => (
              <button
                key={tx.id}
                type="button"
                onClick={() => onSelectParty(tx.party_id)}
                className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50 text-left transition-colors cursor-pointer"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-semibold text-slate-900 truncate">
                    {tx.party_name}
                  </p>
                  <p className="text-xs text-slate-600 truncate">{tx.memo}</p>
                  <p className="text-[11px] text-slate-400">
                    {formatKhataDate(tx.tx_date)} · {tx.tx_time}
                    {tx.source_ref ? ` · ${tx.source_ref}` : ''}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p
                    className={`text-sm font-bold font-mono tabular-nums ${
                      tx.direction === 'GAVE' ? 'text-[#C62828]' : 'text-[#0E8A3E]'
                    }`}
                  >
                    {tx.direction === 'GAVE' ? 'Dr ' : 'Cr '}
                    {profile.currency} {formatMoney(tx.amount)}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {tx.direction === 'GAVE' ? 'Debit (Gave)' : 'Credit (Got)'}
                  </p>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Quick Add Party Modal */}
      {addPartyOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setAddPartyOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleQuickCreateParty}
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
          >
            <div className="khata-gradient text-white px-5 py-4 flex items-center justify-between">
              <h3 className="text-base font-bold font-display">Add Party Account</h3>
              <button
                type="button"
                onClick={() => setAddPartyOpen(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Account Type
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['CUSTOMER', 'SUPPLIER', 'BANK'] as PartyType[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setNewType(t)}
                      className={`h-10 rounded-xl text-xs font-semibold border cursor-pointer ${
                        newType === t
                          ? 'bg-[#EE5A24] border-[#EE5A24] text-white'
                          : 'bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      {t.charAt(0) + t.slice(1).toLowerCase()}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Party Name
                </label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Hamza Enterprises"
                  required
                  className="w-full h-10 px-3 text-sm border border-slate-300 rounded-xl"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Phone (Optional)
                </label>
                <input
                  type="text"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="0300-1234567"
                  className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-xl"
                />
              </div>

              {partyError && <p className="text-xs text-red-700">{partyError}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddPartyOpen(false)}
                  className="h-10 px-4 rounded-xl text-xs font-semibold text-slate-600 bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingParty}
                  className="h-10 px-5 rounded-xl text-xs font-bold text-white khata-gradient cursor-pointer disabled:opacity-50"
                >
                  {creatingParty ? 'Adding...' : 'Add Party'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
