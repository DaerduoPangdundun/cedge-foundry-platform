#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const runtimeRoot = join(repoRoot, ".codex-runtime", "cad-takeoff");
const args = parseArgs(process.argv.slice(2));
const roots = (args.roots ?? "scale-reports,scale-probe-c8,scale-probe-c12,scale-dwg,mega-reports")
  .split(",")
  .map((entry) => entry.trim())
  .filter(Boolean);
const outPath = args.out ? resolve(args.out) : null;

const reports = [];
for (const root of roots) {
  const dir = join(runtimeRoot, root);
  if (!existsSync(dir)) continue;
  collectReports(dir, reports);
}
reports.sort((left, right) => left.generatedAt.localeCompare(right.generatedAt));

if (reports.length === 0) {
  console.error("no cad scale reports found");
  process.exit(1);
}

const rows = reports.map((report) => {
  const minutes = report.aggregate.wallMs / 60_000;
  return {
    generatedAt: report.generatedAt,
    label: report.label,
    selected: report.aggregate.selected,
    completed: report.aggregate.completed,
    failed: report.aggregate.failed,
    skipped: report.aggregate.skipped,
    totalRows: report.aggregate.totalRows,
    verifiedArtifacts: report.aggregate.totalArtifactsVerified ?? 0,
    wallMs: report.aggregate.wallMs,
    rowsPerMinute: minutes > 0 ? Math.round(report.aggregate.totalRows / minutes) : 0,
    concurrency: report.config?.concurrency ?? null,
    ok: report.ok === true
  };
});

const widths = {
  generatedAt: 20,
  label: Math.max(5, ...rows.map((row) => row.label.length)),
  selected: 8,
  pass: 11,
  totalRows: 9,
  artifacts: 9,
  wallS: 7,
  rowsPerMin: 10,
  conc: 5,
  ok: 4
};
const header = [
  "generatedAt".padEnd(widths.generatedAt),
  "corpus".padEnd(widths.label),
  "selected".padStart(widths.selected),
  "pass/fail".padStart(widths.pass),
  "rows".padStart(widths.totalRows),
  "artifacts".padStart(widths.artifacts),
  "wall_s".padStart(widths.wallS),
  "rows/min".padStart(widths.rowsPerMin),
  "conc".padStart(widths.conc),
  "ok".padStart(widths.ok)
].join(" ");
console.log(header);
for (const row of rows) {
  console.log([
    row.generatedAt.slice(0, 19).replace("T", " "),
    row.label.padEnd(widths.label),
    String(row.selected).padStart(widths.selected),
    `${row.completed}/${row.failed}`.padStart(widths.pass),
    String(row.totalRows).padStart(widths.totalRows),
    String(row.verifiedArtifacts).padStart(widths.artifacts),
    (row.wallMs / 1000).toFixed(1).padStart(widths.wallS),
    String(row.rowsPerMinute).padStart(widths.rowsPerMin),
    String(row.concurrency ?? "-").padStart(widths.conc),
    (row.ok ? "yes" : "NO").padStart(widths.ok)
  ].join(" "));
}

if (outPath) {
  writeFileSync(outPath, `${JSON.stringify({ kind: "cad_takeoff_scale_trend", generatedAt: new Date().toISOString(), runs: rows }, null, 2)}\n`);
  console.error(`trend written: ${outPath}`);
}

function collectReports(dir, sink) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (entry.name === "service-logs" || entry.name === "artifacts") continue;
      collectReports(join(dir, entry.name), sink);
      continue;
    }
    if (!entry.name.endsWith("-scale-report.json")) continue;
    try {
      const raw = JSON.parse(readFileSync(join(dir, entry.name), "utf8"));
      if (raw?.kind !== "cad_takeoff_scale_matrix") continue;
      sink.push({ ...raw, label: dir.split(/[\\/]/).pop() });
    } catch {
      // skip unreadable reports
    }
  }
}

function parseArgs(argv) {
  const parsed = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) continue;
    const eq = token.indexOf("=");
    if (eq > 2) {
      parsed[token.slice(2, eq)] = token.slice(eq + 1);
      continue;
    }
    const next = argv[index + 1];
    if (next !== undefined && !next.startsWith("--")) {
      parsed[token.slice(2)] = next;
      index += 1;
    } else {
      parsed[token.slice(2)] = "true";
    }
  }
  return parsed;
}
