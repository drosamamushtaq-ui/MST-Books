# LedgerVoice Khata

Full-stack double-entry Khata accounting app with Party Khata, New Entry vouchers, Sale & Purchase Bill Book (in kg / Mann with Urdu PDF & print), Stock Book, Cashbook, and Monthly Profit & Loss reports.

## Hosting Locally Permanently (Windows / macOS / Linux)

Because this app uses a Node.js/Express backend and stores all your accounting records permanently in `accounting.db` in this folder, do **not** open `index.html` directly. Run it locally as a permanent Node server:

### 1. Prerequisites
- Install **Node.js v22 LTS or newer** from [nodejs.org](https://nodejs.org/).

### 2. First-Time Setup
Open a terminal inside the extracted project folder and run:
```bash
npm install
npm run build
```
*(Optional)* Copy `.env.example` to `.env` and add `GEMINI_API_KEY` if you want AI voice/image extraction. All Khata, Party, Bill Book, Stock Book, Cashbook, and Monthly Profit & Loss features work offline without an API key.

### 3. Start the App
- **Windows:** Double-click `start-local.bat`, or run `npm start` in terminal.
- **macOS / Linux:** Run `./start-local.sh`, or run `npm start` in terminal.
- Open **http://localhost:3000** in Chrome or Edge (you can also click **Install App** to add it as a desktop/mobile shortcut).

### 4. Keep It Running Permanently in the Background (Auto-Start on Boot)
To keep the server running permanently without keeping a terminal window open:
```bash
npm install -g pm2
pm2 start "npm start" --name khata-app
pm2 save
```
- On **macOS / Linux**, run `pm2 startup` and follow the printed command so it starts automatically whenever your computer boots.
- On **Windows**, you can use [Task Scheduler](https://learn.microsoft.com/en-us/windows/win32/taskschd/task-scheduler-start-page) or `pm2-windows-startup` to run `start-local.bat` automatically at login.

### 5. Use From Phone / Other Devices on Same Wi-Fi
Find your computer's local IP address (e.g. `192.168.1.50`) using `ipconfig` (Windows) or `ifconfig` (macOS/Linux), then open **`http://192.168.1.50:3000`** on your phone on the same Wi-Fi network.

### 6. Back Up Your Data
All data is stored in **`accounting.db`** inside this project folder. Copy `accounting.db` periodically to Google Drive, USB, or another folder for permanent safekeeping.
