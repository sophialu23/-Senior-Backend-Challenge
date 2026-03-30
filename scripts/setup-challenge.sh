#!/usr/bin/env bash
set -euo pipefail

echo "🚀 Setting up Senior Backend Challenge..."
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT/apps/worker-service"
pnpm exec playwright install chromium
echo "✅ Setup complete! (Playwright Chromium installed)"
echo "   Next: pnpm install && docker compose up -d"
