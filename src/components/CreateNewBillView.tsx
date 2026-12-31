import React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CopyCheck,
  Factory,
  FilePlus2,
  Layers,
  Package,
  Receipt,
  ShoppingBag,
} from 'lucide-react';
import type { BillCategory } from '../types/accounting.ts';

interface CreateNewBillViewProps {
  onSelectOption: (
    billType: 'BILL' | 'PURCHASE_BILL',
    billCategory: BillCategory,
    autoSale?: boolean,
  ) => void;
  onOpenBillBook: () => void;
  onBackHome: () => void;
}

interface BillOptionCard {
  id: string;
  billType: 'BILL' | 'PURCHASE_BILL';
  billCategory: BillCategory;
  kicker: string;
  urduTitle: string;
  title: string;
  description: string;
  ctaLabel: string;
  hasAutoSale?: boolean;
  icon: typeof Receipt;
  surfaceClass: string;
  iconWrapClass: string;
  kickerClass: string;
  urduClass: string;
  ctaClass: string;
  hintClass?: string;
}

const BILL_OPTION_CARDS: BillOptionCard[] = [
  {
    id: 'scrap-sale',
    billType: 'BILL',
    billCategory: 'SCRAP',
    kicker: 'Scrap · Sale Invoice',
    urduTitle: 'سکریپ فروخت کا بل',
    title: 'Scrap Sale Bill',
    description: 'Sell scrap by weight (kg or Mann) with AQT linked rates, mill labour, and cutting.',
    ctaLabel: 'Create Scrap Sale',
    icon: Receipt,
    surfaceClass:
      'bg-gradient-to-br from-[#FFF8F4] to-[#FFEDE3] border-[#FCD6C6] hover:border-[#EE5A24] hover:shadow-md focus-visible:ring-[#EE5A24]',
    iconWrapClass: 'bg-[#D9381E] text-white shadow-sm shadow-orange-600/20',
    kickerClass: 'text-[#B82D14]',
    urduClass: 'text-[#9A2410]',
    ctaClass: 'text-[#D9381E]',
  },
  {
    id: 'scrap-purchase',
    billType: 'PURCHASE_BILL',
    billCategory: 'SCRAP',
    kicker: 'Scrap · Purchase Invoice',
    urduTitle: 'سکریپ خریداری کا بل',
    title: 'Scrap Purchase Bill',
    description: 'Buy scrap by weight with a matching Sale Bill right below — just add buyer name & sale rates.',
    ctaLabel: 'Create Purchase + Auto Sale',
    hasAutoSale: true,
    icon: ShoppingBag,
    surfaceClass:
      'bg-gradient-to-br from-[#FFFDF2] to-[#FEF3C7]/75 border-[#FDE68A] hover:border-[#D97706] hover:shadow-md focus-visible:ring-[#D97706]',
    iconWrapClass: 'bg-[#B45309] text-white shadow-sm shadow-amber-700/20',
    kickerClass: 'text-[#92400E]',
    urduClass: 'text-[#78350F]',
    ctaClass: 'text-[#B45309]',
    hintClass: 'text-[#92400E] bg-amber-100/80 border-amber-300/70',
  },
  {
    id: 'new-product-sale',
    billType: 'BILL',
    billCategory: 'NEW_PRODUCT',
    kicker: 'New Product · Sale Invoice',
    urduTitle: 'نئی پروڈکٹ — فروخت کا بل',
    title: 'New Product Sale Bill',
    description: 'Sell TR Gardar, Sarya & steel products with Qty, weight × rate, and split loading.',
    ctaLabel: 'Create Product Sale',
    icon: Layers,
    surfaceClass:
      'bg-gradient-to-br from-[#F4F8FF] to-[#DBEAFE]/75 border-[#BFDBFE] hover:border-[#2563EB] hover:shadow-md focus-visible:ring-[#2563EB]',
    iconWrapClass: 'bg-[#1D4ED8] text-white shadow-sm shadow-blue-700/20',
    kickerClass: 'text-[#1E40AF]',
    urduClass: 'text-[#1E3A8A]',
    ctaClass: 'text-[#1D4ED8]',
  },
  {
    id: 'new-product-purchase',
    billType: 'PURCHASE_BILL',
    billCategory: 'NEW_PRODUCT',
    kicker: 'New Product · Purchase Invoice',
    urduTitle: 'نئی پروڈکٹ — خریداری کا بل',
    title: 'New Product Purchase Bill',
    description: 'Stock in TR Gardar, Sarya & steel products with an optional auto-generated Sale Bill right below.',
    ctaLabel: 'Create Product Purchase',
    hasAutoSale: true,
    icon: Factory,
    surfaceClass:
      'bg-gradient-to-br from-[#F0FDF7] to-[#D1FAE5]/75 border-[#A7F3D0] hover:border-[#059669] hover:shadow-md focus-visible:ring-[#059669]',
    iconWrapClass: 'bg-[#047857] text-white shadow-sm shadow-emerald-700/20',
    kickerClass: 'text-[#065F46]',
    urduClass: 'text-[#064E3B]',
    ctaClass: 'text-[#047857]',
    hintClass: 'text-[#065F46] bg-emerald-100/80 border-emerald-300/70',
  },
];

export const CreateNewBillView: React.FC<CreateNewBillViewProps> = ({
  onSelectOption,
  onOpenBillBook,
  onBackHome,
}) => {
  return (
    <div className="space-y-5 pb-24 lg:pb-8">
      {/* Header */}
      <div className="rounded-2xl overflow-hidden bg-white border border-slate-200 shadow-xs">
        <div className="khata-gradient text-white px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBackHome}
              aria-label="Back to Home"
              className="w-10 h-10 -ml-1 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer shrink-0 transition-colors"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <FilePlus2 className="w-5 h-5 shrink-0" />
                <h1 className="text-xl sm:text-2xl font-bold font-display truncate">
                  Create New Bill
                </h1>
              </div>
              <p className="text-xs sm:text-sm text-white/85 mt-0.5 truncate">
                Select one of the four bill types below to start creating an invoice
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenBillBook}
            className="h-10 px-4 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <Package className="w-4 h-4" />
            <span>Open Bill Book</span>
          </button>
        </div>
      </div>

      {/* Four Big Action Buttons */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
        {BILL_OPTION_CARDS.map((option) => {
          const Icon = option.icon;
          return (
            <button
              key={option.id}
              type="button"
              onClick={() =>
                onSelectOption(option.billType, option.billCategory, Boolean(option.hasAutoSale))
              }
              className={`group relative w-full min-h-[198px] sm:min-h-[228px] p-6 sm:p-7 rounded-3xl border text-left flex flex-col justify-between gap-5 transition-all duration-150 hover:-translate-y-0.5 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 cursor-pointer ${option.surfaceClass}`}
            >
              <div className="flex items-start justify-between gap-4 w-full">
                <div className="space-y-1.5 min-w-0">
                  <p className={`text-xs font-semibold tracking-wide ${option.kickerClass}`}>
                    {option.kicker}
                  </p>
                  <h2 className="text-xl sm:text-2xl font-bold text-slate-900 font-display leading-snug">
                    {option.title}
                  </h2>
                  <p
                    dir="rtl"
                    className={`font-urdu text-sm sm:text-base font-bold ${option.urduClass}`}
                  >
                    {option.urduTitle}
                  </p>
                </div>

                <div
                  className={`w-14 h-14 sm:w-16 sm:h-16 rounded-2xl flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105 ${option.iconWrapClass}`}
                >
                  <Icon className="w-7 h-7 sm:w-8 sm:h-8" />
                </div>
              </div>

              <div className="space-y-3 w-full">
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  {option.description}
                </p>
                <div
                  className={`pt-3 border-t border-black/8 flex items-center justify-between text-sm font-bold ${option.ctaClass}`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    {option.hasAutoSale && <CopyCheck className="w-4 h-4 shrink-0" />}
                    {option.ctaLabel}
                  </span>
                  <ArrowRight className="w-5 h-5 transition-transform duration-150 group-hover:translate-x-1" />
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Direct Resale Workflow Strip */}
      <div className="rounded-2xl border border-amber-200 bg-gradient-to-r from-[#FFFDF2] via-[#FFF8E6] to-[#FFF4EE] px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-[#B45309] flex items-center justify-center shrink-0 mt-0.5">
            <CopyCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900">
              Fast Purchase → Auto-Generated Sale Bill
            </p>
            <p className="text-xs text-slate-600 leading-relaxed mt-0.5">
              Selling the exact same scrap you just bought? Open Scrap Purchase Bill — all items and weights automatically mirror into the Sale Bill right below. Just pick the buyer and enter your sale rates.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onSelectOption('PURCHASE_BILL', 'SCRAP', true)}
          className="h-10 px-4 rounded-xl bg-[#B45309] hover:bg-[#92400E] text-white text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          <span>Start Purchase + Sale</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
