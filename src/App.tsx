import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BarChart3,
  ChevronRight,
  Cloud,
  Factory,
  FilePlus2,
  Home,
  LayoutGrid,
  ListPlus,
  Menu,
  Package,
  Receipt,
  ShoppingBag,
  Sparkles,
  Users,
  WifiOff,
} from 'lucide-react';
import { AllTransactionsView } from './components/AllTransactionsView.tsx';
import { BillBookViews } from './components/BillBookViews.tsx';
import { CalculatorEntryScreen } from './components/CalculatorEntryScreen.tsx';
import { ChoiceBottomSheet } from './components/ChoiceBottomSheet.tsx';
import { CreateNewBillView } from './components/CreateNewBillView.tsx';
import { DriveBackupView } from './components/DriveBackupView.tsx';
import { FinancialViews } from './components/FinancialViews.tsx';
import { makeEmptyNewEntryRow, NewEntryView } from './components/NewEntryView.tsx';
import {
  BusinessProfileModal,
  StockBookView,
} from './components/KhataModules.tsx';
import { PartyViews } from './components/PartyViews.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { SteelMillsView } from './components/SteelMillsView.tsx';
import { VoiceAssistantPanel } from './components/VoiceAssistantPanel.tsx';
import type {
  AiExtractedTransaction,
  BatchPartyEntryPayload,
  BillCategory,
  BusinessProfile,
  ChatTurn,
  DashboardData,
  NewEntryDraftState,
  PartySummary,
  PartyType,
} from './types/accounting.ts';
import { formatMonthLabel, formatRs } from './utils/format.ts';
import {
  loadBusinessProfileBackup,
  loadPreviewBackup,
  saveBusinessProfileBackup,
  syncPreviewBackupFromServer,
} from './utils/previewPersistence.ts';

const DEFAULT_BUSINESS_PROFILE: BusinessProfile = {
  business_name: 'Mushtaq Ahmad Traders',
  owner_name: 'Mushtaq Ahmad',
  phone: '03047337981',
  currency: 'Rs',
  address: 'Main Commercial Market, Lahore',
};

function isSeedDefaultProfile(p: BusinessProfile): boolean {
  const addr = p.address.trim();
  return (
    p.business_name.trim() === 'Mushtaq Ahmad Traders' &&
    p.owner_name.trim() === 'Mushtaq Ahmad' &&
    p.phone.trim() === '03047337981' &&
    (p.currency || 'Rs').trim() === 'Rs' &&
    (addr === '' || addr === 'Main Commercial Market, Lahore')
  );
}

type ScreenView =
  | 'home'
  | 'party'
  | 'new-entry'
  | 'create-bill'
  | 'bills'
  | 'stock'
  | 'steel-mills'
  | 'transactions'
  | 'reports'
  | 'backup'
  | 'calculator';

const NEW_ENTRY_DRAFT_KEY = 'ledgervoice_new_entry_draft_v1';

function createFreshNewEntryDraft(): NewEntryDraftState {
  return {
    txDate: new Date().toISOString().slice(0, 10),
    reference: '',
    editingBatchRef: null,
    rows: [
      makeEmptyNewEntryRow(1),
      makeEmptyNewEntryRow(2),
      makeEmptyNewEntryRow(3),
    ],
  };
}

function loadInitialNewEntryDraft(): NewEntryDraftState {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return createFreshNewEntryDraft();
    }
    const raw = window.localStorage.getItem(NEW_ENTRY_DRAFT_KEY);
    if (!raw) return createFreshNewEntryDraft();
    const parsed = JSON.parse(raw) as Partial<NewEntryDraftState>;
    if (!parsed || !Array.isArray(parsed.rows) || parsed.rows.length === 0) {
      return createFreshNewEntryDraft();
    }
    return {
      txDate: typeof parsed.txDate === 'string' && parsed.txDate ? parsed.txDate : new Date().toISOString().slice(0, 10),
      reference: typeof parsed.reference === 'string' ? parsed.reference : '',
      editingBatchRef: typeof parsed.editingBatchRef === 'string' ? parsed.editingBatchRef : null,
      rows: parsed.rows.map((r, i) => ({
        uid: typeof r?.uid === 'string' && r.uid ? r.uid : makeEmptyNewEntryRow(i + 1).uid,
        partyId: typeof r?.partyId === 'string' ? r.partyId : '',
        memo: typeof r?.memo === 'string' ? r.memo : '',
        debit: typeof r?.debit === 'string' ? r.debit : '',
        credit: typeof r?.credit === 'string' ? r.credit : '',
      })),
    };
  } catch {
    return createFreshNewEntryDraft();
  }
}

export default function App() {
  const [screen, setScreen] = useState<ScreenView>('home');
  const [dashData, setDashData] = useState<DashboardData | null>(null);
  const [loadingDash, setLoadingDash] = useState(true);

  const [selectedPartyId, setSelectedPartyId] = useState<number | null>(null);
  const [billEditId, setBillEditId] = useState<number | null>(null);
  const [billViewId, setBillViewId] = useState<number | null>(null);
  const [billCreateType, setBillCreateType] = useState<'BILL' | 'PURCHASE_BILL' | null>(null);
  const [billCreateCategory, setBillCreateCategory] = useState<BillCategory | null>(null);
  const [billCreateAutoSale, setBillCreateAutoSale] = useState<boolean>(false);
  const [activeAqtRate, setActiveAqtRate] = useState<number | null>(() => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const raw = window.localStorage.getItem('khata_active_aqt_rate');
        if (raw) {
          const parsed = Number(raw);
          if (Number.isFinite(parsed) && parsed > 0) return parsed;
        }
      }
    } catch {
      // Ignore storage errors
    }
    return null;
  });

  useEffect(() => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        if (activeAqtRate !== null && activeAqtRate > 0) {
          window.localStorage.setItem('khata_active_aqt_rate', String(activeAqtRate));
        } else {
          window.localStorage.removeItem('khata_active_aqt_rate');
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, [activeAqtRate]);

  const [newEntryDraft, setNewEntryDraft] = useState<NewEntryDraftState>(() =>
    loadInitialNewEntryDraft(),
  );

  useEffect(() => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(NEW_ENTRY_DRAFT_KEY, JSON.stringify(newEntryDraft));
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [newEntryDraft]);

  // Choice Sheet -> Calculator Flow
  const [choiceSheet, setChoiceSheet] = useState<{
    open: boolean;
    party: PartySummary | null;
    direction: 'GAVE' | 'GOT';
  }>({ open: false, party: null, direction: 'GOT' });

  const [calcState, setCalcState] = useState<{
    party: PartySummary;
    direction: 'GAVE' | 'GOT';
    initialAmount?: number;
    initialMemo?: string;
    initialDate?: string;
  } | null>(null);

  // Modals
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);

  // AI Assistant state
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [mode, setMode] = useState<'ai' | 'offline'>('ai');
  const [ttsEnabled, setTtsEnabled] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  const initialSyncDoneRef = useRef(false);

  const refreshDashboard = useCallback(async () => {
    try {
      const res = await fetch('/api/dashboard');
      if (!res.ok) {
        let serverErr = 'Failed to load Khata dashboard.';
        try {
          const errJson = (await res.json()) as { error?: string };
          if (errJson?.error) serverErr = errJson.error;
        } catch {
          // ignore non-JSON error bodies
        }
        throw new Error(serverErr);
      }
      let data = (await res.json()) as DashboardData;
      let restoredOrSynced = false;

      if (!initialSyncDoneRef.current) {
        initialSyncDoneRef.current = true;
        const localBackup = await loadPreviewBackup();
        const serverMeta = data.sync_meta ?? { revision: 0, last_modified_at: 0 };

        if (
          localBackup &&
          (serverMeta.revision === 0 ||
            localBackup.revision > serverMeta.revision ||
            (localBackup.revision === serverMeta.revision &&
              localBackup.last_modified_at > serverMeta.last_modified_at))
        ) {
          try {
            const restoreRes = await fetch('/api/state/restore', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ db_base64: localBackup.db_base64 }),
            });
            if (restoreRes.ok) {
              const refreshedRes = await fetch('/api/dashboard');
              if (refreshedRes.ok) {
                data = (await refreshedRes.json()) as DashboardData;
                restoredOrSynced = true;
              }
            }
          } catch {
            // Fall back to server data if restore request fails
          }
        }

        const savedProfile = loadBusinessProfileBackup();
        if (
          isSeedDefaultProfile(data.profile) &&
          savedProfile &&
          !isSeedDefaultProfile(savedProfile)
        ) {
          try {
            const putRes = await fetch('/api/profile', {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(savedProfile),
            });
            if (putRes.ok) {
              const putJson = (await putRes.json()) as { profile?: BusinessProfile };
              if (putJson.profile) {
                data.profile = putJson.profile;
              } else {
                data.profile = savedProfile;
              }
              await syncPreviewBackupFromServer();
              restoredOrSynced = true;
            }
          } catch {
            // Keep existing profile if auto-sync fails
          }
        } else if (!isSeedDefaultProfile(data.profile)) {
          saveBusinessProfileBackup(data.profile);
        }

        if (
          !restoredOrSynced &&
          serverMeta.revision > 0 &&
          (!localBackup ||
            serverMeta.revision > localBackup.revision ||
            (serverMeta.revision === localBackup.revision &&
              serverMeta.last_modified_at > localBackup.last_modified_at))
        ) {
          void syncPreviewBackupFromServer();
        }
      }

      setDashData(data);
      setLoadError(null);
      return data;
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? `${err.message} Make sure the local Khata server (npm start or your Windows/NSSM service) is running on port 3000.`
          : 'Could not reach backend server (/api/dashboard). Start the local server on port 3000.',
      );
      return null;
    } finally {
      setLoadingDash(false);
    }
  }, []);

  useEffect(() => {
    void refreshDashboard();
  }, [refreshDashboard]);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const speak = useCallback(
    (text: string) => {
      if (!ttsEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) {
        return;
      }
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        window.speechSynthesis.speak(utter);
      } catch {
        // Ignore TTS unsupported environments
      }
    },
    [ttsEnabled],
  );

  const nowTime = () =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const handleSendCommand = async (command: string) => {
    const userTurn: ChatTurn = {
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      text: command,
      timestamp: nowTime(),
    };
    setTurns((prev) => [...prev, userTurn]);
    setIsProcessing(true);

    try {
      const res = await fetch('/api/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command, mode }),
      });
      const data = await res.json();

      if (!res.ok || !data.ok) {
        setTurns((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: 'error',
            text: data.reply || 'Command execution failed.',
            timestamp: nowTime(),
            mode,
          },
        ]);
      } else {
        setTurns((prev) => [
          ...prev,
          {
            id: `ai-${Date.now()}`,
            role: 'assistant',
            text: data.reply,
            timestamp: nowTime(),
            mode,
            toolsUsed: data.toolsUsed,
          },
        ]);
        speak(data.reply);
        await refreshDashboard();
        await syncPreviewBackupFromServer();
      }
    } catch (err) {
      setTurns((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'error',
          text: err instanceof Error ? err.message : 'Network error reaching server.',
          timestamp: nowTime(),
          mode,
        },
      ]);
    } finally {
      setIsProcessing(false);
    }
  };

  const apiPost = async <T = unknown>(url: string, body: unknown): Promise<T> => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || 'Request failed.');
    }
    await refreshDashboard();
    await syncPreviewBackupFromServer();
    return data as T;
  };

  const apiPut = async <T = unknown>(url: string, body: unknown): Promise<T> => {
    const res = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || 'Update failed.');
    }
    await refreshDashboard();
    await syncPreviewBackupFromServer();
    return data as T;
  };

  const apiDelete = async <T = unknown>(url: string): Promise<T> => {
    const res = await fetch(url, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || 'Delete failed.');
    }
    await refreshDashboard();
    await syncPreviewBackupFromServer();
    return data as T;
  };

  const profile: BusinessProfile =
    dashData?.profile ?? loadBusinessProfileBackup() ?? DEFAULT_BUSINESS_PROFILE;

  const partyTotals = useMemo(() => {
    let give = 0;
    let get = 0;
    for (const p of dashData?.parties ?? []) {
      if (p.balance >= 0) give += p.balance;
      else get += Math.abs(p.balance);
    }
    return { give, get };
  }, [dashData]);

  const allTransactionsNet = useMemo(() => {
    let gave = 0;
    let got = 0;
    for (const tx of dashData?.all_transactions ?? []) {
      if (tx.direction === 'GAVE') gave += tx.amount;
      else got += tx.amount;
    }
    return got - gave;
  }, [dashData]);

  const navigateTo = (target: ScreenView) => {
    if (target !== 'party') {
      setSelectedPartyId(null);
    }
    if (target !== 'bills') {
      setBillEditId(null);
      setBillViewId(null);
      setBillCreateType(null);
      setBillCreateCategory(null);
    }
    setScreen(target);
  };

  const openEditBillFromAnywhere = (billId: number) => {
    setBillCreateType(null);
    setBillCreateCategory(null);
    setBillCreateAutoSale(false);
    setBillViewId(null);
    setBillEditId(billId);
    setScreen('bills');
  };

  const openCreateBillWithOption = (
    type: 'BILL' | 'PURCHASE_BILL',
    category: BillCategory = 'SCRAP',
    autoSale = false,
  ) => {
    setBillEditId(null);
    setBillViewId(null);
    setBillCreateType(type);
    setBillCreateCategory(category);
    setBillCreateAutoSale(type === 'PURCHASE_BILL' ? autoSale : false);
    setScreen('bills');
  };

  const khataTiles: Array<{
    id: ScreenView;
    label: string;
    icon: typeof Users;
    badge?: string;
  }> = [
    { id: 'create-bill', label: 'Create New Bill', icon: FilePlus2 },
    { id: 'party', label: 'Party', icon: Users },
    { id: 'new-entry', label: 'New Entry', icon: ListPlus },
    { id: 'bills', label: 'Bills', icon: Receipt },
    { id: 'stock', label: 'Stock', icon: Package },
    { id: 'steel-mills', label: 'Steel Mills', icon: Factory },
    { id: 'transactions', label: 'All Entries', icon: LayoutGrid },
    { id: 'reports', label: 'Reports', icon: BarChart3 },
    { id: 'backup', label: 'Drive Backup', icon: Cloud },
  ];

  const sidebarItems: Array<{ id: ScreenView; label: string; icon: typeof Home }> = [
    { id: 'home', label: 'Home Hub', icon: Home },
    { id: 'create-bill', label: 'Create New Bill', icon: FilePlus2 },
    { id: 'bills', label: 'Bill Book', icon: Receipt },
    { id: 'party', label: 'Party Khata', icon: Users },
    { id: 'new-entry', label: 'New Entry', icon: ListPlus },
    { id: 'steel-mills', label: 'Steel Mills', icon: Factory },
    { id: 'stock', label: 'Stock Book', icon: Package },
    { id: 'transactions', label: 'All Transactions', icon: LayoutGrid },
    { id: 'reports', label: 'Profit & Loss', icon: BarChart3 },
    { id: 'backup', label: 'Drive Backup', icon: Cloud },
  ];

  const summary = dashData?.reports.summary;

  return (
    <div className="min-h-screen bg-[#F5F6F8] text-slate-900 flex">
      {/* Desktop Sidebar (Expands cleanly on >= lg without collapsing to a phone strip) */}
      <aside className="hidden lg:flex lg:w-64 shrink-0 bg-white border-r border-slate-200 flex-col sticky top-0 h-screen no-print">
        <div className="p-4 border-b border-slate-200">
          <button
            type="button"
            onClick={() => setProfileModalOpen(true)}
            className="w-full px-3 py-2.5 rounded-2xl border border-slate-200 hover:border-[#EE5A24] bg-slate-50/70 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl khata-gradient text-white flex items-center justify-center shrink-0">
                <Menu className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 truncate font-display">
                  {profile.owner_name}
                </p>
                <p className="text-[11px] font-mono text-slate-500 truncate">{profile.phone}</p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
          </button>
        </div>

        <nav aria-label="Primary Khata Navigation" className="flex-1 overflow-y-auto p-3 space-y-1">
          {sidebarItems.map((item) => {
            const Icon = item.icon;
            const active = screen === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`w-full px-3.5 py-2.5 rounded-xl flex items-center gap-3 text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-orange-50 text-[#D9381E] font-semibold'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#D9381E]' : 'text-slate-400'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 space-y-2">
          <PWAInstallButton />
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 min-w-0">
        {!isOnline && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs font-medium text-amber-900 flex items-center justify-center gap-2 no-print">
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            <span>You are offline. Cached Khata views remain available; server sync resumes when online.</span>
          </div>
        )}
        {loadError && (
          <div className="bg-red-50 border-b border-red-200 px-4 py-2.5 text-xs font-medium text-red-800 flex items-center justify-between gap-3 no-print">
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => void refreshDashboard()}
              className="px-3 py-1 rounded-full bg-[#D9381E] text-white font-semibold shrink-0 cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}
        <div className="max-w-5xl mx-auto p-3 sm:p-5 lg:p-6">
          <AnimatePresence mode="wait">
            <motion.div
              key={screen + (selectedPartyId ? `-${selectedPartyId}` : '')}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              {/* HOME HUB (Screenshot 8) */}
              {screen === 'home' && (
                <div className="space-y-6 pb-24 lg:pb-6">
                  {/* Top Pill Header matching Screenshot 8 */}
                  <div className="flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setProfileModalOpen(true)}
                      className="h-11 px-4 rounded-full bg-white border border-slate-200 shadow-2xs inline-flex items-center gap-2.5 hover:border-orange-300 transition-colors cursor-pointer max-w-[260px] sm:max-w-sm"
                    >
                      <Menu className="w-4 h-4 text-[#D9381E] shrink-0" />
                      <span className="text-sm font-semibold text-slate-900 truncate font-display">
                        {profile.owner_name}
                      </span>
                    </button>

                    <div className="flex items-center gap-2 shrink-0">
                      <PWAInstallButton compact />
                      <button
                        type="button"
                        onClick={() => navigateTo('reports')}
                        aria-label="Open Financial Reports"
                        className="w-10 h-10 rounded-full bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 flex items-center justify-center shadow-2xs cursor-pointer"
                      >
                        <BarChart3 className="w-4 h-4 text-[#D9381E]" />
                      </button>
                    </div>
                  </div>

                  {/* Quick Financial Strip */}
                  <section className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <button
                      type="button"
                      onClick={() => navigateTo('party')}
                      className="bg-white rounded-2xl border border-slate-200/80 p-3.5 text-left hover:border-orange-300 transition-colors cursor-pointer"
                    >
                      <p className="text-xs text-slate-500">You will give</p>
                      <p className="text-lg font-bold font-mono tabular-nums text-[#0E8A3E] mt-1">
                        {formatRs(partyTotals.give, profile.currency)}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => navigateTo('party')}
                      className="bg-white rounded-2xl border border-slate-200/80 p-3.5 text-left hover:border-orange-300 transition-colors cursor-pointer"
                    >
                      <p className="text-xs text-slate-500">You will get</p>
                      <p className="text-lg font-bold font-mono tabular-nums text-[#C62828] mt-1">
                        {formatRs(partyTotals.get, profile.currency)}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => navigateTo('new-entry')}
                      className="col-span-2 sm:col-span-1 bg-white rounded-2xl border border-slate-200/80 p-3.5 text-left hover:border-orange-300 transition-colors cursor-pointer"
                    >
                      <p className="text-xs text-slate-500">B.F</p>
                      <p
                        className={`text-lg font-bold font-mono tabular-nums mt-1 ${
                          (summary?.cash ?? 0) === 0
                            ? 'text-slate-900'
                            : (summary?.cash ?? 0) > 0
                              ? 'text-[#0E8A3E]'
                              : 'text-[#C62828]'
                        }`}
                      >
                        {(summary?.cash ?? 0) < 0 ? '-' : ''}
                        {formatRs(summary?.cash ?? 0, profile.currency)}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => navigateTo('bills')}
                      className="bg-white rounded-2xl border border-slate-200/80 p-3.5 text-left hover:border-orange-300 transition-colors cursor-pointer"
                    >
                      <p className="text-xs text-slate-500">
                        Total Sale ({formatMonthLabel(dashData?.reports.income_statement.month || new Date().toISOString().slice(0, 7))})
                      </p>
                      <p className="text-lg font-bold font-mono tabular-nums text-[#0E8A3E] mt-1">
                        {formatRs(dashData?.reports.income_statement.total_sales ?? 0, profile.currency)}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => navigateTo('bills')}
                      className="bg-white rounded-2xl border border-slate-200/80 p-3.5 text-left hover:border-orange-300 transition-colors cursor-pointer"
                    >
                      <p className="text-xs text-slate-500">
                        Total Purchase ({formatMonthLabel(dashData?.reports.income_statement.month || new Date().toISOString().slice(0, 7))})
                      </p>
                      <p className="text-lg font-bold font-mono tabular-nums text-[#C62828] mt-1">
                        {formatRs(dashData?.reports.income_statement.total_purchases ?? 0, profile.currency)}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => navigateTo('transactions')}
                      className="col-span-2 sm:col-span-1 bg-white rounded-2xl border border-slate-200/80 p-3.5 text-left hover:border-orange-300 transition-colors cursor-pointer"
                    >
                      <p className="text-xs text-slate-500">All Transactions Net Balance</p>
                      <p
                        className={`text-lg font-bold font-mono tabular-nums mt-1 ${
                          allTransactionsNet >= 0 ? 'text-[#0E8A3E]' : 'text-[#C62828]'
                        }`}
                      >
                        {allTransactionsNet < 0 ? '-' : ''}
                        {formatRs(allTransactionsNet, profile.currency)}
                      </p>
                    </button>
                  </section>

                  {/* KHATA Section */}
                  <section className="space-y-2.5">
                    <h2 className="text-xs font-semibold tracking-wider text-slate-500 uppercase px-1">
                      KHATA
                    </h2>

                    <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs p-4 sm:p-5">
                      <div className="grid grid-cols-3 sm:grid-cols-4 gap-3 sm:gap-4">
                        {khataTiles.map((tile) => {
                          const Icon = tile.icon;
                          return (
                            <button
                              key={tile.id}
                              type="button"
                              onClick={() => navigateTo(tile.id)}
                              className="group p-3.5 rounded-2xl bg-[#FFF6F2] border border-[#FCE6DC] hover:border-[#EE5A24] hover:bg-[#FFEEE6] flex flex-col items-center justify-center gap-2 transition-all active:scale-[0.97] cursor-pointer"
                            >
                              <Icon className="w-7 h-7 text-[#EE5A24] group-hover:scale-105 transition-transform" />
                              <span className="text-xs sm:text-sm font-medium text-slate-800 text-center leading-tight">
                                {tile.label}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </section>

                  {/* ACCOUNTING & REPORTS SHORTCUTS */}
                  <section className="space-y-2.5">
                    <h2 className="text-xs font-semibold tracking-wider text-slate-500 uppercase px-1">
                      ACCOUNTING & REPORTS
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => navigateTo('transactions')}
                        className="w-full p-4 rounded-3xl bg-[#FFF6F2] border border-[#FCE6DC] hover:border-[#EE5A24] flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div className="w-12 h-12 rounded-2xl bg-white border border-orange-200 flex items-center justify-center shrink-0">
                            <LayoutGrid className="w-6 h-6 text-[#D9381E]" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-900">ALL TRANSACTIONS</p>
                            <p className="text-xs text-slate-600 truncate">
                              Unified feed of Party &amp; Bill entries
                            </p>
                          </div>
                        </div>
                        <ChevronRight className="w-5 h-5 text-[#D9381E] shrink-0" />
                      </button>

                      <button
                        type="button"
                        onClick={() => navigateTo('reports')}
                        className="w-full p-4 rounded-3xl bg-[#FFF6F2] border border-[#FCE6DC] hover:border-[#EE5A24] flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div className="w-12 h-12 rounded-2xl bg-white border border-orange-200 flex items-center justify-center shrink-0">
                            <BarChart3 className="w-6 h-6 text-[#D9381E]" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-900">PROFIT &amp; LOSS REPORT</p>
                            <p className="text-xs text-slate-600 truncate">
                              Income Statement &amp; Party Expense Breakdown
                            </p>
                          </div>
                        </div>
                        <ChevronRight className="w-5 h-5 text-[#D9381E] shrink-0" />
                      </button>
                    </div>
                  </section>

                  {/* SHORTCUTS */}
                  <section className="space-y-2.5">
                    <h2 className="text-xs font-semibold tracking-wider text-slate-500 uppercase px-1">
                      SHORTCUTS
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => openCreateBillWithOption('PURCHASE_BILL', 'SCRAP')}
                        className="w-full p-4 rounded-3xl bg-[#FFF6F2] border border-[#FCE6DC] hover:border-[#EE5A24] flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div className="w-12 h-12 rounded-2xl bg-white border border-orange-200 flex items-center justify-center shrink-0">
                            <ShoppingBag className="w-6 h-6 text-[#D9381E]" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-900">CREATE NEW PURCHASE BILL</p>
                            <p className="text-xs text-slate-600 truncate">
                              Record weight, Mann rate, mill & vehicle details
                            </p>
                          </div>
                        </div>
                        <ChevronRight className="w-5 h-5 text-[#D9381E] shrink-0" />
                      </button>

                      <button
                        type="button"
                        onClick={() => openCreateBillWithOption('BILL', 'SCRAP')}
                        className="w-full p-4 rounded-3xl bg-[#FFF6F2] border border-[#FCE6DC] hover:border-[#EE5A24] flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div className="w-12 h-12 rounded-2xl bg-white border border-orange-200 flex items-center justify-center shrink-0">
                            <FilePlus2 className="w-6 h-6 text-[#D9381E]" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-900">CREATE NEW SALE BILL</p>
                            <p className="text-xs text-slate-600 truncate">
                              Generate customer bill with Urdu PDF & balance sync
                            </p>
                          </div>
                        </div>
                        <ChevronRight className="w-5 h-5 text-[#D9381E] shrink-0" />
                      </button>
                    </div>
                  </section>
                </div>
              )}

              {/* PARTY LIST & PARTY LEDGER */}
              {screen === 'party' && (
                <PartyViews
                  profile={profile}
                  parties={dashData?.parties ?? []}
                  transactions={dashData?.party_transactions ?? []}
                  selectedPartyId={selectedPartyId}
                  onSelectParty={setSelectedPartyId}
                  onBackHome={() => navigateTo('home')}
                  onOpenAllTransactions={() => navigateTo('transactions')}
                  onOpenChoiceSheet={(party, direction) =>
                    setChoiceSheet({ open: true, party, direction })
                  }
                  onCreateParty={async (payload: {
                    name: string;
                    phone?: string;
                    party_type: PartyType;
                    opening_balance?: number;
                    opening_direction?: 'GAVE' | 'GOT';
                  }) => {
                    const res = await apiPost<{ party: PartySummary }>('/api/parties', payload);
                    return res.party;
                  }}
                  onUpdateParty={async (id, payload) => {
                    await apiPut(`/api/parties/${id}`, payload);
                  }}
                  onDeleteParty={async (id) => {
                    await apiDelete(`/api/parties/${id}`);
                    if (selectedPartyId === id) {
                      setSelectedPartyId(null);
                    }
                  }}
                  onUpdateTransaction={async (txId, payload) => {
                    await apiPut(`/api/party-transactions/${txId}`, payload);
                  }}
                  onDeleteTransaction={async (txId) => {
                    await apiDelete(`/api/party-transactions/${txId}`);
                  }}
                  onEditBill={openEditBillFromAnywhere}
                />
              )}

              {/* NEW ENTRY (VOUCHER-STYLE PARTY DEBIT/CREDIT LIST & SAVED VOUCHERS) */}
              {screen === 'new-entry' && (
                <NewEntryView
                  profile={profile}
                  parties={dashData?.parties ?? []}
                  partyTransactions={dashData?.party_transactions ?? []}
                  draft={newEntryDraft}
                  onChangeDraft={setNewEntryDraft}
                  onResetDraft={() => setNewEntryDraft(createFreshNewEntryDraft())}
                  onBackHome={() => navigateTo('home')}
                  onOpenAllTransactions={() => navigateTo('transactions')}
                  onSaveBatch={async (payload: BatchPartyEntryPayload) => {
                    return await apiPost<{ batch_ref: string; count: number }>(
                      '/api/parties/batch-transactions',
                      payload,
                    );
                  }}
                  onUpdateBatch={async (
                    originalBatchRef: string,
                    payload: BatchPartyEntryPayload,
                  ) => {
                    return await apiPut<{ batch_ref: string; count: number }>(
                      `/api/parties/batch-transactions/${encodeURIComponent(originalBatchRef)}`,
                      payload,
                    );
                  }}
                  onDeleteBatch={async (batchRef: string) => {
                    await apiDelete(
                      `/api/parties/batch-transactions/${encodeURIComponent(batchRef)}`,
                    );
                  }}
                  onCreateParty={async (payload: {
                    name: string;
                    phone?: string;
                    party_type: PartyType;
                    opening_balance?: number;
                    opening_direction?: 'GAVE' | 'GOT';
                  }) => {
                    const res = await apiPost<{ party: PartySummary }>('/api/parties', payload);
                    return res.party;
                  }}
                />
              )}

              {/* CALCULATOR KEYPAD ENTRY SCREEN */}
              {screen === 'calculator' && calcState && (
                <CalculatorEntryScreen
                  direction={calcState.direction}
                  partyName={calcState.party.name}
                  stockItems={dashData?.stock ?? []}
                  initialAmount={calcState.initialAmount}
                  initialMemo={calcState.initialMemo}
                  initialDate={calcState.initialDate}
                  onBack={() => {
                    setSelectedPartyId(calcState.party.id);
                    setScreen('party');
                    setCalcState(null);
                  }}
                  onSave={async (payload) => {
                    await apiPost(`/api/parties/${calcState.party.id}/transactions`, {
                      ...payload,
                      direction: calcState.direction,
                      source_type: calcState.initialAmount ? 'VOICE' : 'MANUAL',
                    });
                    setSelectedPartyId(calcState.party.id);
                    setScreen('party');
                    setCalcState(null);
                  }}
                />
              )}

              {/* CREATE NEW BILL */}
              {screen === 'create-bill' && (
                <CreateNewBillView
                  onSelectOption={(billType, billCategory, autoSale) =>
                    openCreateBillWithOption(billType, billCategory, autoSale)
                  }
                  onOpenBillBook={() => navigateTo('bills')}
                  onBackHome={() => navigateTo('home')}
                />
              )}

              {/* BILL BOOK */}
              {screen === 'bills' && (
                <BillBookViews
                  profile={profile}
                  bills={dashData?.bills ?? []}
                  parties={dashData?.parties ?? []}
                  stockItems={dashData?.stock ?? []}
                  steelMills={dashData?.steel_mills ?? []}
                  activeAqtRate={activeAqtRate}
                  initialEditBillId={billEditId}
                  onClearInitialEdit={() => setBillEditId(null)}
                  initialViewBillId={billViewId}
                  onClearInitialView={() => setBillViewId(null)}
                  initialCreateBillType={billCreateType}
                  initialCreateBillCategory={billCreateCategory}
                  initialAutoSale={billCreateAutoSale}
                  onClearInitialCreate={() => {
                    setBillCreateType(null);
                    setBillCreateCategory(null);
                    setBillCreateAutoSale(false);
                  }}
                  onBackHome={() => navigateTo('home')}
                  onOpenStockBook={() => navigateTo('stock')}
                  onOpenSteelMills={() => navigateTo('steel-mills')}
                  onCreateBill={async (payload) => {
                    const res = await apiPost<{ ok: boolean; bill?: import('./types/accounting.ts').BillView }>('/api/bills', payload);
                    return res.bill;
                  }}
                  onUpdateBill={async (id, payload) => {
                    await apiPut(`/api/bills/${id}`, payload);
                  }}
                  onDeleteBill={async (id) => {
                    await apiDelete(`/api/bills/${id}`);
                  }}
                  onCreateParty={async (payload: {
                    name: string;
                    phone?: string;
                    party_type: PartyType;
                  }) => {
                    const res = await apiPost<{ party: PartySummary }>('/api/parties', payload);
                    return res.party;
                  }}
                />
              )}

              {/* STEEL MILLS */}
              {screen === 'steel-mills' && (
                <SteelMillsView
                  profile={profile}
                  mills={dashData?.steel_mills ?? []}
                  bills={dashData?.bills ?? []}
                  onBackHome={() => navigateTo('home')}
                  onCreateMill={async (payload) => {
                    await apiPost('/api/steel-mills', payload);
                  }}
                  onUpdateMill={async (id, payload) => {
                    await apiPut(`/api/steel-mills/${id}`, payload);
                  }}
                  onDeleteMill={async (id) => {
                    await apiDelete(`/api/steel-mills/${id}`);
                  }}
                  onViewBill={(bid) => {
                    setBillEditId(null);
                    setBillCreateType(null);
                    setBillViewId(bid);
                    setScreen('bills');
                  }}
                />
              )}

              {/* STOCK BOOK */}
              {screen === 'stock' && (
                <StockBookView
                  profile={profile}
                  items={dashData?.stock ?? []}
                  bills={dashData?.bills ?? []}
                  activeAqtRate={activeAqtRate}
                  onChangeActiveAqtRate={setActiveAqtRate}
                  onBackHome={() => navigateTo('home')}
                  onCreateItem={async (payload) => {
                    await apiPost('/api/stock', payload);
                  }}
                  onUpdateItem={async (id, payload) => {
                    await apiPut(`/api/stock/${id}`, payload);
                  }}
                  onDeleteItem={async (id) => {
                    await apiDelete(`/api/stock/${id}`);
                  }}
                />
              )}

              {/* ALL TRANSACTIONS */}
              {screen === 'transactions' && (
                <AllTransactionsView
                  profile={profile}
                  transactions={dashData?.all_transactions ?? []}
                  onBack={() => navigateTo('home')}
                  onOpenProfitLoss={() => navigateTo('reports')}
                  onSelectParty={(pid) => {
                    setSelectedPartyId(pid);
                    setScreen('party');
                  }}
                  onUpdatePartyTx={async (txId, payload) => {
                    await apiPut(`/api/party-transactions/${txId}`, payload);
                  }}
                  onDeletePartyTx={async (txId) => {
                    await apiDelete(`/api/party-transactions/${txId}`);
                  }}
                  onEditBill={openEditBillFromAnywhere}
                  onDeleteBill={async (id) => {
                    await apiDelete(`/api/bills/${id}`);
                  }}
                />
              )}

              {/* PROFIT & LOSS REPORT */}
              {screen === 'reports' && (
                <FinancialViews
                  data={dashData}
                  loading={loadingDash}
                  onBack={() => navigateTo('home')}
                />
              )}

              {/* GOOGLE DRIVE BACKUP & RESTORE */}
              {screen === 'backup' && (
                <DriveBackupView
                  profile={profile}
                  summary={{
                    parties: dashData?.parties.length ?? 0,
                    bills: dashData?.bills.length ?? 0,
                    stock_items: dashData?.stock.length ?? 0,
                    steel_mills: dashData?.steel_mills.length ?? 0,
                    transactions: dashData?.all_transactions.length ?? 0,
                  }}
                  onBackHome={() => navigateTo('home')}
                  onRestored={async () => {
                    const restored = await refreshDashboard();
                    if (restored?.profile) {
                      saveBusinessProfileBackup(restored.profile);
                    }
                    await syncPreviewBackupFromServer();
                  }}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>

      {/* Mobile Bottom Dock + Floating AI Sparkle FAB matching Screenshot 8 (hidden on calculator & party detail sticky bar) */}
      {screen !== 'calculator' && !(screen === 'party' && selectedPartyId !== null) && (
        <div className="lg:hidden fixed bottom-3 left-3 right-18 z-30 h-14 px-1.5 rounded-full bg-white/95 backdrop-blur-md border border-slate-200 shadow-lg flex items-center justify-around no-print">
          {[
            { id: 'home' as ScreenView, label: 'Home', icon: Home },
            { id: 'create-bill' as ScreenView, label: 'New Bill', icon: FilePlus2 },
            { id: 'bills' as ScreenView, label: 'Bills', icon: Receipt },
            { id: 'party' as ScreenView, label: 'Party', icon: Users },
            { id: 'new-entry' as ScreenView, label: 'Entry', icon: ListPlus },
            { id: 'transactions' as ScreenView, label: 'Ledger', icon: LayoutGrid },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = screen === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => navigateTo(tab.id)}
                className={`flex flex-col items-center justify-center min-w-[42px] px-1 h-11 rounded-full transition-colors cursor-pointer ${
                  active ? 'text-[#D9381E]' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[9.5px] font-semibold mt-0.5 leading-none whitespace-nowrap">
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Floating AI Sparkle FAB matching Screenshot 8 */}
      {screen !== 'calculator' && (
        <button
          type="button"
          onClick={() => setAiDrawerOpen(true)}
          aria-label="Open AI Khata Assistant"
          title="AI Khata & Voice Assistant"
          className="fixed bottom-3 right-3 lg:bottom-6 lg:right-6 z-40 w-14 h-14 rounded-full khata-gradient text-white shadow-xl shadow-orange-600/35 flex items-center justify-center hover:scale-105 active:scale-95 transition-transform cursor-pointer no-print"
        >
          <Sparkles className="w-6 h-6" />
        </button>
      )}

      {/* Choice Bottom Sheet (Image / Voice / Manual) */}
      <ChoiceBottomSheet
        isOpen={choiceSheet.open}
        direction={choiceSheet.direction}
        partyName={choiceSheet.party?.name}
        onClose={() => setChoiceSheet((s) => ({ ...s, open: false }))}
        onSelectManual={() => {
          if (!choiceSheet.party) return;
          setCalcState({
            party: choiceSheet.party,
            direction: choiceSheet.direction,
          });
          setScreen('calculator');
        }}
        onExtracted={(extracted: AiExtractedTransaction) => {
          if (!choiceSheet.party) return;
          setChoiceSheet((s) => ({ ...s, open: false }));
          setCalcState({
            party: choiceSheet.party,
            direction: choiceSheet.direction,
            initialAmount: extracted.amount,
            initialMemo: extracted.memo,
            initialDate: extracted.date,
          });
          setScreen('calculator');
        }}
      />

      {/* AI Assistant Drawer */}
      <VoiceAssistantPanel
        isOpen={aiDrawerOpen}
        onClose={() => setAiDrawerOpen(false)}
        turns={turns}
        isProcessing={isProcessing}
        mode={mode}
        onModeChange={setMode}
        ttsEnabled={ttsEnabled}
        onToggleTts={() => setTtsEnabled((v) => !v)}
        onSendCommand={handleSendCommand}
        onResetChat={async () => {
          await fetch('/api/chat/reset', { method: 'POST' });
          setTurns([]);
        }}
      />

      {/* Business Profile Editor */}
      {profileModalOpen && (
        <BusinessProfileModal
          isOpen={profileModalOpen}
          profile={profile}
          onClose={() => setProfileModalOpen(false)}
          onSave={async (nextProfile) => {
            const res = await apiPut<{ ok: boolean; profile: BusinessProfile }>(
              '/api/profile',
              nextProfile,
            );
            saveBusinessProfileBackup(res?.profile ?? nextProfile);
          }}
        />
      )}
    </div>
  );
}
