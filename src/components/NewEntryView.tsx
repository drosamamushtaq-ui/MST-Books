import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Edit3,
  Eye,
  FileText,
  Plus,
  Printer,
  ReceiptText,
  RotateCcw,
  Search,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  BatchPartyEntryPayload,
  BusinessProfile,
  NewEntryDraftState,
  NewEntryRowDraft,
  PartySummary,
  PartyTransaction,
  PartyType,
} from '../types/accounting.ts';
import { formatKhataDate, formatRs } from '../utils/format.ts';
import { downloadNewEntryVoucherPdf } from '../utils/pdfReports.ts';
import { AmountInput } from './AmountInput.tsx';
import { PartyPickerField } from './PartyPickerModal.tsx';

export interface GroupedNewEntryVoucher {
  batchRef: string;
  txDate: string;
  txTime: string;
  maxRowId: number;
  rows: PartyTransaction[];
  totalDebit: number;
  totalCredit: number;
  netCredit: number;
  oldBf: number;
  newBf: number;
  excludedFromBf: boolean;
  partyNames: string[];
}

const OPENING_BF = 17465;

function isExcludedBfVoucher(batchRef: string): boolean {
  return batchRef.trim().toLowerCase() === 'opening capital';
}

interface NewEntryViewProps {
  profile: BusinessProfile;
  parties: PartySummary[];
  partyTransactions: PartyTransaction[];
  draft: NewEntryDraftState;
  onChangeDraft: React.Dispatch<React.SetStateAction<NewEntryDraftState>>;
  onResetDraft: () => void;
  onBackHome: () => void;
  onOpenAllTransactions: () => void;
  onSaveBatch: (
    payload: BatchPartyEntryPayload,
  ) => Promise<{ batch_ref: string; count: number }>;
  onUpdateBatch: (
    originalBatchRef: string,
    payload: BatchPartyEntryPayload,
  ) => Promise<{ batch_ref: string; count: number }>;
  onDeleteBatch: (batchRef: string) => Promise<void>;
  onCreateParty: (payload: {
    name: string;
    phone?: string;
    party_type: PartyType;
    opening_balance?: number;
    opening_direction?: 'GAVE' | 'GOT';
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

const PARTY_TYPE_LABELS: Record<PartyType, string> = {
  CUSTOMER: 'Customer',
  SUPPLIER: 'Supplier',
  BOTH: 'Cust & Sup',
  OTHER: 'Other Person',
  INVESTOR: 'Investor',
  EXPENSE: 'Expense',
  BANK: 'Bank',
};

export function makeEmptyNewEntryRow(index: number): NewEntryRowDraft {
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
  partyTransactions,
  draft,
  onChangeDraft,
  onResetDraft,
  onBackHome,
  onOpenAllTransactions,
  onSaveBatch,
  onUpdateBatch,
  onDeleteBatch,
  onCreateParty,
}) => {
  const [subView, setSubView] = useState<'form' | 'vouchers' | 'view'>('form');
  const [viewingBatchRef, setViewingBatchRef] = useState<string | null>(null);
  const [voucherSearch, setVoucherSearch] = useState('');
  const [confirmDeleteRef, setConfirmDeleteRef] = useState<string | null>(null);
  const [deletingRef, setDeletingRef] = useState<string | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successInfo, setSuccessInfo] = useState<{
    batchRef: string;
    count: number;
    updated?: boolean;
  } | null>(null);

  // Quick Add Party Modal
  const [addPartyOpen, setAddPartyOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newType, setNewType] = useState<PartyType>('CUSTOMER');
  const [creatingParty, setCreatingParty] = useState(false);
  const [partyError, setPartyError] = useState<string | null>(null);

  const formRef = useRef<HTMLFormElement | null>(null);
  const pendingFocusRef = useRef<{
    layout: 'desktop' | 'mobile';
    row: number;
    col: number;
  } | null>(null);

  const partyMap = useMemo(() => {
    const map = new Map<number, PartySummary>();
    for (const p of parties) map.set(p.id, p);
    return map;
  }, [parties]);

  const vouchers = useMemo<GroupedNewEntryVoucher[]>(() => {
    const groups = new Map<string, PartyTransaction[]>();
    for (const tx of partyTransactions) {
      if (tx.source_type !== 'NEW_ENTRY') continue;
      const key = (tx.source_ref || '').trim() || `NE-${tx.tx_date}-${tx.id}`;
      const list = groups.get(key) ?? [];
      list.push(tx);
      groups.set(key, list);
    }

    const chronological: GroupedNewEntryVoucher[] = [];
    for (const [batchRef, groupRows] of groups.entries()) {
      const sortedRows = [...groupRows].sort((a, b) => a.id - b.id);
      let totalDebit = 0;
      let totalCredit = 0;
      const seenNames = new Set<string>();
      for (const r of sortedRows) {
        if (r.direction === 'GAVE') totalDebit += r.amount;
        else totalCredit += r.amount;
        if (r.party_name) seenNames.add(r.party_name);
      }
      const first = sortedRows[0];
      const maxRowId = sortedRows[sortedRows.length - 1]?.id ?? 0;
      const netCredit = Number((totalCredit - totalDebit).toFixed(2));
      chronological.push({
        batchRef,
        txDate: first?.tx_date || '',
        txTime: first?.tx_time || '',
        maxRowId,
        rows: sortedRows,
        totalDebit: Number(totalDebit.toFixed(2)),
        totalCredit: Number(totalCredit.toFixed(2)),
        netCredit,
        oldBf: OPENING_BF,
        newBf: OPENING_BF,
        excludedFromBf: isExcludedBfVoucher(batchRef),
        partyNames: Array.from(seenNames),
      });
    }

    chronological.sort((a, b) => {
      if (a.txDate !== b.txDate) return a.txDate.localeCompare(b.txDate);
      return a.maxRowId - b.maxRowId;
    });

    let runningBf = OPENING_BF;
    for (const v of chronological) {
      v.oldBf = Number(runningBf.toFixed(2));
      if (v.excludedFromBf) {
        v.newBf = v.oldBf;
      } else {
        v.newBf = Number((v.oldBf + v.netCredit).toFixed(2));
        runningBf = v.newBf;
      }
    }

    return [...chronological].reverse();
  }, [partyTransactions]);

  const filteredVouchers = useMemo(() => {
    const q = voucherSearch.trim().toLowerCase();
    if (!q) return vouchers;
    return vouchers.filter(
      (v) =>
        v.batchRef.toLowerCase().includes(q) ||
        v.txDate.includes(q) ||
        v.partyNames.some((n) => n.toLowerCase().includes(q)) ||
        v.rows.some((r) => (r.memo || '').toLowerCase().includes(q)),
    );
  }, [vouchers, voucherSearch]);

  const activeVoucher = useMemo(
    () => (viewingBatchRef ? vouchers.find((v) => v.batchRef === viewingBatchRef) ?? null : null),
    [vouchers, viewingBatchRef],
  );

  const hasUnsavedDraft = useMemo(
    () =>
      Boolean(draft.editingBatchRef) ||
      Boolean(draft.reference.trim()) ||
      draft.rows.some(
        (r) =>
          Boolean(r.partyId) ||
          Boolean(r.memo.trim()) ||
          Boolean(r.debit.trim()) ||
          Boolean(r.credit.trim()),
      ),
    [draft],
  );

  const totals = useMemo(() => {
    let totalDebit = 0;
    let totalCredit = 0;
    let validCount = 0;

    for (const row of draft.rows) {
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
  }, [draft.rows]);

  // Day-wise Old B.F (starts at Opening B.F 17,465; excludes 'Opening Capital' voucher) & New BF
  const formOldBf = useMemo(() => {
    const targetDate = (draft.txDate || '').trim() || new Date().toISOString().slice(0, 10);
    if (draft.editingBatchRef) {
      const orig = vouchers.find((v) => v.batchRef === draft.editingBatchRef);
      if (orig && orig.txDate === targetDate) {
        return orig.oldBf;
      }
      let sum = OPENING_BF;
      for (const v of vouchers) {
        if (v.batchRef === draft.editingBatchRef || v.excludedFromBf) continue;
        if (!v.txDate || v.txDate <= targetDate) {
          sum += v.netCredit;
        }
      }
      return Number(sum.toFixed(2));
    }

    let sum = OPENING_BF;
    for (const v of vouchers) {
      if (v.excludedFromBf) continue;
      if (!v.txDate || v.txDate <= targetDate) {
        sum += v.netCredit;
      }
    }
    return Number(sum.toFixed(2));
  }, [vouchers, draft.txDate, draft.editingBatchRef]);

  const formExcludedFromBf = isExcludedBfVoucher(draft.editingBatchRef || draft.reference);
  const formNewBf = formExcludedFromBf
    ? formOldBf
    : Number((formOldBf + totals.diff).toFixed(2));

  const fmtSignedRs = (val: number) =>
    `${val < 0 ? '-' : ''}${formatRs(val, profile.currency)}`;

  const updateRow = (uid: string, patch: Partial<NewEntryRowDraft>) => {
    setError(null);
    setSuccessInfo(null);
    onChangeDraft((prev) => ({
      ...prev,
      rows: prev.rows.map((row) => {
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
    }));
  };

  const addRows = useCallback((count: number) => {
    onChangeDraft((prev) => ({
      ...prev,
      rows: [
        ...prev.rows,
        ...Array.from({ length: count }, (_, i) => makeEmptyNewEntryRow(prev.rows.length + i + 1)),
      ],
    }));
  }, [onChangeDraft]);

  const focusCell = useCallback(
    (layout: 'desktop' | 'mobile', rowIdx: number, colIdx: number) => {
      const root = formRef.current;
      if (!root) return false;
      const selector = `[data-entry-cell="${layout}-${rowIdx}-${colIdx}"]`;
      const el = root.querySelector<HTMLInputElement>(selector);
      if (!el) return false;
      el.focus();
      if (colIdx !== 0 && el.value) {
        try {
          el.select();
        } catch {
          // Ignore selection errors
        }
      }
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      return true;
    },
    [],
  );

  useEffect(() => {
    const target = pendingFocusRef.current;
    if (!target) return;
    if (target.row < draft.rows.length) {
      pendingFocusRef.current = null;
      requestAnimationFrame(() => {
        focusCell(target.layout, target.row, target.col);
      });
    }
  }, [draft.rows.length, focusCell]);

  const navigateCell = (
    layout: 'desktop' | 'mobile',
    rowIdx: number,
    colIdx: number,
    dir: 'left' | 'right' | 'up' | 'down',
  ) => {
    if (dir === 'left') {
      if (colIdx > 0) focusCell(layout, rowIdx, colIdx - 1);
    } else if (dir === 'right') {
      if (colIdx < 3) focusCell(layout, rowIdx, colIdx + 1);
    } else if (dir === 'up') {
      if (rowIdx > 0) focusCell(layout, rowIdx - 1, colIdx);
    } else if (dir === 'down') {
      if (rowIdx + 1 < draft.rows.length) focusCell(layout, rowIdx + 1, colIdx);
    }
  };

  const advanceToNextRow = (layout: 'desktop' | 'mobile', rowIdx: number) => {
    if (rowIdx + 1 < draft.rows.length) {
      focusCell(layout, rowIdx + 1, 0);
    } else {
      pendingFocusRef.current = { layout, row: rowIdx + 1, col: 0 };
      addRows(1);
    }
  };

  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    layout: 'desktop' | 'mobile',
    rowIdx: number,
    colIdx: 1 | 2 | 3,
    row: NewEntryRowDraft,
  ) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      void handleSave();
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      navigateCell(layout, rowIdx, colIdx, 'up');
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      navigateCell(layout, rowIdx, colIdx, 'down');
      return;
    }

    if (e.key === 'ArrowLeft') {
      if (colIdx === 2 || colIdx === 3) {
        e.preventDefault();
        navigateCell(layout, rowIdx, colIdx, 'left');
        return;
      }
      const el = e.currentTarget;
      const len = el.value.length;
      const start = el.selectionStart ?? 0;
      const end = el.selectionEnd ?? 0;
      const atStart = start === 0 && end === 0;
      const allSelected = len > 0 && start === 0 && end === len;
      if (atStart || allSelected) {
        e.preventDefault();
        navigateCell(layout, rowIdx, colIdx, 'left');
      }
      return;
    }

    if (e.key === 'ArrowRight') {
      if (colIdx === 2 || colIdx === 3) {
        e.preventDefault();
        navigateCell(layout, rowIdx, colIdx, 'right');
        return;
      }
      const el = e.currentTarget;
      const len = el.value.length;
      const start = el.selectionStart ?? 0;
      const end = el.selectionEnd ?? 0;
      const atEnd = start === len && end === len;
      const allSelected = len > 0 && start === 0 && end === len;
      if (atEnd || allSelected) {
        e.preventDefault();
        navigateCell(layout, rowIdx, colIdx, 'right');
      }
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      if (colIdx === 1) {
        focusCell(layout, rowIdx, 2);
      } else if (colIdx === 2) {
        if (Number(row.debit || 0) > 0) {
          advanceToNextRow(layout, rowIdx);
        } else {
          focusCell(layout, rowIdx, 3);
        }
      } else if (colIdx === 3) {
        advanceToNextRow(layout, rowIdx);
      }
    }
  };

  const removeRow = (uid: string) => {
    onChangeDraft((prev) => {
      if (prev.rows.length <= 1) {
        return { ...prev, rows: [makeEmptyNewEntryRow(1)] };
      }
      return { ...prev, rows: prev.rows.filter((r) => r.uid !== uid) };
    });
  };

  const resetForm = () => {
    setError(null);
    setSuccessInfo(null);
    onResetDraft();
  };

  const startEditVoucher = (voucher: GroupedNewEntryVoucher) => {
    setError(null);
    setSuccessInfo(null);
    onChangeDraft({
      txDate: voucher.txDate || new Date().toISOString().slice(0, 10),
      reference: voucher.batchRef,
      editingBatchRef: voucher.batchRef,
      rows: voucher.rows.map((r, i) => ({
        uid: `edit-${r.id}-${i}-${Date.now()}`,
        partyId: String(r.party_id),
        memo: r.memo || '',
        debit: r.direction === 'GAVE' ? String(r.amount) : '',
        credit: r.direction === 'GOT' ? String(r.amount) : '',
      })),
    });
    setSubView('form');
  };

  const openVoucherDetail = (batchRef: string) => {
    setViewingBatchRef(batchRef);
    setConfirmDeleteRef(null);
    setSubView('view');
  };

  const handleDeleteVoucher = async (batchRef: string) => {
    setDeletingRef(batchRef);
    setError(null);
    try {
      await onDeleteBatch(batchRef);
      setConfirmDeleteRef(null);
      if (draft.editingBatchRef === batchRef) {
        onResetDraft();
      }
      if (viewingBatchRef === batchRef) {
        setViewingBatchRef(null);
        setSubView('vouchers');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete voucher.');
    } finally {
      setDeletingRef(null);
    }
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);
    setSuccessInfo(null);

    const preparedRows: BatchPartyEntryPayload['rows'] = [];

    for (let i = 0; i < draft.rows.length; i++) {
      const row = draft.rows[i];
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
      const isEditing = Boolean(draft.editingBatchRef);
      const res = isEditing
        ? await onUpdateBatch(draft.editingBatchRef!, {
            tx_date: draft.txDate,
            reference: draft.reference.trim() || undefined,
            rows: preparedRows,
          })
        : await onSaveBatch({
            tx_date: draft.txDate,
            reference: draft.reference.trim() || undefined,
            rows: preparedRows,
          });
      setSuccessInfo({ batchRef: res.batch_ref, count: res.count, updated: isEditing });
      onResetDraft();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save entries.');
    } finally {
      setSaving(false);
    }
  };

  const openQuickPartyModal = () => {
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
      onChangeDraft((prev) => {
        const firstEmpty = prev.rows.find((r) => !r.partyId);
        if (firstEmpty) {
          return {
            ...prev,
            rows: prev.rows.map((r) =>
              r.uid === firstEmpty.uid ? { ...r, partyId: String(created.id) } : r,
            ),
          };
        }
        return {
          ...prev,
          rows: [
            ...prev.rows,
            { ...makeEmptyNewEntryRow(prev.rows.length + 1), partyId: String(created.id) },
          ],
        };
      });
    } catch (err) {
      setPartyError(err instanceof Error ? err.message : 'Failed to create party.');
    } finally {
      setCreatingParty(false);
    }
  };

  const renderBalancePreview = (row: NewEntryRowDraft) => {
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
        <span>{PARTY_TYPE_LABELS[party.party_type]}</span>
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

  return (
    <div className="space-y-4 pb-24 lg:pb-6">
      {/* Header + Mode Switcher */}
      <div className="rounded-2xl overflow-hidden bg-white border border-slate-200 shadow-xs no-print">
        <div
          className={`khata-gradient text-white px-4 pt-4 ${
            subView === 'form' ? 'pb-10' : 'pb-4'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={
                  subView === 'view'
                    ? () => setSubView('vouchers')
                    : onBackHome
                }
                aria-label="Back"
                className="w-11 h-11 -ml-1 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <h2 className="text-xl font-bold font-display truncate">
                  {subView === 'vouchers'
                    ? 'New Entry Vouchers'
                    : subView === 'view' && activeVoucher
                      ? `Voucher ${activeVoucher.batchRef}`
                      : draft.editingBatchRef
                        ? `Edit Voucher ${draft.editingBatchRef}`
                        : 'New Entry'}
                </h2>
                <p className="text-xs text-white/85 truncate">
                  {subView === 'vouchers'
                    ? `${vouchers.length} saved ${vouchers.length === 1 ? 'voucher' : 'vouchers'} · View or edit anytime`
                    : subView === 'view'
                      ? 'Voucher details · Print, Urdu PDF, or Edit'
                      : 'Party accounts list · Draft stays saved if you switch tabs'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="inline-flex items-center rounded-full bg-black/20 p-1">
                <button
                  type="button"
                  onClick={() => setSubView('form')}
                  className={`h-8 px-3 rounded-full text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                    subView === 'form'
                      ? 'bg-white text-[#D9381E] shadow-xs'
                      : 'text-white/90 hover:text-white'
                  }`}
                >
                  <span>{draft.editingBatchRef ? 'Edit Entry' : 'Write Entry'}</span>
                  {hasUnsavedDraft && subView !== 'form' && (
                    <span className="w-2 h-2 rounded-full bg-[#FDB913]" title="Unsaved draft kept" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setSubView('vouchers')}
                  className={`h-8 px-3 rounded-full text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                    subView === 'vouchers' || subView === 'view'
                      ? 'bg-white text-[#D9381E] shadow-xs'
                      : 'text-white/90 hover:text-white'
                  }`}
                >
                  <ReceiptText className="w-3.5 h-3.5" />
                  <span>Vouchers ({vouchers.length})</span>
                </button>
              </div>

              {subView === 'form' && (
                <button
                  type="button"
                  onClick={openQuickPartyModal}
                  className="h-10 px-3.5 rounded-full bg-white/20 hover:bg-white/30 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <UserPlus className="w-4 h-4" />
                  New Party
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Floating Voucher Header Controls (Form Mode Only) */}
        {subView === 'form' && (
          <div className="px-4 -mt-6 pb-4">
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
              <div className="space-y-2">
                <label className="block">
                  <span className="text-[11px] font-medium text-slate-500 flex items-center gap-1 mb-1">
                    <Calendar className="w-3.5 h-3.5 text-[#D9381E]" />
                    Entry Date
                  </span>
                  <input
                    type="date"
                    value={draft.txDate}
                    onChange={(e) =>
                      onChangeDraft((prev) => ({ ...prev, txDate: e.target.value }))
                    }
                    className="w-full h-10 px-3 text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#EE5A24]"
                  />
                </label>
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#FFF6F2] border border-[#FCE6DC]">
                  <span className="text-xs font-semibold text-slate-600">Old B.F</span>
                  <span
                    className={`text-sm font-bold font-mono tabular-nums ${
                      formOldBf === 0
                        ? 'text-slate-900'
                        : formOldBf > 0
                          ? 'text-[#0E8A3E]'
                          : 'text-[#C62828]'
                    }`}
                  >
                    {fmtSignedRs(formOldBf)}
                  </span>
                </div>
              </div>

              <label className="block">
                <span className="block text-[11px] font-medium text-slate-500 mb-1">
                  Voucher / Ref No.
                </span>
                <input
                  type="text"
                  value={draft.reference}
                  onChange={(e) =>
                    onChangeDraft((prev) => ({ ...prev, reference: e.target.value }))
                  }
                  placeholder="Auto (e.g. NE-0001)"
                  className="w-full h-10 px-3 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-[#EE5A24]"
                />
              </label>
            </div>
          </div>
        )}
      </div>

      {/* Feedback Messages */}
      {error && (
        <div className="px-4 py-3 rounded-2xl bg-red-50 border border-red-200 text-xs sm:text-sm font-medium text-red-800 no-print">
          {error}
        </div>
      )}

      {successInfo && (
        <div className="px-4 py-3 rounded-2xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-emerald-900 no-print">
          <div className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 text-[#0E8A3E] shrink-0" />
            <span>
              {successInfo.updated ? 'Updated' : 'Saved'} {successInfo.count} party{' '}
              {successInfo.count === 1 ? 'entry' : 'entries'} under{' '}
              <span className="font-mono font-bold">{successInfo.batchRef}</span>.
            </span>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => openVoucherDetail(successInfo.batchRef)}
              className="text-xs font-bold text-[#D9381E] hover:underline cursor-pointer whitespace-nowrap"
            >
              View Voucher
            </button>
            <button
              type="button"
              onClick={onOpenAllTransactions}
              className="text-xs font-bold text-[#0E8A3E] hover:underline cursor-pointer whitespace-nowrap"
            >
              View All Entries
            </button>
          </div>
        </div>
      )}

      {/* ---------------- FORM SUB-VIEW ---------------- */}
      {subView === 'form' && (
        <>
          {draft.editingBatchRef && (
            <div className="px-4 py-2.5 rounded-2xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
              <span>
                Editing saved voucher{' '}
                <strong className="font-mono">{draft.editingBatchRef}</strong>. Update rows below and click{' '}
                <strong>Update Voucher</strong>.
              </span>
              <button
                type="button"
                onClick={resetForm}
                className="px-3 py-1 rounded-lg bg-white border border-amber-300 text-amber-900 font-semibold hover:bg-amber-100 cursor-pointer"
              >
                Cancel Edit
              </button>
            </div>
          )}

          {/* List-Manner Debit & Credit Entry Sheet */}
          <form
            ref={formRef}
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
              {draft.rows.map((row, index) => {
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
                        <PartyPickerField
                          parties={parties}
                          value={row.partyId}
                          onChange={(nextId) => updateRow(row.uid, { partyId: nextId })}
                          currency={profile.currency}
                          placeholder="Select party account..."
                          compact
                          ariaLabel={`Party account for row ${index + 1}`}
                          inputDataCell={`desktop-${index}-0`}
                          onNavigate={(dir) => navigateCell('desktop', index, 0, dir)}
                          onAfterPick={() => {
                            requestAnimationFrame(() => focusCell('desktop', index, 1));
                          }}
                        />
                        {renderBalancePreview(row)}
                      </div>

                      <div className="col-span-3">
                        <input
                          type="text"
                          data-entry-cell={`desktop-${index}-1`}
                          value={row.memo}
                          onChange={(e) => updateRow(row.uid, { memo: e.target.value })}
                          onKeyDown={(e) => handleCellKeyDown(e, 'desktop', index, 1, row)}
                          placeholder="Narration / Bill # / Note"
                          className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#EE5A24]"
                        />
                      </div>

                      <div className="col-span-2">
                        <AmountInput
                          data-entry-cell={`desktop-${index}-2`}
                          value={row.debit}
                          onValueChange={(nextVal) => updateRow(row.uid, { debit: nextVal })}
                          onKeyDown={(e) => handleCellKeyDown(e, 'desktop', index, 2, row)}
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
                        <AmountInput
                          data-entry-cell={`desktop-${index}-3`}
                          value={row.credit}
                          onValueChange={(nextVal) => updateRow(row.uid, { credit: nextVal })}
                          onKeyDown={(e) => handleCellKeyDown(e, 'desktop', index, 3, row)}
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
                        <button
                          type="button"
                          onClick={() => removeRow(row.uid)}
                          aria-label={`Remove entry ${index + 1}`}
                          className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div>
                        <PartyPickerField
                          parties={parties}
                          value={row.partyId}
                          onChange={(nextId) => updateRow(row.uid, { partyId: nextId })}
                          currency={profile.currency}
                          placeholder="Tap to select party account..."
                          ariaLabel={`Party account for entry ${index + 1}`}
                          inputDataCell={`mobile-${index}-0`}
                          onNavigate={(dir) => navigateCell('mobile', index, 0, dir)}
                          onAfterPick={() => {
                            requestAnimationFrame(() => focusCell('mobile', index, 1));
                          }}
                        />
                        {renderBalancePreview(row)}
                      </div>

                      <input
                        type="text"
                        data-entry-cell={`mobile-${index}-1`}
                        value={row.memo}
                        onChange={(e) => updateRow(row.uid, { memo: e.target.value })}
                        onKeyDown={(e) => handleCellKeyDown(e, 'mobile', index, 1, row)}
                        placeholder="Details / Note (optional)"
                        className="w-full h-11 px-3 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#EE5A24]"
                      />

                      <div className="grid grid-cols-2 gap-2.5">
                        <label className="block">
                          <span className="block text-[11px] font-semibold text-[#C62828] mb-1">
                            Debit (You Gave)
                          </span>
                          <AmountInput
                            data-entry-cell={`mobile-${index}-2`}
                            value={row.debit}
                            onValueChange={(nextVal) => updateRow(row.uid, { debit: nextVal })}
                            onKeyDown={(e) => handleCellKeyDown(e, 'mobile', index, 2, row)}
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
                          <AmountInput
                            data-entry-cell={`mobile-${index}-3`}
                            value={row.credit}
                            onValueChange={(nextVal) => updateRow(row.uid, { credit: nextVal })}
                            onKeyDown={(e) => handleCellKeyDown(e, 'mobile', index, 3, row)}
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
                <button
                  type="button"
                  onClick={() => addRows(6)}
                  className="h-10 px-3.5 rounded-xl bg-white border border-slate-300 hover:border-[#EE5A24] text-xs font-semibold text-slate-700 cursor-pointer whitespace-nowrap"
                >
                  + 6 Rows
                </button>
                <button
                  type="button"
                  onClick={() => addRows(9)}
                  className="h-10 px-3.5 rounded-xl bg-white border border-slate-300 hover:border-[#EE5A24] text-xs font-semibold text-slate-700 cursor-pointer whitespace-nowrap"
                >
                  + 9 Rows
                </button>
              </div>

              <button
                type="button"
                onClick={resetForm}
                className="h-10 px-3.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-200/70 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {draft.editingBatchRef ? 'Cancel Edit' : 'Clear List'}
              </button>
            </div>

            {/* Totals Summary & Submit Footer */}
            <div className="p-4 bg-white border-t border-slate-200 space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 items-start">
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
                <div className="space-y-1.5">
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
                        : fmtSignedRs(totals.diff)}
                    </p>
                  </div>
                  <div className="pt-1.5 border-t border-slate-200/90 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-slate-700">New BF</span>
                    <span
                      className={`text-sm font-bold font-mono tabular-nums ${
                        formNewBf === 0
                          ? 'text-slate-900'
                          : formNewBf > 0
                            ? 'text-[#0E8A3E]'
                            : 'text-[#C62828]'
                      }`}
                    >
                      {fmtSignedRs(formNewBf)}
                    </span>
                  </div>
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
                    ? draft.editingBatchRef
                      ? 'UPDATING VOUCHER...'
                      : 'SAVING ENTRIES...'
                    : draft.editingBatchRef
                      ? `UPDATE VOUCHER (${totals.validCount})`
                      : `SAVE ${totals.validCount > 0 ? totals.validCount : ''} ${totals.validCount === 1 ? 'ENTRY' : 'ENTRIES'}`.trim()}
                </button>
              </div>
            </div>
          </form>
        </>
      )}

      {/* ---------------- VOUCHERS LIST SUB-VIEW ---------------- */}
      {subView === 'vouchers' && (
        <div className="space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={voucherSearch}
              onChange={(e) => setVoucherSearch(e.target.value)}
              placeholder="Search vouchers by Ref No. (NE-0001), party name, or note..."
              className="w-full h-11 pl-10 pr-4 text-sm bg-white border border-slate-200 rounded-2xl focus:outline-none focus:border-[#EE5A24]"
            />
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden shadow-xs">
            {filteredVouchers.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <p className="text-xs sm:text-sm text-slate-500">
                  {vouchers.length === 0
                    ? 'No New Entry vouchers saved yet.'
                    : 'No matching New Entry vouchers.'}
                </p>
                <button
                  type="button"
                  onClick={() => setSubView('form')}
                  className="h-10 px-4 rounded-xl khata-gradient text-white text-xs font-bold cursor-pointer"
                >
                  Write New Entry
                </button>
              </div>
            ) : (
              filteredVouchers.map((v) => {
                const isConfirming = confirmDeleteRef === v.batchRef;
                return (
                  <div
                    key={v.batchRef}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => openVoucherDetail(v.batchRef)}
                      className="min-w-0 flex-1 text-left cursor-pointer space-y-1"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2.5 py-0.5 rounded-md bg-orange-50 border border-[#FCD6C6] text-[#D9381E] text-xs font-mono font-bold">
                          {v.batchRef}
                        </span>
                        <span className="text-xs font-mono text-slate-500">
                          {formatKhataDate(v.txDate)}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-[11px] font-semibold text-slate-700">
                          {v.rows.length} {v.rows.length === 1 ? 'entry' : 'entries'}
                        </span>
                      </div>
                      <p className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                        {v.partyNames.join(', ')}
                      </p>
                      <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
                        <span className="text-[#C62828]">
                          Debit: <strong>{formatRs(v.totalDebit, profile.currency)}</strong>
                        </span>
                        <span className="text-[#0E8A3E]">
                          Credit: <strong>{formatRs(v.totalCredit, profile.currency)}</strong>
                        </span>
                        <span className="text-slate-600">
                          Old B.F: <strong>{fmtSignedRs(v.oldBf)}</strong>
                        </span>
                        <span className={v.newBf >= 0 ? 'text-[#0E8A3E]' : 'text-[#C62828]'}>
                          New BF: <strong>{fmtSignedRs(v.newBf)}</strong>
                          {v.excludedFromBf ? ' (Excluded)' : ''}
                        </span>
                      </div>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openVoucherDetail(v.batchRef)}
                        className="h-9 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        View
                      </button>
                      <button
                        type="button"
                        onClick={() => startEditVoucher(v)}
                        className="h-9 px-3 rounded-xl bg-[#FFF6F2] border border-[#FCD6C6] hover:bg-[#FFEEE6] text-[#D9381E] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Edit
                      </button>
                      {isConfirming ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={deletingRef === v.batchRef}
                            onClick={() => void handleDeleteVoucher(v.batchRef)}
                            className="h-9 px-2.5 rounded-xl bg-red-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                          >
                            {deletingRef === v.batchRef ? '...' : 'Delete'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteRef(null)}
                            className="h-9 px-2 text-xs text-slate-500 cursor-pointer"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteRef(v.batchRef)}
                          aria-label={`Delete voucher ${v.batchRef}`}
                          className="w-9 h-9 rounded-xl bg-red-50 hover:bg-red-100 text-[#C62828] flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ---------------- VOUCHER DETAIL VIEW SUB-VIEW ---------------- */}
      {subView === 'view' && activeVoucher && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 no-print">
            <button
              type="button"
              onClick={() => setSubView('vouchers')}
              className="h-10 px-3.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              All Vouchers
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={downloadingPdf}
                onClick={async () => {
                  setDownloadingPdf(true);
                  try {
                    await downloadNewEntryVoucherPdf(profile, {
                      batchRef: activeVoucher.batchRef,
                      txDate: activeVoucher.txDate,
                      totalDebit: activeVoucher.totalDebit,
                      totalCredit: activeVoucher.totalCredit,
                      oldBf: activeVoucher.oldBf,
                      newBf: activeVoucher.newBf,
                      rows: activeVoucher.rows.map((r) => ({
                        party_name: r.party_name,
                        memo: r.memo,
                        direction: r.direction,
                        amount: r.amount,
                      })),
                    });
                  } finally {
                    setDownloadingPdf(false);
                  }
                }}
                className="h-10 px-3.5 rounded-xl bg-[#FFF6F2] border border-[#FCD6C6] hover:bg-[#FFEEE6] text-[#D9381E] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <FileText className="w-4 h-4" />
                {downloadingPdf ? 'PDF...' : 'Urdu PDF'}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="h-10 px-3.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                Print
              </button>
              <button
                type="button"
                onClick={() => startEditVoucher(activeVoucher)}
                className="h-10 px-4 rounded-xl khata-gradient text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Edit Voucher
              </button>
              {confirmDeleteRef === activeVoucher.batchRef ? (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={deletingRef === activeVoucher.batchRef}
                    onClick={() => void handleDeleteVoucher(activeVoucher.batchRef)}
                    className="h-10 px-3 rounded-xl bg-red-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {deletingRef === activeVoucher.batchRef ? 'Deleting...' : 'Confirm Delete'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteRef(null)}
                    className="h-10 px-2.5 text-xs text-slate-500 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteRef(activeVoucher.batchRef)}
                  className="h-10 px-3 rounded-xl bg-red-50 hover:bg-red-100 text-[#C62828] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  Delete
                </button>
              )}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="p-5 border-b border-slate-200 flex flex-wrap items-start justify-between gap-4 bg-slate-50/60">
              <div>
                <h3 className="text-lg font-bold text-slate-900 font-display">
                  {profile.business_name}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  New Entry Voucher · {profile.phone}
                </p>
              </div>
              <div className="text-right space-y-0.5">
                <p className="text-sm font-mono font-bold text-[#D9381E]">
                  {activeVoucher.batchRef}
                </p>
                <p className="text-xs text-slate-600 font-mono">
                  Date: {formatKhataDate(activeVoucher.txDate)}
                </p>
                <p className="text-xs font-mono font-semibold text-slate-700">
                  Old B.F:{' '}
                  <span className={activeVoucher.oldBf >= 0 ? 'text-[#0E8A3E]' : 'text-[#C62828]'}>
                    {fmtSignedRs(activeVoucher.oldBf)}
                  </span>
                </p>
                <p className="text-[11px] text-slate-500">
                  {activeVoucher.rows.length} {activeVoucher.rows.length === 1 ? 'Entry' : 'Entries'}
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-4 text-center w-12">#</th>
                    <th className="py-2.5 px-4 text-left">Party Account</th>
                    <th className="py-2.5 px-4 text-left">Details / Note</th>
                    <th className="py-2.5 px-4 text-right text-[#C62828]">Debit (You Gave)</th>
                    <th className="py-2.5 px-4 text-right text-[#0E8A3E]">Credit (You Got)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeVoucher.rows.map((r, idx) => (
                    <tr key={r.id}>
                      <td className="py-2.5 px-4 text-center text-xs font-mono text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="py-2.5 px-4 font-semibold text-slate-900">
                        {r.party_name}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600">
                        {r.memo || '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-[#C62828]">
                        {r.direction === 'GAVE' ? formatRs(r.amount, profile.currency) : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-[#0E8A3E]">
                        {r.direction === 'GOT' ? formatRs(r.amount, profile.currency) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="p-4 bg-slate-50 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-3 text-right">
              <div className="sm:text-left">
                <p className="text-[11px] text-slate-500">Total Debit (You Gave)</p>
                <p className="text-base font-bold font-mono tabular-nums text-[#C62828]">
                  {formatRs(activeVoucher.totalDebit, profile.currency)}
                </p>
              </div>
              <div className="sm:text-center">
                <p className="text-[11px] text-slate-500">Total Credit (You Got)</p>
                <p className="text-base font-bold font-mono tabular-nums text-[#0E8A3E]">
                  {formatRs(activeVoucher.totalCredit, profile.currency)}
                </p>
              </div>
              <div className="space-y-1.5">
                <div>
                  <p className="text-[11px] text-slate-500">
                    {activeVoucher.netCredit === 0
                      ? 'Net Difference'
                      : activeVoucher.netCredit > 0
                        ? 'Net Credit (Got)'
                        : 'Net Debit (Gave)'}
                  </p>
                  <p
                    className={`text-base font-bold font-mono tabular-nums ${
                      activeVoucher.netCredit === 0
                        ? 'text-slate-900'
                        : activeVoucher.netCredit > 0
                          ? 'text-[#0E8A3E]'
                          : 'text-[#C62828]'
                    }`}
                  >
                    {fmtSignedRs(activeVoucher.netCredit)}
                  </p>
                </div>
                <div className="pt-1.5 border-t border-slate-200 flex items-center justify-end gap-3">
                  <span className="text-xs font-bold text-slate-700">New BF</span>
                  <span
                    className={`text-base font-bold font-mono tabular-nums ${
                      activeVoucher.newBf === 0
                        ? 'text-slate-900'
                        : activeVoucher.newBf > 0
                          ? 'text-[#0E8A3E]'
                          : 'text-[#C62828]'
                    }`}
                  >
                    {fmtSignedRs(activeVoucher.newBf)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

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
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  Account Category
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {PARTY_CATEGORY_OPTIONS.map((t) => (
                    <button
                      key={t.value}
                      type="button"
                      onClick={() => setNewType(t.value)}
                      className={`px-3 h-9 rounded-xl text-xs font-semibold border cursor-pointer ${
                        newType === t.value
                          ? 'bg-[#EE5A24] border-[#EE5A24] text-white'
                          : 'bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      {t.label}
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
