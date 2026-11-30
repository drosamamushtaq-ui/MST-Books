import React, { useMemo, useState } from 'react';
import { ArrowLeft, ArrowUp, Calendar, Download, FileBarChart2, Printer, Search } from 'lucide-react';
import type { BusinessProfile, UnifiedTransaction } from '../types/accounting.ts';
import { formatKhataDate, formatMoney, formatRs } from '../utils/format.ts';
import { downloadAllTransactionsPdf } from '../utils/pdfReports.ts';

interface AllTransactionsViewProps {
  profile: BusinessProfile;
  transactions: UnifiedTransaction[];
  onBack: () => void;
  onOpenProfitLoss: () => void;
  onSelectParty: (partyId: number) => void;
}

export const AllTransactionsView: React.FC<AllTransactionsViewProps> = ({
  profile,
  transactions,
  onBack,
  onOpenProfitLoss,
  onSelectParty,
}) => {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'GAVE' | 'GOT' | 'BILL' | 'EXPENSE'>('ALL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (typeFilter === 'GAVE' && tx.direction !== 'GAVE') return false;
      if (typeFilter === 'GOT' && tx.direction !== 'GOT') return false;
      if (typeFilter === 'BILL' && tx.source_type !== 'BILL') return false;
      if (typeFilter === 'EXPENSE' && tx.source_type !== 'EXPENSE') return false;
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

  return (
    <div className="space-y-3 pb-20 lg:pb-6">
      {/* Orange-Red Header + Floating Profit & Loss Card matching Screenshot 4 */}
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
                  e.target.value as 'ALL' | 'GAVE' | 'GOT' | 'BILL' | 'EXPENSE',
                )
              }
              aria-label="Filter transactions"
              className="h-11 px-3 text-xs font-semibold text-[#D9381E] bg-transparent focus:outline-none cursor-pointer"
            >
              <option value="ALL">All</option>
              <option value="GAVE">You Gave</option>
              <option value="GOT">You Got</option>
              <option value="BILL">Bills</option>
              <option value="EXPENSE">Expenses</option>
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

      {/* Net Balance & Totals Strip matching Screenshot 4 */}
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
                    <p
                      className={`inline-block px-1.5 py-0.5 rounded text-[11px] font-mono tabular-nums font-medium ${
                        balPos ? 'bg-emerald-50 text-[#0E8A3E]' : 'bg-red-50 text-[#C62828]'
                      }`}
                    >
                      Bal. {formatRs(tx.running_balance, profile.currency)}
                    </p>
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

      {/* Bottom PDF & Print Actions matching Screenshot 4 */}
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
    </div>
  );
};
