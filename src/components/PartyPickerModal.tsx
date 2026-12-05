import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, UserPlus, Wallet, X } from 'lucide-react';
import type { PartySummary, PartyType } from '../types/accounting.ts';
import { formatRs, getInitials } from '../utils/format.ts';

interface PartyPickerFieldProps {
  parties: PartySummary[];
  value: string;
  onChange: (partyId: string) => void;
  currency?: string;
  placeholder?: string;
  allowClear?: boolean;
  clearLabel?: string;
  onRequestNewParty?: () => void;
  compact?: boolean;
  ariaLabel?: string;
  inputDataCell?: string;
  onNavigate?: (direction: 'left' | 'right' | 'up' | 'down') => void;
  onAfterPick?: () => void;
}

const CATEGORY_LABELS: Record<PartyType, string> = {
  CUSTOMER: 'Customer',
  SUPPLIER: 'Supplier',
  BOTH: 'Cust & Sup',
  OTHER: 'Other Person',
  INVESTOR: 'Investor',
  EXPENSE: 'Expense',
  BANK: 'Bank',
};

const CATEGORY_TABS: Array<{ id: PartyType | 'ALL'; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'CUSTOMER', label: 'Customers' },
  { id: 'SUPPLIER', label: 'Suppliers' },
  { id: 'BOTH', label: 'Cust & Sup' },
  { id: 'OTHER', label: 'Other' },
  { id: 'INVESTOR', label: 'Investors' },
  { id: 'EXPENSE', label: 'Expense' },
  { id: 'BANK', label: 'Bank' },
];

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderHighlightedText(text: string, query: string): React.ReactNode {
  const terms = query
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0);
  if (terms.length === 0) return text;
  const regex = new RegExp(`(${terms.map(escapeRegExp).join('|')})`, 'ig');
  const parts = text.split(regex);
  return parts.map((part, idx) =>
    terms.some((t) => part.toLowerCase() === t.toLowerCase()) ? (
      <mark
        key={idx}
        className="bg-orange-100 text-[#C82D14] rounded px-0.5 font-extrabold"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    ),
  );
}

interface DropdownCoords {
  left: number;
  width: number;
  top: number;
  placeAbove: boolean;
  maxHeight: number;
}

export const PartyPickerField: React.FC<PartyPickerFieldProps> = ({
  parties,
  value,
  onChange,
  currency = 'Rs',
  placeholder = 'Type party name to search...',
  allowClear = false,
  clearLabel = 'Cash (No Party)',
  onRequestNewParty,
  compact = false,
  ariaLabel = 'Select Party Account',
  inputDataCell,
  onNavigate,
  onAfterPick,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<PartyType | 'ALL'>('ALL');
  const [activeIndex, setActiveIndex] = useState(0);
  const [coords, setCoords] = useState<DropdownCoords | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  const selectedParty = useMemo(
    () => parties.find((p) => String(p.id) === value) ?? null,
    [parties, value],
  );

  const availableTabs = useMemo(() => {
    const counts = new Map<PartyType, number>();
    for (const p of parties) {
      counts.set(p.party_type, (counts.get(p.party_type) ?? 0) + 1);
    }
    return CATEGORY_TABS.filter((t) => t.id === 'ALL' || (counts.get(t.id) ?? 0) > 0);
  }, [parties]);

  const filteredParties = useMemo(() => {
    const terms = query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    return parties.filter((p) => {
      if (categoryFilter !== 'ALL' && p.party_type !== categoryFilter) return false;
      if (terms.length === 0) return true;
      const haystack = `${p.name} ${p.phone || ''} ${CATEGORY_LABELS[p.party_type]}`.toLowerCase();
      return terms.every((term) => haystack.includes(term));
    });
  }, [parties, categoryFilter, query]);

  const updatePosition = useCallback(() => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const vv = window.visualViewport;
    const vpHeight = vv ? vv.height : window.innerHeight;
    const vpWidth = vv ? vv.width : window.innerWidth;
    const vpTop = vv ? vv.offsetTop : 0;

    const minPanelWidth = Math.min(340, vpWidth - 16);
    const desiredWidth = Math.max(rect.width, minPanelWidth);
    const maxAllowedLeft = Math.max(8, vpWidth - desiredWidth - 8);
    const left = Math.min(Math.max(8, rect.left), maxAllowedLeft);

    const spaceBelow = vpTop + vpHeight - rect.bottom - 10;
    const spaceAbove = rect.top - vpTop - 10;

    if (spaceBelow >= 220 || spaceBelow >= spaceAbove) {
      setCoords({
        left,
        width: desiredWidth,
        top: rect.bottom + 6,
        placeAbove: false,
        maxHeight: Math.min(360, Math.max(160, spaceBelow)),
      });
    } else {
      setCoords({
        left,
        width: desiredWidth,
        top: rect.top - 6,
        placeAbove: true,
        maxHeight: Math.min(360, Math.max(160, spaceAbove)),
      });
    }
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, filteredParties.length, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const handleReposition = () => updatePosition();
    window.addEventListener('scroll', handleReposition, true);
    window.addEventListener('resize', handleReposition);
    window.visualViewport?.addEventListener('resize', handleReposition);
    window.visualViewport?.addEventListener('scroll', handleReposition);
    return () => {
      window.removeEventListener('scroll', handleReposition, true);
      window.removeEventListener('resize', handleReposition);
      window.visualViewport?.removeEventListener('resize', handleReposition);
      window.visualViewport?.removeEventListener('scroll', handleReposition);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (containerRef.current?.contains(target) || dropdownRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
      setQuery('');
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
  }, [open]);

  const openDropdown = () => {
    if (!open) {
      setQuery('');
      setCategoryFilter('ALL');
      setActiveIndex(0);
      setOpen(true);
    }
  };

  const handlePick = (nextId: string) => {
    onChange(nextId);
    setQuery('');
    setOpen(false);
    if (onAfterPick) {
      onAfterPick();
    } else if (!onNavigate) {
      inputRef.current?.blur();
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = e.target.value;
    setQuery(next);
    setActiveIndex(0);
    if (!open) {
      setCategoryFilter('ALL');
      setOpen(true);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        if (onNavigate) {
          onNavigate('down');
          return;
        }
        openDropdown();
        return;
      }
      if (filteredParties.length === 0 && onNavigate) {
        setOpen(false);
        setQuery('');
        onNavigate('down');
        return;
      }
      setActiveIndex((prev) =>
        filteredParties.length > 0 ? Math.min(prev + 1, filteredParties.length - 1) : 0,
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        if (onNavigate) {
          onNavigate('up');
          return;
        }
        openDropdown();
        return;
      }
      if ((activeIndex === 0 || filteredParties.length === 0) && !query.trim() && onNavigate) {
        setOpen(false);
        setQuery('');
        onNavigate('up');
        return;
      }
      setActiveIndex((prev) => Math.max(prev - 1, 0));
    } else if (e.key === 'ArrowLeft') {
      if (onNavigate) {
        const el = e.currentTarget;
        const start = el.selectionStart ?? 0;
        const end = el.selectionEnd ?? 0;
        const len = el.value.length;
        const atStart = start === 0 && end === 0;
        const allSelected = len > 0 && start === 0 && end === len;
        if (!open || atStart || allSelected) {
          e.preventDefault();
          setOpen(false);
          setQuery('');
          onNavigate('left');
        }
      }
    } else if (e.key === 'ArrowRight') {
      if (onNavigate) {
        const el = e.currentTarget;
        const start = el.selectionStart ?? 0;
        const end = el.selectionEnd ?? 0;
        const len = el.value.length;
        const atEnd = start === len && end === len;
        const allSelected = len > 0 && start === 0 && end === len;
        if (!open || atEnd || allSelected) {
          e.preventDefault();
          setOpen(false);
          setQuery('');
          onNavigate('right');
        }
      }
    } else if (e.key === 'Enter') {
      if (open && filteredParties.length > 0) {
        e.preventDefault();
        const chosen = filteredParties[Math.min(activeIndex, filteredParties.length - 1)];
        if (chosen) handlePick(String(chosen.id));
      } else if (!open && onNavigate) {
        e.preventDefault();
        onNavigate('right');
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
      setQuery('');
      if (!onNavigate) {
        inputRef.current?.blur();
      }
    } else if (e.key === 'Tab') {
      setOpen(false);
      setQuery('');
    }
  };

  const inputValue = open ? query : selectedParty ? selectedParty.name : '';
  const inputPlaceholder = open
    ? selectedParty
      ? `${selectedParty.name} — type word to change...`
      : 'Type party name or phone...'
    : placeholder;

  return (
    <>
      <div ref={containerRef} className="flex items-center gap-1.5 w-full min-w-0">
        <div
          className={`flex-1 min-w-0 ${
            compact ? 'h-10 px-2.5' : 'h-11 px-3'
          } rounded-xl border bg-white flex items-center gap-2 transition-colors ${
            open
              ? 'border-[#EE5A24] ring-2 ring-[#EE5A24]/15'
              : selectedParty
                ? 'border-[#F7B59B] hover:border-[#EE5A24]'
                : 'border-slate-300 hover:border-[#EE5A24]'
          }`}
        >
          {selectedParty && !open ? (
            <span className="w-7 h-7 rounded-full bg-[#FFF6F2] border border-[#FCD6C6] text-[#D9381E] text-[11px] font-bold flex items-center justify-center shrink-0">
              {getInitials(selectedParty.name)}
            </span>
          ) : (
            <Search className="w-4 h-4 text-[#D9381E] shrink-0" />
          )}

          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-autocomplete="list"
            aria-label={ariaLabel}
            data-entry-cell={inputDataCell}
            value={inputValue}
            placeholder={inputPlaceholder}
            onFocus={openDropdown}
            onClick={openDropdown}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            className={`flex-1 min-w-0 h-full bg-transparent text-sm focus:outline-none ${
              selectedParty && !open ? 'font-semibold text-slate-900' : 'font-medium text-slate-900'
            } placeholder:text-slate-400 placeholder:font-normal`}
          />

          {selectedParty && !open && (
            <span
              className={`text-[11px] font-mono tabular-nums font-semibold shrink-0 hidden sm:inline ${
                selectedParty.balance >= 0 ? 'text-[#0E8A3E]' : 'text-[#C62828]'
              }`}
            >
              {formatRs(Math.abs(selectedParty.balance), currency)}{' '}
              {selectedParty.balance >= 0 ? 'Give' : 'Get'}
            </span>
          )}

          {open && query ? (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setQuery('');
                setActiveIndex(0);
                inputRef.current?.focus();
              }}
              aria-label="Clear search text"
              className="w-6 h-6 rounded-full text-slate-400 hover:text-slate-700 flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (open) {
                  setOpen(false);
                  setQuery('');
                } else {
                  openDropdown();
                  inputRef.current?.focus();
                }
              }}
              aria-label="Toggle party suggestions"
              className="w-6 h-6 rounded-full text-[#D9381E] flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ChevronDown
                className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`}
              />
            </button>
          )}
        </div>

        {allowClear && selectedParty && (
          <button
            type="button"
            onClick={() => {
              onChange('');
              setQuery('');
              setOpen(false);
            }}
            aria-label="Clear selected party"
            title="Switch to Cash (No Party)"
            className={`${
              compact ? 'w-10 h-10' : 'w-11 h-11'
            } rounded-xl border border-slate-200 text-slate-400 hover:text-[#D9381E] hover:bg-[#FFF6F2] flex items-center justify-center shrink-0 cursor-pointer`}
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {open &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={dropdownRef}
            style={{
              position: 'fixed',
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              top: `${coords.top}px`,
              transform: coords.placeAbove ? 'translateY(-100%)' : undefined,
              maxHeight: `${coords.maxHeight}px`,
              zIndex: 90,
            }}
            className="bg-white rounded-2xl border-2 border-[#EE5A24]/35 shadow-2xl overflow-hidden flex flex-col"
          >
            {/* Orange Accent Header Strip with Category Tabs */}
            <div className="bg-[#FFF6F2] border-b border-[#FCD6C6] px-3 py-2 space-y-2 shrink-0">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-bold text-[#C82D14]">
                  {query.trim()
                    ? `${filteredParties.length} ${
                        filteredParties.length === 1 ? 'match' : 'matches'
                      } for "${query.trim()}"`
                    : `${filteredParties.length} party ${
                        filteredParties.length === 1 ? 'account' : 'accounts'
                      }`}
                </span>
                {onRequestNewParty && (
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setOpen(false);
                      setQuery('');
                      onRequestNewParty();
                    }}
                    className="px-2.5 py-1 rounded-lg bg-[#EE5A24] text-white hover:brightness-95 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <UserPlus className="w-3 h-3" />
                    <span>New Party</span>
                  </button>
                )}
              </div>

              {availableTabs.length > 2 && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  {availableTabs.map((tab) => {
                    const active = categoryFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setCategoryFilter(tab.id);
                          setActiveIndex(0);
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#EE5A24] text-white shadow-2xs'
                            : 'bg-white border border-[#F7B59B] text-slate-700 hover:border-[#EE5A24]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Matching Party Results */}
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {allowClear && !query.trim() && categoryFilter === 'ALL' && (
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handlePick('')}
                  className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-2.5 text-left transition-colors cursor-pointer ${
                    !value ? 'bg-[#FFF6F2]' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                        !value ? 'bg-[#EE5A24] text-white' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      <Wallet className="w-3.5 h-3.5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                        {clearLabel}
                      </p>
                      <p className="text-[11px] text-slate-500">Direct cash entry</p>
                    </div>
                  </div>
                  {!value && <Check className="w-4 h-4 text-[#EE5A24] shrink-0" />}
                </button>
              )}

              {filteredParties.length === 0 ? (
                <div className="p-5 text-center space-y-2">
                  <p className="text-xs sm:text-sm font-medium text-slate-600">
                    No party matched &ldquo;{query.trim()}&rdquo;.
                  </p>
                  {onRequestNewParty && (
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setOpen(false);
                        setQuery('');
                        onRequestNewParty();
                      }}
                      className="h-9 px-3.5 rounded-xl khata-gradient text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      Add New Party
                    </button>
                  )}
                </div>
              ) : (
                filteredParties.map((p, idx) => {
                  const isSelected = String(p.id) === value;
                  const isHighlighted = idx === activeIndex;
                  const balPos = p.balance >= 0;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handlePick(String(p.id))}
                      onMouseEnter={() => setActiveIndex(idx)}
                      className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-2.5 text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#FFF6F2]'
                          : isHighlighted
                            ? 'bg-orange-50/70'
                            : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${
                            isSelected
                              ? 'bg-[#EE5A24] text-white'
                              : 'bg-[#FFF6F2] border border-[#FCD6C6] text-[#D9381E]'
                          }`}
                        >
                          {getInitials(p.name)}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-slate-900 truncate">
                            {renderHighlightedText(p.name, query)}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {renderHighlightedText(CATEGORY_LABELS[p.party_type], query)}
                            {p.phone ? (
                              <>
                                {' · '}
                                {renderHighlightedText(p.phone, query)}
                              </>
                            ) : null}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <div className="text-right">
                          <p
                            className={`text-xs sm:text-sm font-bold font-mono tabular-nums ${
                              p.balance === 0
                                ? 'text-slate-500'
                                : balPos
                                  ? 'text-[#0E8A3E]'
                                  : 'text-[#C62828]'
                            }`}
                          >
                            {formatRs(Math.abs(p.balance), currency)}
                          </p>
                          <p className="text-[10px] text-slate-500">
                            {p.balance === 0 ? 'Settled' : balPos ? 'You give' : 'You get'}
                          </p>
                        </div>
                        {isSelected && <Check className="w-4 h-4 text-[#EE5A24] shrink-0" />}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};
