import {
  GoogleGenAI,
  Type,
  type Content,
  type FunctionDeclaration,
  type Part,
} from '@google/genai';
import { AccountingSystem } from './accountingCore.ts';
import type {
  AiExtractedTransaction,
  CommandTrace,
  JournalLineInput,
} from '../types/accounting.ts';

const ACCOUNTING_TOOLS: FunctionDeclaration[] = [
  {
    name: 'get_chart_of_accounts',
    description:
      'List all accounts with their account codes, types (ASSET, LIABILITY, EQUITY, REVENUE, EXPENSE), and current balances.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        filter_type: {
          type: Type.STRING,
          description: 'Optional filter: ASSET, LIABILITY, EQUITY, REVENUE, or EXPENSE',
        },
      },
    },
  },
  {
    name: 'get_parties',
    description:
      'List all Parties (Customers, Suppliers, Both, Other Persons, Investors, Expense, and Banks) with their current Khata balances.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        party_type: {
          type: Type.STRING,
          description: 'Optional filter: CUSTOMER, SUPPLIER, BOTH, OTHER, INVESTOR, EXPENSE, or BANK',
        },
      },
    },
  },
  {
    name: 'record_party_transaction',
    description:
      'Record a You Gave (debit) or You Got (credit) entry for an existing party account (customer, supplier, both, other person, investor, expense, or bank).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        party_name: { type: Type.STRING, description: 'Party name' },
        direction: { type: Type.STRING, description: 'GAVE or GOT' },
        amount: { type: Type.NUMBER, description: 'Positive transaction amount' },
        memo: { type: Type.STRING, description: 'Description or note' },
      },
      required: ['party_name', 'direction', 'amount'],
    },
  },
  {
    name: 'create_account',
    description: 'Create a new account in the Chart of Accounts.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        code: {
          type: Type.STRING,
          description: "Numeric account code, e.g. '5500'",
        },
        name: {
          type: Type.STRING,
          description: "Account name, e.g. 'Internet and Phone'",
        },
        acct_type: {
          type: Type.STRING,
          description: 'One of ASSET, LIABILITY, EQUITY, REVENUE, EXPENSE',
        },
      },
      required: ['code', 'name', 'acct_type'],
    },
  },
  {
    name: 'post_journal_entry',
    description:
      'Record a balanced double-entry accounting transaction. Total debits MUST equal total credits.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        entry_date: {
          type: Type.STRING,
          description: 'YYYY-MM-DD date',
        },
        description: {
          type: Type.STRING,
          description: 'Clear memo or transaction description',
        },
        reference: {
          type: Type.STRING,
          description: 'Optional invoice, bill, or receipt number',
        },
        lines: {
          type: Type.ARRAY,
          description: 'At least 2 balanced debit/credit lines',
          items: {
            type: Type.OBJECT,
            properties: {
              account_code: { type: Type.STRING },
              debit: { type: Type.NUMBER, description: 'Positive amount or 0' },
              credit: { type: Type.NUMBER, description: 'Positive amount or 0' },
            },
            required: ['account_code', 'debit', 'credit'],
          },
        },
      },
      required: ['entry_date', 'description', 'lines'],
    },
  },
  {
    name: 'reverse_journal_entry',
    description:
      'Reverse or cancel an existing journal entry by creating an audit-safe reversing entry.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        entry_id: {
          type: Type.INTEGER,
          description: 'ID of the journal entry to reverse',
        },
      },
      required: ['entry_id'],
    },
  },
  {
    name: 'get_recent_transactions',
    description: 'Fetch recent journal entries, optionally filtered by search text.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        search: {
          type: Type.STRING,
          description: 'Optional keyword filter',
        },
        limit: {
          type: Type.INTEGER,
          description: 'Max entries to return (default 15)',
        },
      },
    },
  },
  {
    name: 'get_financial_reports',
    description:
      'Get current Trial Balance, Income Statement (P&L), Balance Sheet, and KPI summary.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        include_details: {
          type: Type.BOOLEAN,
          description: 'Whether to return full financial statements',
        },
      },
    },
  },
];

export class AccountingAgent {
  private ledger: AccountingSystem;
  private conversationHistory: Content[] = [];

  constructor(ledger: AccountingSystem) {
    this.ledger = ledger;
  }

  resetHistory(): void {
    this.conversationHistory = [];
  }

  private getClient(): GoogleGenAI {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error(
        'GEMINI_API_KEY is not configured in environment secrets. Please set it in Settings > Secrets, or switch to Offline Parser mode.',
      );
    }
    return new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }

  private executeTool(
    name: string,
    args: Record<string, unknown>,
  ): { result: unknown; summary: string } {
    try {
      if (name === 'get_chart_of_accounts') {
        const balances = this.ledger.getAccountBalances();
        const filterType = typeof args.filter_type === 'string' ? args.filter_type.toUpperCase() : '';
        const filtered = filterType
          ? balances.filter((b) => b.type === filterType)
          : balances;
        return {
          result: filtered,
          summary: `Inspected ${filtered.length} accounts`,
        };
      }

      if (name === 'get_parties') {
        const parties = this.ledger.getParties();
        const pType = typeof args.party_type === 'string' ? args.party_type.toUpperCase() : '';
        const filtered = pType ? parties.filter((p) => p.party_type === pType) : parties;
        return {
          result: filtered,
          summary: `Listed ${filtered.length} parties`,
        };
      }

      if (name === 'record_party_transaction') {
        const partyName = String(args.party_name ?? '').trim();
        const parties = this.ledger.getParties();
        let match = parties.find((p) => p.name.toLowerCase() === partyName.toLowerCase());
        if (!match) {
          match = parties.find((p) => p.name.toLowerCase().includes(partyName.toLowerCase()));
        }
        if (!match) {
          match = this.ledger.createParty({ name: partyName, party_type: 'CUSTOMER' });
        }
        const dir = String(args.direction ?? 'GOT').toUpperCase() === 'GAVE' ? 'GAVE' : 'GOT';
        const tx = this.ledger.recordPartyTransaction({
          party_id: match.id,
          direction: dir,
          amount: Number(args.amount ?? 0),
          memo: String(args.memo ?? ''),
          source_type: 'VOICE',
        });
        return {
          result: tx,
          summary: `${dir} Rs ${Math.round(tx.amount).toLocaleString('en-IN')} (${match.name})`,
        };
      }

      if (name === 'create_account') {
        const created = this.ledger.createAccount(
          String(args.code ?? ''),
          String(args.name ?? ''),
          String(args.acct_type ?? ''),
        );
        return {
          result: created,
          summary: `Created ${created.code} ${created.name} (${created.type})`,
        };
      }

      if (name === 'post_journal_entry') {
        const posted = this.ledger.postJournalEntry(
          String(args.entry_date ?? AccountingSystem.todayIso()),
          String(args.description ?? ''),
          (args.lines as JournalLineInput[]) ?? [],
          String(args.reference ?? ''),
        );
        return {
          result: posted,
          summary: `Posted Entry #${posted.entry_id} (Rs ${Math.round(posted.total).toLocaleString('en-IN')})`,
        };
      }

      if (name === 'reverse_journal_entry') {
        const rev = this.ledger.reverseJournalEntry(Number(args.entry_id));
        return {
          result: rev,
          summary: `Reversed #${args.entry_id} via Entry #${rev.entry_id}`,
        };
      }

      if (name === 'get_recent_transactions') {
        const entries = this.ledger.getJournalEntries(
          Number(args.limit ?? 15) || 15,
          String(args.search ?? ''),
        );
        return {
          result: entries,
          summary: `Fetched ${entries.length} journal entries`,
        };
      }

      if (name === 'get_financial_reports') {
        const reports = this.ledger.getFinancialReports();
        return {
          result: reports,
          summary: 'Generated Trial Balance, P&L & Balance Sheet',
        };
      }

      return {
        result: { error: `Unknown tool: ${name}` },
        summary: `Unknown tool ${name}`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        result: { error: msg },
        summary: `Error: ${msg}`,
      };
    }
  }

  runOfflineCommand(text: string): { reply: string; toolsUsed: CommandTrace[] } {
    const low = text.toLowerCase().trim();
    const today = AccountingSystem.todayIso();
    const toolsUsed: CommandTrace[] = [];

    if (
      ['balance sheet', 'net income', 'profit', 'report', 'summary', 'cash balance', 'trial balance'].some(
        (w) => low.includes(w),
      )
    ) {
      const rep = this.ledger.getFinancialReports();
      const s = rep.summary;
      toolsUsed.push({ tool: 'get_financial_reports', summary: 'Queried financial statements' });
      const fmt = (n: number) =>
        `Rs ${Math.round(n).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
      return {
        reply: `Summary: Cash is ${fmt(s.cash)}, Total Assets are ${fmt(s.total_assets)}, Liabilities are ${fmt(s.total_liabilities)}, and Net Income is ${fmt(s.net_income)}.`,
        toolsUsed,
      };
    }

    const revMatch = low.match(/reverse\s+(?:entry\s*)?#?(\d+)/);
    if (revMatch) {
      const targetId = Number(revMatch[1]);
      const res = this.ledger.reverseJournalEntry(targetId);
      toolsUsed.push({
        tool: 'reverse_journal_entry',
        summary: `Reversed #${targetId} via #${res.entry_id}`,
      });
      return {
        reply: `Reversed entry #${targetId} with audit-safe journal entry #${res.entry_id}.`,
        toolsUsed,
      };
    }

    const accMatch = low.match(
      /create\s+(asset|liability|equity|revenue|expense)\s+account\s+(\d+)\s+(?:called\s+)?(.+)/,
    );
    if (accMatch) {
      const [, acctType, code, rawName] = accMatch;
      const titleName = rawName
        .trim()
        .replace(/\.$/, '')
        .replace(/\b\w/g, (c) => c.toUpperCase());
      const created = this.ledger.createAccount(code, titleName, acctType.toUpperCase());
      toolsUsed.push({
        tool: 'create_account',
        summary: `Created ${created.code} ${created.name}`,
      });
      return {
        reply: `Created ${created.type} account ${created.code} - ${created.name}.`,
        toolsUsed,
      };
    }

    const amtMatch = low.match(/([\d,]+(?:\.\d{1,2})?)/);
    if (
      amtMatch &&
      ['paid', 'pay', 'spent', 'expense', 'rent', 'utilities', 'salary', 'marketing', 'bill'].some(
        (w) => low.includes(w),
      )
    ) {
      const amt = Number(amtMatch[1].replace(/,/g, ''));
      let expCode = '5400';
      if (low.includes('rent')) expCode = '5000';
      else if (low.includes('utilit') || low.includes('bill') || low.includes('internet'))
        expCode = '5100';
      else if (low.includes('salar')) expCode = '5200';
      else if (low.includes('market')) expCode = '5300';

      const crCode = low.includes('credit') || low.includes('payable') ? '2000' : '1000';
      const entry = this.ledger.postJournalEntry(
        today,
        text.trim(),
        [
          { account_code: expCode, debit: amt, credit: 0 },
          { account_code: crCode, debit: 0, credit: amt },
        ],
      );
      toolsUsed.push({
        tool: 'post_journal_entry',
        summary: `Entry #${entry.entry_id} (Rs ${Math.round(amt).toLocaleString('en-IN')})`,
      });
      return {
        reply: `Recorded journal entry #${entry.entry_id} for Rs ${Math.round(amt).toLocaleString('en-IN')}.`,
        toolsUsed,
      };
    }

    if (
      amtMatch &&
      ['sale', 'sold', 'revenue', 'received', 'income', 'invested', 'capital', 'invoiced', 'invoice'].some(
        (w) => low.includes(w),
      )
    ) {
      const amt = Number(amtMatch[1].replace(/,/g, ''));
      const crCode =
        low.includes('capital') || low.includes('invest')
          ? '3000'
          : low.includes('service') || low.includes('consult')
            ? '4100'
            : '4000';
      const drCode = low.includes('credit') || low.includes('invoice') ? '1100' : '1000';
      const entry = this.ledger.postJournalEntry(
        today,
        text.trim(),
        [
          { account_code: drCode, debit: amt, credit: 0 },
          { account_code: crCode, debit: 0, credit: amt },
        ],
      );
      toolsUsed.push({
        tool: 'post_journal_entry',
        summary: `Entry #${entry.entry_id} (Rs ${Math.round(amt).toLocaleString('en-IN')})`,
      });
      return {
        reply: `Recorded journal entry #${entry.entry_id} for Rs ${Math.round(amt).toLocaleString('en-IN')}.`,
        toolsUsed,
      };
    }

    return {
      reply:
        "Offline Parser understands patterns like 'paid 5,000 for rent', 'invested 100,000 capital', 'invoiced 45,000 on credit', 'create expense account 5500 Internet', 'reverse entry 1', or 'show balance sheet'. Switch to Gemini AI for full natural language & Roman Urdu understanding.",
      toolsUsed,
    };
  }

  async extractTransactionFromInput(params: {
    mode: 'image' | 'voice';
    text?: string;
    imageBase64?: string;
    mimeType?: string;
    contextPartyName?: string;
  }): Promise<AiExtractedTransaction> {
    const ai = this.getClient();
    const accounts = this.ledger.getAccountBalances();
    const coaSummary = accounts.map((a) => `${a.code}: ${a.name} (${a.type})`).join('\n');

    const promptParts: Part[] = [];
    if (params.imageBase64 && params.mimeType) {
      promptParts.push({
        inlineData: {
          data: params.imageBase64,
          mimeType: params.mimeType,
        },
      });
    }

    const instruction = [
      `You are an intelligent Khata & Double-Entry Accounting extractor. Today's date is ${AccountingSystem.todayIso()}.`,
      `Mode: ${params.mode}.`,
      params.contextPartyName ? `Active party context: ${params.contextPartyName}.` : '',
      'Available Chart of Accounts:',
      coaSummary,
      '',
      'Extract transaction details (amount, direction GAVE or GOT, partyName if mentioned, date YYYY-MM-DD, memo, reference, and line items if it is an invoice/receipt).',
      params.text ? `User note / voice transcript: "${params.text}"` : 'Extract details from the attached invoice/receipt image.',
    ]
      .filter(Boolean)
      .join('\n');

    promptParts.push({ text: instruction });

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: { parts: promptParts },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            amount: { type: Type.NUMBER, description: 'Total transaction amount in Rs' },
            direction: { type: Type.STRING, description: 'GAVE or GOT' },
            partyName: { type: Type.STRING, description: 'Customer or supplier name if present' },
            date: { type: Type.STRING, description: 'YYYY-MM-DD date' },
            memo: { type: Type.STRING, description: 'Concise description or narration' },
            reference: { type: Type.STRING, description: 'Invoice or receipt number if visible' },
            items: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  item_name: { type: Type.STRING },
                  qty: { type: Type.NUMBER },
                  rate: { type: Type.NUMBER },
                },
                required: ['item_name', 'qty', 'rate'],
              },
            },
          },
          required: ['amount', 'memo'],
        },
      },
    });

    const raw = (response.text ?? '{}').trim();
    return JSON.parse(raw) as AiExtractedTransaction;
  }

  async runAiCommand(userCommand: string): Promise<{ reply: string; toolsUsed: CommandTrace[] }> {
    const ai = this.getClient();

    const systemInstruction = [
      `You are an expert AI Khata & Double-Entry Accounting Assistant managing a SQLite bookkeeping system (currency: Rs). Today's date is ${AccountingSystem.todayIso()}.`,
      'Rules:',
      '1. Always call get_chart_of_accounts or get_parties before posting if unsure of an account code or party name.',
      '2. When a user records "You Gave" or "You Got" for a person/customer/supplier, use record_party_transaction.',
      '3. For general accounting transactions, use post_journal_entry ensuring total debits == total credits with at least 2 lines.',
      '4. You understand English and Roman Urdu accounting commands (e.g., "Talha Mushtaq se 25,000 wasool kiye" or "25,000 ka bijli ka bill cash se pay kiya").',
      '5. Keep replies clear, accurate, and concise (2–3 sentences max) so they sound natural when spoken aloud.',
      '6. Never fabricate entry IDs or balances—always cite exact values returned by your tools.',
    ].join('\n');

    const turnContents: Content[] = [
      ...this.conversationHistory.slice(-10),
      { role: 'user', parts: [{ text: userCommand }] },
    ];

    const toolsUsed: CommandTrace[] = [];

    for (let step = 0; step < 6; step++) {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: turnContents,
        config: {
          systemInstruction,
          tools: [{ functionDeclarations: ACCOUNTING_TOOLS }],
        },
      });

      const candidateContent = response.candidates?.[0]?.content;
      const functionCalls = response.functionCalls;

      if (!functionCalls || functionCalls.length === 0) {
        const reply = (response.text ?? '').trim() || 'Completed.';
        this.conversationHistory.push({ role: 'user', parts: [{ text: userCommand }] });
        this.conversationHistory.push({ role: 'model', parts: [{ text: reply }] });
        if (this.conversationHistory.length > 20) {
          this.conversationHistory = this.conversationHistory.slice(-20);
        }
        return { reply, toolsUsed };
      }

      if (candidateContent) {
        turnContents.push(candidateContent);
      }

      const responseParts: Part[] = [];
      for (const call of functionCalls) {
        const callName = call.name ?? '';
        const callArgs = (call.args ?? {}) as Record<string, unknown>;
        const { result, summary } = this.executeTool(callName, callArgs);
        toolsUsed.push({ tool: callName, summary });
        responseParts.push({
          functionResponse: {
            id: call.id,
            name: callName,
            response: { result },
          },
        });
      }

      turnContents.push({
        role: 'user',
        parts: responseParts,
      });
    }

    return {
      reply: 'Completed the requested accounting operations.',
      toolsUsed,
    };
  }
}
