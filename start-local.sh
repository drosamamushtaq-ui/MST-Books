#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"

if [ ! -d "node_modules" ]; then
  echo "Installing dependencies for first time..."
  npm install
fi

if [ ! -f "dist/server.mjs" ]; then
  echo "Building app and server bundle for local hosting..."
  npm run build
fi

echo ""
echo "Starting LedgerVoice Khata on http://localhost:3000"
echo "Database file: $(pwd)/accounting.db"
echo "Press Ctrl+C to stop the server."
echo ""

NODE_ENV=production node dist/server.mjs
