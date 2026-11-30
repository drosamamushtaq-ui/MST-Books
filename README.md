# LedgerVoice Khata

Full-stack double-entry Khata accounting app with Party Khata, New Entry vouchers, Sale & Purchase Bill Book (in kg / Mann with Urdu PDF & print), Stock Book, Cashbook, Staff Payroll, and Financial Reports.

## Running Locally

Because this app uses an Express backend and a SQLite (`sql.js`) database (`accounting.db`), opening `index.html` directly via `file://` will not load the app. Run it with Node.js:

1. Install **Node.js v20+**
2. Install dependencies:
   ```bash
   npm install
   ```
3. (Optional) Copy `.env.example` to `.env` and add `GEMINI_API_KEY` if you want Gemini AI voice/image features. Offline mode and all Khata/Bill features work without an API key.
4. Start the app:
   ```bash
   npm run dev
   ```
5. Open **http://localhost:3000** in your browser.
