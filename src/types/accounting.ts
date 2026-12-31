export type AccountType = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';
export type PartyType =
  | 'CUSTOMER'
  | 'SUPPLIER'
  | 'BOTH'
  | 'OTHER'
  | 'INVESTOR'
  | 'EXPENSE'
  | 'BANK';

export interface BusinessProfile {
  business_name: string;
  owner_name: string;
  phone: string;
  currency: string;
  address: string;
}

export interface AccountBalance {
  code: string;
  name: string;
  type: AccountType;
  balance_cents: number;
  balance: number;
}

export interface JournalLineInput {
  account_code: string;
  debit: number;
  credit: number;
}

export interface JournalLineView {
  code: string;
  name: string;
  debit: number;
  credit: number;
}

export interface JournalEntryView {
  id: number;
  date: string;
  description: string;
  reference: string;
  is_reversed?: boolean;
  lines: JournalLineView[];
}

export interface TrialBalanceRow {
  code: string;
  name: string;
  type: AccountType;
  debit: number;
  credit: number;
}

export interface StatementLine {
  name: string;
  code?: string;
  amount: number;
}

export interface MonthlyProfitSummary {
  month: string; // YYYY-MM
  total_sales: number;
  total_purchases: number;
  gross_profit: number;
  total_party_expenses: number;
  net_income: number;
}

export interface FinancialReports {
  summary: {
    cash: number;
    total_assets: number;
    total_liabilities: number;
    net_income: number;
  };
  trial_balance: {
    rows: TrialBalanceRow[];
    total_debit: number;
    total_credit: number;
  };
  income_statement: {
    month: string;
    total_sales: number;
    total_purchases: number;
    gross_profit: number;
    party_expenses: StatementLine[];
    total_party_expenses: number;
    revenues: StatementLine[];
    expenses: StatementLine[];
    total_revenue: number;
    total_expense: number;
    net_income: number;
    monthly_history?: MonthlyProfitSummary[];
  };
  balance_sheet: {
    assets: StatementLine[];
    liabilities: StatementLine[];
    equities: StatementLine[];
    current_net_income: number;
    total_assets: number;
    total_liabilities: number;
    total_equity: number;
    total_liabilities_and_equity: number;
  };
}

export interface PartySummary {
  id: number;
  name: string;
  phone: string;
  party_type: PartyType;
  due_date: string;
  notes: string;
  balance: number; // Positive => You will give (Green); Negative => You will get (Red)
  total_gave: number;
  total_got: number;
  last_activity: string;
}

export interface PartyTransaction {
  id: number;
  party_id: number;
  party_name: string;
  party_type: PartyType;
  tx_date: string;
  tx_time: string;
  direction: 'GAVE' | 'GOT';
  amount: number;
  running_balance: number;
  memo: string;
  source_type: string;
  source_ref: string;
  journal_entry_id: number | null;
  bill_id?: number | null;
  item_count?: number;
}

export interface BatchPartyEntryLine {
  party_id: number;
  direction: 'GAVE' | 'GOT';
  amount: number;
  memo?: string;
  counter_account_code?: string;
}

export interface BatchPartyEntryPayload {
  tx_date?: string;
  reference?: string;
  counter_account_code?: string;
  rows: BatchPartyEntryLine[];
}

export interface NewEntryRowDraft {
  uid: string;
  partyId: string;
  memo: string;
  debit: string;
  credit: string;
}

export interface NewEntryDraftState {
  txDate: string;
  reference: string;
  editingBatchRef: string | null;
  rows: NewEntryRowDraft[];
}

export interface StockItem {
  id: number;
  name: string;
  sku: string;
  unit: string;
  sale_price: number;
  purchase_price: number;
  quantity: number;
  low_stock_alert: number;
}

export interface SteelMill {
  id: number;
  name: string;
  standard_labour: number;
  created_at: string;
}

export type BillCategory = 'SCRAP' | 'NEW_PRODUCT';

export interface StockBillAssociation {
  bill_id: number;
  bill_number: string;
  bill_type: 'BILL' | 'PURCHASE_BILL';
  bill_category?: BillCategory;
  bill_date: string;
  party_name: string;
  qty: number;
  unit?: string;
  rate: number;
  rate_unit: 'KG' | 'MANN' | 'UNIT';
  amount: number;
}

export interface BillLineItem {
  id?: number;
  stock_item_id?: number | null;
  item_name: string;
  item_detail?: string;
  piece_qty?: number; // product count/quantity (written before product name on NEW_PRODUCT bills)
  qty: number; // weight in kg
  unit?: string; // e.g., 'kg', 'Qty'
  rate: number;
  rate_unit: 'KG' | 'MANN' | 'UNIT';
  amount: number;
}

export interface BillView {
  id: number;
  bill_number: string;
  bill_type: 'BILL' | 'PURCHASE_BILL';
  bill_category: BillCategory;
  bill_date: string;
  bill_time: string;
  party_id: number | null;
  party_name: string;
  mill_name: string;
  vehicle_number: string;
  labour_amount: number;
  cutting_amount: number;
  qty_loading_amount: number;
  weight_loading_amount: number;
  discount_amount: number;
  previous_balance: number;
  discount_pct: number;
  tax_amount: number;
  subtotal: number;
  total: number;
  grand_total: number;
  total_weight: number;
  notes: string;
  journal_entry_id: number | null;
  items: BillLineItem[];
}

export interface StaffMember {
  id: number;
  name: string;
  role: string;
  phone: string;
  monthly_salary: number;
  joining_date: string;
  total_paid: number;
}

export interface StaffPayment {
  id: number;
  staff_id: number;
  staff_name: string;
  pay_date: string;
  amount: number;
  payment_type: 'SALARY' | 'ADVANCE' | 'BONUS';
  memo: string;
  journal_entry_id: number | null;
}

export interface ExpenseEntry {
  id: number;
  expense_date: string;
  category: string;
  account_code: string;
  account_name: string;
  amount: number;
  payment_mode: 'CASH' | 'BANK';
  memo: string;
  journal_entry_id: number | null;
}

export interface UnifiedTransaction {
  id: string;
  source_id: number;
  date: string;
  time: string;
  party_name: string;
  party_id: number | null;
  memo: string;
  tag: string;
  direction: 'GAVE' | 'GOT';
  amount: number;
  running_balance: number;
  source_type: string;
  journal_entry_id: number | null;
  bill_id?: number | null;
  payment_mode?: 'CASH' | 'BANK' | 'QR' | 'POS';
  category?: string;
}

export interface SyncMeta {
  revision: number;
  last_modified_at: number;
}

export interface DashboardData {
  profile: BusinessProfile;
  accounts: AccountBalance[];
  entries: JournalEntryView[];
  reports: FinancialReports;
  parties: PartySummary[];
  party_transactions: PartyTransaction[];
  stock: StockItem[];
  steel_mills: SteelMill[];
  bills: BillView[];
  staff: StaffMember[];
  staff_payments: StaffPayment[];
  expenses: ExpenseEntry[];
  all_transactions: UnifiedTransaction[];
  sync_meta?: SyncMeta;
}

export interface CommandTrace {
  tool: string;
  summary: string;
}

export interface ChatTurn {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  timestamp: string;
  mode?: 'ai' | 'offline';
  toolsUsed?: CommandTrace[];
}

export interface AiExtractedTransaction {
  amount: number;
  direction?: 'GAVE' | 'GOT';
  partyName?: string;
  date?: string;
  memo: string;
  reference?: string;
  items?: Array<{ item_name: string; qty: number; rate: number }>;
}
