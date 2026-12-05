import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, Delete, Mic, MicOff, CornerDownLeft } from 'lucide-react';
import type { StockItem } from '../types/accounting.ts';
import { formatExpressionWithCommas, formatMoney } from '../utils/format.ts';

interface CalculatorEntryScreenProps {
  direction: 'GAVE' | 'GOT';
  partyName: string;
  stockItems: StockItem[];
  initialAmount?: number;
  initialMemo?: string;
  initialDate?: string;
  onBack: () => void;
  onSave: (payload: {
    amount: number;
    memo: string;
    tx_date: string;
    counter_account_code: string;
    item_count: number;
  }) => Promise<void>;
}

function evaluateExpression(expr: string): number {
  const cleaned = expr.replace(/[^0-9+\-*/.%]/g, '');
  if (!cleaned) return 0;
  try {
    // Convert trailing percentage like 100+10% safely or simple /100
    const normalized = cleaned.replace(/(\d+(?:\.\d+)?)%/g, '($1/100)');
    // eslint-disable-next-line no-new-func
    const val = Function(`"use strict"; return (${normalized});`)();
    if (typeof val === 'number' && Number.isFinite(val)) {
      return Math.max(0, Number(val.toFixed(2)));
    }
    return 0;
  } catch {
    const fallback = parseFloat(cleaned);
    return Number.isFinite(fallback) ? Math.max(0, fallback) : 0;
  }
}

export const CalculatorEntryScreen: React.FC<CalculatorEntryScreenProps> = ({
  direction,
  partyName,
  stockItems,
  initialAmount,
  initialMemo,
  initialDate,
  onBack,
  onSave,
}) => {
  const isGot = direction === 'GOT';
  const [expr, setExpr] = useState(initialAmount && initialAmount > 0 ? String(initialAmount) : '');
  const [memory, setMemory] = useState(0);
  const [memo, setMemo] = useState(initialMemo || '');
  const [txDate, setTxDate] = useState(initialDate || new Date().toISOString().slice(0, 10));
  const counterAccount = isGot ? '1000' : '4000';
  const [showItemPicker, setShowItemPicker] = useState(false);
  const [selectedItemNames, setSelectedItemNames] = useState<string[]>([]);
  const [listening, setListening] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const amountInputRef = useRef<HTMLInputElement | null>(null);
  const pendingNonCommaCaretRef = useRef<number | null>(null);

  const computedAmount = useMemo(() => evaluateExpression(expr), [expr]);
  const formattedExpr = useMemo(() => formatExpressionWithCommas(expr), [expr]);

  useLayoutEffect(() => {
    if (pendingNonCommaCaretRef.current === null) return;
    const el = amountInputRef.current;
    const target = pendingNonCommaCaretRef.current;
    pendingNonCommaCaretRef.current = null;
    if (el && document.activeElement === el) {
      let nextPos = formattedExpr.length;
      if (target <= 0) {
        nextPos = 0;
      } else {
        let seen = 0;
        for (let i = 0; i < formattedExpr.length; i++) {
          if (formattedExpr[i] !== ',') {
            seen++;
            if (seen >= target) {
              nextPos = i + 1;
              break;
            }
          }
        }
      }
      try {
        el.setSelectionRange(nextPos, nextPos);
      } catch {
        // Ignore selection errors
      }
    }
  }, [formattedExpr]);

  const appendToken = useCallback((token: string) => {
    setError(null);
    setExpr((prev) => {
      const operators = new Set(['+', '-', '*', '/']);
      const last = prev.slice(-1);
      if (operators.has(token) && (!prev || operators.has(last))) {
        if (!prev) return '';
        return prev.slice(0, -1) + token;
      }
      if (token === '.') {
        const segments = prev.split(/[+\-*/]/);
        const currentSeg = segments[segments.length - 1] || '';
        if (currentSeg.includes('.')) return prev;
        return prev ? prev + '.' : '0.';
      }
      return prev + token;
    });
  }, []);

  const handleBackspace = useCallback(() => {
    setExpr((prev) => prev.slice(0, -1));
  }, []);

  const handleEquals = useCallback(() => {
    const val = evaluateExpression(expr);
    setExpr(val > 0 ? String(val) : '');
  }, [expr]);

  const handleSave = useCallback(async () => {
    setError(null);
    if (computedAmount <= 0) {
      setError('Enter an amount greater than zero.');
      return;
    }
    setSaving(true);
    try {
      const itemSummary =
        selectedItemNames.length > 0 ? ` (${selectedItemNames.join(', ')})` : '';
      await onSave({
        amount: computedAmount,
        memo: `${memo.trim() || (isGot ? 'Payment received' : 'Cash / Goods given')}${itemSummary}`,
        tx_date: txDate,
        counter_account_code: counterAccount,
        item_count: selectedItemNames.length,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save transaction.');
      setSaving(false);
    }
  }, [computedAmount, counterAccount, isGot, memo, onSave, selectedItemNames, txDate]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (/^[0-9.]$/.test(e.key)) {
        e.preventDefault();
        appendToken(e.key);
      } else if (e.key === '+' || e.key === '-' || e.key === '*' || e.key === '/') {
        e.preventDefault();
        appendToken(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Enter' || e.key === '=') {
        e.preventDefault();
        handleEquals();
      } else if (e.key === 'Escape') {
        onBack();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [appendToken, handleBackspace, handleEquals, onBack]);

  const startVoiceMemo = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        onstart: (() => void) | null;
        onend: (() => void) | null;
        onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        onstart: (() => void) | null;
        onend: (() => void) | null;
        onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
        start: () => void;
      };
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      setError('Voice dictation is not supported in this browser.');
      return;
    }
    const rec = new SR();
    rec.lang = 'en-PK';
    rec.onstart = () => setListening(true);
    rec.onend = () => setListening(false);
    rec.onresult = (ev) => {
      const transcript = ev.results[0]?.[0]?.transcript || '';
      if (transcript) {
        setMemo((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.start();
  };

  const addStockItem = (item: StockItem) => {
    const nextAmt = computedAmount + item.sale_price;
    setExpr(String(nextAmt));
    setSelectedItemNames((prev) => [...prev, item.name]);
    setShowItemPicker(false);
  };

  const headerBg = isGot ? 'bg-[#0E8A3E]' : 'bg-[#C62828]';
  const accentText = isGot ? 'text-[#0E8A3E]' : 'text-[#C62828]';
  const btnBg = isGot
    ? 'bg-[#0E8A3E] hover:bg-[#0B7132]'
    : 'bg-[#C62828] hover:bg-[#A61E1E]';

  return (
    <div className="min-h-[calc(100vh-1rem)] lg:min-h-0 flex flex-col bg-white rounded-2xl overflow-hidden border border-slate-200 shadow-sm">
      {/* Colored Header matching Screenshot 3 */}
      <header className={`${headerBg} text-white px-4 py-4 flex items-center gap-3`}>
        <button
          type="button"
          onClick={onBack}
          aria-label="Go back"
          className="w-10 h-10 -ml-1 rounded-full flex items-center justify-center hover:bg-white/15 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="text-base sm:text-lg font-semibold truncate font-display">
            {isGot ? 'You Got' : 'You Gave'} Rs {formatMoney(computedAmount)}{' '}
            {isGot ? 'From' : 'To'} {partyName}
          </h2>
        </div>
      </header>

      {/* Form Body */}
      <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4 bg-white">
        <div className="space-y-3">
          {/* Amount Input Box (supports both direct keyboard typing and calculator keypad) */}
          <div
            className={`flex items-center justify-between px-4 py-2.5 rounded-2xl border bg-slate-50/50 transition-colors ${
              isGot
                ? 'border-slate-200 focus-within:border-[#0E8A3E] focus-within:bg-white'
                : 'border-slate-200 focus-within:border-[#C62828] focus-within:bg-white'
            }`}
          >
            <div className="flex items-baseline gap-2 min-w-0 flex-1">
              <span className={`text-lg font-semibold shrink-0 ${accentText}`}>Rs</span>
              <input
                ref={amountInputRef}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                autoFocus
                aria-label="Amount"
                value={formattedExpr}
                onChange={(e) => {
                  setError(null);
                  const raw = e.target.value;
                  const selStart = e.target.selectionStart ?? raw.length;
                  const sanitizedBefore = raw
                    .slice(0, selStart)
                    .replace(/,/g, '')
                    .replace(/[^0-9+\-*/.%]/g, '');
                  pendingNonCommaCaretRef.current = sanitizedBefore.length;
                  const sanitized = raw
                    .replace(/,/g, '')
                    .replace(/[^0-9+\-*/.%]/g, '');
                  setExpr(sanitized);
                }}
                onKeyDown={(e) => {
                  const el = e.currentTarget;
                  const start = el.selectionStart;
                  const end = el.selectionEnd;
                  if (
                    e.key === 'Backspace' &&
                    start !== null &&
                    end !== null &&
                    start === end &&
                    start > 0 &&
                    formattedExpr[start - 1] === ','
                  ) {
                    e.preventDefault();
                    const nonCommasBefore = formattedExpr
                      .slice(0, start - 1)
                      .replace(/,/g, '').length;
                    if (nonCommasBefore > 0) {
                      const idx = nonCommasBefore - 1;
                      pendingNonCommaCaretRef.current = idx;
                      setExpr((prev) => prev.slice(0, idx) + prev.slice(idx + 1));
                    }
                    return;
                  }
                  if (
                    e.key === 'Delete' &&
                    start !== null &&
                    end !== null &&
                    start === end &&
                    start < formattedExpr.length &&
                    formattedExpr[start] === ','
                  ) {
                    e.preventDefault();
                    const nonCommasBefore = formattedExpr
                      .slice(0, start)
                      .replace(/,/g, '').length;
                    pendingNonCommaCaretRef.current = nonCommasBefore;
                    setExpr((prev) => prev.slice(0, nonCommasBefore) + prev.slice(nonCommasBefore + 1));
                    return;
                  }
                  if (e.key === '=' || e.key === 'Enter') {
                    e.preventDefault();
                    handleEquals();
                  } else if (e.key === 'Escape') {
                    onBack();
                  }
                }}
                placeholder="0"
                className="w-full min-w-0 bg-transparent text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900 placeholder:text-slate-400 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={handleBackspace}
              aria-label="Backspace"
              className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-200/70 cursor-pointer shrink-0"
            >
              <Delete className="w-5 h-5" />
            </button>
          </div>

          {/* Add Items / Account Row */}
          <div className="rounded-2xl border border-slate-200 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowItemPicker((v) => !v)}
              className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <div>
                <span className={`text-sm font-medium ${accentText}`}>
                  {selectedItemNames.length > 0
                    ? `Items Added (${selectedItemNames.length})`
                    : 'Date / Quick-Add Stock Items'}
                </span>
                {selectedItemNames.length > 0 && (
                  <p className="text-xs text-slate-500 truncate mt-0.5">
                    {selectedItemNames.join(', ')}
                  </p>
                )}
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
            </button>

            {showItemPicker && (
              <div className="p-3 bg-slate-50 border-t border-slate-200 space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Transaction Date
                  </label>
                  <input
                    type="date"
                    value={txDate}
                    onChange={(e) => setTxDate(e.target.value)}
                    className="w-full sm:w-56 h-9 px-2.5 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                  />
                </div>

                {stockItems.length > 0 && (
                  <div>
                    <p className="text-xs font-medium text-slate-600 mb-1.5">
                      Quick-add from Stock Book (adds sale price)
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {stockItems.map((it) => (
                        <button
                          key={it.id}
                          type="button"
                          onClick={() => addStockItem(it)}
                          className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 hover:border-slate-400 rounded-lg text-slate-800 cursor-pointer"
                        >
                          + {it.name}{it.sale_price > 0 ? ` (Rs ${formatMoney(it.sale_price)})` : ''}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Memo / Attach Voice Note Row */}
          <div className="flex items-center gap-2 px-4 py-2 rounded-2xl border border-slate-200 bg-white">
            <input
              type="text"
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="Enter note or tap mic to attach voice note..."
              className={`flex-1 h-9 text-sm bg-transparent focus:outline-none placeholder:${accentText}/70 text-slate-900`}
            />
            <button
              type="button"
              onClick={startVoiceMemo}
              aria-label="Dictate voice note"
              className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                listening
                  ? 'bg-red-600 text-white'
                  : `${accentText} hover:bg-slate-100`
              }`}
            >
              {listening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>
          </div>

          {error && (
            <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 px-3 py-2 rounded-xl">
              {error}
            </p>
          )}
        </div>

        {/* Save Button + Calculator Keypad */}
        <div className="space-y-3 pt-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className={`w-full h-12 rounded-full text-white font-bold text-sm tracking-wide shadow-md transition-all active:scale-[0.99] cursor-pointer disabled:opacity-50 ${btnBg}`}
          >
            {saving ? 'SAVING...' : 'SAVE'}
          </button>

          {/* Calculator Keypad matching Screenshot 3 */}
          <div className="bg-slate-100/80 p-2.5 rounded-2xl border border-slate-200/70 select-none">
            <div className="grid grid-cols-4 gap-2">
              <button
                type="button"
                onClick={() => {
                  setExpr('');
                  setError(null);
                }}
                className="h-12 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-900 font-semibold text-sm cursor-pointer active:scale-95 transition-transform"
              >
                AC
              </button>
              <button
                type="button"
                onClick={() => setMemory((m) => m + computedAmount)}
                className="h-12 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-900 font-semibold text-sm cursor-pointer active:scale-95 transition-transform"
              >
                M+
              </button>
              <button
                type="button"
                onClick={() => setMemory((m) => m - computedAmount)}
                className="h-12 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-900 font-semibold text-sm cursor-pointer active:scale-95 transition-transform"
              >
                M-
              </button>
              <button
                type="button"
                onClick={handleBackspace}
                aria-label="Keypad backspace"
                className="h-12 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-900 flex items-center justify-center cursor-pointer active:scale-95 transition-transform"
              >
                <Delete className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={() => appendToken('%')}
                className="h-12 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-900 font-semibold text-base cursor-pointer active:scale-95 transition-transform"
              >
                %
              </button>
              <button
                type="button"
                onClick={() => appendToken('/')}
                className="h-12 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-900 font-semibold text-lg cursor-pointer active:scale-95 transition-transform"
              >
                ÷
              </button>
              <button
                type="button"
                onClick={() => appendToken('*')}
                className="h-12 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-900 font-semibold text-lg cursor-pointer active:scale-95 transition-transform"
              >
                ×
              </button>
              <button
                type="button"
                onClick={() => appendToken('-')}
                className="h-12 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-900 font-semibold text-lg cursor-pointer active:scale-95 transition-transform"
              >
                −
              </button>

              <button
                type="button"
                onClick={() => appendToken('7')}
                className="h-12 rounded-xl bg-white hover:bg-slate-50 text-slate-900 font-semibold text-lg shadow-2xs cursor-pointer active:scale-95 transition-transform"
              >
                7
              </button>
              <button
                type="button"
                onClick={() => appendToken('8')}
                className="h-12 rounded-xl bg-white hover:bg-slate-50 text-slate-900 font-semibold text-lg shadow-2xs cursor-pointer active:scale-95 transition-transform"
              >
                8
              </button>
              <button
                type="button"
                onClick={() => appendToken('9')}
                className="h-12 rounded-xl bg-white hover:bg-slate-50 text-slate-900 font-semibold text-lg shadow-2xs cursor-pointer active:scale-95 transition-transform"
              >
                9
              </button>
              <button
                type="button"
                onClick={() => appendToken('+')}
                className="h-12 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-900 font-semibold text-lg cursor-pointer active:scale-95 transition-transform"
              >
                +
              </button>

              <button
                type="button"
                onClick={() => appendToken('4')}
                className="h-12 rounded-xl bg-white hover:bg-slate-50 text-slate-900 font-semibold text-lg shadow-2xs cursor-pointer active:scale-95 transition-transform"
              >
                4
              </button>
              <button
                type="button"
                onClick={() => appendToken('5')}
                className="h-12 rounded-xl bg-white hover:bg-slate-50 text-slate-900 font-semibold text-lg shadow-2xs cursor-pointer active:scale-95 transition-transform"
              >
                5
              </button>
              <button
                type="button"
                onClick={() => appendToken('6')}
                className="h-12 rounded-xl bg-white hover:bg-slate-50 text-slate-900 font-semibold text-lg shadow-2xs cursor-pointer active:scale-95 transition-transform"
              >
                6
              </button>
              <button
                type="button"
                onClick={handleEquals}
                className="h-12 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-900 font-semibold text-lg cursor-pointer active:scale-95 transition-transform"
              >
                =
              </button>

              <button
                type="button"
                onClick={() => appendToken('1')}
                className="h-12 rounded-xl bg-white hover:bg-slate-50 text-slate-900 font-semibold text-lg shadow-2xs cursor-pointer active:scale-95 transition-transform"
              >
                1
              </button>
              <button
                type="button"
                onClick={() => appendToken('2')}
                className="h-12 rounded-xl bg-white hover:bg-slate-50 text-slate-900 font-semibold text-lg shadow-2xs cursor-pointer active:scale-95 transition-transform"
              >
                2
              </button>
              <button
                type="button"
                onClick={() => appendToken('3')}
                className="h-12 rounded-xl bg-white hover:bg-slate-50 text-slate-900 font-semibold text-lg shadow-2xs cursor-pointer active:scale-95 transition-transform"
              >
                3
              </button>
              <button
                type="button"
                onClick={() => {
                  if (memory > 0) setExpr(String(memory));
                  else handleEquals();
                }}
                title={memory > 0 ? `Recall M=${formatMoney(memory)}` : 'Evaluate'}
                className="row-span-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-900 flex items-center justify-center cursor-pointer active:scale-95 transition-transform"
              >
                <CornerDownLeft className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={() => appendToken('0')}
                className="col-span-2 h-12 rounded-xl bg-white hover:bg-slate-50 text-slate-900 font-semibold text-lg shadow-2xs cursor-pointer active:scale-95 transition-transform"
              >
                0
              </button>
              <button
                type="button"
                onClick={() => appendToken('.')}
                className="h-12 rounded-xl bg-white hover:bg-slate-50 text-slate-900 font-semibold text-lg shadow-2xs cursor-pointer active:scale-95 transition-transform"
              >
                .
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
