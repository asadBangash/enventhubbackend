#!/usr/bin/env bash
# Run on the server after creating .env (PuTTY / SSH).
# Usage: bash scripts/server-setup.sh
set -euo pipefail

cd "$(dirname "$0")/.."

if [[ ! -f .env ]]; then
  echo "ERROR: .env not found. Create .env in the backend root first."
  exit 1
fi

NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [[ "${NODE_MAJOR}" -ge 22 ]]; then
  echo "WARNING: Node $(node -v) detected. Use Node 20 LTS in hPanel if Prisma seed panics."
fi

echo "Installing dependencies..."
if [[ -f package-lock.json ]]; then
  npm ci --omit=dev
else
  echo "No package-lock.json — using npm install (run git pull to get the lockfile)."
  npm install --omit=dev
fi

echo "Creating upload directories..."
mkdir -p uploads/avatars uploads/listings uploads/portfolio uploads/verification

echo "Applying database migrations..."
npx prisma migrate deploy

echo "Regenerating Prisma Client for this server..."
npx prisma generate

echo "Seeding database (categories, admin, demo)..."
npx prisma db seed
node prisma/seed-demo.js

echo "Done. Start the app with: npm start"
echo "Health check: curl -s http://127.0.0.1:\${PORT:-5000}/api/health"