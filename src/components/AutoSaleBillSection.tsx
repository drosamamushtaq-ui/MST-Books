import React, { useMemo, useRef, useState } from 'react';
import { Check, Package, Plus, Scale, UserPlus } from 'lucide-react';
import type { PartySummary, SteelMill } from '../types/accounting.ts';
import { amountToWords, formatMoney, formatRs } from '../utils/format.ts';
import {
  findMatchingSteelMill,
  MILL_MAX_STANDARD_WEIGHT_KG,
  MILL_MIN_STANDARD_WEIGHT_KG,
  normalizeMillName,
} from '../utils/steelMills.ts';
import { AmountInput } from './AmountInput.tsx';
import { PartyPickerField } from './PartyPickerModal.tsx';

export interface AutoSaleMirrorItem {
  index: number;
  stock_item_id: number | null;
  item_name: string;
  item_detail: string;
  piece_qty: number;
  qty: number;
  unit: string;
  rate_unit: 'KG' | 'MANN' | 'UNIT';
  sale_rate: number;
  sale_amount: number;
}

const KG_PER_MANN = 37.324;
const CUTTING_RATE_PRESETS = [100, 150] as const;

function calcCutting(totalWeightKg: number, ratePerMann: number): number {
  if (!(totalWeightKg > 0) || !(ratePerMann > 0)) return 0;
  return Math.round((totalWeightKg / KG_PER_MANN) * ratePerMann);
}

interface AutoSaleBillSectionProps {
  enabled: boolean;
  onToggleEnabled: (next: boolean) => void;
  currency: string;
  isNewProduct: boolean;
  purchaseTotalWeight: number;
  parties: PartySummary[];
  steelMills: SteelMill[];
  salePartyId: string;
  onChangeSalePartyId: (id: string) => void;
  onRequestNewBuyer?: () => void;
  onOpenSteelMills?: () => void;
  saleBillNumber: string;
  onChangeSaleBillNumber: (v: string) => void;
  saleBillDate: string;
  onChangeSaleBillDate: (v: string) => void;
  saleMillName: string;
  onChangeSaleMillName: (v: string) => void;
  saleVehicleNumber: string;
  onChangeSaleVehicleNumber: (v: string) => void;
  mirrorItems: AutoSaleMirrorItem[];
  saleRateInputs: Record<number, string>;
  onChangeSaleRate: (idx: number, val: string) => void;
  onChangeSaleRateUnit: (idx: number, unit: 'KG' | 'MANN') => void;
  saleLabourAmount: string;
  onChangeSaleLabourAmount: (v: string) => void;
  saleCuttingAmount: string;
  onChangeSaleCuttingAmount: (v: string) => void;
  saleDiscountAmount: string;
  onChangeSaleDiscountAmount: (v: string) => void;
  salePrevBalMode: 'ADD' | 'DEDUCT';
  onChangeSalePrevBalMode: (m: 'ADD' | 'DEDUCT') => void;
  salePrevBalAmount: string;
  onChangeSalePrevBalAmount: (v: string) => void;
  saleNotes: string;
  onChangeSaleNotes: (v: string) => void;
  saleItemsSubtotal: number;
  saleCurrentBillTotal: number;
  saleGrandTotal: number;
}

export const AutoSaleBillSection: React.FC<AutoSaleBillSectionProps> = ({
  enabled,
  onToggleEnabled,
  currency,
  isNewProduct,
  purchaseTotalWeight,
  parties,
  steelMills,
  salePartyId,
  onChangeSalePartyId,
  onRequestNewBuyer,
  onOpenSteelMills,
  saleBillNumber,
  onChangeSaleBillNumber,
  saleBillDate,
  onChangeSaleBillDate,
  saleMillName,
  onChangeSaleMillName,
  saleVehicleNumber,
  onChangeSaleVehicleNumber,
  mirrorItems,
  saleRateInputs,
  onChangeSaleRate,
  onChangeSaleRateUnit,
  saleLabourAmount,
  onChangeSaleLabourAmount,
  saleCuttingAmount,
  onChangeSaleCuttingAmount,
  saleDiscountAmount,
  onChangeSaleDiscountAmount,
  salePrevBalMode,
  onChangeSalePrevBalMode,
  salePrevBalAmount,
  onChangeSalePrevBalAmount,
  saleNotes,
  onChangeSaleNotes,
  saleItemsSubtotal,
  saleCurrentBillTotal,
  saleGrandTotal,
}) => {
  const [millDropdownOpen, setMillDropdownOpen] = useState(false);
  const [cuttingRate, setCuttingRate] = useState('150');
  const [cuttingAdded, setCuttingAdded] = useState(false);
  const millPickerRef = useRef<HTMLDivElement | null>(null);

  const selectedBuyer = parties.find((p) => String(p.id) === salePartyId);
  const matchedSteelMill = useMemo(
    () => (isNewProduct ? null : findMatchingSteelMill(saleMillName, steelMills)),
    [isNewProduct, steelMills, saleMillName],
  );
  const filteredMills = useMemo(() => {
    const q = normalizeMillName(saleMillName);
    if (!q) return steelMills;
    return steelMills.filter((m) => normalizeMillName(m.name).includes(q));
  }, [steelMills, saleMillName]);

  const effectiveCuttingRate = Math.max(0, Number(cuttingRate || 0) || 0);
  const autoCuttingAmt = calcCutting(purchaseTotalWeight, effectiveCuttingRate);

  const saleQtyTotal = Number(
    mirrorItems.reduce((sum, it) => sum + (it.piece_qty || 0), 0).toFixed(3),
  );
  const saleWeightTotal = Number(
    mirrorItems.reduce((sum, it) => sum + (it.qty || 0), 0).toFixed(3),
  );
  const focusBorder = isNewProduct
    ? 'focus:border-[#2563EB]'
    : 'focus:border-[#EE5A24]';

  const saleLabourNum = Math.round(Math.max(0, Number(saleLabourAmount || 0) || 0));
  const saleCuttingNum = isNewProduct
    ? 0
    : Math.round(Math.max(0, Number(saleCuttingAmount || 0) || 0));
  const saleDiscountNum = isNewProduct
    ? Math.min(
        saleItemsSubtotal,
        Math.round(Math.max(0, Number(saleDiscountAmount || 0) || 0)),
      )
    : 0;
  const salePrevBalNum = Math.round(Math.max(0, Number(salePrevBalAmount || 0) || 0));
  const signedPrevBal =
    salePrevBalNum === 0
      ? 0
      : salePrevBalMode === 'DEDUCT'
        ? -salePrevBalNum
        : salePrevBalNum;

  const autoPrevAbs = selectedBuyer ? Math.round(Math.abs(selectedBuyer.balance)) : 0;
  const autoPrevMode: 'ADD' | 'DEDUCT' =
    selectedBuyer && selectedBuyer.balance > 0 ? 'DEDUCT' : 'ADD';
  const isPrevSynced =
    selectedBuyer && salePrevBalMode === autoPrevMode && salePrevBalNum === autoPrevAbs;

  return (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
      {/* Header matching Purchase Bill above identically */}
      <div
        className={`${
          isNewProduct
            ? 'bg-gradient-to-r from-[#1E3A8A] via-[#1D4ED8] to-[#2563EB]'
            : 'khata-gradient'
        } text-white px-4 py-4 space-y-2`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            {isNewProduct ? (
              <Package className="w-5 h-5 shrink-0" />
            ) : (
              <Scale className="w-5 h-5 shrink-0" />
            )}
            <h3 className="text-lg font-bold font-display truncate">
              {isNewProduct ? 'Create New Product Sale Bill' : 'Create Scrap Sale Bill'}
            </h3>
          </div>

          <label className="inline-flex items-center gap-2 cursor-pointer shrink-0 select-none">
            <span className="text-xs font-bold text-white">
              {enabled ? 'ON' : 'OFF'}
            </span>
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => onToggleEnabled(e.target.checked)}
              className="sr-only"
            />
            <span
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                enabled ? 'bg-white/35' : 'bg-black/25'
              }`}
            >
              <span
                className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow-xs transition-transform ${
                  enabled ? 'translate-x-5.5' : 'translate-x-1'
                }`}
              />
            </span>
          </label>
        </div>
      </div>

      {!enabled ? (
        <div className="p-4 sm:px-6 flex flex-wrap items-center justify-between gap-3 bg-white">
          <p className="text-xs text-slate-500">
            Turn this ON to enter a matching Sale Bill with the same {isNewProduct ? 'products' : 'scrap items'} and weights right below.
          </p>
          <button
            type="button"
            onClick={() => onToggleEnabled(true)}
            className={`h-9 px-4 rounded-xl border text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer ${
              isNewProduct
                ? 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1E3A8A] hover:bg-[#DBEAFE]'
                : 'bg-[#FFF6F2] border-[#FCD6C6] text-[#D9381E] hover:bg-[#FFEEE6]'
            }`}
          >
            Enable Sale Bill
          </button>
        </div>
      ) : (
        <div className="p-4 sm:p-6 space-y-4">
          {/* Row 1: Bill Number & Date */}
          <div className="grid grid-cols-2 gap-3.5">
            <div className="relative">
              <label className="absolute -top-2 left-3 px-1.5 bg-white text-[11px] font-medium text-slate-500">
                Bill Number
              </label>
              <input
                type="text"
                value={saleBillNumber}
                onChange={(e) => onChangeSaleBillNumber(e.target.value)}
                className={`w-full h-11 px-3.5 text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none ${focusBorder}`}
              />
            </div>

            <div className="relative">
              <label className="absolute -top-2 left-3 px-1.5 bg-white text-[11px] font-medium text-slate-500">
                Date
              </label>
              <input
                type="date"
                value={saleBillDate}
                onChange={(e) => onChangeSaleBillDate(e.target.value)}
                className={`w-full h-11 px-3.5 text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none ${focusBorder}`}
              />
            </div>
          </div>

          {/* Row 2: Party / Account */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between px-0.5">
              <span className="text-[11px] font-medium text-slate-500">
                Party / Account (Optional for Cash)
              </span>
              {onRequestNewBuyer && (
                <button
                  type="button"
                  onClick={onRequestNewBuyer}
                  className={`h-7 px-2.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                    isNewProduct
                      ? 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1E3A8A] hover:bg-[#DBEAFE]'
                      : 'bg-[#FFF6F2] border-[#FCD6C6] text-[#D9381E] hover:bg-[#FFEEE6]'
                  }`}
                >
                  <UserPlus className="w-3 h-3" />
                  <span>New Party</span>
                </button>
              )}
            </div>
            <PartyPickerField
              parties={parties}
              value={salePartyId}
              onChange={onChangeSalePartyId}
              currency={currency}
              placeholder="Cash Sale (or Tap to Select Party)..."
              allowClear
              clearLabel="Cash Sale (No Party)"
              onRequestNewParty={onRequestNewBuyer}
              ariaLabel="Select Sale Bill Party Account"
            />
            {selectedBuyer && (
              <p className="text-[11px] text-slate-600 px-0.5">
                Current Khata Balance:{' '}
                <span
                  className={`font-mono font-bold ${
                    selectedBuyer.balance >= 0 ? 'text-[#0E8A3E]' : 'text-[#C62828]'
                  }`}
                >
                  {formatRs(Math.abs(selectedBuyer.balance), currency)}
                </span>{' '}
                ({selectedBuyer.balance >= 0 ? 'You will give' : 'You will get'})
              </p>
            )}
          </div>

          {/* Row 3: Mill Name & Vehicle Number (Scrap) OR Vehicle / Bilty No. (New Product) */}
          {isNewProduct ? (
            <div className="relative">
              <label className="absolute -top-2 left-3 px-1.5 bg-white text-[11px] font-medium text-slate-500">
                Vehicle / Bilty No. (گاڑی / بلٹی نمبر · Optional)
              </label>
              <input
                type="text"
                value={saleVehicleNumber}
                onChange={(e) => onChangeSaleVehicleNumber(e.target.value)}
                placeholder="e.g. LEA-4512 or Bilty #204"
                className={`w-full h-11 px-3.5 text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none ${focusBorder}`}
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
                  value={saleMillName}
                  onFocus={() => setMillDropdownOpen(true)}
                  onBlur={() => setMillDropdownOpen(false)}
                  onChange={(e) => {
                    onChangeSaleMillName(e.target.value);
                    setMillDropdownOpen(true);
                  }}
                  placeholder="Select or type Steel Mill..."
                  autoComplete="off"
                  className={`w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none ${focusBorder}`}
                />
                {matchedSteelMill && (
                  <span className="mt-1 block px-1 text-[11px] font-medium text-[#0E8A3E]">
                    Linked Mill · Standard Labour {formatRs(matchedSteelMill.standard_labour, currency)} ({formatMoney(MILL_MIN_STANDARD_WEIGHT_KG)}–{formatMoney(MILL_MAX_STANDARD_WEIGHT_KG)} kg)
                  </span>
                )}
                {millDropdownOpen && (steelMills.length > 0 || onOpenSteelMills) && (
                  <div className="absolute left-0 right-0 top-12 z-30 bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden max-h-60 overflow-y-auto">
                    {filteredMills.length === 0 ? (
                      <div className="px-3.5 py-2.5 text-xs text-slate-500">
                        No matching Steel Mill. Typing custom mill name.
                      </div>
                    ) : (
                      filteredMills.map((m) => {
                        const active = matchedSteelMill?.id === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              onChangeSaleMillName(m.name);
                              setMillDropdownOpen(false);
                            }}
                            className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2 text-xs hover:bg-[#FFF6F2] cursor-pointer ${
                              active ? 'bg-[#FFF6F2] font-bold text-[#D9381E]' : 'text-slate-800'
                            }`}
                          >
                            <span className="truncate">{m.name}</span>
                            <span className="font-mono text-[11px] font-semibold text-slate-600 shrink-0">
                              {formatRs(m.standard_labour, currency)}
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
                  value={saleVehicleNumber}
                  onChange={(e) => onChangeSaleVehicleNumber(e.target.value)}
                  placeholder="e.g. LEA-4512"
                  className={`w-full h-11 px-3.5 text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none ${focusBorder}`}
                />
              </div>
            </div>
          )}

          {/* Row 4: Items Box — exact Purchase Bill columns & spacing (empty Sale Rate, no Rate Diff, no Purchase Rate) */}
          <div className="rounded-xl border border-slate-300 overflow-hidden">
            <div
              className={`w-full px-3.5 py-3 flex items-center justify-between text-sm font-medium ${
                isNewProduct ? 'text-[#1E3A8A]' : 'text-[#D9381E]'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                {isNewProduct ? (
                  <Package className="w-4 h-4" />
                ) : (
                  <Scale className="w-4 h-4" />
                )}
                {isNewProduct
                  ? `Products (${mirrorItems.length})`
                  : `Items (${mirrorItems.length})`}
              </span>
            </div>

            {mirrorItems.length === 0 ? (
              <div className="p-4 border-t border-slate-200 bg-slate-50/50 text-center text-xs text-slate-500">
                Add items in the Purchase Bill above to populate them here.
              </div>
            ) : isNewProduct ? (
              <div className="p-3 border-t border-slate-200 space-y-2.5 bg-slate-50/50">
                <div className="hidden sm:grid sm:grid-cols-[64px_minmax(0,1.8fr)_minmax(0,1.35fr)_96px_112px_88px] gap-2 px-1 text-[11px] font-semibold text-slate-500">
                  <span className="text-center">Qty</span>
                  <span>Product Name</span>
                  <span>Item Detail (PDF)</span>
                  <span className="text-right">Weight (kg)</span>
                  <span className="text-right">Rate (/kg)</span>
                  <span className="text-right">Amount</span>
                </div>

                {mirrorItems.map((it) => (
                  <div
                    key={`${it.index}-${it.item_name}`}
                    className="grid grid-cols-12 sm:grid-cols-[64px_minmax(0,1.8fr)_minmax(0,1.35fr)_96px_112px_88px] gap-2 items-center bg-white sm:bg-transparent p-2.5 sm:p-0 rounded-xl border sm:border-0 border-slate-200"
                  >
                    <div className="col-span-3 sm:col-auto h-9 px-2 flex items-center justify-center text-xs font-mono font-bold text-[#1E3A8A] bg-white border border-[#BFDBFE] rounded-lg">
                      {it.piece_qty > 0 ? Number(it.piece_qty.toFixed(3)) : '—'}
                    </div>
                    <div className="col-span-9 sm:col-auto h-9 px-2.5 flex items-center text-xs bg-white border border-slate-300 rounded-lg text-slate-900 truncate">
                      {it.item_name}
                    </div>
                    <div className="col-span-6 sm:col-auto h-9 px-2.5 flex items-center text-xs bg-white border border-[#BFDBFE] rounded-lg text-slate-600 truncate">
                      {it.item_detail || '—'}
                    </div>
                    <div className="col-span-6 sm:col-auto relative">
                      <div className="w-full h-9 pl-2 pr-6 flex items-center justify-end text-xs font-mono bg-white border border-slate-300 rounded-lg text-slate-800">
                        {it.qty > 0 ? Number(it.qty.toFixed(3)) : '—'}
                      </div>
                      <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-semibold text-slate-400 pointer-events-none">
                        kg
                      </span>
                    </div>
                    <div className="col-span-6 sm:col-auto relative">
                      <AmountInput
                        value={saleRateInputs[it.index] ?? ''}
                        onValueChange={(val) => onChangeSaleRate(it.index, val)}
                        placeholder="Rate"
                        aria-label={`Sale rate for ${it.item_name}`}
                        className={`w-full h-9 pl-2 pr-8 text-right text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none ${focusBorder}`}
                      />
                      <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-semibold text-slate-400 pointer-events-none">
                        /kg
                      </span>
                    </div>
                    <span className="col-span-6 sm:col-auto text-right text-xs font-mono tabular-nums font-bold text-slate-800 truncate">
                      {formatMoney(it.sale_amount)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-3 border-t border-slate-200 space-y-2.5 bg-slate-50/50">
                <div className="hidden sm:grid sm:grid-cols-[minmax(0,1.9fr)_minmax(0,1.5fr)_88px_88px_102px_84px] gap-2 px-1 text-[11px] font-semibold text-slate-500">
                  <span>Item Name</span>
                  <span>Item Detail (PDF)</span>
                  <span className="text-right">Weight (kg)</span>
                  <span className="text-right">Rate</span>
                  <span className="text-center">Per</span>
                  <span className="text-right">Amount</span>
                </div>

                {mirrorItems.map((it) => (
                  <div
                    key={`${it.index}-${it.item_name}`}
                    className="grid grid-cols-12 sm:grid-cols-[minmax(0,1.9fr)_minmax(0,1.5fr)_88px_88px_102px_84px] gap-2 items-center bg-white sm:bg-transparent p-2.5 sm:p-0 rounded-xl border sm:border-0 border-slate-200"
                  >
                    <div className="col-span-6 sm:col-auto h-9 px-2.5 flex items-center text-xs bg-white border border-slate-300 rounded-lg text-slate-900 truncate">
                      {it.item_name}
                    </div>
                    <div className="col-span-6 sm:col-auto h-9 px-2.5 flex items-center text-xs bg-white border border-[#FCD6C6] rounded-lg text-slate-600 truncate">
                      {it.item_detail || '—'}
                    </div>
                    <div className="col-span-4 sm:col-auto relative">
                      <div className="w-full h-9 pl-2 pr-6 flex items-center justify-end text-xs font-mono bg-white border border-slate-300 rounded-lg text-slate-800">
                        {it.qty > 0 ? Number(it.qty.toFixed(3)) : '—'}
                      </div>
                      <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-semibold text-slate-400 pointer-events-none">
                        kg
                      </span>
                    </div>
                    <AmountInput
                      value={saleRateInputs[it.index] ?? ''}
                      onValueChange={(val) => onChangeSaleRate(it.index, val)}
                      placeholder="Rate"
                      aria-label={`Sale rate for ${it.item_name}`}
                      className={`col-span-3 sm:col-auto h-9 px-2 text-right text-xs font-mono bg-white border border-slate-300 rounded-lg focus:outline-none ${focusBorder}`}
                    />
                    <div className="col-span-3 sm:col-auto flex rounded-lg border border-slate-300 overflow-hidden bg-white h-9">
                      <button
                        type="button"
                        onClick={() => onChangeSaleRateUnit(it.index, 'KG')}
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
                        onClick={() => onChangeSaleRateUnit(it.index, 'MANN')}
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
                      {formatMoney(it.sale_amount)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Row 5: Labour / Cutting (Scrap) or Loading / Discount (New Product) + Previous Balance */}
          {isNewProduct ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="relative">
                <label className="absolute -top-2 left-3 px-1.5 bg-white text-[11px] font-medium text-slate-500">
                  Loading (لوڈنگ)
                </label>
                <AmountInput
                  value={saleLabourAmount}
                  onValueChange={onChangeSaleLabourAmount}
                  placeholder="0"
                  className={`w-full h-11 px-3.5 text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none ${focusBorder}`}
                />
              </div>

              <div className="relative">
                <label className="absolute -top-2 left-3 px-1.5 bg-white text-[11px] font-medium text-slate-500">
                  Discount (رعایت)
                </label>
                <AmountInput
                  value={saleDiscountAmount}
                  onValueChange={onChangeSaleDiscountAmount}
                  placeholder="0"
                  className={`w-full h-11 px-3.5 text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none ${focusBorder}`}
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1">
                <div className="relative">
                  <label className="absolute -top-2 left-3 px-1.5 bg-white text-[11px] font-medium text-slate-500">
                    Labour (مزدوری)
                  </label>
                  <AmountInput
                    value={saleLabourAmount}
                    onValueChange={onChangeSaleLabourAmount}
                    placeholder="0"
                    className={`w-full h-11 px-3.5 text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none ${focusBorder}`}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="relative flex items-center gap-2">
                  <label className="absolute -top-2 left-3 px-1.5 bg-white text-[11px] font-medium text-slate-500 z-10">
                    Cutting (کٹنگ · {currency} {formatMoney(effectiveCuttingRate)}/Mann)
                  </label>
                  <AmountInput
                    value={cuttingAdded ? saleCuttingAmount : ''}
                    onValueChange={(nextVal) => {
                      setCuttingAdded(true);
                      onChangeSaleCuttingAmount(nextVal);
                    }}
                    placeholder={autoCuttingAmt > 0 ? formatMoney(autoCuttingAmt) : '0'}
                    className={`w-full h-11 px-3.5 text-sm font-mono border rounded-xl focus:outline-none ${focusBorder} ${
                      cuttingAdded
                        ? 'bg-white border-slate-300 text-slate-900 font-semibold'
                        : 'bg-slate-50 border-slate-200 text-slate-500'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (cuttingAdded) {
                        setCuttingAdded(false);
                        onChangeSaleCuttingAmount('0');
                      } else {
                        setCuttingAdded(true);
                        onChangeSaleCuttingAmount(String(autoCuttingAmt));
                      }
                    }}
                    className={`h-11 px-3.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer ${
                      cuttingAdded
                        ? 'bg-[#0E8A3E] border-[#0E8A3E] text-white hover:bg-[#0B7132]'
                        : 'bg-[#FFF6F2] border-[#FCD6C6] text-[#D9381E] hover:bg-[#FFEEE6]'
                    }`}
                  >
                    {cuttingAdded ? (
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
                  <span className="text-[11px] font-medium text-slate-500">Rate/Mann:</span>
                  {CUTTING_RATE_PRESETS.map((preset) => {
                    const isSelected = effectiveCuttingRate === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setCuttingRate(String(preset));
                          setCuttingAdded(true);
                          onChangeSaleCuttingAmount(
                            String(calcCutting(purchaseTotalWeight, preset)),
                          );
                        }}
                        className={`h-7 px-2.5 rounded-lg border text-[11px] font-mono font-bold transition-colors cursor-pointer ${
                          isSelected && cuttingAdded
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
                  <AmountInput
                    value={cuttingRate}
                    onValueChange={(nextRate) => {
                      setCuttingRate(nextRate);
                      setCuttingAdded(true);
                      const numRate = Math.max(0, Number(nextRate || 0) || 0);
                      onChangeSaleCuttingAmount(
                        String(calcCutting(purchaseTotalWeight, numRate)),
                      );
                    }}
                    placeholder="Rate"
                    aria-label="Custom Sale Cutting Rate per Mann"
                    className={`w-20 h-7 px-2 text-[11px] font-mono font-semibold bg-white border border-slate-300 rounded-lg focus:outline-none ${focusBorder}`}
                  />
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
                  onClick={() => onChangeSalePrevBalMode('ADD')}
                  className={`px-2.5 text-xs font-bold cursor-pointer ${
                    salePrevBalMode === 'ADD'
                      ? 'bg-[#C62828] text-white'
                      : 'bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  + Add
                </button>
                <button
                  type="button"
                  onClick={() => onChangeSalePrevBalMode('DEDUCT')}
                  className={`px-2.5 text-xs font-bold cursor-pointer ${
                    salePrevBalMode === 'DEDUCT'
                      ? 'bg-[#0E8A3E] text-white'
                      : 'bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  − Deduct
                </button>
              </div>
              <AmountInput
                allowDecimal={false}
                value={salePrevBalAmount}
                onValueChange={onChangeSalePrevBalAmount}
                placeholder="0"
                className={`w-full h-11 px-3 text-right text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none ${focusBorder}`}
              />
            </div>
            {selectedBuyer && (
              <div className="flex items-center justify-between gap-2 px-1 text-[11px]">
                <span
                  className={
                    autoPrevAbs === 0
                      ? 'text-slate-500'
                      : salePrevBalMode === 'DEDUCT'
                        ? 'text-[#0E8A3E] font-medium'
                        : 'text-[#C62828] font-medium'
                  }
                >
                  {isPrevSynced
                    ? autoPrevAbs === 0
                      ? `No previous balance for ${selectedBuyer.name}`
                      : autoPrevMode === 'DEDUCT'
                        ? 'Auto-deducted: Customer already paid advance amount'
                        : 'Auto-added: Previous balance due from this party'
                    : 'Custom adjustment (differs from party balance)'}
                </span>
                {!isPrevSynced && (
                  <button
                    type="button"
                    onClick={() => {
                      onChangeSalePrevBalMode(autoPrevMode);
                      onChangeSalePrevBalAmount(String(autoPrevAbs));
                    }}
                    className="text-[#D9381E] font-semibold hover:underline shrink-0 cursor-pointer"
                  >
                    Auto
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Row 6: Live Bill Totals Breakdown (identical to Purchase Bill above) */}
          <div
            className={`rounded-xl border p-3.5 space-y-1.5 text-xs ${
              isNewProduct
                ? 'bg-[#EFF6FF] border-[#BFDBFE]'
                : 'bg-[#FFF6F2] border-[#FCD6C6]'
            }`}
          >
            {mirrorItems.length > 0 && (
              <div className="flex justify-between text-slate-700 font-medium">
                <span>{isNewProduct ? 'Total Qty / Weight' : 'Total Weight'}</span>
                <span
                  className={`font-mono tabular-nums font-bold ${
                    isNewProduct ? 'text-[#1E3A8A]' : 'text-[#D9381E]'
                  }`}
                >
                  {isNewProduct
                    ? `${saleQtyTotal > 0 ? `${saleQtyTotal} Qty` : ''}${saleQtyTotal > 0 && saleWeightTotal > 0 ? ' + ' : ''}${saleWeightTotal > 0 ? `${saleWeightTotal} kg` : ''} (${mirrorItems.length} items)`
                    : `${Number(purchaseTotalWeight.toFixed(3))} kg`}
                </span>
              </div>
            )}
            <div className="flex justify-between text-slate-600">
              <span>{isNewProduct ? 'Products Subtotal' : 'Items Subtotal'}</span>
              <span className="font-mono tabular-nums font-medium text-slate-900">
                {formatRs(saleItemsSubtotal, currency)}
              </span>
            </div>
            {isNewProduct && saleDiscountNum > 0 && (
              <div className="flex justify-between text-[#0E8A3E]">
                <span>Discount (−)</span>
                <span className="font-mono tabular-nums font-semibold">
                  − {formatRs(saleDiscountNum, currency)}
                </span>
              </div>
            )}
            {saleLabourNum > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>{isNewProduct ? 'Loading (+)' : 'Labour (+)'}</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  + {formatRs(saleLabourNum, currency)}
                </span>
              </div>
            )}
            {!isNewProduct && saleCuttingNum > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>Cutting (+)</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  + {formatRs(saleCuttingNum, currency)}
                </span>
              </div>
            )}
            <div
              className={`flex justify-between text-slate-800 font-semibold pt-1 border-t ${
                isNewProduct ? 'border-[#DBEAFE]' : 'border-[#FCE6DC]'
              }`}
            >
              <span>Current Bill Total</span>
              <span className="font-mono tabular-nums">
                {formatRs(saleCurrentBillTotal, currency)}
              </span>
            </div>
            {signedPrevBal !== 0 && (
              <div className="flex justify-between">
                <span className="text-slate-600">
                  Previous Balance ({signedPrevBal > 0 ? 'Added' : 'Deducted'})
                </span>
                <span
                  className={`font-mono tabular-nums font-bold ${
                    signedPrevBal > 0 ? 'text-[#C62828]' : 'text-[#0E8A3E]'
                  }`}
                >
                  {signedPrevBal > 0 ? '+' : '-'}{' '}
                  {formatRs(Math.abs(signedPrevBal), currency)}
                </span>
              </div>
            )}
            <div
              className={`flex justify-between items-center pt-1.5 border-t ${
                isNewProduct ? 'border-[#BFDBFE]' : 'border-[#FCD6C6]'
              }`}
            >
              <span
                className={`text-sm font-bold ${
                  isNewProduct ? 'text-[#1E3A8A]' : 'text-[#D9381E]'
                }`}
              >
                Grand Total
              </span>
              <span
                className={`text-lg font-bold font-mono tabular-nums ${
                  isNewProduct ? 'text-[#1E3A8A]' : 'text-[#D9381E]'
                }`}
              >
                {saleGrandTotal < 0 ? '-' : ''}
                {formatRs(Math.abs(saleGrandTotal), currency)}
              </span>
            </div>
            <p
              className={`text-right text-[11px] font-medium ${
                isNewProduct ? 'text-[#1E3A8A]' : 'text-[#D9381E]'
              }`}
            >
              {saleGrandTotal < 0 ? 'Minus ' : ''}
              {amountToWords(saleGrandTotal)}
            </p>
          </div>

          {/* Row 7: Enter Details (kept empty by default) */}
          <input
            type="text"
            value={saleNotes}
            onChange={(e) => onChangeSaleNotes(e.target.value)}
            placeholder="Enter details..."
            className={`w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none ${focusBorder}`}
          />
        </div>
      )}
    </div>
  );
};
