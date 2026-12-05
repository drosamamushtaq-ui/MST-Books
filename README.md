# LedgerVoice Khata

Full-stack double-entry Khata accounting app with Party Khata, New Entry vouchers, Sale & Purchase Bill Book (in kg / Mann with Urdu PDF & print), Stock Book, Cashbook, and Monthly Profit & Loss reports.

## Hosting Locally Permanently via NSSM (Windows Service)

Running `npm.cmd` or `server.ts` directly inside NSSM often fails when NSSM starts in `C:\Windows\System32` or on Node versions that do not execute `.ts` files directly. Follow these steps (or run `install-nssm-service.bat` as Administrator):

### Option A — Automatic Setup
1. Install **Node.js LTS (v20 or v22+)** from [nodejs.org](https://nodejs.org/).
2. Put `nssm.exe` in your Windows `PATH` or copy `nssm.exe` into this app folder.
3. Close any running `npm run dev` window (so port `3000` is free).
4. Right-click **`install-nssm-service.bat`** and choose **Run as administrator**.
5. Open **http://localhost:3000** in your browser.

### Option B — Manual NSSM GUI Setup (`nssm install LedgerVoiceKhata`)
1. First open a terminal inside this folder and build the standalone JavaScript server bundle:
   ```bash
   npm install
   npm run build
   ```
   This builds `dist\index.html` and `dist\server.mjs` (pure Node.js JavaScript—works on Node 18, 20, 22, and 24).
2. Run **`nssm install LedgerVoiceKhata`** as Administrator and configure:
   - **Path:** `C:\Program Files\nodejs\node.exe` *(check with `where node`)*
   - **Startup directory:** `C:\path\to\your-khata-folder` *(the folder containing `package.json` and `accounting.db`)*
   - **Arguments:** `dist\server.mjs`
   - **Environment tab -> Environment variables:**
     ```
     NODE_ENV=production
     PORT=3000
     ```
   - **I/O tab (recommended):** set Output/Error to `C:\path\to\your-khata-folder\logs\service-out.log` and `service-err.log`.
3. Run `nssm start LedgerVoiceKhata` (make sure `npm run dev` is NOT already using port 3000).
4. Open **http://localhost:3000**.

## Quick Single-Window Local Launch (Without NSSM)
- **Windows:** Double-click `start-local.bat` (or run `npm run build` then `npm run start:prod`).
- **macOS / Linux:** Run `./start-local.sh`.

## Back Up Your Data & Phone Access
- All accounting data is stored permanently in **`accounting.db`** in this folder. Copy `accounting.db` periodically to Google Drive or a USB drive.
- Phones on the same Wi-Fi can access `http://<your-pc-ip>:3000` (allow Node.js / port `3000` in Windows Firewall if prompted).
