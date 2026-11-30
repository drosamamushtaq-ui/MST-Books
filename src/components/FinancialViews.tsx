import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  Plus,
  RotateCcw,
  Search,
} from 'lucide-react';
import type {
  AccountBalance,
  AccountType,
  DashboardData,
} from '../types/accounting.ts';
import { formatMoney, formatRs } from '../utils/format.ts';
import {
  downloadBalanceSheetPdf,
  downloadGeneralLedgerPdf,
  downloadIncomeStatementPdf,
  downloadTrialBalancePdf,
} from '../utils/pdfReports.ts';

export type ReportTab = 'pl' | 'bs' | 'tb' | 'ledger' | 'accounts';

interface FinancialViewsProps {
  activeTab: ReportTab;
  onTabChange: (tab: ReportTab) => void;
  data: DashboardData | null;
  loading: boolean;
  onBack: () => void;
  onReverseEntry: (entryId: number) => Promise<void>;
  onCreateAccount: (code: string, name: string, acctType: AccountType) => Promise<void>;
}

const REPORT_TABS: Array<{ id: ReportTab; label: string }> = [
  { id: 'pl', label: 'Profit & Loss' },
  { id: 'bs', label: 'Balance Sheet' },
  { id: 'tb', label: 'Trial Balance' },
  { id: 'ledger', label: 'General Ledger' },
  { id: 'accounts', label: 'Chart of Accounts' },
];

const ACCOUNT_TYPES: Array<'ALL' | AccountType> = [
  'ALL',
  'ASSET',
  'LIABILITY',
  'EQUITY',
  'REVENUE',
  'EXPENSE',
];

export const FinancialViews: React.FC<FinancialViewsProps> = ({
  activeTab,
  onTabChange,
  data,
  loading,
  onBack,
  onReverseEntry,
  onCreateAccount,
}) => {
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [accountSearch, setAccountSearch] = useState('');
  const [accountTypeFilter, setAccountTypeFilter] = useState<'ALL' | AccountType>('ALL');
  const [confirmReverseId, setConfirmReverseId] = useState<number | null>(null);
  const [reversingId, setReversingId] = useState<number | null>(null);

  const [showNewAccountForm, setShowNewAccountForm] = useState(false);
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<AccountType>('EXPENSE');
  const [accountError, setAccountError] = useState<string | null>(null);
  const [creatingAccount, setCreatingAccount] = useState(false);

  const filteredEntries = useMemo(() => {
    if (!data) return [];
    const q = ledgerSearch.trim().toLowerCase();
    if (!q) return data.entries;
    return data.entries.filter(
      (e) =>
        e.description.toLowerCase().includes(q) ||
        e.reference.toLowerCase().includes(q) ||
        String(e.id).includes(q) ||
        e.lines.some(
          (l) => l.code.toLowerCase().includes(q) || l.name.toLowerCase().includes(q),
        ),
    );
  }, [data, ledgerSearch]);

  const filteredAccounts = useMemo(() => {
    if (!data) return [];
    const q = accountSearch.trim().toLowerCase();
    return data.accounts.filter((a) => {
      if (accountTypeFilter !== 'ALL' && a.type !== accountTypeFilter) return false;
      if (!q) return true;
      return a.code.toLowerCase().includes(q) || a.name.toLowerCase().includes(q);
    });
  }, [data, accountSearch, accountTypeFilter]);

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
  const summary = data.reports.summary;

  const handleConfirmReverse = async (id: number) => {
    setReversingId(id);
    try {
      await onReverseEntry(id);
      setConfirmReverseId(null);
    } finally {
      setReversingId(null);
    }
  };

  const handleAccountSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAccountError(null);
    if (!newCode.trim() || !newName.trim()) {
      setAccountError('Account code and name are required.');
      return;
    }
    setCreatingAccount(true);
    try {
      await onCreateAccount(newCode.trim(), newName.trim(), newType);
      setNewCode('');
      setNewName('');
      setShowNewAccountForm(false);
    } catch (err) {
      setAccountError(err instanceof Error ? err.message : 'Failed to create account.');
    } finally {
      setCreatingAccount(false);
    }
  };

  return (
    <div className="space-y-4 pb-20 lg:pb-6">
      {/* DigiKhata Gradient Header with Tabs */}
      <div className="rounded-2xl overflow-hidden bg-white border border-slate-200 shadow-xs">
        <div className="khata-gradient text-white px-4 pt-4 pb-12">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onBack}
                aria-label="Back"
                className="w-10 h-10 -ml-1 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <h2 className="text-xl font-bold font-display">Financial Reports</h2>
            </div>
          </div>

          <div className="mt-4 flex items-center gap-5 overflow-x-auto text-sm font-medium">
            {REPORT_TABS.map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onTabChange(t.id)}
                  className={`pb-2 whitespace-nowrap shrink-0 border-b-3 transition-colors cursor-pointer ${
                    active
                      ? 'border-[#FDB913] text-white font-semibold'
                      : 'border-transparent text-white/80 hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 4-Metric Financial KPI Summary Strip */}
        <div className="px-4 -mt-8 pb-4">
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <p className="text-[11px] text-slate-500">Cash in Hand (1000)</p>
              <p className="text-base sm:text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                {formatRs(summary.cash, currency)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Total Assets</p>
              <p className="text-base sm:text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                {formatRs(summary.total_assets, currency)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Total Liabilities</p>
              <p className="text-base sm:text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                {formatRs(summary.total_liabilities, currency)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Net Profit / Loss</p>
              <p
                className={`text-base sm:text-lg font-bold font-mono tabular-nums mt-0.5 ${
                  summary.net_income >= 0 ? 'text-[#0E8A3E]' : 'text-[#C62828]'
                }`}
              >
                {summary.net_income < 0 ? '-' : ''}
                {formatRs(summary.net_income, currency)}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Profit & Loss */}
      {activeTab === 'pl' && (() => {
        const pl = data.reports.income_statement;
        const isProfit = pl.net_income >= 0;
        return (
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Income Statement (Profit & Loss)</h3>
                <p className="text-xs text-slate-500">Real-time operating profit from double-entry ledger</p>
              </div>
              <button
                type="button"
                onClick={() => downloadIncomeStatementPdf(data.profile, pl)}
                className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-semibold text-white khata-gradient hover:brightness-95 rounded-xl cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Download PDF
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
                  <td colSpan={2} className="py-2 px-4 text-xs font-semibold text-slate-600">Revenue</td>
                </tr>
                {pl.revenues.length === 0 ? (
                  <tr>
                    <td className="py-2.5 px-4 text-xs text-slate-400">No revenue posted</td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs text-slate-400">0.00</td>
                  </tr>
                ) : (
                  pl.revenues.map((r) => (
                    <tr key={r.name} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 text-[13px] text-slate-800">{r.name}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[13px] text-slate-900">
                        {formatRs(r.amount, currency)}
                      </td>
                    </tr>
                  ))
                )}
                <tr className="bg-slate-50/80 font-semibold border-t border-slate-200">
                  <td className="py-2.5 px-4 text-[13px] text-slate-900">Total Revenue</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[13px] text-[#0E8A3E]">
                    {formatRs(pl.total_revenue, currency)}
                  </td>
                </tr>

                <tr className="bg-slate-50/50">
                  <td colSpan={2} className="py-2 px-4 text-xs font-semibold text-slate-600">Operating Expenses</td>
                </tr>
                {pl.expenses.length === 0 ? (
                  <tr>
                    <td className="py-2.5 px-4 text-xs text-slate-400">No expenses posted</td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs text-slate-400">0.00</td>
                  </tr>
                ) : (
                  pl.expenses.map((e) => (
                    <tr key={e.name} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 text-[13px] text-slate-800">{e.name}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[13px] text-slate-900">
                        {formatRs(e.amount, currency)}
                      </td>
                    </tr>
                  ))
                )}
                <tr className="bg-slate-50/80 font-semibold border-t border-slate-200">
                  <td className="py-2.5 px-4 text-[13px] text-slate-900">Total Expenses</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[13px] text-[#C62828]">
                    {formatRs(pl.total_expense, currency)}
                  </td>
                </tr>

                <tr className="bg-slate-100/80 border-t-2 border-slate-300">
                  <td className="py-3 px-4 font-bold text-slate-900">
                    Net Income <span className="text-xs font-normal text-slate-500">· {isProfit ? 'Net Profit' : 'Net Loss'}</span>
                  </td>
                  <td className={`py-3 px-4 text-right font-mono tabular-nums font-bold ${isProfit ? 'text-[#0E8A3E]' : 'text-[#C62828]'}`}>
                    {pl.net_income < 0 ? '-' : ''}
                    {formatRs(pl.net_income, currency)}
                  </td>
                </tr>
              </tbody>
            </table>
          </section>
        );
      })()}

      {/* Balance Sheet */}
      {activeTab === 'bs' && (() => {
        const bs = data.reports.balance_sheet;
        const isBalanced = Math.abs(bs.total_assets - bs.total_liabilities_and_equity) < 0.01;
        return (
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Balance Sheet</h3>
                <p className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
                  {isBalanced ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#0E8A3E]" />
                      <span className="text-[#0E8A3E] font-medium">
                        Accounting Equation Verified (Assets = Liabilities + Equity)
                      </span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="w-3.5 h-3.5 text-[#C62828]" />
                      <span className="text-[#C62828] font-medium">Out of Balance</span>
                    </>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => downloadBalanceSheetPdf(data.profile, bs)}
                className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-semibold text-white khata-gradient hover:brightness-95 rounded-xl cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Download PDF
              </button>
            </div>

            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Account</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                <tr className="bg-slate-50/50">
                  <td colSpan={2} className="py-2 px-4 text-xs font-semibold text-slate-600">Assets</td>
                </tr>
                {bs.assets.map((a) => (
                  <tr key={a.name} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 text-[13px] text-slate-800">{a.name}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[13px] text-slate-900">
                      {formatRs(a.amount, currency)}
                    </td>
                  </tr>
                ))}
                <tr className="bg-slate-100/80 font-semibold border-t border-slate-200">
                  <td className="py-2.5 px-4 text-[13px] text-slate-900">Total Assets</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[13px] text-slate-900">
                    {formatRs(bs.total_assets, currency)}
                  </td>
                </tr>

                <tr className="bg-slate-50/50">
                  <td colSpan={2} className="py-2 px-4 text-xs font-semibold text-slate-600">Liabilities</td>
                </tr>
                {bs.liabilities.length === 0 ? (
                  <tr>
                    <td className="py-2.5 px-4 text-xs text-slate-400">No liability balances</td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs text-slate-400">0.00</td>
                  </tr>
                ) : (
                  bs.liabilities.map((l) => (
                    <tr key={l.name} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 text-[13px] text-slate-800">{l.name}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[13px] text-slate-900">
                        {formatRs(l.amount, currency)}
                      </td>
                    </tr>
                  ))
                )}
                <tr className="bg-slate-50/80 font-semibold border-t border-slate-200">
                  <td className="py-2.5 px-4 text-[13px] text-slate-900">Total Liabilities</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[13px] text-slate-900">
                    {formatRs(bs.total_liabilities, currency)}
                  </td>
                </tr>

                <tr className="bg-slate-50/50">
                  <td colSpan={2} className="py-2 px-4 text-xs font-semibold text-slate-600">Owner's Equity</td>
                </tr>
                {bs.equities.map((eq) => (
                  <tr key={eq.name} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 text-[13px] text-slate-800">{eq.name}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[13px] text-slate-900">
                      {formatRs(eq.amount, currency)}
                    </td>
                  </tr>
                ))}
                <tr className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-4 text-[13px] text-slate-800">Current Period Net Income</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[13px] text-slate-900">
                    {formatRs(bs.current_net_income, currency)}
                  </td>
                </tr>
                <tr className="bg-slate-100/80 font-bold border-t-2 border-slate-300">
                  <td className="py-3 px-4 text-slate-900">Total Liabilities & Equity</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                    {formatRs(bs.total_liabilities_and_equity, currency)}
                  </td>
                </tr>
              </tbody>
            </table>
          </section>
        );
      })()}

      {/* Trial Balance */}
      {activeTab === 'tb' && (() => {
        const tb = data.reports.trial_balance;
        const tbBalanced = Math.abs(tb.total_debit - tb.total_credit) < 0.01;
        return (
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Trial Balance</h3>
                <p className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
                  {tbBalanced ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#0E8A3E]" />
                      <span className="text-[#0E8A3E] font-medium">Total Debits equal Total Credits</span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="w-3.5 h-3.5 text-[#C62828]" />
                      <span className="text-[#C62828] font-medium">Trial Balance Discrepancy</span>
                    </>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => downloadTrialBalancePdf(data.profile, tb)}
                className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-semibold text-white khata-gradient hover:brightness-95 rounded-xl cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Download PDF
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-4 whitespace-nowrap">Code</th>
                    <th className="py-2.5 px-4">Account</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Debit</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Credit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {tb.rows.map((r) => (
                    <tr key={r.code} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-mono tabular-nums text-xs text-slate-600">{r.code}</td>
                      <td className="py-2.5 px-4 text-[13px] font-medium text-slate-900">{r.name}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[13px] text-slate-900">
                        {r.debit > 0 ? formatMoney(r.debit) : ''}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[13px] text-slate-900">
                        {r.credit > 0 ? formatMoney(r.credit) : ''}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-slate-100/80 font-bold border-t-2 border-slate-300">
                    <td colSpan={2} className="py-3 px-4 text-slate-900">Total</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                      {formatRs(tb.total_debit, currency)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                      {formatRs(tb.total_credit, currency)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        );
      })()}

      {/* General Ledger */}
      {activeTab === 'ledger' && (
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">General Journal Ledger</h3>
              <p className="text-xs text-slate-500">{filteredEntries.length} double-entry postings</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={ledgerSearch}
                  onChange={(e) => setLedgerSearch(e.target.value)}
                  placeholder="Search entries or accounts..."
                  className="h-9 pl-8 pr-3 text-xs bg-slate-50 border border-slate-200 rounded-xl w-52"
                />
              </div>
              <button
                type="button"
                onClick={() => downloadGeneralLedgerPdf(data.profile, filteredEntries)}
                className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-semibold text-white khata-gradient hover:brightness-95 rounded-xl cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Download PDF
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Entry</th>
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-4">Description</th>
                  <th className="py-2.5 px-4">Account</th>
                  <th className="py-2.5 px-4 text-right">Debit</th>
                  <th className="py-2.5 px-4 text-right">Credit</th>
                  <th className="py-2.5 px-4 text-right">Audit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredEntries.map((entry) =>
                  entry.lines.map((line, idx) => {
                    const isFirst = idx === 0;
                    const isReversalEntry = entry.reference.startsWith('REV-');
                    const canReverse = isFirst && !entry.is_reversed && !isReversalEntry;
                    const isLastLine = idx === entry.lines.length - 1;
                    return (
                      <tr key={`${entry.id}-${idx}`} className={isLastLine ? 'border-b border-slate-200' : ''}>
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-600 align-top">
                          {isFirst ? `#${entry.id}` : ''}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-600 align-top whitespace-nowrap">
                          {isFirst ? entry.date : ''}
                        </td>
                        <td className="py-2.5 px-4 align-top">
                          {isFirst && (
                            <div>
                              <p className="text-[13px] font-medium text-slate-900">{entry.description}</p>
                              {(entry.reference || entry.is_reversed) && (
                                <p className="text-xs text-slate-500">
                                  {entry.reference && <span className="font-mono">Ref: {entry.reference}</span>}
                                  {entry.reference && entry.is_reversed && ' · '}
                                  {entry.is_reversed && <span className="text-amber-700 font-medium">Reversed</span>}
                                </p>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-[13px] text-slate-700 whitespace-nowrap">
                          <span className="font-mono text-xs text-slate-500 mr-2">{line.code}</span>
                          {line.name}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[13px] text-slate-900">
                          {line.debit > 0 ? formatMoney(line.debit) : ''}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[13px] text-slate-900">
                          {line.credit > 0 ? formatMoney(line.credit) : ''}
                        </td>
                        <td className="py-2.5 px-4 text-right align-top">
                          {canReverse &&
                            (confirmReverseId === entry.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={reversingId === entry.id}
                                  onClick={() => void handleConfirmReverse(entry.id)}
                                  className="px-2 py-1 text-xs font-medium bg-red-600 text-white rounded cursor-pointer"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmReverseId(null)}
                                  className="px-2 py-1 text-xs text-slate-600 cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmReverseId(entry.id)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-600 hover:text-red-700 rounded cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                                Reverse
                              </button>
                            ))}
                        </td>
                      </tr>
                    );
                  }),
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Chart of Accounts */}
      {activeTab === 'accounts' && (
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Chart of Accounts</h3>
                <p className="text-xs text-slate-500">{data.accounts.length} active accounts</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={accountSearch}
                  onChange={(e) => setAccountSearch(e.target.value)}
                  placeholder="Filter code or name..."
                  className="h-9 px-3 text-xs bg-slate-50 border border-slate-200 rounded-xl w-44"
                />
                <button
                  type="button"
                  onClick={() => setShowNewAccountForm((v) => !v)}
                  className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-semibold text-white khata-gradient rounded-xl cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  New Account
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl w-fit">
              {ACCOUNT_TYPES.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setAccountTypeFilter(t)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-lg cursor-pointer ${
                    accountTypeFilter === t ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {t === 'ALL' ? 'All' : t.charAt(0) + t.slice(1).toLowerCase()}
                </button>
              ))}
            </div>

            {showNewAccountForm && (
              <form
                onSubmit={handleAccountSubmit}
                className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl flex flex-wrap items-end gap-2.5"
              >
                <input
                  type="text"
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value)}
                  placeholder="Code (5600)"
                  className="h-9 px-3 text-xs font-mono bg-white border border-slate-300 rounded-lg w-24"
                />
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Account Name"
                  className="h-9 px-3 text-xs bg-white border border-slate-300 rounded-lg flex-1 min-w-[160px]"
                />
                <select
                  value={newType}
                  onChange={(e) => setNewType(e.target.value as AccountType)}
                  className="h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg"
                >
                  <option value="ASSET">Asset</option>
                  <option value="LIABILITY">Liability</option>
                  <option value="EQUITY">Equity</option>
                  <option value="REVENUE">Revenue</option>
                  <option value="EXPENSE">Expense</option>
                </select>
                <button
                  type="submit"
                  disabled={creatingAccount}
                  className="h-9 px-4 text-xs font-semibold khata-gradient text-white rounded-lg cursor-pointer"
                >
                  Create
                </button>
                {accountError && <p className="w-full text-xs text-red-700">{accountError}</p>}
              </form>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Code</th>
                  <th className="py-2.5 px-4">Account Name</th>
                  <th className="py-2.5 px-4">Type</th>
                  <th className="py-2.5 px-4 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredAccounts.map((acc: AccountBalance) => (
                  <tr key={acc.code} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-600">{acc.code}</td>
                    <td className="py-2.5 px-4 text-[13px] font-medium text-slate-900">{acc.name}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">
                      {acc.type.charAt(0) + acc.type.slice(1).toLowerCase()}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[13px] text-slate-900">
                      {formatRs(acc.balance, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
