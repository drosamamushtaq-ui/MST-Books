import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Edit3,
  Factory,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { BillView, BusinessProfile, SteelMill } from '../types/accounting.ts';
import { formatMoney, formatRs } from '../utils/format.ts';
import {
  calculateSteelMillLabour,
  MILL_BASE_DIVISOR_KG,
  MILL_MAX_STANDARD_WEIGHT_KG,
  MILL_MIN_STANDARD_WEIGHT_KG,
  normalizeMillName,
} from '../utils/steelMills.ts';
import { AmountInput } from './AmountInput.tsx';

interface SteelMillsViewProps {
  profile: BusinessProfile;
  mills: SteelMill[];
  bills: BillView[];
  onBackHome: () => void;
  onCreateMill: (payload: { name: string; standard_labour: number }) => Promise<void>;
  onUpdateMill: (
    id: number,
    payload: { name?: string; standard_labour?: number },
  ) => Promise<void>;
  onDeleteMill: (id: number) => Promise<void>;
  onViewBill?: (billId: number) => void;
}

export const SteelMillsView: React.FC<SteelMillsViewProps> = ({
  profile,
  mills,
  bills,
  onBackHome,
  onCreateMill,
  onUpdateMill,
  onDeleteMill,
  onViewBill,
}) => {
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingMill, setEditingMill] = useState<SteelMill | null>(null);
  const [millName, setMillName] = useState('');
  const [standardLabour, setStandardLabour] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [expandedMillId, setExpandedMillId] = useState<number | null>(null);

  const filteredMills = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return mills;
    return mills.filter((m) => m.name.toLowerCase().includes(q));
  }, [mills, search]);

  const millStats = useMemo(() => {
    const map = new Map<
      number,
      { bills: BillView[]; totalWeight: number; totalLabour: number }
    >();
    let linkedBillsTotal = 0;
    let totalMillLabour = 0;

    for (const m of mills) {
      const key = normalizeMillName(m.name);
      const matchedBills = bills.filter(
        (b) => normalizeMillName(b.mill_name) === key,
      );
      let totalWeight = 0;
      let totalLabour = 0;
      for (const b of matchedBills) {
        totalWeight += Number(b.total_weight || 0);
        totalLabour += Number(b.labour_amount || 0);
      }
      linkedBillsTotal += matchedBills.length;
      totalMillLabour += totalLabour;
      map.set(m.id, {
        bills: matchedBills,
        totalWeight: Number(totalWeight.toFixed(2)),
        totalLabour,
      });
    }

    return { map, linkedBillsTotal, totalMillLabour };
  }, [mills, bills]);

  const openAddModal = () => {
    setEditingMill(null);
    setMillName('');
    setStandardLabour('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (mill: SteelMill) => {
    setEditingMill(mill);
    setMillName(mill.name);
    setStandardLabour(mill.standard_labour > 0 ? String(mill.standard_labour) : '');
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!millName.trim()) {
      setFormError('Steel Mill name is required.');
      return;
    }
    const parsedLabour = Math.max(0, Number(standardLabour || 0) || 0);
    setSaving(true);
    try {
      if (editingMill) {
        await onUpdateMill(editingMill.id, {
          name: millName.trim(),
          standard_labour: parsedLabour,
        });
      } else {
        await onCreateMill({
          name: millName.trim(),
          standard_labour: parsedLabour,
        });
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save Steel Mill.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async (id: number) => {
    setDeletingId(id);
    try {
      await onDeleteMill(id);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

  const previewLabourNum = Math.max(0, Number(standardLabour || 0) || 0);
  const previewPerKg =
    previewLabourNum > 0 ? previewLabourNum / MILL_BASE_DIVISOR_KG : 0;

  return (
    <div className="space-y-4 pb-20 lg:pb-6">
      <div className="rounded-2xl overflow-hidden bg-white border border-slate-200 shadow-xs">
        <div className="khata-gradient text-white px-4 pt-4 pb-12 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onBackHome}
              aria-label="Back to Home"
              className="w-10 h-10 -ml-1 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h2 className="text-xl font-bold font-display truncate">Steel Mills</h2>
          </div>

          <button
            type="button"
            onClick={openAddModal}
            className="h-9 px-4 rounded-full bg-[#FDB913] text-slate-900 font-bold text-xs tracking-wide hover:brightness-95 cursor-pointer inline-flex items-center gap-1.5 shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            ADD STEEL MILL
          </button>
        </div>

        <div className="px-4 -mt-8 pb-4">
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 grid grid-cols-3 gap-2 text-center">
            <div>
              <p className="text-[11px] text-slate-500">Total Mills</p>
              <p className="text-base sm:text-xl font-bold font-mono tabular-nums text-slate-900">
                {mills.length}
              </p>
            </div>
            <div className="border-x border-slate-200">
              <p className="text-[11px] text-slate-500">Standard Slab</p>
              <p className="text-xs sm:text-sm font-bold font-mono tabular-nums text-[#D9381E] mt-0.5">
                {formatMoney(MILL_MIN_STANDARD_WEIGHT_KG)}–{formatMoney(MILL_MAX_STANDARD_WEIGHT_KG)} kg
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Linked Mill Labour</p>
              <p className="text-sm sm:text-lg font-bold font-mono tabular-nums text-[#0E8A3E]">
                {formatRs(millStats.totalMillLabour, profile.currency)}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="bg-[#FFF6F2] rounded-2xl border border-[#FCD6C6] px-4 py-3 text-xs text-slate-700 space-y-1">
        <p className="font-bold text-[#D9381E]">Automatic Mill Labour Formula</p>
        <p>
          For total bill weight between{' '}
          <strong className="font-mono">
            {formatMoney(MILL_MIN_STANDARD_WEIGHT_KG)} kg – {formatMoney(MILL_MAX_STANDARD_WEIGHT_KG)} kg
          </strong>
          , the mill&apos;s standard labour applies automatically. Below{' '}
          <strong className="font-mono">{formatMoney(MILL_MIN_STANDARD_WEIGHT_KG)} kg</strong> or above{' '}
          <strong className="font-mono">{formatMoney(MILL_MAX_STANDARD_WEIGHT_KG)} kg</strong>, per-kg rate ={' '}
          <strong className="font-mono">Standard Labour ÷ {formatMoney(MILL_BASE_DIVISOR_KG)} kg</strong>, multiplied by total weight.
        </p>
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search steel mills..."
          className="w-full h-11 pl-10 pr-4 text-sm bg-white border border-slate-200 rounded-2xl focus:outline-none focus:border-[#EE5A24]"
        />
      </div>

      <div className="space-y-3">
        {filteredMills.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-900">
              {mills.length === 0 ? 'No Steel Mills added yet' : 'No matching Steel Mills'}
            </p>
            <p className="text-xs text-slate-500">
              {mills.length === 0
                ? 'Tap + ADD STEEL MILL above to register a mill and its standard labour rate.'
                : 'Try searching with a different mill name.'}
            </p>
          </div>
        ) : (
          filteredMills.map((mill) => {
            const stats = millStats.map.get(mill.id);
            const perKg = mill.standard_labour > 0 ? mill.standard_labour / MILL_BASE_DIVISOR_KG : 0;
            const isConfirming = confirmDeleteId === mill.id;
            const isExpanded = expandedMillId === mill.id;

            return (
              <div
                key={mill.id}
                className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs"
              >
                <div className="px-4 py-3.5 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-orange-50 text-[#D9381E] flex items-center justify-center shrink-0 mt-0.5">
                      <Factory className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm sm:text-base font-bold text-slate-900 truncate">
                          {mill.name}
                        </p>
                        <span className="px-2 py-0.5 rounded-md bg-orange-50 text-[11px] font-mono font-bold text-[#D9381E]">
                          Std Labour: {formatRs(mill.standard_labour, profile.currency)}
                        </span>
                        {perKg > 0 && (
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-[11px] font-mono font-semibold text-slate-700">
                            {profile.currency} {perKg.toFixed(2)} / kg (÷ 12,000)
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedMillId((cur) => (cur === mill.id ? null : mill.id))
                          }
                          className="hover:text-[#D9381E] font-medium cursor-pointer"
                        >
                          Bills Linked:{' '}
                          <strong className="font-mono text-slate-900">
                            {stats?.bills.length ?? 0}
                          </strong>
                        </button>
                        {(stats?.totalWeight ?? 0) > 0 && (
                          <span>
                            Total Weight:{' '}
                            <strong className="font-mono text-slate-900">
                              {formatMoney(stats?.totalWeight ?? 0)} kg
                            </strong>
                          </span>
                        )}
                        {(stats?.totalLabour ?? 0) > 0 && (
                          <span>
                            Total Labour:{' '}
                            <strong className="font-mono text-[#0E8A3E]">
                              {formatRs(stats?.totalLabour ?? 0, profile.currency)}
                            </strong>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditModal(mill)}
                      title={`Edit ${mill.name}`}
                      className="h-8 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Edit
                    </button>
                    {isConfirming ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={deletingId === mill.id}
                          onClick={() => void handleConfirmDelete(mill.id)}
                          className="h-8 px-2 rounded-lg bg-red-600 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                        >
                          {deletingId === mill.id ? '...' : 'Remove'}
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
                        onClick={() => setConfirmDeleteId(mill.id)}
                        aria-label={`Remove ${mill.name}`}
                        title="Remove Steel Mill"
                        className="w-8 h-8 rounded-lg bg-red-50 hover:bg-red-100 text-[#C62828] flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {isExpanded && stats && stats.bills.length > 0 && (
                  <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-2.5 divide-y divide-slate-200/70">
                    {stats.bills.map((b) => (
                      <div
                        key={b.id}
                        className="py-2 flex items-center justify-between gap-3 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-slate-800">
                            {b.bill_type === 'PURCHASE_BILL' ? 'Purchase Bill' : 'Sale Bill'} #
                            {b.bill_number} · {b.party_name}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {b.bill_date} · Weight: {formatMoney(b.total_weight)} kg
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono font-bold text-[#0E8A3E]">
                            Labour {formatRs(b.labour_amount, profile.currency)}
                          </span>
                          {onViewBill && (
                            <button
                              type="button"
                              onClick={() => onViewBill(b.id)}
                              className="px-2 py-1 rounded-md bg-white border border-slate-200 text-[11px] font-semibold text-[#D9381E] hover:bg-orange-50 cursor-pointer"
                            >
                              Open
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setModalOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSubmit}
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
          >
            <div className="khata-gradient text-white px-5 py-4 flex items-center justify-between">
              <h3 className="text-base font-bold font-display">
                {editingMill ? `Edit ${editingMill.name}` : 'Add Steel Mill'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Steel Mill Name
                </label>
                <input
                  type="text"
                  value={millName}
                  onChange={(e) => setMillName(e.target.value)}
                  placeholder="e.g. Ittehad Steel Mills"
                  required
                  autoFocus
                  className="w-full h-10 px-3 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-[#EE5A24]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Standard Labour ({profile.currency}) — for {formatMoney(MILL_MIN_STANDARD_WEIGHT_KG)}–{formatMoney(MILL_MAX_STANDARD_WEIGHT_KG)} kg
                </label>
                <AmountInput
                  value={standardLabour}
                  onValueChange={setStandardLabour}
                  placeholder="0"
                  required
                  className="w-full h-10 px-3 text-sm font-mono font-bold border border-slate-300 rounded-xl focus:outline-none focus:border-[#EE5A24]"
                />
              </div>

              {previewLabourNum > 0 && (
                <div className="rounded-xl bg-[#FFF6F2] border border-[#FCD6C6] p-3 text-[11px] text-slate-700 space-y-1">
                  <div className="flex justify-between">
                    <span>Per kg Rate (÷ 12,000 kg):</span>
                    <span className="font-mono font-bold text-[#D9381E]">
                      {profile.currency} {previewPerKg.toFixed(4).replace(/\.?0+$/, '')} / kg
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>11,000 – 13,200 kg (Standard):</span>
                    <span className="font-mono font-bold text-slate-900">
                      {formatRs(previewLabourNum, profile.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Example @ 10,000 kg:</span>
                    <span className="font-mono font-semibold text-slate-800">
                      {formatRs(
                        calculateSteelMillLabour(previewLabourNum, 10000).labour,
                        profile.currency,
                      )}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Example @ 15,000 kg:</span>
                    <span className="font-mono font-semibold text-slate-800">
                      {formatRs(
                        calculateSteelMillLabour(previewLabourNum, 15000).labour,
                        profile.currency,
                      )}
                    </span>
                  </div>
                </div>
              )}

              {formError && (
                <p className="text-xs font-medium text-red-700">{formError}</p>
              )}

              <button
                type="submit"
                disabled={saving}
                className="w-full h-11 rounded-full khata-gradient text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {saving
                  ? 'SAVING...'
                  : editingMill
                    ? 'UPDATE STEEL MILL'
                    : 'SAVE STEEL MILL'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
