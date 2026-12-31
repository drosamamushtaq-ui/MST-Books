import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { AccountingSystem } from './src/server/accountingCore.ts';
import { AccountingAgent } from './src/server/aiAgent.ts';

const PORT = Number(process.env.PORT) || 3000;
const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url));

function resolveAppRoot(): string {
  const candidates = [SERVER_DIR, process.cwd()];
  for (const startDir of candidates) {
    let dir = path.resolve(startDir);
    for (let i = 0; i < 6; i++) {
      if (fs.existsSync(path.join(dir, 'package.json'))) {
        return dir;
      }
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return SERVER_DIR;
}

const APP_ROOT = resolveAppRoot();
dotenv.config({ path: path.join(APP_ROOT, '.env') });

async function startServer() {
  const dbPath = path.join(APP_ROOT, 'accounting.db');
  const ledger = new AccountingSystem(dbPath);
  await ledger.init();
  const agent = new AccountingAgent(ledger);

  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '25mb' }));

  app.get(['/health', '/_ah/health'], (_req, res) => {
    res.status(200).json({ ok: true });
  });

  app.get('/api/dashboard', (req, res) => {
    try {
      const month = typeof req.query.month === 'string' ? req.query.month : undefined;
      res.json({
        profile: ledger.getBusinessProfile(),
        accounts: ledger.getAccountBalances(),
        entries: ledger.getJournalEntries(100),
        reports: ledger.getFinancialReports(month),
        parties: ledger.getParties(),
        party_transactions: ledger.getPartyTransactions(),
        stock: ledger.getStockItems(),
        steel_mills: ledger.getSteelMills(),
        bills: ledger.getBills(),
        staff: ledger.getStaffMembers(),
        staff_payments: ledger.getStaffPayments(),
        expenses: ledger.getExpenses(),
        all_transactions: ledger.getAllTransactions(),
        sync_meta: ledger.getSyncMeta(),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load dashboard data',
      });
    }
  });

  app.get('/api/state/export', (_req, res) => {
    try {
      res.json({ ok: true, ...ledger.exportSnapshot() });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to export database snapshot.',
      });
    }
  });

  app.post('/api/state/restore', (req, res) => {
    try {
      const dbBase64 = String(req.body?.db_base64 ?? '');
      const sync_meta = ledger.importSnapshot(dbBase64);
      res.json({ ok: true, sync_meta });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to restore database snapshot.',
      });
    }
  });

  app.get('/api/reports/monthly', (req, res) => {
    try {
      const month = typeof req.query.month === 'string' ? req.query.month : undefined;
      res.json({ ok: true, reports: ledger.getFinancialReports(month) });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to load monthly report.',
      });
    }
  });

  app.put('/api/profile', (req, res) => {
    try {
      const profile = ledger.updateBusinessProfile(req.body ?? {});
      res.json({ ok: true, profile });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not update business profile.',
      });
    }
  });

  app.post('/api/parties', (req, res) => {
    try {
      const party = ledger.createParty(req.body ?? {});
      res.json({ ok: true, party });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not create party.',
      });
    }
  });

  app.put('/api/parties/:id', (req, res) => {
    try {
      const id = Number(req.params.id);
      const party = ledger.updateParty(id, req.body ?? {});
      res.json({ ok: true, party });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not update party.',
      });
    }
  });

  app.delete('/api/parties/:id', (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ ok: false, error: 'Invalid party ID.' });
        return;
      }
      ledger.deleteParty(id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not delete party.',
      });
    }
  });

  app.post('/api/parties/batch-transactions', (req, res) => {
    try {
      const result = ledger.recordPartyBatchTransactions(req.body ?? {});
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not save party entries.',
      });
    }
  });

  app.put('/api/parties/batch-transactions/:batchRef', (req, res) => {
    try {
      const batchRef = decodeURIComponent(req.params.batchRef || '');
      const result = ledger.updatePartyBatchTransactions(batchRef, req.body ?? {});
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not update New Entry voucher.',
      });
    }
  });

  app.delete('/api/parties/batch-transactions/:batchRef', (req, res) => {
    try {
      const batchRef = decodeURIComponent(req.params.batchRef || '');
      ledger.deletePartyBatchTransactions(batchRef);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not delete New Entry voucher.',
      });
    }
  });

  app.post('/api/parties/:id/transactions', (req, res) => {
    try {
      const partyId = Number(req.params.id);
      const tx = ledger.recordPartyTransaction({ ...(req.body ?? {}), party_id: partyId });
      res.json({ ok: true, transaction: tx });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not record party transaction.',
      });
    }
  });

  app.put('/api/party-transactions/:id', (req, res) => {
    try {
      const id = Number(req.params.id);
      const transaction = ledger.updatePartyTransaction(id, req.body ?? {});
      res.json({ ok: true, transaction });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not update party transaction.',
      });
    }
  });

  app.delete('/api/party-transactions/:id', (req, res) => {
    try {
      const id = Number(req.params.id);
      ledger.deletePartyTransaction(id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not delete party transaction.',
      });
    }
  });

  app.post('/api/bills', (req, res) => {
    try {
      const bill = ledger.createBill(req.body ?? {});
      res.json({ ok: true, bill });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not create bill.',
      });
    }
  });

  app.put('/api/bills/:id', (req, res) => {
    try {
      const id = Number(req.params.id);
      const bill = ledger.updateBill(id, req.body ?? {});
      res.json({ ok: true, bill });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not update bill.',
      });
    }
  });

  app.delete('/api/bills/:id', (req, res) => {
    try {
      const id = Number(req.params.id);
      ledger.deleteBill(id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not delete bill.',
      });
    }
  });

  app.post('/api/stock', (req, res) => {
    try {
      const item = ledger.createStockItem(req.body ?? {});
      res.json({ ok: true, item });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not create stock item.',
      });
    }
  });

  app.put('/api/stock/:id', (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ ok: false, error: 'Invalid stock item ID.' });
        return;
      }
      const item = ledger.updateStockItem(id, req.body ?? {});
      res.json({ ok: true, item });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not update stock item.',
      });
    }
  });

  app.post('/api/stock/:id/adjust', (req, res) => {
    try {
      const id = Number(req.params.id);
      const { delta, memo } = req.body ?? {};
      const item = ledger.adjustStockQuantity(id, Number(delta ?? 0), String(memo ?? ''));
      res.json({ ok: true, item });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not adjust stock quantity.',
      });
    }
  });

  app.delete('/api/stock/:id', (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ ok: false, error: 'Invalid stock item ID.' });
        return;
      }
      ledger.deleteStockItem(id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not delete stock item.',
      });
    }
  });

  app.post('/api/steel-mills', (req, res) => {
    try {
      const mill = ledger.createSteelMill(req.body ?? {});
      res.json({ ok: true, mill });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not add steel mill.',
      });
    }
  });

  app.put('/api/steel-mills/:id', (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ ok: false, error: 'Invalid steel mill ID.' });
        return;
      }
      const mill = ledger.updateSteelMill(id, req.body ?? {});
      res.json({ ok: true, mill });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not update steel mill.',
      });
    }
  });

  app.delete('/api/steel-mills/:id', (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ ok: false, error: 'Invalid steel mill ID.' });
        return;
      }
      ledger.deleteSteelMill(id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not delete steel mill.',
      });
    }
  });

  app.post('/api/staff', (req, res) => {
    try {
      const staff = ledger.createStaffMember(req.body ?? {});
      res.json({ ok: true, staff });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not add staff member.',
      });
    }
  });

  app.post('/api/staff/:id/pay', (req, res) => {
    try {
      const staffId = Number(req.params.id);
      const payment = ledger.payStaff({ ...(req.body ?? {}), staff_id: staffId });
      res.json({ ok: true, payment });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not record staff payment.',
      });
    }
  });

  app.post('/api/expenses', (req, res) => {
    try {
      const expense = ledger.recordExpense(req.body ?? {});
      res.json({ ok: true, expense });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not record expense.',
      });
    }
  });

  app.post('/api/ai/extract', async (req, res) => {
    try {
      const { mode, text, imageBase64, mimeType, contextPartyName } = req.body ?? {};
      const extracted = await agent.extractTransactionFromInput({
        mode: mode === 'image' ? 'image' : 'voice',
        text,
        imageBase64,
        mimeType,
        contextPartyName,
      });
      res.json({ ok: true, extracted });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'AI extraction failed.',
      });
    }
  });

  app.post('/api/ai/to-urdu', async (req, res) => {
    try {
      const rawTexts = Array.isArray(req.body?.texts) ? req.body.texts : [];
      const texts = rawTexts.map((t: unknown) => String(t ?? '')).slice(0, 300);
      const translations = await agent.translateTextsToUrdu(texts);
      res.json({ ok: true, translations });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Urdu conversion failed.',
      });
    }
  });

  app.post('/api/command', async (req, res) => {
    const command = String(req.body?.command ?? '').trim();
    const mode = req.body?.mode === 'offline' ? 'offline' : 'ai';

    if (!command) {
      res.status(400).json({ ok: false, reply: 'Command cannot be empty.' });
      return;
    }

    try {
      const result =
        mode === 'offline'
          ? agent.runOfflineCommand(command)
          : await agent.runAiCommand(command);
      res.json({
        ok: true,
        reply: result.reply,
        toolsUsed: result.toolsUsed,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to process command.';
      res.status(500).json({
        ok: false,
        reply: message,
      });
    }
  });

  app.post('/api/chat/reset', (_req, res) => {
    agent.resetHistory();
    res.json({ ok: true });
  });

  app.post('/api/accounts', (req, res) => {
    try {
      const { code, name, acct_type } = req.body ?? {};
      const created = ledger.createAccount(code, name, acct_type);
      res.json({ ok: true, account: created });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not create account.',
      });
    }
  });

  app.post('/api/entries', (req, res) => {
    try {
      const { entry_date, description, lines, reference } = req.body ?? {};
      const entry = ledger.postJournalEntry(entry_date, description, lines, reference);
      res.json({ ok: true, entry });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not post journal entry.',
      });
    }
  });

  app.post('/api/entries/:id/reverse', (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ ok: false, error: 'Invalid journal entry ID.' });
        return;
      }
      const reversed = ledger.reverseJournalEntry(id);
      res.json({ ok: true, entry: reversed });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not reverse journal entry.',
      });
    }
  });

  app.delete('/api/entries/:id', (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ ok: false, error: 'Invalid journal entry ID.' });
        return;
      }
      ledger.deleteJournalEntry(id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Could not delete journal entry.',
      });
    }
  });

  const distPath = path.join(APP_ROOT, 'dist');
  const hasBuiltDist = fs.existsSync(path.join(distPath, 'index.html'));
  const isTsxRuntime = process.execArgv.some((arg) => arg.includes('tsx'));
  const isDevMode =
    process.env.NODE_ENV === 'development' ||
    process.env.npm_lifecycle_event === 'dev' ||
    isTsxRuntime;
  const shouldServeStatic =
    hasBuiltDist && (!isDevMode || process.env.NODE_ENV === 'production');

  if (shouldServeStatic) {
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ ok: false, error: 'API endpoint not found' });
        return;
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr =
      process.env.DISABLE_HMR === 'true' || Boolean(process.env.K_SERVICE);
    if (disableHmr && !process.env.DISABLE_HMR) {
      process.env.DISABLE_HMR = 'true';
    }
    const vite = await createViteServer({
      root: APP_ROOT,
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: disableHmr ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${PORT} is already in use. Stop any other running instance before starting the service.`);
    } else {
      console.error('HTTP server error:', err);
    }
    process.exit(1);
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`LedgerVoice Khata server listening on http://localhost:${PORT}`);
    console.log(`App root: ${APP_ROOT} | Mode: ${shouldServeStatic ? 'production-static' : 'vite-dev'}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
