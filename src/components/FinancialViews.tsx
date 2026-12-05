import React, { useEffect, useState } from 'react';
import { ArrowLeft, Calendar, Download } from 'lucide-react';
import type { DashboardData, FinancialReports } from '../types/accounting.ts';
import { formatMonthLabel, formatRs } from '../utils/format.ts';
import { downloadIncomeStatementPdf } from '../utils/pdfReports.ts';

interface FinancialViewsProps {
  data: DashboardData | null;
  loading: boolean;
  onBack: () => void;
}

export const FinancialViews: React.FC<FinancialViewsProps> = ({
  data,
  loading,
  onBack,
}) => {
  const defaultMonth =
    data?.reports.income_statement.month || new Date().toISOString().slice(0, 7);
  const [selectedMonth, setSelectedMonth] = useState<string>(defaultMonth);
  const [monthlyReport, setMonthlyReport] = useState<FinancialReports['income_statement'] | null>(
    null,
  );
  const [loadingMonth, setLoadingMonth] = useState(false);

  useEffect(() => {
    if (!data) return;
    if (selectedMonth === data.reports.income_statement.month) {
      setMonthlyReport(null);
      return;
    }
    let cancelled = false;
    setLoadingMonth(true);
    fetch(`/api/reports/monthly?month=${encodeURIComponent(selectedMonth)}`)
      .then((res) => res.json())
      .then((json: { ok?: boolean; reports?: FinancialReports }) => {
        if (!cancelled && json.ok && json.reports) {
          setMonthlyReport(json.reports.income_statement);
        }
      })
      .catch(() => {
        // ignore network error and keep previous view
      })
      .finally(() => {
        if (!cancelled) setLoadingMonth(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedMonth, data]);

  if (loading && !data) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
        <div className="h-6 w-48 bg-slate-100 rounded animate-pulse" />
        <div className="h-10 w-full bg-slate-100 rounded animate-pulse" />
        <div className="h-10 w-full bg-slate-100 rounded animate-pulse" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-600">
        Unable to load financial reports.
      </div>
    );
  }

  const currency = data.profile.currency || 'Rs';
  const pl = monthlyReport ?? data.reports.income_statement;
  const activeMonth = pl.month || selectedMonth;
  const isProfit = pl.net_income >= 0;
  const grossProfit = pl.gross_profit ?? pl.total_sales - pl.total_purchases;
  const partyExpenses = pl.party_expenses ?? [];
  const totalPartyExpenses = pl.total_party_expenses ?? 0;
  const history = pl.monthly_history ?? data.reports.income_statement.monthly_history ?? [];

  return (
    <div className="space-y-4 pb-20 lg:pb-6">
      {/* DigiKhata Gradient Header */}
      <div className="rounded-2xl overflow-hidden bg-white border border-slate-200 shadow-xs">
        <div className="khata-gradient text-white px-4 pt-4 pb-12">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onBack}
                aria-label="Back"
                className="w-10 h-10 -ml-1 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div>
                <h2 className="text-xl font-bold font-display">Monthly Profit &amp; Loss</h2>
                <p className="text-[11px] text-white/85">
                  Sales &amp; purchases start from 0 each month
                </p>
              </div>
            </div>

            <label className="h-9 px-3 rounded-full bg-white text-[#D9381E] font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer shadow-2xs">
              <Calendar className="w-3.5 h-3.5 shrink-0" />
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => {
                  if (e.target.value) setSelectedMonth(e.target.value);
                }}
                aria-label="Select month"
                className="bg-transparent font-mono font-bold text-xs text-[#D9381E] focus:outline-none cursor-pointer"
              />
            </label>
          </div>
        </div>

        {/* 4-Metric Monthly Profit & Loss KPI Summary Strip */}
        <div className="px-4 -mt-8 pb-4">
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <p className="text-[11px] text-slate-500">
                Month Sales ({formatMonthLabel(activeMonth)})
              </p>
              <p className="text-base sm:text-lg font-bold font-mono tabular-nums text-[#0E8A3E] mt-0.5">
                {formatRs(pl.total_sales ?? pl.total_revenue, currency)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">
                Month Purchases ({formatMonthLabel(activeMonth)})
              </p>
              <p className="text-base sm:text-lg font-bold font-mono tabular-nums text-[#C62828] mt-0.5">
                {formatRs(pl.total_purchases ?? 0, currency)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Month Party Expenses</p>
              <p className="text-base sm:text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                {formatRs(totalPartyExpenses, currency)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Monthly Net Profit / Loss</p>
              <p
                className={`text-base sm:text-lg font-bold font-mono tabular-nums mt-0.5 ${
                  isProfit ? 'text-[#0E8A3E]' : 'text-[#C62828]'
                }`}
              >
                {pl.net_income < 0 ? '-' : ''}
                {formatRs(pl.net_income, currency)}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Income Statement (Monthly Profit & Loss) */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Income Statement — {formatMonthLabel(activeMonth, 'long')}
              {loadingMonth ? ' (Loading...)' : ''}
            </h3>
            <p className="text-xs text-slate-500">
              Net Profit = Month Sales − Month Purchases − Month Expense Category from Party (no previous month carry-over)
            </p>
          </div>
          <button
            type="button"
            onClick={() => downloadIncomeStatementPdf(data.profile, pl)}
            className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-semibold text-white khata-gradient hover:brightness-95 rounded-xl cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Urdu PDF
          </button>
        </div>

        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
              <th className="py-2.5 px-4">Line Item</th>
              <th className="py-2.5 px-4 text-right whitespace-nowrap">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            <tr className="bg-slate-50/50">
              <td colSpan={2} className="py-2 px-4 text-xs font-semibold text-slate-600">
                Sales &amp; Purchases ({formatMonthLabel(activeMonth, 'long')})
              </td>
            </tr>
            <tr className="hover:bg-slate-50/70">
              <td className="py-2.5 px-4 text-[13px] font-medium text-slate-800">
                Month Sales (Sale Bills)
              </td>
              <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[13px] font-semibold text-[#0E8A3E]">
                {formatRs(pl.total_sales ?? pl.total_revenue, currency)}
              </td>
            </tr>
            <tr className="hover:bg-slate-50/70">
              <td className="py-2.5 px-4 text-[13px] font-medium text-slate-800">
                Less: Month Purchases (Purchase Bills)
              </td>
              <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[13px] font-semibold text-[#C62828]">
                - {formatRs(pl.total_purchases ?? 0, currency)}
              </td>
            </tr>
            <tr className="bg-slate-50/80 font-semibold border-t border-slate-200">
              <td className="py-2.5 px-4 text-[13px] text-slate-900">
                Gross Profit (Sales − Purchases)
              </td>
              <td
                className={`py-2.5 px-4 text-right font-mono tabular-nums text-[13px] ${
                  grossProfit >= 0 ? 'text-[#0E8A3E]' : 'text-[#C62828]'
                }`}
              >
                {grossProfit < 0 ? '-' : ''}
                {formatRs(grossProfit, currency)}
              </td>
            </tr>

            <tr className="bg-slate-50/50">
              <td colSpan={2} className="py-2 px-4 text-xs font-semibold text-slate-600">
                Expense Category from Party ({formatMonthLabel(activeMonth, 'long')})
              </td>
            </tr>
            {partyExpenses.length === 0 ? (
              <tr>
                <td className="py-2.5 px-4 text-xs text-slate-400">
                  No expense party entries recorded for {formatMonthLabel(activeMonth)}
                </td>
                <td className="py-2.5 px-4 text-right font-mono text-xs text-slate-400">0</td>
              </tr>
            ) : (
              partyExpenses.map((e) => (
                <tr key={e.name} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-4 text-[13px] text-slate-800">{e.name}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[13px] text-slate-900">
                    {e.amount < 0 ? '-' : ''}
                    {formatRs(e.amount, currency)}
                  </td>
                </tr>
              ))
            )}
            <tr className="bg-slate-50/80 font-semibold border-t border-slate-200">
              <td className="py-2.5 px-4 text-[13px] text-slate-900">
                Less: Month Party Expenses
              </td>
              <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[13px] text-[#C62828]">
                - {formatRs(totalPartyExpenses, currency)}
              </td>
            </tr>

            <tr className="bg-slate-100/80 border-t-2 border-slate-300">
              <td className="py-3 px-4 font-bold text-slate-900">
                Monthly Net Profit / Loss{' '}
                <span className="text-xs font-normal text-slate-500">
                  · {isProfit ? 'Net Profit' : 'Net Loss'} ({formatMonthLabel(activeMonth)})
                </span>
              </td>
              <td
                className={`py-3 px-4 text-right font-mono tabular-nums font-bold ${
                  isProfit ? 'text-[#0E8A3E]' : 'text-[#C62828]'
                }`}
              >
                {pl.net_income < 0 ? '-' : ''}
                {formatRs(pl.net_income, currency)}
              </td>
            </tr>
          </tbody>
        </table>
      </section>

      {/* Monthly Profit History (Each month independent, starting from 0) */}
      {history.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="p-4 border-b border-slate-200">
            <h3 className="text-sm font-bold text-slate-900">Monthly Profit Summary</h3>
            <p className="text-xs text-slate-500">
              Each month starts sales and purchases from zero. Tap any month to inspect its breakdown.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Month</th>
                  <th className="py-2.5 px-4 text-right">Sales</th>
                  <th className="py-2.5 px-4 text-right">Purchases</th>
                  <th className="py-2.5 px-4 text-right">Expenses</th>
                  <th className="py-2.5 px-4 text-right">Net Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs sm:text-[13px]">
                {history.map((row) => {
                  const active = row.month === activeMonth;
                  const rowProfit = row.net_income >= 0;
                  return (
                    <tr
                      key={row.month}
                      onClick={() => setSelectedMonth(row.month)}
                      className={`cursor-pointer transition-colors ${
                        active ? 'bg-[#FFF6F2] font-semibold' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-2.5 px-4 text-slate-900">
                        {formatMonthLabel(row.month, 'long')}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#0E8A3E]">
                        {formatRs(row.total_sales, currency)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#C62828]">
                        {formatRs(row.total_purchases, currency)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                        {formatRs(row.total_party_expenses, currency)}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono tabular-nums font-bold ${
                          rowProfit ? 'text-[#0E8A3E]' : 'text-[#C62828]'
                        }`}
                      >
                        {row.net_income < 0 ? '-' : ''}
                        {formatRs(row.net_income, currency)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
