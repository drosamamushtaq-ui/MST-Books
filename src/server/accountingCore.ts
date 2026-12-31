import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import initSqlJs, { type Database, type SqlJsStatic, type SqlValue } from 'sql.js';
import type {
  AccountBalance,
  AccountType,
  BillCategory,
  BillLineItem,
  BillView,
  BusinessProfile,
  ExpenseEntry,
  FinancialReports,
  JournalEntryView,
  JournalLineInput,
  JournalLineView,
  MonthlyProfitSummary,
  PartySummary,
  PartyTransaction,
  PartyType,
  StaffMember,
  StaffPayment,
  SteelMill,
  StockItem,
  SyncMeta,
  TrialBalanceRow,
  UnifiedTransaction,
} from '../types/accounting.ts';
import { STEEL_PRODUCT_STOCK_ITEMS } from '../utils/stockRates.ts';

const VALID_TYPES = new Set<AccountType>(['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE']);
const DEBIT_NORMAL = new Set<AccountType>(['ASSET', 'EXPENSE']);
const VALID_PARTY_TYPES = new Set<PartyType>([
  'CUSTOMER',
  'SUPPLIER',
  'BOTH',
  'OTHER',
  'INVESTOR',
  'EXPENSE',
  'BANK',
]);

export class AccountingSystem {
  private SQL!: SqlJsStatic;
  private db!: Database;
  private dbPath: string;
  private initialized = false;
  private persistenceDisabled = false;

  constructor(dbPath = path.join(process.cwd(), 'accounting.db')) {
    this.dbPath = dbPath;
  }

  private isPathWritable(targetPath: string): boolean {
    try {
      if (fs.existsSync(targetPath)) {
        fs.accessSync(targetPath, fs.constants.W_OK);
        return true;
      }
      const dir = path.dirname(targetPath);
      if (fs.existsSync(dir)) {
        fs.accessSync(dir, fs.constants.W_OK);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  async init(): Promise<void> {
    if (this.initialized) return;

    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const findRootWithPackageJson = (startDir: string): string => {
      let dir = path.resolve(startDir);
      for (let i = 0; i < 6; i++) {
        if (fs.existsSync(path.join(dir, 'package.json'))) return dir;
        const parent = path.dirname(dir);
        if (parent === dir) break;
        dir = parent;
      }
      return path.resolve(currentDir, '..', '..');
    };
    const projectRoot = findRootWithPackageJson(currentDir);

    const SQL = await initSqlJs({
      locateFile: (file: string) => {
        const candidates = [
          path.join(projectRoot, 'node_modules', 'sql.js', 'dist', file),
          path.join(process.cwd(), 'node_modules', 'sql.js', 'dist', file),
          path.join(currentDir, 'node_modules', 'sql.js', 'dist', file),
          path.join(path.dirname(this.dbPath), 'node_modules', 'sql.js', 'dist', file),
        ];
        return candidates.find((p) => fs.existsSync(p)) ?? candidates[0];
      },
      useOldExtensionFunctions: false,
    });
    this.SQL = SQL;

    const tmpDbPath = path.join(os.tmpdir(), path.basename(this.dbPath) || 'accounting.db');
    let sourceDbPath = this.dbPath;

    if (!this.isPathWritable(this.dbPath)) {
      if (fs.existsSync(tmpDbPath)) {
        sourceDbPath = tmpDbPath;
      }
      this.dbPath = tmpDbPath;
    }

    if (fs.existsSync(sourceDbPath)) {
      const buffer = fs.readFileSync(sourceDbPath);
      this.db = buffer.length > 0 ? new SQL.Database(buffer) : new SQL.Database();
    } else {
      this.db = new SQL.Database();
    }

    this.db.run('PRAGMA foreign_keys = ON;');
    this.initSchema();
    this.seedDefaultCoa();
    this.seedDefaultKhataData();
    this.persist(false);
    this.initialized = true;
  }

  private bumpSyncMeta(): void {
    const current = this.getSyncMeta();
    const nextRevision = current.revision + 1;
    const now = Date.now();
    this.runStmt(
      "INSERT INTO app_meta (key, value) VALUES ('revision', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      [String(nextRevision)],
    );
    this.runStmt(
      "INSERT INTO app_meta (key, value) VALUES ('last_modified_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      [String(now)],
    );
  }

  getSyncMeta(): SyncMeta {
    const revRow = this.queryOne<{ value: string }>(
      "SELECT value FROM app_meta WHERE key = 'revision'",
    );
    const tsRow = this.queryOne<{ value: string }>(
      "SELECT value FROM app_meta WHERE key = 'last_modified_at'",
    );
    return {
      revision: Number(revRow?.value ?? 0) || 0,
      last_modified_at: Number(tsRow?.value ?? 0) || 0,
    };
  }

  exportSnapshot(): { revision: number; last_modified_at: number; db_base64: string } {
    const meta = this.getSyncMeta();
    const data = this.db.export();
    return {
      revision: meta.revision,
      last_modified_at: meta.last_modified_at,
      db_base64: Buffer.from(data).toString('base64'),
    };
  }

  importSnapshot(dbBase64: string): SyncMeta {
    if (!dbBase64 || typeof dbBase64 !== 'string') {
      throw new Error('Invalid snapshot payload.');
    }
    const buffer = Buffer.from(dbBase64, 'base64');
    if (
      buffer.length < 16 ||
      buffer.subarray(0, 16).toString('utf8') !== 'SQLite format 3\0'
    ) {
      throw new Error('Snapshot is not a valid SQLite database.');
    }

    const nextDb = new this.SQL.Database(buffer);
    const prevDb = this.db;
    try {
      this.db = nextDb;
      const tablesStmt = this.db.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('accounts','parties','bills','stock_items')",
      );
      const foundTables: string[] = [];
      while (tablesStmt.step()) {
        const row = tablesStmt.getAsObject() as { name?: string };
        if (row.name) foundTables.push(row.name);
      }
      tablesStmt.free();
      if (foundTables.length < 4) {
        throw new Error('Snapshot missing required accounting tables.');
      }

      this.db.run('PRAGMA foreign_keys = ON;');
      this.initSchema();
      this.seedDefaultCoa();
      this.persist(false);
      try {
        prevDb.close();
      } catch {
        // ignore close errors
      }
      return this.getSyncMeta();
    } catch (err) {
      this.db = prevDb;
      try {
        nextDb.close();
      } catch {
        // ignore close errors
      }
      throw err;
    }
  }

  private persist(bumpRevision = true): void {
    if (this.initialized && bumpRevision) {
      this.bumpSyncMeta();
    }
    if (this.persistenceDisabled) return;
    const data = this.db.export();
    const buffer = Buffer.from(data);

    try {
      const dir = path.dirname(this.dbPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(this.dbPath, buffer);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'EACCES' || code === 'EROFS' || code === 'EPERM') {
        const fallbackPath = path.join(os.tmpdir(), path.basename(this.dbPath) || 'accounting.db');
        if (this.dbPath !== fallbackPath) {
          try {
            fs.writeFileSync(fallbackPath, buffer);
            this.dbPath = fallbackPath;
            return;
          } catch (fallbackErr) {
            console.warn('Database persistence disabled (fallback failed):', fallbackErr);
            this.persistenceDisabled = true;
            return;
          }
        }
        console.warn('Database persistence disabled (read-only filesystem):', err);
        this.persistenceDisabled = true;
        return;
      }
      throw err;
    }
  }

  private queryAll<T extends Record<string, SqlValue>>(
    sql: string,
    params: SqlValue[] = [],
  ): T[] {
    const stmt = this.db.prepare(sql);
    stmt.bind(params);
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T);
    }
    stmt.free();
    return rows;
  }

  private queryOne<T extends Record<string, SqlValue>>(
    sql: string,
    params: SqlValue[] = [],
  ): T | null {
    const rows = this.queryAll<T>(sql, params);
    return rows.length > 0 ? rows[0] : null;
  }

  private runStmt(sql: string, params: SqlValue[] = []): void {
    const stmt = this.db.prepare(sql);
    stmt.bind(params);
    stmt.step();
    stmt.free();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS accounts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        type TEXT NOT NULL CHECK(type IN ('ASSET','LIABILITY','EQUITY','REVENUE','EXPENSE'))
      );
      CREATE TABLE IF NOT EXISTS journal_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        entry_date TEXT NOT NULL,
        description TEXT NOT NULL,
        reference TEXT DEFAULT ''
      );
      CREATE TABLE IF NOT EXISTS journal_lines (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        entry_id INTEGER NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
        account_id INTEGER NOT NULL REFERENCES accounts(id),
        debit_cents INTEGER NOT NULL DEFAULT 0 CHECK(debit_cents >= 0),
        credit_cents INTEGER NOT NULL DEFAULT 0 CHECK(credit_cents >= 0),
        CHECK((debit_cents > 0 AND credit_cents = 0) OR (credit_cents > 0 AND debit_cents = 0))
      );
      CREATE TABLE IF NOT EXISTS business_profile (
        id INTEGER PRIMARY KEY CHECK(id = 1),
        business_name TEXT NOT NULL,
        owner_name TEXT NOT NULL,
        phone TEXT NOT NULL,
        currency TEXT NOT NULL DEFAULT 'Rs',
        address TEXT DEFAULT ''
      );
      CREATE TABLE IF NOT EXISTS parties (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        phone TEXT DEFAULT '',
        party_type TEXT NOT NULL CHECK(party_type IN ('CUSTOMER','SUPPLIER','BOTH','OTHER','INVESTOR','EXPENSE','BANK')),
        due_date TEXT DEFAULT '',
        notes TEXT DEFAULT '',
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS party_transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        party_id INTEGER NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
        tx_date TEXT NOT NULL,
        tx_time TEXT NOT NULL,
        direction TEXT NOT NULL CHECK(direction IN ('GAVE','GOT')),
        amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
        memo TEXT DEFAULT '',
        source_type TEXT NOT NULL DEFAULT 'MANUAL',
        source_ref TEXT DEFAULT '',
        journal_entry_id INTEGER REFERENCES journal_entries(id),
        item_count INTEGER DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS stock_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        sku TEXT DEFAULT '',
        unit TEXT NOT NULL DEFAULT 'Pcs',
        sale_price_cents INTEGER NOT NULL DEFAULT 0,
        purchase_price_cents INTEGER NOT NULL DEFAULT 0,
        quantity REAL NOT NULL DEFAULT 0,
        low_stock_alert REAL NOT NULL DEFAULT 5
      );
      CREATE TABLE IF NOT EXISTS bills (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        bill_number TEXT NOT NULL,
        bill_type TEXT NOT NULL CHECK(bill_type IN ('BILL','COUNTER_SALE','PURCHASE_BILL')),
        bill_category TEXT NOT NULL DEFAULT 'SCRAP',
        bill_date TEXT NOT NULL,
        bill_time TEXT NOT NULL,
        party_id INTEGER REFERENCES parties(id),
        mill_name TEXT NOT NULL DEFAULT '',
        vehicle_number TEXT NOT NULL DEFAULT '',
        labour_amount_cents INTEGER NOT NULL DEFAULT 0,
        cutting_amount_cents INTEGER NOT NULL DEFAULT 0,
        qty_loading_amount_cents INTEGER NOT NULL DEFAULT 0,
        weight_loading_amount_cents INTEGER NOT NULL DEFAULT 0,
        discount_amount_cents INTEGER NOT NULL DEFAULT 0,
        previous_balance_cents INTEGER NOT NULL DEFAULT 0,
        discount_pct REAL NOT NULL DEFAULT 0,
        tax_amount_cents INTEGER NOT NULL DEFAULT 0,
        subtotal_cents INTEGER NOT NULL DEFAULT 0,
        total_cents INTEGER NOT NULL CHECK(total_cents > 0),
        notes TEXT DEFAULT '',
        journal_entry_id INTEGER REFERENCES journal_entries(id),
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS bill_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        bill_id INTEGER NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
        stock_item_id INTEGER REFERENCES stock_items(id),
        item_name TEXT NOT NULL,
        item_detail TEXT NOT NULL DEFAULT '',
        piece_qty REAL NOT NULL DEFAULT 0,
        qty REAL NOT NULL DEFAULT 1,
        unit TEXT NOT NULL DEFAULT 'kg',
        rate_cents INTEGER NOT NULL DEFAULT 0,
        rate_unit TEXT NOT NULL DEFAULT 'KG',
        amount_cents INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS staff_members (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'Staff',
        phone TEXT DEFAULT '',
        monthly_salary_cents INTEGER NOT NULL DEFAULT 0,
        joining_date TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS staff_payments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        staff_id INTEGER NOT NULL REFERENCES staff_members(id) ON DELETE CASCADE,
        pay_date TEXT NOT NULL,
        amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
        payment_type TEXT NOT NULL DEFAULT 'SALARY',
        memo TEXT DEFAULT '',
        journal_entry_id INTEGER REFERENCES journal_entries(id),
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS expenses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        expense_date TEXT NOT NULL,
        category TEXT NOT NULL,
        account_code TEXT NOT NULL,
        amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
        payment_mode TEXT NOT NULL DEFAULT 'CASH',
        memo TEXT DEFAULT '',
        journal_entry_id INTEGER REFERENCES journal_entries(id),
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS vouchers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        voucher_number TEXT NOT NULL,
        voucher_type TEXT NOT NULL CHECK(voucher_type IN ('JV','PV','RV','CV')),
        voucher_date TEXT NOT NULL,
        narration TEXT NOT NULL,
        reference TEXT DEFAULT '',
        party_id INTEGER REFERENCES parties(id),
        total_cents INTEGER NOT NULL CHECK(total_cents > 0),
        journal_entry_id INTEGER NOT NULL REFERENCES journal_entries(id),
        is_reversed INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS app_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS steel_mills (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        standard_labour_cents INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
    `);

    let schemaMigrated = false;

    const billsTable = this.queryOne<{ sql: string }>(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'bills'",
    );
    if (billsTable?.sql && !billsTable.sql.includes('PURCHASE_BILL')) {
      this.db.run('PRAGMA legacy_alter_table = ON;');
      this.db.run('PRAGMA foreign_keys = OFF;');
      this.db.run('BEGIN TRANSACTION;');
      try {
        this.db.run('ALTER TABLE bills RENAME TO bills_old_mig;');
        this.db.run(`
          CREATE TABLE bills (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            bill_number TEXT NOT NULL,
            bill_type TEXT NOT NULL CHECK(bill_type IN ('BILL','COUNTER_SALE','PURCHASE_BILL')),
            bill_date TEXT NOT NULL,
            bill_time TEXT NOT NULL,
            party_id INTEGER REFERENCES parties(id),
            discount_pct REAL NOT NULL DEFAULT 0,
            tax_amount_cents INTEGER NOT NULL DEFAULT 0,
            subtotal_cents INTEGER NOT NULL DEFAULT 0,
            total_cents INTEGER NOT NULL CHECK(total_cents > 0),
            notes TEXT DEFAULT '',
            journal_entry_id INTEGER REFERENCES journal_entries(id),
            created_at TEXT NOT NULL
          );
        `);
        this.db.run('INSERT INTO bills SELECT * FROM bills_old_mig;');
        this.db.run('DROP TABLE bills_old_mig;');
        this.db.run('COMMIT;');
        schemaMigrated = true;
      } catch (err) {
        this.db.run('ROLLBACK;');
        throw err;
      } finally {
        this.db.run('PRAGMA foreign_keys = ON;');
        this.db.run('PRAGMA legacy_alter_table = OFF;');
      }
    }

    const partiesTable = this.queryOne<{ sql: string }>(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'parties'",
    );
    if (partiesTable?.sql && !partiesTable.sql.includes("'EXPENSE'")) {
      this.db.run('PRAGMA legacy_alter_table = ON;');
      this.db.run('PRAGMA foreign_keys = OFF;');
      this.db.run('BEGIN TRANSACTION;');
      try {
        this.db.run('ALTER TABLE parties RENAME TO parties_old_mig;');
        this.db.run(`
          CREATE TABLE parties (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            phone TEXT DEFAULT '',
            party_type TEXT NOT NULL CHECK(party_type IN ('CUSTOMER','SUPPLIER','BOTH','OTHER','INVESTOR','EXPENSE','BANK')),
            due_date TEXT DEFAULT '',
            notes TEXT DEFAULT '',
            created_at TEXT NOT NULL
          );
        `);
        this.db.run(
          `INSERT INTO parties (id, name, phone, party_type, due_date, notes, created_at)
           SELECT id, name, phone, party_type, due_date, notes, created_at FROM parties_old_mig;`,
        );
        this.db.run('DROP TABLE parties_old_mig;');
        this.db.run('COMMIT;');
        schemaMigrated = true;
      } catch (err) {
        this.db.run('ROLLBACK;');
        throw err;
      } finally {
        this.db.run('PRAGMA foreign_keys = ON;');
        this.db.run('PRAGMA legacy_alter_table = OFF;');
      }
    }

    const partyTxTable = this.queryOne<{ sql: string }>(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'party_transactions'",
    );
    if (partyTxTable?.sql && partyTxTable.sql.includes('parties_old_mig')) {
      this.db.run('PRAGMA legacy_alter_table = ON;');
      this.db.run('PRAGMA foreign_keys = OFF;');
      this.db.run('BEGIN TRANSACTION;');
      try {
        this.db.run('ALTER TABLE party_transactions RENAME TO party_transactions_fix_mig;');
        this.db.run(`
          CREATE TABLE party_transactions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            party_id INTEGER NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
            tx_date TEXT NOT NULL,
            tx_time TEXT NOT NULL,
            direction TEXT NOT NULL CHECK(direction IN ('GAVE','GOT')),
            amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
            memo TEXT DEFAULT '',
            source_type TEXT NOT NULL DEFAULT 'MANUAL',
            source_ref TEXT DEFAULT '',
            journal_entry_id INTEGER REFERENCES journal_entries(id),
            item_count INTEGER DEFAULT 0,
            created_at TEXT NOT NULL
          );
        `);
        this.db.run(
          `INSERT INTO party_transactions
           (id, party_id, tx_date, tx_time, direction, amount_cents, memo, source_type, source_ref, journal_entry_id, item_count, created_at)
           SELECT id, party_id, tx_date, tx_time, direction, amount_cents, memo, source_type, source_ref, journal_entry_id, item_count, created_at
           FROM party_transactions_fix_mig;`,
        );
        this.db.run('DROP TABLE party_transactions_fix_mig;');
        this.db.run('COMMIT;');
        schemaMigrated = true;
      } catch (err) {
        this.db.run('ROLLBACK;');
        throw err;
      } finally {
        this.db.run('PRAGMA foreign_keys = ON;');
        this.db.run('PRAGMA legacy_alter_table = OFF;');
      }
    }

    const billCols = this.queryAll<{ name: string }>('PRAGMA table_info(bills)').map((c) => c.name);
    if (!billCols.includes('labour_amount_cents')) {
      this.db.run('ALTER TABLE bills ADD COLUMN labour_amount_cents INTEGER NOT NULL DEFAULT 0;');
      schemaMigrated = true;
    }
    if (!billCols.includes('cutting_amount_cents')) {
      this.db.run('ALTER TABLE bills ADD COLUMN cutting_amount_cents INTEGER NOT NULL DEFAULT 0;');
      schemaMigrated = true;
    }
    if (!billCols.includes('previous_balance_cents')) {
      this.db.run('ALTER TABLE bills ADD COLUMN previous_balance_cents INTEGER NOT NULL DEFAULT 0;');
      schemaMigrated = true;
    }
    if (!billCols.includes('mill_name')) {
      this.db.run("ALTER TABLE bills ADD COLUMN mill_name TEXT NOT NULL DEFAULT '';");
      schemaMigrated = true;
    }
    if (!billCols.includes('vehicle_number')) {
      this.db.run("ALTER TABLE bills ADD COLUMN vehicle_number TEXT NOT NULL DEFAULT '';");
      schemaMigrated = true;
    }
    if (!billCols.includes('bill_category')) {
      this.db.run("ALTER TABLE bills ADD COLUMN bill_category TEXT NOT NULL DEFAULT 'SCRAP';");
      schemaMigrated = true;
    }
    if (!billCols.includes('discount_amount_cents')) {
      this.db.run('ALTER TABLE bills ADD COLUMN discount_amount_cents INTEGER NOT NULL DEFAULT 0;');
      schemaMigrated = true;
    }
    if (!billCols.includes('qty_loading_amount_cents')) {
      this.db.run('ALTER TABLE bills ADD COLUMN qty_loading_amount_cents INTEGER NOT NULL DEFAULT 0;');
      schemaMigrated = true;
    }
    if (!billCols.includes('weight_loading_amount_cents')) {
      this.db.run('ALTER TABLE bills ADD COLUMN weight_loading_amount_cents INTEGER NOT NULL DEFAULT 0;');
      schemaMigrated = true;
    }

    const billItemsTable = this.queryOne<{ sql: string }>(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'bill_items'",
    );
    if (billItemsTable?.sql && billItemsTable.sql.includes('bills_old_mig')) {
      this.db.run('PRAGMA legacy_alter_table = ON;');
      this.db.run('PRAGMA foreign_keys = OFF;');
      this.db.run('BEGIN TRANSACTION;');
      try {
        this.db.run('ALTER TABLE bill_items RENAME TO bill_items_fix_mig;');
        this.db.run(`
          CREATE TABLE bill_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            bill_id INTEGER NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
            stock_item_id INTEGER REFERENCES stock_items(id),
            item_name TEXT NOT NULL,
            item_detail TEXT NOT NULL DEFAULT '',
            piece_qty REAL NOT NULL DEFAULT 0,
            qty REAL NOT NULL DEFAULT 1,
            unit TEXT NOT NULL DEFAULT 'kg',
            rate_cents INTEGER NOT NULL DEFAULT 0,
            rate_unit TEXT NOT NULL DEFAULT 'KG',
            amount_cents INTEGER NOT NULL DEFAULT 0
          );
        `);
        this.db.run(
          `INSERT INTO bill_items (id, bill_id, stock_item_id, item_name, item_detail, piece_qty, qty, unit, rate_cents, rate_unit, amount_cents)
           SELECT id, bill_id, stock_item_id, item_name, '', 0, qty, 'kg', rate_cents, COALESCE(rate_unit, 'KG'), amount_cents
           FROM bill_items_fix_mig;`,
        );
        this.db.run('DROP TABLE bill_items_fix_mig;');
        this.db.run('COMMIT;');
        schemaMigrated = true;
      } catch (err) {
        this.db.run('ROLLBACK;');
        throw err;
      } finally {
        this.db.run('PRAGMA foreign_keys = ON;');
        this.db.run('PRAGMA legacy_alter_table = OFF;');
      }
    }

    const billItemCols = this.queryAll<{ name: string }>('PRAGMA table_info(bill_items)').map((c) => c.name);
    if (!billItemCols.includes('rate_unit')) {
      this.db.run("ALTER TABLE bill_items ADD COLUMN rate_unit TEXT NOT NULL DEFAULT 'KG';");
      schemaMigrated = true;
    }
    if (!billItemCols.includes('unit')) {
      this.db.run("ALTER TABLE bill_items ADD COLUMN unit TEXT NOT NULL DEFAULT 'kg';");
      schemaMigrated = true;
    }
    if (!billItemCols.includes('item_detail')) {
      this.db.run("ALTER TABLE bill_items ADD COLUMN item_detail TEXT NOT NULL DEFAULT '';");
      schemaMigrated = true;
    }
    if (!billItemCols.includes('piece_qty')) {
      this.db.run('ALTER TABLE bill_items ADD COLUMN piece_qty REAL NOT NULL DEFAULT 0;');
      schemaMigrated = true;
    }

    this.db.run(`
      CREATE TABLE IF NOT EXISTS app_migrations (
        name TEXT PRIMARY KEY,
        applied_at TEXT NOT NULL
      );
    `);

    const migratedNpPieceQty = this.queryOne<{ name: string }>(
      "SELECT name FROM app_migrations WHERE name = 'migrate_np_piece_qty_v1'",
    );
    if (!migratedNpPieceQty) {
      this.db.run('BEGIN TRANSACTION;');
      try {
        this.db.run(`
          UPDATE bill_items
          SET piece_qty = qty, qty = 0
          WHERE piece_qty = 0
            AND LOWER(COALESCE(unit, '')) != 'kg'
            AND bill_id IN (SELECT id FROM bills WHERE bill_category = 'NEW_PRODUCT');
        `);
        this.db.run(`
          UPDATE bill_items
          SET rate_unit = 'KG'
          WHERE bill_id IN (SELECT id FROM bills WHERE bill_category = 'NEW_PRODUCT');
        `);
        this.runStmt(
          "INSERT OR IGNORE INTO app_migrations (name, applied_at) VALUES ('migrate_np_piece_qty_v1', ?)",
          [new Date().toISOString()],
        );
        this.db.run('COMMIT;');
        schemaMigrated = true;
      } catch (err) {
        this.db.run('ROLLBACK;');
        throw err;
      }
    }

    const seededProducts = this.queryOne<{ name: string }>(
      "SELECT name FROM app_migrations WHERE name = 'seed_steel_products_stock_v1'",
    );
    if (!seededProducts) {
      const existingNames = new Set(
        this.queryAll<{ name: string }>('SELECT name FROM stock_items').map((r) =>
          String(r.name || '')
            .trim()
            .toLowerCase(),
        ),
      );
      this.db.run('BEGIN TRANSACTION;');
      try {
        // Insert in reverse order so Stock Book (ORDER BY id DESC) displays TR 600 G -> Gardar 7*4 top-down
        for (const item of [...STEEL_PRODUCT_STOCK_ITEMS].reverse()) {
          if (!existingNames.has(item.name.trim().toLowerCase())) {
            this.runStmt(
              `INSERT INTO stock_items (name, sku, unit, sale_price_cents, purchase_price_cents, quantity, low_stock_alert)
               VALUES (?, ?, ?, 0, 0, 0, 5)`,
              [item.name, item.sku, item.unit],
            );
            existingNames.add(item.name.trim().toLowerCase());
          }
        }
        this.runStmt(
          "INSERT OR IGNORE INTO app_migrations (name, applied_at) VALUES ('seed_steel_products_stock_v1', ?)",
          [new Date().toISOString()],
        );
        this.db.run('COMMIT;');
        schemaMigrated = true;
      } catch (err) {
        this.db.run('ROLLBACK;');
        throw err;
      }
    }

    const renamedGardar = this.queryOne<{ name: string }>(
      "SELECT name FROM app_migrations WHERE name = 'rename_gadar_to_gardar_v1'",
    );
    if (!renamedGardar) {
      const renames: Array<[string, string]> = [
        ['Gadar 6*4', 'Gardar 6*4'],
        ['Gadar 8*4', 'Gardar 8*4'],
        ['Gadar 7*4', 'Gardar 7*4'],
      ];
      this.db.run('BEGIN TRANSACTION;');
      try {
        for (const [oldName, newName] of renames) {
          this.runStmt(
            'UPDATE stock_items SET name = ? WHERE LOWER(TRIM(name)) = LOWER(?)',
            [newName, oldName],
          );
          this.runStmt(
            'UPDATE bill_items SET item_name = ? WHERE LOWER(TRIM(item_name)) = LOWER(?)',
            [newName, oldName],
          );
        }
        this.runStmt(
          "INSERT OR IGNORE INTO app_migrations (name, applied_at) VALUES ('rename_gadar_to_gardar_v1', ?)",
          [new Date().toISOString()],
        );
        this.db.run('COMMIT;');
        schemaMigrated = true;
      } catch (err) {
        this.db.run('ROLLBACK;');
        throw err;
      }
    }

    if (schemaMigrated) {
      this.persist(false);
    }
  }

  private seedDefaultCoa(): void {
    const defaults: Array<[string, string, AccountType]> = [
      ['1000', 'Cash / Bank', 'ASSET'],
      ['1010', 'Bank Account', 'ASSET'],
      ['1100', 'Accounts Receivable', 'ASSET'],
      ['1200', 'Inventory', 'ASSET'],
      ['1500', 'Equipment', 'ASSET'],
      ['2000', 'Accounts Payable', 'LIABILITY'],
      ['2100', 'Sales Tax / GST Payable', 'LIABILITY'],
      ['3000', "Owner's Capital", 'EQUITY'],
      ['4000', 'Sales Revenue', 'REVENUE'],
      ['4100', 'Service Revenue', 'REVENUE'],
      ['5000', 'Office Rent', 'EXPENSE'],
      ['5100', 'Utilities Expense', 'EXPENSE'],
      ['5200', 'Salaries Expense', 'EXPENSE'],
      ['5300', 'Marketing Expense', 'EXPENSE'],
      ['5400', 'General Expense', 'EXPENSE'],
      ['5500', 'Cost of Goods Sold', 'EXPENSE'],
    ];

    for (const [code, name, acctType] of defaults) {
      this.runStmt('INSERT OR IGNORE INTO accounts (code, name, type) VALUES (?, ?, ?)', [
        code,
        name,
        acctType,
      ]);
    }
  }

  private seedDefaultKhataData(): void {
    const prof = this.queryOne<{ id: number }>('SELECT id FROM business_profile WHERE id = 1');
    if (!prof) {
      this.runStmt(
        `INSERT INTO business_profile (id, business_name, owner_name, phone, currency, address)
         VALUES (1, ?, ?, ?, ?, ?)`,
        ['Mushtaq Ahmad Traders', 'Mushtaq Ahmad', '03047337981', 'Rs', 'Main Commercial Market, Lahore'],
      );
    }

    // Remove legacy pre-seeded opening cash (850,000) & sample office rent expense (35,000) if present
    const legacyEntries = this.queryAll<{ id: number }>(
      "SELECT id FROM journal_entries WHERE reference IN ('OPEN-001', 'EXP-OFFICE')",
    );
    if (legacyEntries.length > 0) {
      this.db.run('BEGIN TRANSACTION;');
      try {
        for (const le of legacyEntries) {
          this.runStmt('DELETE FROM vouchers WHERE journal_entry_id = ?', [le.id]);
          this.runStmt('DELETE FROM expenses WHERE journal_entry_id = ?', [le.id]);
          this.runStmt('DELETE FROM staff_payments WHERE journal_entry_id = ?', [le.id]);
          this.runStmt('DELETE FROM journal_lines WHERE entry_id = ?', [le.id]);
          this.runStmt('DELETE FROM journal_entries WHERE id = ?', [le.id]);
        }
        this.db.run('COMMIT;');
        this.persist(false);
      } catch (err) {
        this.db.run('ROLLBACK;');
        throw err;
      }
    }

    // Initialize default standard sale rates on matching stock items if not yet set
    const defaultStandardRates: Record<string, number> = {
      aqt: 5000,
      nigger: 4900,
      at: 4700,
      chaant: 4500,
      bora: 3900,
    };
    const zeroRateStock = this.queryAll<{ id: number; name: string }>(
      'SELECT id, name FROM stock_items WHERE sale_price_cents = 0',
    );
    let updatedRates = false;
    for (const row of zeroRateStock) {
      const stdRate = defaultStandardRates[String(row.name || '').trim().toLowerCase()];
      if (stdRate && stdRate > 0) {
        this.runStmt('UPDATE stock_items SET sale_price_cents = ? WHERE id = ?', [
          AccountingSystem.toCents(stdRate),
          row.id,
        ]);
        updatedRates = true;
      }
    }
    if (updatedRates) {
      this.persist(false);
    }
  }

  static toCents(amount: number | string): number {
    const num = typeof amount === 'number' ? amount : Number(String(amount).replace(/,/g, ''));
    if (!Number.isFinite(num)) {
      throw new Error(`Invalid monetary amount: ${String(amount)}`);
    }
    return Math.round(num * 100);
  }

  static centsToFloat(cents: number): number {
    return Number((cents / 100).toFixed(2));
  }

  static todayIso(): string {
    return new Date().toISOString().slice(0, 10);
  }

  static currentMonthIso(): string {
    return AccountingSystem.todayIso().slice(0, 7);
  }

  static nowTime(): string {
    return new Date().toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  }

  getBusinessProfile(): BusinessProfile {
    const row = this.queryOne<{
      business_name: string;
      owner_name: string;
      phone: string;
      currency: string;
      address: string;
    }>('SELECT business_name, owner_name, phone, currency, address FROM business_profile WHERE id = 1');

    return (
      row ?? {
        business_name: 'Mushtaq Ahmad Traders',
        owner_name: 'Mushtaq Ahmad',
        phone: '03047337981',
        currency: 'Rs',
        address: '',
      }
    );
  }

  updateBusinessProfile(input: Partial<BusinessProfile>): BusinessProfile {
    const cur = this.getBusinessProfile();
    const next: BusinessProfile = {
      business_name: String(input.business_name ?? cur.business_name).trim() || cur.business_name,
      owner_name: String(input.owner_name ?? cur.owner_name).trim() || cur.owner_name,
      phone: String(input.phone ?? cur.phone).trim(),
      currency: String(input.currency ?? cur.currency).trim() || 'Rs',
      address: String(input.address ?? cur.address).trim(),
    };
    this.runStmt(
      `INSERT INTO business_profile (id, business_name, owner_name, phone, currency, address)
       VALUES (1, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         business_name = excluded.business_name,
         owner_name = excluded.owner_name,
         phone = excluded.phone,
         currency = excluded.currency,
         address = excluded.address`,
      [next.business_name, next.owner_name, next.phone, next.currency, next.address],
    );
    this.persist();
    return next;
  }

  createAccount(code: string, name: string, acctType: string): {
    code: string;
    name: string;
    type: AccountType;
  } {
    const cleanCode = String(code ?? '').trim();
    const cleanName = String(name ?? '').trim();
    const cleanType = String(acctType ?? '').trim().toUpperCase() as AccountType;

    if (!cleanCode) throw new Error('Account code is required.');
    if (!cleanName) throw new Error('Account name is required.');
    if (!VALID_TYPES.has(cleanType)) {
      throw new Error(
        `Invalid account type '${cleanType}'. Must be one of ASSET, LIABILITY, EQUITY, REVENUE, EXPENSE.`,
      );
    }

    const existing = this.queryOne<{ id: number }>(
      'SELECT id FROM accounts WHERE code = ?',
      [cleanCode],
    );
    if (existing) {
      throw new Error(`Account code '${cleanCode}' already exists.`);
    }

    this.runStmt('INSERT INTO accounts (code, name, type) VALUES (?, ?, ?)', [
      cleanCode,
      cleanName,
      cleanType,
    ]);
    this.persist();

    return { code: cleanCode, name: cleanName, type: cleanType };
  }

  private postJournalEntryInternal(
    entryDate: string,
    description: string,
    lines: JournalLineInput[],
    reference = '',
  ): {
    entry_id: number;
    entry_date: string;
    description: string;
    reference: string;
    total: number;
    total_cents: number;
  } {
    const finalDate = (entryDate || '').trim() || AccountingSystem.todayIso();
    const cleanDesc = (description || '').trim();
    const cleanRef = (reference || '').trim();

    if (!cleanDesc) throw new Error('Journal entry description is required.');
    if (!Array.isArray(lines) || lines.length < 2) {
      throw new Error('A journal entry requires at least 2 lines.');
    }

    const parsed: Array<{
      accId: number;
      code: string;
      name: string;
      dr: number;
      cr: number;
    }> = [];
    let totalDr = 0;
    let totalCr = 0;

    for (const line of lines) {
      const code = String(line.account_code ?? '').trim();
      const dr = AccountingSystem.toCents(line.debit ?? 0);
      const cr = AccountingSystem.toCents(line.credit ?? 0);

      if ((dr > 0 && cr > 0) || (dr <= 0 && cr <= 0)) {
        throw new Error(
          `Account ${code}: each line must have either a positive debit OR a positive credit.`,
        );
      }

      const row = this.queryOne<{ id: number; name: string }>(
        'SELECT id, name FROM accounts WHERE code = ?',
        [code],
      );
      if (!row) throw new Error(`Account code '${code}' not found.`);

      totalDr += dr;
      totalCr += cr;
      parsed.push({ accId: Number(row.id), code, name: String(row.name), dr, cr });
    }

    if (totalDr !== totalCr) {
      throw new Error(
        `Unbalanced entry: Debits (${Math.round(AccountingSystem.centsToFloat(totalDr)).toLocaleString('en-IN')}) != Credits (${Math.round(AccountingSystem.centsToFloat(totalCr)).toLocaleString('en-IN')})`,
      );
    }

    this.runStmt(
      'INSERT INTO journal_entries (entry_date, description, reference) VALUES (?, ?, ?)',
      [finalDate, cleanDesc, cleanRef],
    );
    const idRow = this.queryOne<{ id: number }>('SELECT last_insert_rowid() AS id');
    const entryId = Number(idRow?.id ?? 0);

    for (const item of parsed) {
      this.runStmt(
        'INSERT INTO journal_lines (entry_id, account_id, debit_cents, credit_cents) VALUES (?, ?, ?, ?)',
        [entryId, item.accId, item.dr, item.cr],
      );
    }

    return {
      entry_id: entryId,
      entry_date: finalDate,
      description: cleanDesc,
      reference: cleanRef,
      total: AccountingSystem.centsToFloat(totalDr),
      total_cents: totalDr,
    };
  }

  postJournalEntry(
    entryDate: string,
    description: string,
    lines: JournalLineInput[],
    reference = '',
  ): {
    entry_id: number;
    entry_date: string;
    description: string;
    reference: string;
    total: number;
  } {
    this.db.run('BEGIN TRANSACTION;');
    try {
      const res = this.postJournalEntryInternal(entryDate, description, lines, reference);
      this.db.run('COMMIT;');
      this.persist();
      return {
        entry_id: res.entry_id,
        entry_date: res.entry_date,
        description: res.description,
        reference: res.reference,
        total: res.total,
      };
    } catch (err) {
      this.db.run('ROLLBACK;');
      throw err;
    }
  }

  reverseJournalEntry(
    entryId: number,
    entryDate = '',
  ): {
    entry_id: number;
    entry_date: string;
    description: string;
    reference: string;
    total: number;
  } {
    const orig = this.queryOne<{
      id: number;
      entry_date: string;
      description: string;
      reference: string;
    }>('SELECT * FROM journal_entries WHERE id = ?', [entryId]);

    if (!orig) throw new Error(`Journal entry #${entryId} not found.`);

    const alreadyReversed = this.queryOne<{ id: number }>(
      'SELECT id FROM journal_entries WHERE reference = ?',
      [`REV-${entryId}`],
    );
    if (alreadyReversed) {
      throw new Error(
        `Journal entry #${entryId} was already reversed by entry #${alreadyReversed.id}.`,
      );
    }

    const origLines = this.queryAll<{
      code: string;
      debit_cents: number;
      credit_cents: number;
    }>(
      `
      SELECT a.code, jl.debit_cents, jl.credit_cents
      FROM journal_lines jl
      JOIN accounts a ON a.id = jl.account_id
      WHERE jl.entry_id = ?
      `,
      [entryId],
    );

    const reversedLines: JournalLineInput[] = origLines.map((r) => ({
      account_code: String(r.code),
      debit: AccountingSystem.centsToFloat(Number(r.credit_cents)),
      credit: AccountingSystem.centsToFloat(Number(r.debit_cents)),
    }));

    return this.postJournalEntry(
      entryDate || AccountingSystem.todayIso(),
      `REVERSAL of #${entryId}: ${orig.description}`,
      reversedLines,
      `REV-${entryId}`,
    );
  }

  deleteJournalEntry(entryId: number): void {
    const linkedBill = this.queryOne<{ id: number }>(
      'SELECT id FROM bills WHERE journal_entry_id = ?',
      [entryId],
    );
    if (linkedBill) {
      this.deleteBill(Number(linkedBill.id));
      return;
    }

    const linkedPartyTx = this.queryOne<{ id: number }>(
      'SELECT id FROM party_transactions WHERE journal_entry_id = ?',
      [entryId],
    );
    if (linkedPartyTx) {
      this.deletePartyTransaction(Number(linkedPartyTx.id));
      return;
    }

    const orig = this.queryOne<{ id: number }>('SELECT id FROM journal_entries WHERE id = ?', [entryId]);
    if (!orig) throw new Error(`Journal entry #${entryId} not found.`);

    this.db.run('BEGIN TRANSACTION;');
    try {
      this.runStmt('DELETE FROM journal_lines WHERE entry_id = ?', [entryId]);
      this.runStmt('DELETE FROM journal_entries WHERE id = ?', [entryId]);
      this.db.run('COMMIT;');
      this.persist();
    } catch (err) {
      this.db.run('ROLLBACK;');
      throw err;
    }
  }

  // ---------- PARTIES & PARTY LEDGER ----------

  private buildPartyJournalLines(
    partyType: PartyType,
    direction: 'GAVE' | 'GOT',
    amountFloat: number,
    customCounter = '',
  ): JournalLineInput[] {
    if (partyType === 'BANK') {
      return direction === 'GAVE'
        ? [
            { account_code: '1010', debit: amountFloat, credit: 0 },
            { account_code: customCounter || '1000', debit: 0, credit: amountFloat },
          ]
        : [
            { account_code: customCounter || '1000', debit: amountFloat, credit: 0 },
            { account_code: '1010', debit: 0, credit: amountFloat },
          ];
    }
    if (partyType === 'SUPPLIER') {
      return direction === 'GAVE'
        ? [
            { account_code: '2000', debit: amountFloat, credit: 0 },
            { account_code: customCounter || '1000', debit: 0, credit: amountFloat },
          ]
        : [
            { account_code: customCounter || '1200', debit: amountFloat, credit: 0 },
            { account_code: '2000', debit: 0, credit: amountFloat },
          ];
    }
    if (partyType === 'EXPENSE') {
      return direction === 'GAVE'
        ? [
            { account_code: customCounter || '5400', debit: amountFloat, credit: 0 },
            { account_code: '1000', debit: 0, credit: amountFloat },
          ]
        : [
            { account_code: '1000', debit: amountFloat, credit: 0 },
            { account_code: customCounter || '5400', debit: 0, credit: amountFloat },
          ];
    }
    if (partyType === 'INVESTOR') {
      return direction === 'GOT'
        ? [
            { account_code: customCounter || '1000', debit: amountFloat, credit: 0 },
            { account_code: '3000', debit: 0, credit: amountFloat },
          ]
        : [
            { account_code: '3000', debit: amountFloat, credit: 0 },
            { account_code: customCounter || '1000', debit: 0, credit: amountFloat },
          ];
    }
    // CUSTOMER, BOTH, OTHER
    return direction === 'GOT'
      ? [
          { account_code: customCounter || '1000', debit: amountFloat, credit: 0 },
          { account_code: '1100', debit: 0, credit: amountFloat },
        ]
      : [
          { account_code: '1100', debit: amountFloat, credit: 0 },
          { account_code: customCounter || '4000', debit: 0, credit: amountFloat },
        ];
  }

  private replaceJournalEntryLinesInternal(
    entryId: number,
    entryDate: string,
    description: string,
    lines: JournalLineInput[],
  ): void {
    const parsed: Array<{ accId: number; dr: number; cr: number }> = [];
    let totalDr = 0;
    let totalCr = 0;

    for (const line of lines) {
      const code = String(line.account_code ?? '').trim();
      const dr = AccountingSystem.toCents(line.debit ?? 0);
      const cr = AccountingSystem.toCents(line.credit ?? 0);
      const row = this.queryOne<{ id: number }>('SELECT id FROM accounts WHERE code = ?', [code]);
      if (!row) throw new Error(`Account code '${code}' not found.`);
      totalDr += dr;
      totalCr += cr;
      parsed.push({ accId: Number(row.id), dr, cr });
    }

    if (totalDr !== totalCr) {
      throw new Error('Updated journal entry is unbalanced.');
    }

    this.runStmt('UPDATE journal_entries SET entry_date = ?, description = ? WHERE id = ?', [
      entryDate,
      description,
      entryId,
    ]);
    this.runStmt('DELETE FROM journal_lines WHERE entry_id = ?', [entryId]);
    for (const item of parsed) {
      this.runStmt(
        'INSERT INTO journal_lines (entry_id, account_id, debit_cents, credit_cents) VALUES (?, ?, ?, ?)',
        [entryId, item.accId, item.dr, item.cr],
      );
    }
  }

  createParty(input: {
    name: string;
    phone?: string;
    party_type?: PartyType;
    due_date?: string;
    notes?: string;
    opening_balance?: number;
    opening_direction?: 'GAVE' | 'GOT';
  }): PartySummary {
    const name = String(input.name ?? '').trim();
    if (!name) throw new Error('Party name is required.');
    const rawType = String(input.party_type ?? 'CUSTOMER').toUpperCase() as PartyType;
    const partyType: PartyType = VALID_PARTY_TYPES.has(rawType) ? rawType : 'CUSTOMER';
    const phone = String(input.phone ?? '').trim();
    const dueDate = String(input.due_date ?? '').trim();
    const notes = String(input.notes ?? '').trim();

    this.runStmt(
      'INSERT INTO parties (name, phone, party_type, due_date, notes, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [name, phone, partyType, dueDate, notes, new Date().toISOString()],
    );
    const idRow = this.queryOne<{ id: number }>('SELECT last_insert_rowid() AS id');
    const partyId = Number(idRow?.id ?? 0);

    if (input.opening_balance && Number(input.opening_balance) > 0) {
      this.recordPartyTransaction({
        party_id: partyId,
        direction: input.opening_direction === 'GAVE' ? 'GAVE' : 'GOT',
        amount: Number(input.opening_balance),
        tx_date: AccountingSystem.todayIso(),
        memo: 'Opening Balance',
        source_type: 'MANUAL',
        counter_account_code: '3000',
      });
    } else {
      this.persist();
    }

    const parties = this.getParties();
    return parties.find((p) => p.id === partyId)!;
  }

  updateParty(
    partyId: number,
    input: { name?: string; phone?: string; party_type?: PartyType; due_date?: string; notes?: string },
  ): PartySummary {
    const existing = this.queryOne<{
      id: number;
      name: string;
      phone: string;
      party_type: PartyType;
      due_date: string;
      notes: string;
    }>('SELECT * FROM parties WHERE id = ?', [partyId]);
    if (!existing) throw new Error(`Party #${partyId} not found.`);

    const name = String(input.name ?? existing.name).trim() || existing.name;
    const phone = String(input.phone ?? existing.phone).trim();
    const rawType = String(input.party_type ?? existing.party_type).toUpperCase() as PartyType;
    const partyType: PartyType = VALID_PARTY_TYPES.has(rawType) ? rawType : existing.party_type;
    const dueDate = input.due_date !== undefined ? String(input.due_date).trim() : existing.due_date;
    const notes = input.notes !== undefined ? String(input.notes).trim() : existing.notes;

    this.runStmt(
      'UPDATE parties SET name = ?, phone = ?, party_type = ?, due_date = ?, notes = ? WHERE id = ?',
      [name, phone, partyType, dueDate, notes, partyId],
    );
    this.persist();
    return this.getParties().find((p) => p.id === partyId)!;
  }

  deleteParty(partyId: number): void {
    const existing = this.queryOne<{ id: number; name: string }>(
      'SELECT id, name FROM parties WHERE id = ?',
      [partyId],
    );
    if (!existing) throw new Error(`Party #${partyId} not found.`);

    const partyBills = this.queryAll<{ id: number }>(
      'SELECT id FROM bills WHERE party_id = ?',
      [partyId],
    );
    for (const bill of partyBills) {
      this.deleteBill(Number(bill.id));
    }

    const txRows = this.queryAll<{ id: number; journal_entry_id: number | null }>(
      'SELECT id, journal_entry_id FROM party_transactions WHERE party_id = ?',
      [partyId],
    );

    this.db.run('BEGIN TRANSACTION;');
    try {
      this.runStmt('UPDATE vouchers SET party_id = NULL WHERE party_id = ?', [partyId]);
      this.runStmt('DELETE FROM party_transactions WHERE party_id = ?', [partyId]);

      for (const tx of txRows) {
        if (tx.journal_entry_id) {
          const jeId = Number(tx.journal_entry_id);
          const stillUsed = this.queryOne<{ cnt: number }>(
            `SELECT (
              (SELECT COUNT(*) FROM party_transactions WHERE journal_entry_id = ?) +
              (SELECT COUNT(*) FROM bills WHERE journal_entry_id = ?) +
              (SELECT COUNT(*) FROM vouchers WHERE journal_entry_id = ?)
            ) AS cnt`,
            [jeId, jeId, jeId],
          );
          if (!stillUsed || Number(stillUsed.cnt) === 0) {
            this.runStmt('DELETE FROM journal_lines WHERE entry_id = ?', [jeId]);
            this.runStmt('DELETE FROM journal_entries WHERE id = ?', [jeId]);
          }
        }
      }

      this.runStmt('DELETE FROM parties WHERE id = ?', [partyId]);
      this.db.run('COMMIT;');
      this.persist();
    } catch (err) {
      this.db.run('ROLLBACK;');
      throw err;
    }
  }

  recordPartyTransaction(input: {
    party_id: number;
    direction: 'GAVE' | 'GOT';
    amount: number;
    tx_date?: string;
    tx_time?: string;
    memo?: string;
    source_type?: string;
    source_ref?: string;
    counter_account_code?: string;
    item_count?: number;
  }): PartyTransaction {
    const party = this.queryOne<{ id: number; name: string; party_type: PartyType }>(
      'SELECT id, name, party_type FROM parties WHERE id = ?',
      [input.party_id],
    );
    if (!party) throw new Error(`Party #${input.party_id} not found.`);

    const amountCents = AccountingSystem.toCents(input.amount);
    if (amountCents <= 0) throw new Error('Transaction amount must be greater than zero.');

    const amountFloat = AccountingSystem.centsToFloat(amountCents);
    const txDate = (input.tx_date || '').trim() || AccountingSystem.todayIso();
    const txTime = (input.tx_time || '').trim() || AccountingSystem.nowTime();
    const direction = input.direction === 'GAVE' ? 'GAVE' : 'GOT';
    const memo = (input.memo || '').trim() || (direction === 'GOT' ? 'Payment Received' : 'Payment / Credit Given');
    const sourceType = (input.source_type || 'MANUAL').trim();
    const sourceRef = (input.source_ref || '').trim();
    const itemCount = Number(input.item_count ?? 0) || 0;
    const customCounter = (input.counter_account_code || '').trim();

    const lines = this.buildPartyJournalLines(party.party_type, direction, amountFloat, customCounter);

    this.db.run('BEGIN TRANSACTION;');
    try {
      const je = this.postJournalEntryInternal(
        txDate,
        `${party.name} (${direction === 'GOT' ? 'You Got' : 'You Gave'}): ${memo}`,
        lines,
        sourceRef || `PTY-${party.id}`,
      );

      this.runStmt(
        `INSERT INTO party_transactions
         (party_id, tx_date, tx_time, direction, amount_cents, memo, source_type, source_ref, journal_entry_id, item_count, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          party.id,
          txDate,
          txTime,
          direction,
          amountCents,
          memo,
          sourceType,
          sourceRef,
          je.entry_id,
          itemCount,
          new Date().toISOString(),
        ],
      );
      const idRow = this.queryOne<{ id: number }>('SELECT last_insert_rowid() AS id');
      const txId = Number(idRow?.id ?? 0);
      this.db.run('COMMIT;');
      this.persist();

      return this.getPartyTransactions().find((t) => t.id === txId)!;
    } catch (err) {
      this.db.run('ROLLBACK;');
      throw err;
    }
  }

  updatePartyTransaction(
    txId: number,
    input: {
      party_id?: number;
      direction?: 'GAVE' | 'GOT';
      amount?: number;
      tx_date?: string;
      memo?: string;
    },
  ): PartyTransaction {
    const existing = this.queryOne<{
      id: number;
      party_id: number;
      tx_date: string;
      direction: 'GAVE' | 'GOT';
      amount_cents: number;
      memo: string;
      source_type: string;
      journal_entry_id: number | null;
    }>('SELECT * FROM party_transactions WHERE id = ?', [txId]);
    if (!existing) throw new Error(`Entry #${txId} not found.`);
    if (existing.source_type === 'BILL') {
      throw new Error('This entry belongs to a Bill. Edit it in Bill Book.');
    }

    const partyId = input.party_id ? Number(input.party_id) : Number(existing.party_id);
    const party = this.queryOne<{ id: number; name: string; party_type: PartyType }>(
      'SELECT id, name, party_type FROM parties WHERE id = ?',
      [partyId],
    );
    if (!party) throw new Error(`Party #${partyId} not found.`);

    const direction = input.direction === 'GAVE' ? 'GAVE' : input.direction === 'GOT' ? 'GOT' : existing.direction;
    const amountCents =
      input.amount !== undefined ? AccountingSystem.toCents(input.amount) : Number(existing.amount_cents);
    if (amountCents <= 0) throw new Error('Transaction amount must be greater than zero.');
    const amountFloat = AccountingSystem.centsToFloat(amountCents);
    const txDate = (input.tx_date || '').trim() || existing.tx_date;
    const memo =
      input.memo !== undefined
        ? String(input.memo).trim() || (direction === 'GOT' ? 'Payment Received' : 'Payment / Credit Given')
        : existing.memo;

    const lines = this.buildPartyJournalLines(party.party_type, direction, amountFloat);

    this.db.run('BEGIN TRANSACTION;');
    try {
      this.runStmt(
        `UPDATE party_transactions
         SET party_id = ?, tx_date = ?, direction = ?, amount_cents = ?, memo = ?
         WHERE id = ?`,
        [party.id, txDate, direction, amountCents, memo, txId],
      );

      if (existing.journal_entry_id) {
        this.replaceJournalEntryLinesInternal(
          Number(existing.journal_entry_id),
          txDate,
          `${party.name} (${direction === 'GOT' ? 'You Got' : 'You Gave'}): ${memo}`,
          lines,
        );
      }

      this.db.run('COMMIT;');
      this.persist();
      return this.getPartyTransactions().find((t) => t.id === txId)!;
    } catch (err) {
      this.db.run('ROLLBACK;');
      throw err;
    }
  }

  deletePartyTransaction(txId: number): void {
    const existing = this.queryOne<{
      id: number;
      source_type: string;
      journal_entry_id: number | null;
    }>('SELECT id, source_type, journal_entry_id FROM party_transactions WHERE id = ?', [txId]);
    if (!existing) throw new Error(`Entry #${txId} not found.`);

    if (existing.source_type === 'BILL' && existing.journal_entry_id) {
      const bill = this.queryOne<{ id: number }>(
        'SELECT id FROM bills WHERE journal_entry_id = ?',
        [existing.journal_entry_id],
      );
      if (bill) {
        this.deleteBill(Number(bill.id));
        return;
      }
    }

    this.db.run('BEGIN TRANSACTION;');
    try {
      this.runStmt('DELETE FROM party_transactions WHERE id = ?', [txId]);
      if (existing.journal_entry_id) {
        const remaining = this.queryOne<{ cnt: number }>(
          'SELECT COUNT(*) AS cnt FROM party_transactions WHERE journal_entry_id = ?',
          [existing.journal_entry_id],
        );
        if (!remaining || Number(remaining.cnt) === 0) {
          this.runStmt('DELETE FROM journal_lines WHERE entry_id = ?', [existing.journal_entry_id]);
          this.runStmt('DELETE FROM journal_entries WHERE id = ?', [existing.journal_entry_id]);
        }
      }
      this.db.run('COMMIT;');
      this.persist();
    } catch (err) {
      this.db.run('ROLLBACK;');
      throw err;
    }
  }

  private getNextNewEntryBatchRef(): string {
    const refs = this.queryAll<{ source_ref: string }>(
      "SELECT DISTINCT source_ref FROM party_transactions WHERE source_type = 'NEW_ENTRY'",
    );
    let maxNum = 0;
    for (const r of refs) {
      const m = /^NE-(\d+)$/i.exec(String(r.source_ref || '').trim());
      if (m) {
        const n = Number(m[1]);
        if (Number.isFinite(n) && n > maxNum) maxNum = n;
      }
    }
    return `NE-${String(maxNum + 1).padStart(4, '0')}`;
  }

  recordPartyBatchTransactions(input: {
    tx_date?: string;
    reference?: string;
    counter_account_code?: string;
    rows: Array<{
      party_id: number;
      direction: 'GAVE' | 'GOT';
      amount: number;
      memo?: string;
      counter_account_code?: string;
    }>;
  }): {
    batch_ref: string;
    count: number;
    transactions: PartyTransaction[];
  } {
    if (!Array.isArray(input.rows) || input.rows.length === 0) {
      throw new Error('Add at least one party entry row before saving.');
    }

    const txDate = (input.tx_date || '').trim() || AccountingSystem.todayIso();
    const txTime = AccountingSystem.nowTime();
    const customRef = (input.reference || '').trim();
    const batchRef = customRef || this.getNextNewEntryBatchRef();
    const batchCounter = (input.counter_account_code || '').trim();

    if (customRef) {
      const existingRef = this.queryOne<{ id: number }>(
        "SELECT id FROM party_transactions WHERE source_type = 'NEW_ENTRY' AND source_ref = ? LIMIT 1",
        [customRef],
      );
      if (existingRef) {
        throw new Error(
          `Voucher "${customRef}" already exists. Use a different Ref No. or edit the existing voucher.`,
        );
      }
    }

    this.db.run('BEGIN TRANSACTION;');
    try {
      const insertedIds: number[] = [];

      for (let idx = 0; idx < input.rows.length; idx++) {
        const row = input.rows[idx];
        const partyId = Number(row.party_id);
        const party = this.queryOne<{ id: number; name: string; party_type: PartyType }>(
          'SELECT id, name, party_type FROM parties WHERE id = ?',
          [partyId],
        );
        if (!party) {
          throw new Error(`Row ${idx + 1}: Selected party account was not found.`);
        }

        const amountCents = AccountingSystem.toCents(row.amount);
        if (amountCents <= 0) {
          throw new Error(`Row ${idx + 1} (${party.name}): Amount must be greater than zero.`);
        }

        const amountFloat = AccountingSystem.centsToFloat(amountCents);
        const direction = row.direction === 'GAVE' ? 'GAVE' : 'GOT';
        const memo =
          (row.memo || '').trim() ||
          (direction === 'GOT' ? 'Payment Received' : 'Payment / Credit Given');
        const customCounter = (row.counter_account_code || '').trim() || batchCounter;

        const lines = this.buildPartyJournalLines(party.party_type, direction, amountFloat, customCounter);

        const je = this.postJournalEntryInternal(
          txDate,
          `${party.name} (${direction === 'GOT' ? 'You Got' : 'You Gave'}): ${memo}`,
          lines,
          batchRef,
        );

        this.runStmt(
          `INSERT INTO party_transactions
           (party_id, tx_date, tx_time, direction, amount_cents, memo, source_type, source_ref, journal_entry_id, item_count, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'NEW_ENTRY', ?, ?, 0, ?)`,
          [
            party.id,
            txDate,
            txTime,
            direction,
            amountCents,
            memo,
            batchRef,
            je.entry_id,
            new Date().toISOString(),
          ],
        );
        const idRow = this.queryOne<{ id: number }>('SELECT last_insert_rowid() AS id');
        insertedIds.push(Number(idRow?.id ?? 0));
      }

      this.db.run('COMMIT;');
      this.persist();

      const idSet = new Set(insertedIds);
      return {
        batch_ref: batchRef,
        count: insertedIds.length,
        transactions: this.getPartyTransactions().filter((t) => idSet.has(t.id)),
      };
    } catch (err) {
      this.db.run('ROLLBACK;');
      throw err;
    }
  }

  updatePartyBatchTransactions(
    originalBatchRef: string,
    input: {
      tx_date?: string;
      reference?: string;
      counter_account_code?: string;
      rows: Array<{
        party_id: number;
        direction: 'GAVE' | 'GOT';
        amount: number;
        memo?: string;
        counter_account_code?: string;
      }>;
    },
  ): {
    batch_ref: string;
    count: number;
    transactions: PartyTransaction[];
  } {
    const cleanOrigRef = (originalBatchRef || '').trim();
    if (!cleanOrigRef) {
      throw new Error('Original voucher reference is required.');
    }
    if (!Array.isArray(input.rows) || input.rows.length === 0) {
      throw new Error('Add at least one party entry row before saving.');
    }

    const existingRows = this.queryAll<{
      id: number;
      tx_time: string;
      journal_entry_id: number | null;
    }>(
      "SELECT id, tx_time, journal_entry_id FROM party_transactions WHERE source_type = 'NEW_ENTRY' AND source_ref = ?",
      [cleanOrigRef],
    );
    if (existingRows.length === 0) {
      throw new Error(`New Entry voucher "${cleanOrigRef}" not found.`);
    }

    const txDate = (input.tx_date || '').trim() || AccountingSystem.todayIso();
    const txTime = existingRows[0]?.tx_time || AccountingSystem.nowTime();
    const nextBatchRef = (input.reference || '').trim() || cleanOrigRef;
    const batchCounter = (input.counter_account_code || '').trim();

    if (nextBatchRef !== cleanOrigRef) {
      const collision = this.queryOne<{ id: number }>(
        "SELECT id FROM party_transactions WHERE source_type = 'NEW_ENTRY' AND source_ref = ? LIMIT 1",
        [nextBatchRef],
      );
      if (collision) {
        throw new Error(`Another voucher with reference "${nextBatchRef}" already exists.`);
      }
    }

    this.db.run('BEGIN TRANSACTION;');
    try {
      const oldJeIds = Array.from(
        new Set(
          existingRows
            .map((r) => (r.journal_entry_id ? Number(r.journal_entry_id) : 0))
            .filter((id) => id > 0),
        ),
      );

      this.runStmt(
        "DELETE FROM party_transactions WHERE source_type = 'NEW_ENTRY' AND source_ref = ?",
        [cleanOrigRef],
      );

      for (const jeId of oldJeIds) {
        const remaining = this.queryOne<{ cnt: number }>(
          'SELECT COUNT(*) AS cnt FROM party_transactions WHERE journal_entry_id = ?',
          [jeId],
        );
        if (!remaining || Number(remaining.cnt) === 0) {
          this.runStmt('DELETE FROM journal_lines WHERE entry_id = ?', [jeId]);
          this.runStmt('DELETE FROM journal_entries WHERE id = ?', [jeId]);
        }
      }

      const insertedIds: number[] = [];

      for (let idx = 0; idx < input.rows.length; idx++) {
        const row = input.rows[idx];
        const partyId = Number(row.party_id);
        const party = this.queryOne<{ id: number; name: string; party_type: PartyType }>(
          'SELECT id, name, party_type FROM parties WHERE id = ?',
          [partyId],
        );
        if (!party) {
          throw new Error(`Row ${idx + 1}: Selected party account was not found.`);
        }

        const amountCents = AccountingSystem.toCents(row.amount);
        if (amountCents <= 0) {
          throw new Error(`Row ${idx + 1} (${party.name}): Amount must be greater than zero.`);
        }

        const amountFloat = AccountingSystem.centsToFloat(amountCents);
        const direction = row.direction === 'GAVE' ? 'GAVE' : 'GOT';
        const memo =
          (row.memo || '').trim() ||
          (direction === 'GOT' ? 'Payment Received' : 'Payment / Credit Given');
        const customCounter = (row.counter_account_code || '').trim() || batchCounter;

        const lines = this.buildPartyJournalLines(party.party_type, direction, amountFloat, customCounter);

        const je = this.postJournalEntryInternal(
          txDate,
          `${party.name} (${direction === 'GOT' ? 'You Got' : 'You Gave'}): ${memo}`,
          lines,
          nextBatchRef,
        );

        this.runStmt(
          `INSERT INTO party_transactions
           (party_id, tx_date, tx_time, direction, amount_cents, memo, source_type, source_ref, journal_entry_id, item_count, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'NEW_ENTRY', ?, ?, 0, ?)`,
          [
            party.id,
            txDate,
            txTime,
            direction,
            amountCents,
            memo,
            nextBatchRef,
            je.entry_id,
            new Date().toISOString(),
          ],
        );
        const idRow = this.queryOne<{ id: number }>('SELECT last_insert_rowid() AS id');
        insertedIds.push(Number(idRow?.id ?? 0));
      }

      this.db.run('COMMIT;');
      this.persist();

      const idSet = new Set(insertedIds);
      return {
        batch_ref: nextBatchRef,
        count: insertedIds.length,
        transactions: this.getPartyTransactions().filter((t) => idSet.has(t.id)),
      };
    } catch (err) {
      this.db.run('ROLLBACK;');
      throw err;
    }
  }

  deletePartyBatchTransactions(batchRef: string): void {
    const cleanRef = (batchRef || '').trim();
    if (!cleanRef) {
      throw new Error('Voucher reference is required.');
    }

    const existingRows = this.queryAll<{
      id: number;
      journal_entry_id: number | null;
    }>(
      "SELECT id, journal_entry_id FROM party_transactions WHERE source_type = 'NEW_ENTRY' AND source_ref = ?",
      [cleanRef],
    );
    if (existingRows.length === 0) {
      throw new Error(`New Entry voucher "${cleanRef}" not found.`);
    }

    this.db.run('BEGIN TRANSACTION;');
    try {
      const jeIds = Array.from(
        new Set(
          existingRows
            .map((r) => (r.journal_entry_id ? Number(r.journal_entry_id) : 0))
            .filter((id) => id > 0),
        ),
      );

      this.runStmt(
        "DELETE FROM party_transactions WHERE source_type = 'NEW_ENTRY' AND source_ref = ?",
        [cleanRef],
      );

      for (const jeId of jeIds) {
        const remaining = this.queryOne<{ cnt: number }>(
          'SELECT COUNT(*) AS cnt FROM party_transactions WHERE journal_entry_id = ?',
          [jeId],
        );
        if (!remaining || Number(remaining.cnt) === 0) {
          this.runStmt('DELETE FROM journal_lines WHERE entry_id = ?', [jeId]);
          this.runStmt('DELETE FROM journal_entries WHERE id = ?', [jeId]);
        }
      }

      this.db.run('COMMIT;');
      this.persist();
    } catch (err) {
      this.db.run('ROLLBACK;');
      throw err;
    }
  }

  getParties(): PartySummary[] {
    const rows = this.queryAll<{
      id: number;
      name: string;
      phone: string;
      party_type: PartyType;
      due_date: string;
      notes: string;
      created_at: string;
      gave_cents: number;
      got_cents: number;
      last_date: string | null;
      last_time: string | null;
    }>(`
      SELECT p.id, p.name, p.phone, p.party_type, p.due_date, p.notes, p.created_at,
             COALESCE(SUM(CASE WHEN pt.direction = 'GAVE' THEN pt.amount_cents ELSE 0 END), 0) AS gave_cents,
             COALESCE(SUM(CASE WHEN pt.direction = 'GOT' THEN pt.amount_cents ELSE 0 END), 0) AS got_cents,
             MAX(pt.tx_date) AS last_date,
             MAX(pt.tx_time) AS last_time
      FROM parties p
      LEFT JOIN party_transactions pt ON pt.party_id = p.id
      GROUP BY p.id
      ORDER BY COALESCE(MAX(pt.id), 0) DESC, p.id DESC
    `);

    return rows.map((r) => {
      const gave = Number(r.gave_cents);
      const got = Number(r.got_cents);
      const balCents = got - gave;
      const lastAct = r.last_date ? `${r.last_date} · ${r.last_time || ''}` : r.created_at.slice(0, 10);
      return {
        id: Number(r.id),
        name: String(r.name),
        phone: String(r.phone || ''),
        party_type: r.party_type,
        due_date: String(r.due_date || ''),
        notes: String(r.notes || ''),
        balance: AccountingSystem.centsToFloat(balCents),
        total_gave: AccountingSystem.centsToFloat(gave),
        total_got: AccountingSystem.centsToFloat(got),
        last_activity: lastAct,
      };
    });
  }

  getPartyTransactions(partyId?: number): PartyTransaction[] {
    let sql = `
      SELECT pt.*, p.name AS party_name, p.party_type,
             b.id AS linked_bill_id
      FROM party_transactions pt
      JOIN parties p ON p.id = pt.party_id
      LEFT JOIN bills b ON pt.source_type = 'BILL' AND b.journal_entry_id = pt.journal_entry_id
    `;
    const params: SqlValue[] = [];
    if (partyId) {
      sql += ' WHERE pt.party_id = ?';
      params.push(partyId);
    }
    sql += ' ORDER BY pt.tx_date ASC, pt.id ASC';

    const rows = this.queryAll<{
      id: number;
      party_id: number;
      party_name: string;
      party_type: PartyType;
      tx_date: string;
      tx_time: string;
      direction: 'GAVE' | 'GOT';
      amount_cents: number;
      memo: string;
      source_type: string;
      source_ref: string;
      journal_entry_id: number | null;
      linked_bill_id: number | null;
      item_count: number;
    }>(sql, params);

    // Calculate per-party running balance chronologically, then return newest first
    const runningByParty = new Map<number, number>();
    const withBalance: PartyTransaction[] = rows.map((r) => {
      const pid = Number(r.party_id);
      const prev = runningByParty.get(pid) ?? 0;
      const amtCents = Number(r.amount_cents);
      const next = r.direction === 'GOT' ? prev + amtCents : prev - amtCents;
      runningByParty.set(pid, next);
      return {
        id: Number(r.id),
        party_id: pid,
        party_name: String(r.party_name),
        party_type: r.party_type,
        tx_date: String(r.tx_date),
        tx_time: String(r.tx_time),
        direction: r.direction,
        amount: AccountingSystem.centsToFloat(amtCents),
        running_balance: AccountingSystem.centsToFloat(next),
        memo: String(r.memo || ''),
        source_type: String(r.source_type || 'MANUAL'),
        source_ref: String(r.source_ref || ''),
        journal_entry_id: r.journal_entry_id ? Number(r.journal_entry_id) : null,
        bill_id: r.linked_bill_id ? Number(r.linked_bill_id) : null,
        item_count: Number(r.item_count || 0),
      };
    });

    return withBalance.reverse();
  }

  // ---------- STOCK BOOK ----------

  getStockItems(): StockItem[] {
    const rows = this.queryAll<{
      id: number;
      name: string;
      sku: string;
      unit: string;
      sale_price_cents: number;
      purchase_price_cents: number;
      quantity: number;
      low_stock_alert: number;
    }>('SELECT * FROM stock_items ORDER BY id DESC');

    return rows.map((r) => ({
      id: Number(r.id),
      name: String(r.name),
      sku: String(r.sku || ''),
      unit: String(r.unit || 'Pcs'),
      sale_price: AccountingSystem.centsToFloat(Number(r.sale_price_cents)),
      purchase_price: AccountingSystem.centsToFloat(Number(r.purchase_price_cents)),
      quantity: Number(r.quantity),
      low_stock_alert: Number(r.low_stock_alert),
    }));
  }

  createStockItem(input: {
    name: string;
    sku?: string;
    unit?: string;
    sale_price?: number;
    purchase_price?: number;
    quantity?: number;
    low_stock_alert?: number;
  }): StockItem {
    const name = String(input.name ?? '').trim();
    if (!name) throw new Error('Item name is required.');
    const sku = String(input.sku ?? '').trim() || `SKU-${Math.floor(100 + Math.random() * 900)}`;
    const unit = String(input.unit ?? 'Pcs').trim() || 'Pcs';
    const saleCents = AccountingSystem.toCents(input.sale_price ?? 0);
    const purCents = AccountingSystem.toCents(input.purchase_price ?? 0);
    const qty = Number(input.quantity ?? 0) || 0;
    const alert = Number(input.low_stock_alert ?? 5) || 5;

    this.runStmt(
      `INSERT INTO stock_items (name, sku, unit, sale_price_cents, purchase_price_cents, quantity, low_stock_alert)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [name, sku, unit, saleCents, purCents, qty, alert],
    );
    const idRow = this.queryOne<{ id: number }>('SELECT last_insert_rowid() AS id');
    const id = Number(idRow?.id ?? 0);

    if (qty > 0 && purCents > 0) {
      const totalVal = AccountingSystem.centsToFloat(Math.round(qty * purCents));
      if (totalVal > 0) {
        this.postJournalEntry(
          AccountingSystem.todayIso(),
          `Opening / Added Stock: ${name} (${qty} ${unit})`,
          [
            { account_code: '1200', debit: totalVal, credit: 0 },
            { account_code: '3000', debit: 0, credit: totalVal },
          ],
          sku,
        );
      }
    } else {
      this.persist();
    }

    return this.getStockItems().find((i) => i.id === id)!;
  }

  adjustStockQuantity(itemId: number, delta: number, memo = ''): StockItem {
    const item = this.queryOne<{
      id: number;
      name: string;
      sku: string;
      unit: string;
      purchase_price_cents: number;
      quantity: number;
    }>('SELECT * FROM stock_items WHERE id = ?', [itemId]);
    if (!item) throw new Error(`Stock item #${itemId} not found.`);

    const nextQty = Math.max(0, Number(item.quantity) + delta);
    this.runStmt('UPDATE stock_items SET quantity = ? WHERE id = ?', [nextQty, itemId]);

    const unitCost = Number(item.purchase_price_cents);
    if (delta !== 0 && unitCost > 0) {
      const amt = AccountingSystem.centsToFloat(Math.round(Math.abs(delta) * unitCost));
      if (amt > 0) {
        const desc = memo.trim() || `Stock ${delta > 0 ? 'In' : 'Out'}: ${item.name} (${Math.abs(delta)} ${item.unit})`;
        this.postJournalEntry(
          AccountingSystem.todayIso(),
          desc,
          delta > 0
            ? [
                { account_code: '1200', debit: amt, credit: 0 },
                { account_code: '1000', debit: 0, credit: amt },
              ]
            : [
                { account_code: '5500', debit: amt, credit: 0 },
                { account_code: '1200', debit: 0, credit: amt },
              ],
          item.sku,
        );
      }
    } else {
      this.persist();
    }
    return this.getStockItems().find((i) => i.id === itemId)!;
  }

  updateStockItem(
    itemId: number,
    input: {
      name?: string;
      sale_price?: number;
      purchase_price?: number;
      low_stock_alert?: number;
    },
  ): StockItem {
    const existing = this.queryOne<{
      id: number;
      name: string;
      sale_price_cents: number;
      purchase_price_cents: number;
      low_stock_alert: number;
    }>('SELECT id, name, sale_price_cents, purchase_price_cents, low_stock_alert FROM stock_items WHERE id = ?', [
      itemId,
    ]);
    if (!existing) throw new Error(`Stock item #${itemId} not found.`);

    const nextName =
      input.name !== undefined ? String(input.name).trim() || existing.name : existing.name;
    const nextSaleCents =
      input.sale_price !== undefined
        ? AccountingSystem.toCents(Math.max(0, Number(input.sale_price) || 0))
        : Number(existing.sale_price_cents);
    const nextPurchaseCents =
      input.purchase_price !== undefined
        ? AccountingSystem.toCents(Math.max(0, Number(input.purchase_price) || 0))
        : Number(existing.purchase_price_cents);
    const nextAlert =
      input.low_stock_alert !== undefined
        ? Math.max(0, Number(input.low_stock_alert) || 0)
        : Number(existing.low_stock_alert);

    const isAqtItem =
      existing.name.trim().toLowerCase() === 'aqt' ||
      nextName.trim().toLowerCase() === 'aqt';
    const prevSaleCents = Number(existing.sale_price_cents);
    const prevPurchaseCents = Number(existing.purchase_price_cents);

    this.db.run('BEGIN TRANSACTION;');
    try {
      this.runStmt(
        'UPDATE stock_items SET name = ?, sale_price_cents = ?, purchase_price_cents = ?, low_stock_alert = ? WHERE id = ?',
        [nextName, nextSaleCents, nextPurchaseCents, nextAlert, itemId],
      );

      if (isAqtItem) {
        const linkedDefaults: Record<string, number> = {
          nigger: 4900,
          at: 4700,
          chaant: 4500,
          bora: 3900,
        };
        if (
          input.sale_price !== undefined &&
          nextSaleCents > 0 &&
          nextSaleCents !== prevSaleCents
        ) {
          const basePrevSale = prevSaleCents > 0 ? prevSaleCents : AccountingSystem.toCents(5000);
          const saleDeltaCents = nextSaleCents - basePrevSale;
          if (saleDeltaCents !== 0) {
            const linkedRows = this.queryAll<{
              id: number;
              name: string;
              sale_price_cents: number;
            }>(
              "SELECT id, name, sale_price_cents FROM stock_items WHERE id != ? AND LOWER(TRIM(name)) IN ('nigger', 'at', 'chaant', 'bora')",
              [itemId],
            );
            for (const row of linkedRows) {
              const key = String(row.name || '').trim().toLowerCase();
              const curSale =
                Number(row.sale_price_cents) > 0
                  ? Number(row.sale_price_cents)
                  : AccountingSystem.toCents(linkedDefaults[key] ?? 0);
              if (curSale > 0) {
                const shifted = Math.max(0, curSale + saleDeltaCents);
                this.runStmt('UPDATE stock_items SET sale_price_cents = ? WHERE id = ?', [
                  shifted,
                  row.id,
                ]);
              }
            }
          }
        }
        if (
          input.purchase_price !== undefined &&
          prevPurchaseCents > 0 &&
          nextPurchaseCents > 0 &&
          nextPurchaseCents !== prevPurchaseCents
        ) {
          const purchaseDeltaCents = nextPurchaseCents - prevPurchaseCents;
          const linkedRows = this.queryAll<{
            id: number;
            purchase_price_cents: number;
          }>(
            "SELECT id, purchase_price_cents FROM stock_items WHERE id != ? AND LOWER(TRIM(name)) IN ('nigger', 'at', 'chaant', 'bora') AND purchase_price_cents > 0",
            [itemId],
          );
          for (const row of linkedRows) {
            const shifted = Math.max(0, Number(row.purchase_price_cents) + purchaseDeltaCents);
            this.runStmt('UPDATE stock_items SET purchase_price_cents = ? WHERE id = ?', [
              shifted,
              row.id,
            ]);
          }
        }
      }

      this.db.run('COMMIT;');
      this.persist();
    } catch (err) {
      this.db.run('ROLLBACK;');
      throw err;
    }
    return this.getStockItems().find((i) => i.id === itemId)!;
  }

  deleteStockItem(itemId: number): void {
    const existing = this.queryOne<{ id: number }>(
      'SELECT id FROM stock_items WHERE id = ?',
      [itemId],
    );
    if (!existing) throw new Error(`Stock item #${itemId} not found.`);

    this.db.run('BEGIN TRANSACTION;');
    try {
      this.runStmt('UPDATE bill_items SET stock_item_id = NULL WHERE stock_item_id = ?', [itemId]);
      this.runStmt('DELETE FROM stock_items WHERE id = ?', [itemId]);
      this.db.run('COMMIT;');
      this.persist();
    } catch (err) {
      this.db.run('ROLLBACK;');
      throw err;
    }
  }

  // ---------- STEEL MILLS ----------

  getSteelMills(): SteelMill[] {
    const rows = this.queryAll<{
      id: number;
      name: string;
      standard_labour_cents: number;
      created_at: string;
    }>('SELECT id, name, standard_labour_cents, created_at FROM steel_mills ORDER BY name COLLATE NOCASE ASC');

    return rows.map((r) => ({
      id: Number(r.id),
      name: String(r.name),
      standard_labour: AccountingSystem.centsToFloat(Number(r.standard_labour_cents)),
      created_at: String(r.created_at || ''),
    }));
  }

  createSteelMill(input: { name: string; standard_labour?: number }): SteelMill {
    const name = String(input.name ?? '').trim();
    if (!name) throw new Error('Steel mill name is required.');
    const dup = this.queryOne<{ id: number }>(
      'SELECT id FROM steel_mills WHERE LOWER(TRIM(name)) = LOWER(?)',
      [name],
    );
    if (dup) {
      throw new Error(`Steel mill "${name}" already exists.`);
    }

    const labourVal = Math.max(0, Number(input.standard_labour ?? 0) || 0);
    const labourCents = AccountingSystem.toCents(labourVal);
    const now = new Date().toISOString();

    this.runStmt(
      'INSERT INTO steel_mills (name, standard_labour_cents, created_at) VALUES (?, ?, ?)',
      [name, labourCents, now],
    );
    const idRow = this.queryOne<{ id: number }>('SELECT last_insert_rowid() AS id');
    const id = Number(idRow?.id ?? 0);
    this.persist();
    return this.getSteelMills().find((m) => m.id === id)!;
  }

  updateSteelMill(
    millId: number,
    input: { name?: string; standard_labour?: number },
  ): SteelMill {
    const existing = this.queryOne<{
      id: number;
      name: string;
      standard_labour_cents: number;
    }>('SELECT id, name, standard_labour_cents FROM steel_mills WHERE id = ?', [millId]);
    if (!existing) throw new Error(`Steel mill #${millId} not found.`);

    const nextName =
      input.name !== undefined ? String(input.name).trim() || existing.name : existing.name;
    const dup = this.queryOne<{ id: number }>(
      'SELECT id FROM steel_mills WHERE LOWER(TRIM(name)) = LOWER(?) AND id != ?',
      [nextName, millId],
    );
    if (dup) {
      throw new Error(`Another steel mill named "${nextName}" already exists.`);
    }

    const nextLabourCents =
      input.standard_labour !== undefined
        ? AccountingSystem.toCents(Math.max(0, Number(input.standard_labour) || 0))
        : Number(existing.standard_labour_cents);

    this.db.run('BEGIN TRANSACTION;');
    try {
      this.runStmt(
        'UPDATE steel_mills SET name = ?, standard_labour_cents = ? WHERE id = ?',
        [nextName, nextLabourCents, millId],
      );
      if (nextName !== existing.name) {
        this.runStmt(
          'UPDATE bills SET mill_name = ? WHERE LOWER(TRIM(mill_name)) = LOWER(?)',
          [nextName, existing.name],
        );
      }
      this.db.run('COMMIT;');
      this.persist();
    } catch (err) {
      this.db.run('ROLLBACK;');
      throw err;
    }

    return this.getSteelMills().find((m) => m.id === millId)!;
  }

  deleteSteelMill(millId: number): void {
    const existing = this.queryOne<{ id: number }>(
      'SELECT id FROM steel_mills WHERE id = ?',
      [millId],
    );
    if (!existing) throw new Error(`Steel mill #${millId} not found.`);

    this.runStmt('DELETE FROM steel_mills WHERE id = ?', [millId]);
    this.persist();
  }

  // ---------- BILL BOOK & COUNTER SALES ----------

  createBill(input: {
    bill_number?: string;
    bill_type?: 'BILL' | 'COUNTER_SALE' | 'PURCHASE_BILL';
    bill_category?: BillCategory;
    bill_date?: string;
    party_id?: number | null;
    mill_name?: string;
    vehicle_number?: string;
    labour_amount?: number;
    cutting_amount?: number;
    qty_loading_amount?: number;
    weight_loading_amount?: number;
    discount_amount?: number;
    previous_balance?: number;
    discount_pct?: number;
    tax_amount?: number;
    total_override?: number;
    notes?: string;
    items?: Array<{
      stock_item_id?: number | null;
      item_name: string;
      item_detail?: string;
      piece_qty?: number;
      qty: number;
      unit?: string;
      rate: number;
      rate_unit?: 'KG' | 'MANN' | 'UNIT';
      amount?: number;
    }>;
  }): BillView {
    const billType: 'BILL' | 'PURCHASE_BILL' =
      input.bill_type === 'PURCHASE_BILL' ? 'PURCHASE_BILL' : 'BILL';
    const billCategory: BillCategory =
      input.bill_category === 'NEW_PRODUCT' ? 'NEW_PRODUCT' : 'SCRAP';
    const isPurchase = billType === 'PURCHASE_BILL';
    const isNewProduct = billCategory === 'NEW_PRODUCT';
    const billDate = (input.bill_date || '').trim() || AccountingSystem.todayIso();
    const billTime = AccountingSystem.nowTime();
    const partyId = input.party_id ? Number(input.party_id) : null;
    const millName = isNewProduct ? '' : String(input.mill_name ?? '').trim();
    const vehicleNumber = String(input.vehicle_number ?? '').trim();
    const qtyLoadingCents = isNewProduct
      ? Math.max(0, AccountingSystem.toCents(input.qty_loading_amount ?? 0))
      : 0;
    const weightLoadingCents = isNewProduct
      ? Math.max(0, AccountingSystem.toCents(input.weight_loading_amount ?? 0))
      : 0;
    const labourCents = isNewProduct
      ? qtyLoadingCents + weightLoadingCents > 0
        ? qtyLoadingCents + weightLoadingCents
        : Math.max(0, AccountingSystem.toCents(input.labour_amount ?? 0))
      : Math.max(0, AccountingSystem.toCents(input.labour_amount ?? 0));
    const cuttingCents = isNewProduct
      ? 0
      : Math.max(0, AccountingSystem.toCents(input.cutting_amount ?? 0));
    const discountCentsRaw = isNewProduct
      ? Math.max(0, Math.round(AccountingSystem.toCents(input.discount_amount ?? 0) / 100) * 100)
      : 0;
    const notes = String(input.notes ?? '').trim();

    let partyName = isPurchase ? 'Cash Supplier' : 'Cash Sale';
    if (partyId) {
      const p = this.queryOne<{ id: number; name: string }>('SELECT id, name FROM parties WHERE id = ?', [partyId]);
      if (!p) throw new Error(`Party #${partyId} not found.`);
      partyName = p.name;
    }

    let previousBalanceCents = 0;
    if (input.previous_balance !== undefined) {
      previousBalanceCents = Math.round(AccountingSystem.toCents(input.previous_balance) / 100) * 100;
    } else if (partyId) {
      const balRow = this.queryOne<{ bal_cents: number }>(
        `SELECT
           COALESCE(SUM(CASE WHEN direction = 'GOT' THEN amount_cents ELSE 0 END), 0) -
           COALESCE(SUM(CASE WHEN direction = 'GAVE' THEN amount_cents ELSE 0 END), 0) AS bal_cents
         FROM party_transactions WHERE party_id = ?`,
        [partyId],
      );
      const rawBal = Number(balRow?.bal_cents ?? 0);
      const signedBal = isPurchase ? rawBal : -rawBal;
      previousBalanceCents = Math.round(signedBal / 100) * 100;
    }

    const items = Array.isArray(input.items) ? input.items : [];
    let subtotalCents = 0;
    const cleanItems: Array<{
      stock_item_id: number | null;
      item_name: string;
      item_detail: string;
      piece_qty: number;
      qty: number;
      unit: string;
      rate_cents: number;
      rate_unit: 'KG' | 'MANN' | 'UNIT';
      amount_cents: number;
    }> = [];

    for (const it of items) {
      const pieceQty = isNewProduct ? Math.max(0, Number(it.piece_qty ?? 0) || 0) : 0;
      const qty = isNewProduct ? Math.max(0, Number(it.qty ?? 0) || 0) : Math.max(0.01, Number(it.qty ?? 1) || 1);
      const rateCents = AccountingSystem.toCents(it.rate ?? 0);
      const rateUnit: 'KG' | 'MANN' | 'UNIT' = isNewProduct
        ? 'KG'
        : it.rate_unit === 'MANN'
          ? 'MANN'
          : it.rate_unit === 'UNIT'
            ? 'UNIT'
            : 'KG';
      const unitStr = isNewProduct
        ? qty > 0 && pieceQty > 0
          ? 'Qty+kg'
          : pieceQty > 0
            ? 'Qty'
            : 'kg'
        : String(it.unit ?? 'kg').trim() || 'kg';
      const effectiveQty = isNewProduct
        ? qty
        : rateUnit === 'UNIT'
          ? pieceQty > 0
            ? pieceQty
            : qty
          : rateUnit === 'MANN'
            ? qty / 37.324
            : qty;
      const amtCents =
        rateCents > 0
          ? Math.round(effectiveQty * (rateCents / 100)) * 100
          : it.amount !== undefined
            ? Math.round(AccountingSystem.toCents(it.amount) / 100) * 100
            : 0;
      subtotalCents += amtCents;
      cleanItems.push({
        stock_item_id: it.stock_item_id ? Number(it.stock_item_id) : null,
        item_name: String(it.item_name ?? 'General Item').trim() || 'General Item',
        item_detail: String(it.item_detail ?? '').trim(),
        piece_qty: pieceQty,
        qty,
        unit: unitStr,
        rate_cents: rateCents,
        rate_unit: rateUnit,
        amount_cents: amtCents,
      });
    }

    if (cleanItems.length === 0 && input.total_override && Number(input.total_override) > 0) {
      subtotalCents = Math.round(AccountingSystem.toCents(input.total_override) / 100) * 100;
    }

    const discountCents = Math.min(subtotalCents, discountCentsRaw);
    const netGoodsCents = Math.max(0, subtotalCents - discountCents);
    const chargesCents = labourCents + cuttingCents;
    const totalCents = netGoodsCents + chargesCents;

    if (totalCents <= 0) {
      throw new Error('Bill amount must be greater than zero.');
    }

    const countRow = this.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM bills');
    const billNumber = (input.bill_number || '').trim() || String(Number(countRow?.cnt ?? 0) + 1);

    let lines: JournalLineInput[];
    if (isPurchase) {
      const creditCode = partyId ? '2000' : '1000';
      if (netGoodsCents > 0 && chargesCents > 0) {
        lines = [
          { account_code: '1200', debit: AccountingSystem.centsToFloat(netGoodsCents), credit: 0 },
          { account_code: '5400', debit: AccountingSystem.centsToFloat(chargesCents), credit: 0 },
          { account_code: creditCode, debit: 0, credit: AccountingSystem.centsToFloat(totalCents) },
        ];
      } else {
        lines = [
          { account_code: '1200', debit: AccountingSystem.centsToFloat(totalCents), credit: 0 },
          { account_code: creditCode, debit: 0, credit: AccountingSystem.centsToFloat(totalCents) },
        ];
      }
    } else {
      const debitCode = !partyId ? '1000' : '1100';
      lines = [{ account_code: debitCode, debit: AccountingSystem.centsToFloat(totalCents), credit: 0 }];
      if (netGoodsCents > 0 && chargesCents > 0) {
        lines.push({ account_code: '4000', debit: 0, credit: AccountingSystem.centsToFloat(netGoodsCents) });
        lines.push({ account_code: '4100', debit: 0, credit: AccountingSystem.centsToFloat(chargesCents) });
      } else {
        lines.push({ account_code: '4000', debit: 0, credit: AccountingSystem.centsToFloat(totalCents) });
      }
    }

    const billLabel = isNewProduct
      ? isPurchase
        ? 'New Product Purchase Bill'
        : 'New Product Sale Bill'
      : isPurchase
        ? 'Purchase Bill'
        : 'Bill';

    this.db.run('BEGIN TRANSACTION;');
    try {
      const je = this.postJournalEntryInternal(
        billDate,
        `${billLabel} #${billNumber} - ${partyName}`,
        lines,
        `${isPurchase ? 'PBILL' : 'BILL'}-${billNumber}`,
      );

      this.runStmt(
        `INSERT INTO bills
         (bill_number, bill_type, bill_category, bill_date, bill_time, party_id, mill_name, vehicle_number, labour_amount_cents, cutting_amount_cents, qty_loading_amount_cents, weight_loading_amount_cents, discount_amount_cents, previous_balance_cents, discount_pct, tax_amount_cents, subtotal_cents, total_cents, notes, journal_entry_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?)`,
        [
          billNumber,
          billType,
          billCategory,
          billDate,
          billTime,
          partyId,
          millName,
          vehicleNumber,
          labourCents,
          cuttingCents,
          qtyLoadingCents,
          weightLoadingCents,
          discountCents,
          previousBalanceCents,
          subtotalCents,
          totalCents,
          notes,
          je.entry_id,
          new Date().toISOString(),
        ],
      );
      const idRow = this.queryOne<{ id: number }>('SELECT last_insert_rowid() AS id');
      const billId = Number(idRow?.id ?? 0);

      for (const item of cleanItems) {
        this.runStmt(
          `INSERT INTO bill_items (bill_id, stock_item_id, item_name, item_detail, piece_qty, qty, unit, rate_cents, rate_unit, amount_cents)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            billId,
            item.stock_item_id,
            item.item_name,
            item.item_detail,
            item.piece_qty,
            item.qty,
            item.unit,
            item.rate_cents,
            item.rate_unit,
            item.amount_cents,
          ],
        );
        if (item.stock_item_id) {
          const stockDelta = item.qty > 0 ? item.qty : item.piece_qty;
          if (isPurchase) {
            this.runStmt('UPDATE stock_items SET quantity = quantity + ? WHERE id = ?', [
              stockDelta,
              item.stock_item_id,
            ]);
          } else {
            this.runStmt('UPDATE stock_items SET quantity = MAX(0, quantity - ?) WHERE id = ?', [
              stockDelta,
              item.stock_item_id,
            ]);
          }
        }
      }

      if (partyId && (billType === 'BILL' || billType === 'PURCHASE_BILL')) {
        this.runStmt(
          `INSERT INTO party_transactions
           (party_id, tx_date, tx_time, direction, amount_cents, memo, source_type, source_ref, journal_entry_id, item_count, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'BILL', ?, ?, ?, ?)`,
          [
            partyId,
            billDate,
            billTime,
            isPurchase ? 'GOT' : 'GAVE',
            totalCents,
            `${billLabel} No. ${billNumber}`,
            `${isPurchase ? 'PBILL' : 'BILL'}-${billNumber}`,
            je.entry_id,
            cleanItems.length || 1,
            new Date().toISOString(),
          ],
        );
      }

      this.db.run('COMMIT;');
      this.persist();
      return this.getBills().find((b) => b.id === billId)!;
    } catch (err) {
      this.db.run('ROLLBACK;');
      throw err;
    }
  }

  updateBill(
    billId: number,
    input: {
      bill_number?: string;
      bill_type?: 'BILL' | 'COUNTER_SALE' | 'PURCHASE_BILL';
      bill_category?: BillCategory;
      bill_date?: string;
      party_id?: number | null;
      mill_name?: string;
      vehicle_number?: string;
      labour_amount?: number;
      cutting_amount?: number;
      qty_loading_amount?: number;
      weight_loading_amount?: number;
      discount_amount?: number;
      previous_balance?: number;
      discount_pct?: number;
      tax_amount?: number;
      total_override?: number;
      notes?: string;
      items?: Array<{
        stock_item_id?: number | null;
        item_name: string;
        item_detail?: string;
        piece_qty?: number;
        qty: number;
        unit?: string;
        rate: number;
        rate_unit?: 'KG' | 'MANN' | 'UNIT';
        amount?: number;
      }>;
    },
  ): BillView {
    const existing = this.queryOne<{
      id: number;
      bill_number: string;
      bill_type: 'BILL' | 'COUNTER_SALE' | 'PURCHASE_BILL';
      bill_category: string | null;
      bill_date: string;
      bill_time: string;
      journal_entry_id: number | null;
    }>('SELECT id, bill_number, bill_type, bill_category, bill_date, bill_time, journal_entry_id FROM bills WHERE id = ?', [
      billId,
    ]);
    if (!existing) throw new Error(`Bill #${billId} not found.`);

    const oldItems = this.queryAll<{ stock_item_id: number | null; piece_qty: number | null; qty: number }>(
      'SELECT stock_item_id, piece_qty, qty FROM bill_items WHERE bill_id = ?',
      [billId],
    );

    const billType: 'BILL' | 'PURCHASE_BILL' =
      input.bill_type === 'PURCHASE_BILL' ? 'PURCHASE_BILL' : 'BILL';
    const billCategory: BillCategory =
      input.bill_category !== undefined
        ? input.bill_category === 'NEW_PRODUCT'
          ? 'NEW_PRODUCT'
          : 'SCRAP'
        : existing.bill_category === 'NEW_PRODUCT'
          ? 'NEW_PRODUCT'
          : 'SCRAP';
    const isPurchase = billType === 'PURCHASE_BILL';
    const isNewProduct = billCategory === 'NEW_PRODUCT';
    const billDate = (input.bill_date || '').trim() || existing.bill_date;
    const billTime = existing.bill_time || AccountingSystem.nowTime();
    const partyId = input.party_id ? Number(input.party_id) : null;
    const millName = isNewProduct ? '' : String(input.mill_name ?? '').trim();
    const vehicleNumber = String(input.vehicle_number ?? '').trim();
    const qtyLoadingCents = isNewProduct
      ? Math.max(0, AccountingSystem.toCents(input.qty_loading_amount ?? 0))
      : 0;
    const weightLoadingCents = isNewProduct
      ? Math.max(0, AccountingSystem.toCents(input.weight_loading_amount ?? 0))
      : 0;
    const labourCents = isNewProduct
      ? qtyLoadingCents + weightLoadingCents > 0
        ? qtyLoadingCents + weightLoadingCents
        : Math.max(0, AccountingSystem.toCents(input.labour_amount ?? 0))
      : Math.max(0, AccountingSystem.toCents(input.labour_amount ?? 0));
    const cuttingCents = isNewProduct
      ? 0
      : Math.max(0, AccountingSystem.toCents(input.cutting_amount ?? 0));
    const discountCentsRaw = isNewProduct
      ? Math.max(0, Math.round(AccountingSystem.toCents(input.discount_amount ?? 0) / 100) * 100)
      : 0;
    const previousBalanceCents = Math.round(AccountingSystem.toCents(input.previous_balance ?? 0) / 100) * 100;
    const notes = String(input.notes ?? '').trim();

    let partyName = isPurchase ? 'Cash Supplier' : 'Cash Sale';
    if (partyId) {
      const p = this.queryOne<{ id: number; name: string }>('SELECT id, name FROM parties WHERE id = ?', [partyId]);
      if (!p) throw new Error(`Party #${partyId} not found.`);
      partyName = p.name;
    }

    const items = Array.isArray(input.items) ? input.items : [];
    let subtotalCents = 0;
    const cleanItems: Array<{
      stock_item_id: number | null;
      item_name: string;
      item_detail: string;
      piece_qty: number;
      qty: number;
      unit: string;
      rate_cents: number;
      rate_unit: 'KG' | 'MANN' | 'UNIT';
      amount_cents: number;
    }> = [];

    for (const it of items) {
      const pieceQty = isNewProduct ? Math.max(0, Number(it.piece_qty ?? 0) || 0) : 0;
      const qty = isNewProduct ? Math.max(0, Number(it.qty ?? 0) || 0) : Math.max(0.01, Number(it.qty ?? 1) || 1);
      const rateCents = AccountingSystem.toCents(it.rate ?? 0);
      const rateUnit: 'KG' | 'MANN' | 'UNIT' = isNewProduct
        ? 'KG'
        : it.rate_unit === 'MANN'
          ? 'MANN'
          : it.rate_unit === 'UNIT'
            ? 'UNIT'
            : 'KG';
      const unitStr = isNewProduct
        ? qty > 0 && pieceQty > 0
          ? 'Qty+kg'
          : pieceQty > 0
            ? 'Qty'
            : 'kg'
        : String(it.unit ?? 'kg').trim() || 'kg';
      const effectiveQty = isNewProduct
        ? qty
        : rateUnit === 'UNIT'
          ? pieceQty > 0
            ? pieceQty
            : qty
          : rateUnit === 'MANN'
            ? qty / 37.324
            : qty;
      const amtCents =
        rateCents > 0
          ? Math.round(effectiveQty * (rateCents / 100)) * 100
          : it.amount !== undefined
            ? Math.round(AccountingSystem.toCents(it.amount) / 100) * 100
            : 0;
      subtotalCents += amtCents;
      cleanItems.push({
        stock_item_id: it.stock_item_id ? Number(it.stock_item_id) : null,
        item_name: String(it.item_name ?? 'General Item').trim() || 'General Item',
        item_detail: String(it.item_detail ?? '').trim(),
        piece_qty: pieceQty,
        qty,
        unit: unitStr,
        rate_cents: rateCents,
        rate_unit: rateUnit,
        amount_cents: amtCents,
      });
    }

    if (cleanItems.length === 0 && input.total_override && Number(input.total_override) > 0) {
      subtotalCents = Math.round(AccountingSystem.toCents(input.total_override) / 100) * 100;
    }

    const discountCents = Math.min(subtotalCents, discountCentsRaw);
    const netGoodsCents = Math.max(0, subtotalCents - discountCents);
    const chargesCents = labourCents + cuttingCents;
    const totalCents = netGoodsCents + chargesCents;

    if (totalCents <= 0) {
      throw new Error('Bill amount must be greater than zero.');
    }

    const billNumber = (input.bill_number || '').trim() || existing.bill_number;

    let lines: JournalLineInput[];
    if (isPurchase) {
      const creditCode = partyId ? '2000' : '1000';
      if (netGoodsCents > 0 && chargesCents > 0) {
        lines = [
          { account_code: '1200', debit: AccountingSystem.centsToFloat(netGoodsCents), credit: 0 },
          { account_code: '5400', debit: AccountingSystem.centsToFloat(chargesCents), credit: 0 },
          { account_code: creditCode, debit: 0, credit: AccountingSystem.centsToFloat(totalCents) },
        ];
      } else {
        lines = [
          { account_code: '1200', debit: AccountingSystem.centsToFloat(totalCents), credit: 0 },
          { account_code: creditCode, debit: 0, credit: AccountingSystem.centsToFloat(totalCents) },
        ];
      }
    } else {
      const debitCode = !partyId ? '1000' : '1100';
      lines = [{ account_code: debitCode, debit: AccountingSystem.centsToFloat(totalCents), credit: 0 }];
      if (netGoodsCents > 0 && chargesCents > 0) {
        lines.push({ account_code: '4000', debit: 0, credit: AccountingSystem.centsToFloat(netGoodsCents) });
        lines.push({ account_code: '4100', debit: 0, credit: AccountingSystem.centsToFloat(chargesCents) });
      } else {
        lines.push({ account_code: '4000', debit: 0, credit: AccountingSystem.centsToFloat(totalCents) });
      }
    }

    const billLabel = isNewProduct
      ? isPurchase
        ? 'New Product Purchase Bill'
        : 'New Product Sale Bill'
      : isPurchase
        ? 'Purchase Bill'
        : 'Bill';

    this.db.run('BEGIN TRANSACTION;');
    try {
      // 1. Reverse stock impact of old items
      for (const oldIt of oldItems) {
        if (oldIt.stock_item_id) {
          const oldDelta = Number(oldIt.qty || 0) > 0 ? Number(oldIt.qty) : Number(oldIt.piece_qty || 0);
          if (existing.bill_type === 'PURCHASE_BILL') {
            this.runStmt('UPDATE stock_items SET quantity = MAX(0, quantity - ?) WHERE id = ?', [
              oldDelta,
              Number(oldIt.stock_item_id),
            ]);
          } else {
            this.runStmt('UPDATE stock_items SET quantity = quantity + ? WHERE id = ?', [
              oldDelta,
              Number(oldIt.stock_item_id),
            ]);
          }
        }
      }

      // 2. Remove old bill items and old party transaction
      this.runStmt('DELETE FROM bill_items WHERE bill_id = ?', [billId]);
      if (existing.journal_entry_id) {
        this.runStmt("DELETE FROM party_transactions WHERE source_type = 'BILL' AND journal_entry_id = ?", [
          existing.journal_entry_id,
        ]);
      }

      // 3. Post updated journal entry and point bill row to it
      const je = this.postJournalEntryInternal(
        billDate,
        `${billLabel} #${billNumber} - ${partyName}`,
        lines,
        `${isPurchase ? 'PBILL' : 'BILL'}-${billNumber}`,
      );

      this.runStmt(
        `UPDATE bills
         SET bill_number = ?, bill_type = ?, bill_category = ?, bill_date = ?, party_id = ?, mill_name = ?, vehicle_number = ?,
             labour_amount_cents = ?, cutting_amount_cents = ?, qty_loading_amount_cents = ?, weight_loading_amount_cents = ?, discount_amount_cents = ?, previous_balance_cents = ?, discount_pct = 0, tax_amount_cents = 0,
             subtotal_cents = ?, total_cents = ?, notes = ?, journal_entry_id = ?
         WHERE id = ?`,
        [
          billNumber,
          billType,
          billCategory,
          billDate,
          partyId,
          millName,
          vehicleNumber,
          labourCents,
          cuttingCents,
          qtyLoadingCents,
          weightLoadingCents,
          discountCents,
          previousBalanceCents,
          subtotalCents,
          totalCents,
          notes,
          je.entry_id,
          billId,
        ],
      );

      // 4. Clean up old journal entry now that bills.journal_entry_id has moved
      if (existing.journal_entry_id) {
        this.runStmt('DELETE FROM journal_lines WHERE entry_id = ?', [existing.journal_entry_id]);
        this.runStmt('DELETE FROM journal_entries WHERE id = ?', [existing.journal_entry_id]);
      }

      // 5. Insert new items and apply new stock impact
      for (const item of cleanItems) {
        this.runStmt(
          `INSERT INTO bill_items (bill_id, stock_item_id, item_name, item_detail, piece_qty, qty, unit, rate_cents, rate_unit, amount_cents)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            billId,
            item.stock_item_id,
            item.item_name,
            item.item_detail,
            item.piece_qty,
            item.qty,
            item.unit,
            item.rate_cents,
            item.rate_unit,
            item.amount_cents,
          ],
        );
        if (item.stock_item_id) {
          const stockDelta = item.qty > 0 ? item.qty : item.piece_qty;
          if (isPurchase) {
            this.runStmt('UPDATE stock_items SET quantity = quantity + ? WHERE id = ?', [
              stockDelta,
              item.stock_item_id,
            ]);
          } else {
            this.runStmt('UPDATE stock_items SET quantity = MAX(0, quantity - ?) WHERE id = ?', [
              stockDelta,
              item.stock_item_id,
            ]);
          }
        }
      }

      // 6. Insert updated party transaction if applicable
      if (partyId && (billType === 'BILL' || billType === 'PURCHASE_BILL')) {
        this.runStmt(
          `INSERT INTO party_transactions
           (party_id, tx_date, tx_time, direction, amount_cents, memo, source_type, source_ref, journal_entry_id, item_count, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'BILL', ?, ?, ?, ?)`,
          [
            partyId,
            billDate,
            billTime,
            isPurchase ? 'GOT' : 'GAVE',
            totalCents,
            `${billLabel} No. ${billNumber}`,
            `${isPurchase ? 'PBILL' : 'BILL'}-${billNumber}`,
            je.entry_id,
            cleanItems.length || 1,
            new Date().toISOString(),
          ],
        );
      }

      this.db.run('COMMIT;');
      this.persist();
      return this.getBills().find((b) => b.id === billId)!;
    } catch (err) {
      this.db.run('ROLLBACK;');
      throw err;
    }
  }

  deleteBill(billId: number): void {
    const existing = this.queryOne<{
      id: number;
      bill_type: 'BILL' | 'COUNTER_SALE' | 'PURCHASE_BILL';
      journal_entry_id: number | null;
    }>('SELECT id, bill_type, journal_entry_id FROM bills WHERE id = ?', [billId]);
    if (!existing) throw new Error(`Bill #${billId} not found.`);

    const oldItems = this.queryAll<{ stock_item_id: number | null; piece_qty: number | null; qty: number }>(
      'SELECT stock_item_id, piece_qty, qty FROM bill_items WHERE bill_id = ?',
      [billId],
    );

    this.db.run('BEGIN TRANSACTION;');
    try {
      for (const oldIt of oldItems) {
        if (oldIt.stock_item_id) {
          const oldDelta = Number(oldIt.qty || 0) > 0 ? Number(oldIt.qty) : Number(oldIt.piece_qty || 0);
          if (existing.bill_type === 'PURCHASE_BILL') {
            this.runStmt('UPDATE stock_items SET quantity = MAX(0, quantity - ?) WHERE id = ?', [
              oldDelta,
              Number(oldIt.stock_item_id),
            ]);
          } else {
            this.runStmt('UPDATE stock_items SET quantity = quantity + ? WHERE id = ?', [
              oldDelta,
              Number(oldIt.stock_item_id),
            ]);
          }
        }
      }

      if (existing.journal_entry_id) {
        this.runStmt("DELETE FROM party_transactions WHERE source_type = 'BILL' AND journal_entry_id = ?", [
          existing.journal_entry_id,
        ]);
      }

      this.runStmt('DELETE FROM bill_items WHERE bill_id = ?', [billId]);
      this.runStmt('DELETE FROM bills WHERE id = ?', [billId]);

      if (existing.journal_entry_id) {
        this.runStmt('DELETE FROM journal_lines WHERE entry_id = ?', [existing.journal_entry_id]);
        this.runStmt('DELETE FROM journal_entries WHERE id = ?', [existing.journal_entry_id]);
      }

      this.db.run('COMMIT;');
      this.persist();
    } catch (err) {
      this.db.run('ROLLBACK;');
      throw err;
    }
  }

  getBills(): BillView[] {
    const bills = this.queryAll<{
      id: number;
      bill_number: string;
      bill_type: 'BILL' | 'COUNTER_SALE' | 'PURCHASE_BILL';
      bill_category: string | null;
      bill_date: string;
      bill_time: string;
      party_id: number | null;
      party_name: string | null;
      mill_name: string | null;
      vehicle_number: string | null;
      labour_amount_cents: number | null;
      cutting_amount_cents: number | null;
      qty_loading_amount_cents: number | null;
      weight_loading_amount_cents: number | null;
      discount_amount_cents: number | null;
      previous_balance_cents: number | null;
      discount_pct: number;
      tax_amount_cents: number;
      subtotal_cents: number;
      total_cents: number;
      notes: string;
      journal_entry_id: number | null;
    }>(`
      SELECT b.*, p.name AS party_name
      FROM bills b
      LEFT JOIN parties p ON p.id = b.party_id
      ORDER BY b.bill_date DESC, b.id DESC
    `);

    return bills.map((b) => {
      const billCategory: BillCategory =
        b.bill_category === 'NEW_PRODUCT' ? 'NEW_PRODUCT' : 'SCRAP';

      const items = this.queryAll<{
        id: number;
        stock_item_id: number | null;
        item_name: string;
        item_detail: string | null;
        piece_qty: number | null;
        qty: number;
        unit: string | null;
        rate_cents: number;
        rate_unit: string | null;
        amount_cents: number;
      }>('SELECT * FROM bill_items WHERE bill_id = ? ORDER BY id ASC', [b.id]);

      const mappedItems: BillLineItem[] = items.map((i) => {
        const rateUnit: 'KG' | 'MANN' | 'UNIT' =
          billCategory === 'NEW_PRODUCT'
            ? 'KG'
            : i.rate_unit === 'MANN'
              ? 'MANN'
              : i.rate_unit === 'UNIT'
                ? 'UNIT'
                : 'KG';
        return {
          id: Number(i.id),
          stock_item_id: i.stock_item_id ? Number(i.stock_item_id) : null,
          item_name: String(i.item_name),
          item_detail: String(i.item_detail || ''),
          piece_qty: Number(i.piece_qty ?? 0),
          qty: Number(i.qty),
          unit: String(i.unit || (billCategory === 'NEW_PRODUCT' ? 'Qty+kg' : 'kg')),
          rate: AccountingSystem.centsToFloat(Number(i.rate_cents)),
          rate_unit: rateUnit,
          amount: AccountingSystem.centsToFloat(Number(i.amount_cents)),
        };
      });

      const totalWeight = Number(
        mappedItems.reduce((acc, it) => acc + Number(it.qty || 0), 0).toFixed(3),
      );
      const total = AccountingSystem.centsToFloat(Number(b.total_cents));
      const previousBalance = AccountingSystem.centsToFloat(Number(b.previous_balance_cents ?? 0));
      const grandTotal = Math.round(total + previousBalance);

      return {
        id: Number(b.id),
        bill_number: String(b.bill_number),
        bill_type: b.bill_type === 'PURCHASE_BILL' ? 'PURCHASE_BILL' : 'BILL',
        bill_category: billCategory,
        bill_date: String(b.bill_date),
        bill_time: String(b.bill_time),
        party_id: b.party_id ? Number(b.party_id) : null,
        party_name: b.party_name
          ? String(b.party_name)
          : b.bill_type === 'PURCHASE_BILL'
            ? 'Cash Supplier'
            : 'Cash Sale',
        mill_name: billCategory === 'NEW_PRODUCT' ? '' : String(b.mill_name || ''),
        vehicle_number: String(b.vehicle_number || ''),
        labour_amount: AccountingSystem.centsToFloat(Number(b.labour_amount_cents ?? 0)),
        cutting_amount:
          billCategory === 'NEW_PRODUCT'
            ? 0
            : AccountingSystem.centsToFloat(Number(b.cutting_amount_cents ?? 0)),
        qty_loading_amount:
          billCategory === 'NEW_PRODUCT'
            ? AccountingSystem.centsToFloat(Number(b.qty_loading_amount_cents ?? 0))
            : 0,
        weight_loading_amount:
          billCategory === 'NEW_PRODUCT'
            ? AccountingSystem.centsToFloat(Number(b.weight_loading_amount_cents ?? 0))
            : 0,
        discount_amount:
          billCategory === 'NEW_PRODUCT'
            ? AccountingSystem.centsToFloat(Number(b.discount_amount_cents ?? 0))
            : 0,
        previous_balance: previousBalance,
        discount_pct: Number(b.discount_pct),
        tax_amount: AccountingSystem.centsToFloat(Number(b.tax_amount_cents)),
        subtotal: AccountingSystem.centsToFloat(Number(b.subtotal_cents)),
        total,
        grand_total: grandTotal,
        total_weight: totalWeight,
        notes: String(b.notes || ''),
        journal_entry_id: b.journal_entry_id ? Number(b.journal_entry_id) : null,
        items: mappedItems,
      };
    });
  }

  // ---------- STAFF & PAYROLL ----------

  createStaffMember(input: {
    name: string;
    role?: string;
    phone?: string;
    monthly_salary: number;
  }): StaffMember {
    const name = String(input.name ?? '').trim();
    if (!name) throw new Error('Staff name is required.');
    const role = String(input.role ?? 'Staff').trim() || 'Staff';
    const phone = String(input.phone ?? '').trim();
    const salaryCents = AccountingSystem.toCents(input.monthly_salary ?? 0);

    this.runStmt(
      'INSERT INTO staff_members (name, role, phone, monthly_salary_cents, joining_date) VALUES (?, ?, ?, ?, ?)',
      [name, role, phone, salaryCents, AccountingSystem.todayIso()],
    );
    const idRow = this.queryOne<{ id: number }>('SELECT last_insert_rowid() AS id');
    const id = Number(idRow?.id ?? 0);
    this.persist();
    return this.getStaffMembers().find((s) => s.id === id)!;
  }

  payStaff(input: {
    staff_id: number;
    amount: number;
    pay_date?: string;
    payment_type?: 'SALARY' | 'ADVANCE' | 'BONUS';
    memo?: string;
  }): StaffPayment {
    const staff = this.queryOne<{ id: number; name: string }>('SELECT id, name FROM staff_members WHERE id = ?', [
      input.staff_id,
    ]);
    if (!staff) throw new Error(`Staff member #${input.staff_id} not found.`);

    const amountCents = AccountingSystem.toCents(input.amount);
    if (amountCents <= 0) throw new Error('Payment amount must be greater than zero.');
    const amt = AccountingSystem.centsToFloat(amountCents);
    const payDate = (input.pay_date || '').trim() || AccountingSystem.todayIso();
    const pType = input.payment_type || 'SALARY';
    const memo = String(input.memo || `${pType} payment to ${staff.name}`).trim();

    this.db.run('BEGIN TRANSACTION;');
    try {
      const je = this.postJournalEntryInternal(
        payDate,
        `Staff ${pType}: ${staff.name}`,
        [
          { account_code: '5200', debit: amt, credit: 0 },
          { account_code: '1000', debit: 0, credit: amt },
        ],
        `STF-${staff.id}`,
      );
      this.runStmt(
        `INSERT INTO staff_payments (staff_id, pay_date, amount_cents, payment_type, memo, journal_entry_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [staff.id, payDate, amountCents, pType, memo, je.entry_id, new Date().toISOString()],
      );
      const idRow = this.queryOne<{ id: number }>('SELECT last_insert_rowid() AS id');
      const id = Number(idRow?.id ?? 0);
      this.db.run('COMMIT;');
      this.persist();
      return this.getStaffPayments().find((p) => p.id === id)!;
    } catch (err) {
      this.db.run('ROLLBACK;');
      throw err;
    }
  }

  getStaffMembers(): StaffMember[] {
    const rows = this.queryAll<{
      id: number;
      name: string;
      role: string;
      phone: string;
      monthly_salary_cents: number;
      joining_date: string;
      paid_cents: number;
    }>(`
      SELECT s.*, COALESCE(SUM(sp.amount_cents), 0) AS paid_cents
      FROM staff_members s
      LEFT JOIN staff_payments sp ON sp.staff_id = s.id
      GROUP BY s.id
      ORDER BY s.id DESC
    `);

    return rows.map((r) => ({
      id: Number(r.id),
      name: String(r.name),
      role: String(r.role),
      phone: String(r.phone || ''),
      monthly_salary: AccountingSystem.centsToFloat(Number(r.monthly_salary_cents)),
      joining_date: String(r.joining_date),
      total_paid: AccountingSystem.centsToFloat(Number(r.paid_cents)),
    }));
  }

  getStaffPayments(): StaffPayment[] {
    const rows = this.queryAll<{
      id: number;
      staff_id: number;
      staff_name: string;
      pay_date: string;
      amount_cents: number;
      payment_type: 'SALARY' | 'ADVANCE' | 'BONUS';
      memo: string;
      journal_entry_id: number | null;
    }>(`
      SELECT sp.*, s.name AS staff_name
      FROM staff_payments sp
      JOIN staff_members s ON s.id = sp.staff_id
      ORDER BY sp.pay_date DESC, sp.id DESC
    `);

    return rows.map((r) => ({
      id: Number(r.id),
      staff_id: Number(r.staff_id),
      staff_name: String(r.staff_name),
      pay_date: String(r.pay_date),
      amount: AccountingSystem.centsToFloat(Number(r.amount_cents)),
      payment_type: r.payment_type,
      memo: String(r.memo || ''),
      journal_entry_id: r.journal_entry_id ? Number(r.journal_entry_id) : null,
    }));
  }

  // ---------- EXPENSES ----------

  recordExpense(input: {
    expense_date?: string;
    category: string;
    account_code?: string;
    amount: number;
    payment_mode?: 'CASH' | 'BANK';
    memo?: string;
  }): ExpenseEntry {
    const amountCents = AccountingSystem.toCents(input.amount);
    if (amountCents <= 0) throw new Error('Expense amount must be greater than zero.');
    const amt = AccountingSystem.centsToFloat(amountCents);
    const expDate = (input.expense_date || '').trim() || AccountingSystem.todayIso();
    const category = String(input.category || 'General Expense').trim();
    const accountCode = (input.account_code || '').trim() || '5400';
    const payMode = input.payment_mode === 'BANK' ? 'BANK' : 'CASH';
    const memo = String(input.memo || category).trim();

    this.db.run('BEGIN TRANSACTION;');
    try {
      const je = this.postJournalEntryInternal(
        expDate,
        `Expense (${category}): ${memo}`,
        [
          { account_code: accountCode, debit: amt, credit: 0 },
          { account_code: payMode === 'BANK' ? '1010' : '1000', debit: 0, credit: amt },
        ],
        `EXP-${category.slice(0, 6).toUpperCase()}`,
      );
      this.runStmt(
        `INSERT INTO expenses (expense_date, category, account_code, amount_cents, payment_mode, memo, journal_entry_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [expDate, category, accountCode, amountCents, payMode, memo, je.entry_id, new Date().toISOString()],
      );
      const idRow = this.queryOne<{ id: number }>('SELECT last_insert_rowid() AS id');
      const id = Number(idRow?.id ?? 0);
      this.db.run('COMMIT;');
      this.persist();
      return this.getExpenses().find((e) => e.id === id)!;
    } catch (err) {
      this.db.run('ROLLBACK;');
      throw err;
    }
  }

  getExpenses(): ExpenseEntry[] {
    const rows = this.queryAll<{
      id: number;
      expense_date: string;
      category: string;
      account_code: string;
      account_name: string | null;
      amount_cents: number;
      payment_mode: 'CASH' | 'BANK';
      memo: string;
      journal_entry_id: number | null;
    }>(`
      SELECT e.*, a.name AS account_name
      FROM expenses e
      LEFT JOIN accounts a ON a.code = e.account_code
      ORDER BY e.expense_date DESC, e.id DESC
    `);

    return rows.map((r) => ({
      id: Number(r.id),
      expense_date: String(r.expense_date),
      category: String(r.category),
      account_code: String(r.account_code),
      account_name: String(r.account_name || r.category),
      amount: AccountingSystem.centsToFloat(Number(r.amount_cents)),
      payment_mode: r.payment_mode,
      memo: String(r.memo || ''),
      journal_entry_id: r.journal_entry_id ? Number(r.journal_entry_id) : null,
    }));
  }

  // ---------- UNIFIED ALL TRANSACTIONS ----------

  getAllTransactions(): UnifiedTransaction[] {
    const partyTxs = this.getPartyTransactions();
    const bills = this.getBills();
    const partyBillJeIds = new Set(
      partyTxs.filter((pt) => pt.source_type === 'BILL' && pt.journal_entry_id).map((pt) => pt.journal_entry_id),
    );

    const combined: Array<Omit<UnifiedTransaction, 'running_balance'> & { sortKey: string }> = [];

    for (const pt of partyTxs) {
      combined.push({
        id: `pt-${pt.id}`,
        source_id: pt.id,
        date: pt.tx_date,
        time: pt.tx_time,
        party_name: pt.party_name,
        party_id: pt.party_id,
        memo: pt.memo,
        tag:
          pt.source_type === 'BILL'
            ? 'Bill'
            : pt.source_type === 'NEW_ENTRY'
              ? pt.source_ref || 'New Entry'
              : pt.party_type === 'EXPENSE'
                ? 'Expense Party'
                : 'Party',
        direction: pt.direction,
        amount: pt.amount,
        source_type: pt.source_type,
        journal_entry_id: pt.journal_entry_id,
        bill_id: pt.bill_id ?? null,
        sortKey: `${pt.tx_date}-${String(pt.id).padStart(6, '0')}`,
      });
    }

    // Include cash (no-party) bills so every bill can be edited/deleted from All Transactions
    for (const b of bills) {
      if (b.party_id || (b.journal_entry_id && partyBillJeIds.has(b.journal_entry_id))) continue;
      combined.push({
        id: `bill-${b.id}`,
        source_id: b.id,
        date: b.bill_date,
        time: b.bill_time,
        party_name: b.party_name,
        party_id: null,
        memo: `${b.bill_type === 'PURCHASE_BILL' ? 'Purchase Bill' : 'Sale Bill'} No. ${b.bill_number}${
          b.notes ? ` · ${b.notes}` : ''
        }`,
        tag: 'Bill',
        direction: b.bill_type === 'PURCHASE_BILL' ? 'GOT' : 'GAVE',
        amount: b.total,
        source_type: 'BILL',
        journal_entry_id: b.journal_entry_id,
        bill_id: b.id,
        sortKey: `${b.bill_date}-${String(b.id).padStart(6, '0')}`,
      });
    }

    // Sort chronologically to compute running net balance, then reverse for newest-first display
    combined.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
    let running = 0;
    const withBal: UnifiedTransaction[] = combined.map((item) => {
      running = item.direction === 'GOT' ? running + item.amount : running - item.amount;
      return {
        id: item.id,
        source_id: item.source_id,
        date: item.date,
        time: item.time,
        party_name: item.party_name,
        party_id: item.party_id,
        memo: item.memo,
        tag: item.tag,
        direction: item.direction,
        amount: item.amount,
        running_balance: Number(running.toFixed(2)),
        source_type: item.source_type,
        journal_entry_id: item.journal_entry_id,
        bill_id: item.bill_id ?? null,
        payment_mode: item.payment_mode,
        category: item.category,
      };
    });

    return withBal.reverse();
  }

  // ---------- CORE ACCOUNTING BALANCES & REPORTS ----------

  getAccountBalances(): AccountBalance[] {
    const rows = this.queryAll<{
      code: string;
      name: string;
      type: AccountType;
      total_debit: number;
      total_credit: number;
    }>(`
      SELECT a.code, a.name, a.type,
             COALESCE(SUM(jl.debit_cents), 0) AS total_debit,
             COALESCE(SUM(jl.credit_cents), 0) AS total_credit
      FROM accounts a
      LEFT JOIN journal_lines jl ON a.id = jl.account_id
      GROUP BY a.id
      ORDER BY a.code
    `);

    return rows.map((r) => {
      const dr = Number(r.total_debit);
      const cr = Number(r.total_credit);
      const acctType = r.type as AccountType;
      const balCents = DEBIT_NORMAL.has(acctType) ? dr - cr : cr - dr;
      return {
        code: String(r.code),
        name: String(r.name),
        type: acctType,
        balance_cents: balCents,
        balance: AccountingSystem.centsToFloat(balCents),
      };
    });
  }

  getJournalEntries(limit = 50, search = ''): JournalEntryView[] {
    let query = 'SELECT * FROM journal_entries';
    const params: SqlValue[] = [];
    const cleanSearch = search.trim();
    if (cleanSearch) {
      query += ' WHERE description LIKE ? OR reference LIKE ?';
      params.push(`%${cleanSearch}%`, `%${cleanSearch}%`);
    }
    query += ' ORDER BY entry_date DESC, id DESC LIMIT ?';
    params.push(limit);

    const entries = this.queryAll<{
      id: number;
      entry_date: string;
      description: string;
      reference: string;
    }>(query, params);

    const reversalRefs = new Set(
      this.queryAll<{ reference: string }>(
        "SELECT reference FROM journal_entries WHERE reference LIKE 'REV-%'",
      ).map((r) => String(r.reference)),
    );

    return entries.map((e) => {
      const entryId = Number(e.id);
      const lines = this.queryAll<{
        code: string;
        name: string;
        debit_cents: number;
        credit_cents: number;
      }>(
        `
        SELECT a.code, a.name, jl.debit_cents, jl.credit_cents
        FROM journal_lines jl
        JOIN accounts a ON a.id = jl.account_id
        WHERE jl.entry_id = ?
        ORDER BY jl.id ASC
        `,
        [entryId],
      );

      const mappedLines: JournalLineView[] = lines.map((l) => ({
        code: String(l.code),
        name: String(l.name),
        debit: AccountingSystem.centsToFloat(Number(l.debit_cents)),
        credit: AccountingSystem.centsToFloat(Number(l.credit_cents)),
      }));

      return {
        id: entryId,
        date: String(e.entry_date),
        description: String(e.description),
        reference: String(e.reference || ''),
        is_reversed: reversalRefs.has(`REV-${entryId}`),
        lines: mappedLines,
      };
    });
  }

  private computeMonthBreakdown(month: string) {
    const billSums = this.queryOne<{
      sales_cents: number;
      purchases_cents: number;
    }>(
      `SELECT
         COALESCE(SUM(CASE WHEN bill_type != 'PURCHASE_BILL' THEN total_cents ELSE 0 END), 0) AS sales_cents,
         COALESCE(SUM(CASE WHEN bill_type = 'PURCHASE_BILL' THEN total_cents ELSE 0 END), 0) AS purchases_cents
       FROM bills
       WHERE substr(bill_date, 1, 7) = ?`,
      [month],
    );
    const totalSalesCents = Number(billSums?.sales_cents ?? 0);
    const totalPurchasesCents = Number(billSums?.purchases_cents ?? 0);

    const expensePartyRows = this.queryAll<{
      id: number;
      name: string;
      expense_cents: number;
    }>(
      `SELECT p.id, p.name,
              COALESCE(SUM(CASE WHEN pt.direction = 'GAVE' THEN pt.amount_cents WHEN pt.direction = 'GOT' THEN -pt.amount_cents ELSE 0 END), 0) AS expense_cents
       FROM parties p
       LEFT JOIN party_transactions pt
         ON pt.party_id = p.id AND substr(pt.tx_date, 1, 7) = ?
       WHERE p.party_type = 'EXPENSE'
       GROUP BY p.id
       ORDER BY p.id DESC`,
      [month],
    );

    const partyExpenses = expensePartyRows
      .filter((r) => Number(r.expense_cents) !== 0)
      .map((r) => ({
        name: String(r.name),
        amount: AccountingSystem.centsToFloat(Number(r.expense_cents)),
      }));

    const totalPartyExpensesCents = expensePartyRows.reduce(
      (acc, r) => acc + Number(r.expense_cents),
      0,
    );
    const grossProfitCents = totalSalesCents - totalPurchasesCents;
    const netIncomeCents = totalSalesCents - totalPurchasesCents - totalPartyExpensesCents;

    return {
      totalSalesCents,
      totalPurchasesCents,
      partyExpenses,
      totalPartyExpensesCents,
      grossProfitCents,
      netIncomeCents,
    };
  }

  getFinancialReports(targetMonth?: string): FinancialReports {
    const accounts = this.getAccountBalances();
    const currentMonth = AccountingSystem.currentMonthIso();
    const month =
      targetMonth && /^\d{4}-\d{2}$/.test(targetMonth.trim())
        ? targetMonth.trim()
        : currentMonth;

    const tbRows: TrialBalanceRow[] = [];
    let tbDrCents = 0;
    let tbCrCents = 0;

    for (const a of accounts) {
      const bal = a.balance_cents;
      if (bal === 0) continue;
      let dr = 0;
      let cr = 0;
      if (DEBIT_NORMAL.has(a.type)) {
        if (bal >= 0) dr = bal;
        else cr = -bal;
      } else {
        if (bal >= 0) cr = bal;
        else dr = -bal;
      }
      tbDrCents += dr;
      tbCrCents += cr;
      tbRows.push({
        code: a.code,
        name: a.name,
        type: a.type,
        debit: AccountingSystem.centsToFloat(dr),
        credit: AccountingSystem.centsToFloat(cr),
      });
    }

    // Monthly Profit Formula (resets to 0 each month, no previous-month sales/purchases carry-forward):
    // Monthly Net Profit = Month Sales - Month Purchases - Month Expense Party Entries
    const {
      totalSalesCents,
      totalPurchasesCents,
      partyExpenses,
      totalPartyExpensesCents,
      grossProfitCents,
      netIncomeCents,
    } = this.computeMonthBreakdown(month);

    // Collect distinct active months for monthly history comparison
    const monthRows = this.queryAll<{ m: string }>(`
      SELECT DISTINCT substr(bill_date, 1, 7) AS m FROM bills WHERE length(bill_date) >= 7
      UNION
      SELECT DISTINCT substr(pt.tx_date, 1, 7) AS m
      FROM party_transactions pt
      JOIN parties p ON p.id = pt.party_id
      WHERE p.party_type = 'EXPENSE' AND length(pt.tx_date) >= 7
    `);
    const monthSet = new Set<string>([currentMonth, month]);
    for (const r of monthRows) {
      if (r.m && /^\d{4}-\d{2}$/.test(r.m)) monthSet.add(r.m);
    }
    const sortedMonths = Array.from(monthSet).sort((a, b) => b.localeCompare(a));
    const monthlyHistory: MonthlyProfitSummary[] = sortedMonths.map((m) => {
      const b = this.computeMonthBreakdown(m);
      return {
        month: m,
        total_sales: AccountingSystem.centsToFloat(b.totalSalesCents),
        total_purchases: AccountingSystem.centsToFloat(b.totalPurchasesCents),
        gross_profit: AccountingSystem.centsToFloat(b.grossProfitCents),
        total_party_expenses: AccountingSystem.centsToFloat(b.totalPartyExpensesCents),
        net_income: AccountingSystem.centsToFloat(b.netIncomeCents),
      };
    });

    const glRevenues = accounts.filter((a) => a.type === 'REVENUE' && a.balance_cents !== 0);
    const glExpenses = accounts.filter((a) => a.type === 'EXPENSE' && a.balance_cents !== 0);
    const totalGlRev = glRevenues.reduce((acc, a) => acc + a.balance_cents, 0);
    const totalGlExp = glExpenses.reduce((acc, a) => acc + a.balance_cents, 0);
    const glNetIncomeCents = totalGlRev - totalGlExp;

    const assets = accounts.filter((a) => a.type === 'ASSET' && a.balance_cents !== 0);
    const liabilities = accounts.filter((a) => a.type === 'LIABILITY' && a.balance_cents !== 0);
    const equities = accounts.filter((a) => a.type === 'EQUITY' && a.balance_cents !== 0);

    const totalAssets = assets.reduce((acc, a) => acc + a.balance_cents, 0);
    const totalLiab = liabilities.reduce((acc, a) => acc + a.balance_cents, 0);
    const totalEq = equities.reduce((acc, a) => acc + a.balance_cents, 0) + glNetIncomeCents;
    // B.F (Brought Forward) starts from Opening B.F (Rs 17,465) + cumulative Net Credit (GOT - GAVE)
    // from New Entry vouchers, excluding the one-time 'Opening Capital' voucher.
    const openingBfCents = 17465 * 100;
    const bfNetRow = this.queryOne<{ net_cents: number }>(`
      SELECT COALESCE(
        SUM(CASE WHEN direction = 'GOT' THEN amount_cents ELSE -amount_cents END),
        0
      ) AS net_cents
      FROM party_transactions
      WHERE source_type = 'NEW_ENTRY'
        AND LOWER(TRIM(COALESCE(source_ref, ''))) != 'opening capital'
    `);
    const cashCents = openingBfCents + Number(bfNetRow?.net_cents ?? 0);

    const totalSales = AccountingSystem.centsToFloat(totalSalesCents);
    const totalPurchases = AccountingSystem.centsToFloat(totalPurchasesCents);
    const totalPartyExpenses = AccountingSystem.centsToFloat(totalPartyExpensesCents);

    return {
      summary: {
        cash: AccountingSystem.centsToFloat(cashCents),
        total_assets: AccountingSystem.centsToFloat(totalAssets),
        total_liabilities: AccountingSystem.centsToFloat(totalLiab),
        net_income: AccountingSystem.centsToFloat(netIncomeCents),
      },
      trial_balance: {
        rows: tbRows,
        total_debit: AccountingSystem.centsToFloat(tbDrCents),
        total_credit: AccountingSystem.centsToFloat(tbCrCents),
      },
      income_statement: {
        month,
        total_sales: totalSales,
        total_purchases: totalPurchases,
        gross_profit: AccountingSystem.centsToFloat(grossProfitCents),
        party_expenses: partyExpenses,
        total_party_expenses: totalPartyExpenses,
        revenues: [{ name: 'Total Sales (Sale Bills)', amount: totalSales }],
        expenses: [
          { name: 'Total Purchases (Purchase Bills)', amount: totalPurchases },
          ...partyExpenses,
        ],
        total_revenue: totalSales,
        total_expense: AccountingSystem.centsToFloat(totalPurchasesCents + totalPartyExpensesCents),
        net_income: AccountingSystem.centsToFloat(netIncomeCents),
        monthly_history: monthlyHistory,
      },
      balance_sheet: {
        assets: assets.map((a) => ({ code: a.code, name: a.name, amount: a.balance })),
        liabilities: liabilities.map((l) => ({ code: l.code, name: l.name, amount: l.balance })),
        equities: equities.map((eq) => ({ code: eq.code, name: eq.name, amount: eq.balance })),
        current_net_income: AccountingSystem.centsToFloat(glNetIncomeCents),
        total_assets: AccountingSystem.centsToFloat(totalAssets),
        total_liabilities: AccountingSystem.centsToFloat(totalLiab),
        total_equity: AccountingSystem.centsToFloat(totalEq),
        total_liabilities_and_equity: AccountingSystem.centsToFloat(totalLiab + totalEq),
      },
    };
  }
}
