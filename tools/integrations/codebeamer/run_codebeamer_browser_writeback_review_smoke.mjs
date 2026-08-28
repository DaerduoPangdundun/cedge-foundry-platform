#!/usr/bin/env node

process.env.CODEBEAMER_BROWSER_WRITEBACK_MODE = "review";
await import("./run_codebeamer_browser_writeback_smoke.mjs");
