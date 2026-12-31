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
      'Get current Profit & Loss (Income Statement) and Cash summary.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        include_details: {
          type: Type.BOOLEAN,
          description: 'Whether to return full Profit & Loss details',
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
          result: {
            summary: reports.summary,
            income_statement: reports.income_statement,
          },
          summary: 'Generated Profit & Loss & Cash summary',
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
      ['profit', 'loss', 'report', 'summary', 'cash balance', 'net income'].some(
        (w) => low.includes(w),
      )
    ) {
      const rep = this.ledger.getFinancialReports();
      const s = rep.summary;
      const pl = rep.income_statement;
      toolsUsed.push({ tool: 'get_financial_reports', summary: 'Queried Profit & Loss summary' });
      const fmt = (n: number) =>
        `Rs ${Math.round(n).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
      return {
        reply: `Monthly Summary (${pl.month}): B.F is ${s.cash < 0 ? '-' : ''}${fmt(Math.abs(s.cash))}, Month Sales are ${fmt(pl.total_sales)}, Month Purchases are ${fmt(pl.total_purchases)}, and Monthly Net Profit/Loss is ${fmt(pl.net_income)}.`,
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
        "Offline Parser understands patterns like 'paid 5,000 for rent', 'invested 100,000 capital', 'invoiced 45,000 on credit', or 'show profit report'. Switch to Gemini AI for full natural language & Roman Urdu understanding.",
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
      `You are an intelligent Khata transaction extractor. Today's date is ${AccountingSystem.todayIso()}.`,
      `Mode: ${params.mode}.`,
      params.contextPartyName ? `Active party context: ${params.contextPartyName}.` : '',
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

  async translateTextsToUrdu(texts: string[]): Promise<Record<string, string>> {
    const uniqueInputs: string[] = [];
    const seen = new Set<string>();
    for (const raw of texts) {
      const trimmed = String(raw ?? '').trim();
      if (!trimmed || seen.has(trimmed)) continue;
      if (!/[A-Za-z]/.test(trimmed)) continue;
      seen.add(trimmed);
      uniqueInputs.push(trimmed);
    }

    if (uniqueInputs.length === 0) {
      return {};
    }

    const ai = this.getClient();
    const results: Record<string, string> = {};
    const CHUNK_SIZE = 80;

    for (let i = 0; i < uniqueInputs.length; i += CHUNK_SIZE) {
      const chunk = uniqueInputs.slice(i, i + CHUNK_SIZE);
      const systemInstruction = [
        'You are a native Pakistani Urdu accountant and calligrapher converting business, Khata, scrap metal, and steel trade text (party names, mill names, item names, item details, notes, account names, memos) from English or Roman Urdu into grammatically accurate, natural Pakistani Urdu script.',
        'Rules:',
        '1. Proper names (people, traders, mills, companies, cities): transliterate accurately into standard Pakistani Urdu spelling (e.g., "Haji Ahmad" -> "حاجی احمد", "Mushtaq Ahmad Traders" -> "مشتاق احمد ٹریڈرز", "Al-Rehman Steel Mill" -> "الرحمان اسٹیل مل", "Bilal Iron Store" -> "بلال آئرن اسٹور", "Ittefaq Mill" -> "اتفاق مل", "Zulfiqar" -> "ذوالفقار"). Never invent awkward phonetic spellings.',
        '2. Pakistani scrap & steel mandi terms — ALWAYS use authentic Urdu trade names:',
        '   - "AQT" or "Arhat Qainchi Tok" -> "آڑھت قینچی ٹوک"',
        '   - "AT" or "Arhat Tok" -> "آڑھت ٹوک"',
        '   - "Nigger" or "Naggar" or "Nagar" -> "نگر"',
        '   - "Daig" or "Deg" -> "دیگ"',
        '   - "Bora" -> "بورا"',
        '   - "Chaant" or "Chant" -> "چھانٹ"',
        '   - "Sarya" -> "سریا"',
        '   - "Gardar" or "Gadar" -> "گارڈر"',
        '   - "TR 700 G" -> "ٹی آر 700 جی" (same pattern for 600, 800, 900, 1000)',
        '   - "Heavy" -> "ہیوی", "Light" -> "لائٹ", "ft"/"feet" -> "فٹ", "inch" -> "انچ", "Pcs" -> "عدد", "kg" -> "کلو", "Mann" -> "من"',
        '3. Notes, memos, and descriptions: translate into crisp, grammatically correct Pakistani Urdu (correct gender/number agreement, proper postpositions کا/کی/کے/سے/کو/میں, proper punctuation with no space before ، ۔ :).',
        '4. Preserve all numbers, weights, fractions, dimensions, and codes in ASCII digits (e.g., "1/2" -> "1/2", "6*4" -> "6*4", "20 ft" -> "20 فٹ", "1\\" inch" -> "1 انچ").',
        '5. If input already contains Urdu text, proofread and correct spelling, grammar, and spacing without altering numbers or proper names.',
        '6. Return one JSON object for every input item with exact "source" string and refined "urdu" string.',
      ].join('\n');

      const invoke = async () =>
        ai.models.generateContent({
          model: 'gemini-helium',
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Convert/refine each string into proper, grammatically correct Pakistani Urdu:\n${JSON.stringify(chunk)}`,
                },
              ],
            },
          ],
          config: {
            systemInstruction,
            temperature: 0.1,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  source: { type: Type.STRING },
                  urdu: { type: Type.STRING },
                },
                required: ['source', 'urdu'],
              },
            },
          },
        });

      let response;
      try {
        response = await invoke();
      } catch {
        await new Promise((r) => setTimeout(r, 450));
        response = await invoke();
      }

      const rawJson = (response.text ?? '[]').trim();
      const parsed = JSON.parse(rawJson) as Array<{ source?: string; urdu?: string }>;
      if (Array.isArray(parsed)) {
        for (const row of parsed) {
          const src = String(row?.source ?? '').trim();
          const urdu = String(row?.urdu ?? '').trim();
          if (src && urdu) {
            results[src] = urdu;
          }
        }
      }
    }

    return results;
  }

  async runAiCommand(userCommand: string): Promise<{ reply: string; toolsUsed: CommandTrace[] }> {
    const ai = this.getClient();

    const systemInstruction = [
      `You are an expert AI Khata Assistant managing a SQLite bookkeeping system (currency: Rs). Today's date is ${AccountingSystem.todayIso()}.`,
      'Rules:',
      '1. Always call get_parties before posting if unsure of a party name.',
      '2. When a user records "You Gave" or "You Got" for a person/customer/supplier/investor/expense, use record_party_transaction.',
      '3. You understand English and Roman Urdu accounting commands (e.g., "Talha Mushtaq se 25,000 wasool kiye" or "25,000 ka bijli ka bill cash se pay kiya").',
      '4. Keep replies clear, accurate, and concise (2–3 sentences max) so they sound natural when spoken aloud.',
      '5. Never fabricate entry IDs or balances—always cite exact values returned by your tools.',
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
