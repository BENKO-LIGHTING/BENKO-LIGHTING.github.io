#!/usr/bin/env bash
# Catalog in / out, then clearance quantities (when the clearance keys are set). Used by the stock workflow.
set -euo pipefail
node scripts/sync-stock.mjs
if [ -z "${BK_KEY:-}" ] || [ -z "${BK_CKEY:-}" ]; then echo "::warning::clearance skipped: add the BK_KEY and BK_CKEY secrets"; exit 0; fi
node scripts/sync-clearance.mjs
