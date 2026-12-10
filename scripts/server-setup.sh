#!/usr/bin/env bash
# Run on the server after creating .env (PuTTY / SSH).
# Usage: bash scripts/server-setup.sh
set -euo pipefail

cd "$(dirname "$0")/.."

if [[ ! -f .env ]]; then
  echo "ERROR: .env not found. Create .env in the backend root first."
  exit 1
fi

echo "Installing dependencies..."
npm ci --omit=dev

echo "Creating upload directories..."
mkdir -p uploads/avatars uploads/listings uploads/portfolio uploads/verification

echo "Applying database migrations and seeds..."
npm run deploy:setup

echo "Done. Start the app with: npm start"
echo "Health check: curl -s http://127.0.0.1:\${PORT:-5000}/api/health"