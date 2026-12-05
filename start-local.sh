#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"

if [ ! -d "node_modules" ]; then
  echo "Installing dependencies for first time..."
  npm install
fi

if [ ! -f "dist/index.html" ]; then
  echo "Building app for local production hosting..."
  npm run build
fi

echo ""
echo "Starting LedgerVoice Khata on http://localhost:3000"
echo "Database file: $(pwd)/accounting.db"
echo "Press Ctrl+C to stop the server."
echo ""

npm start
