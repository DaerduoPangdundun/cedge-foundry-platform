#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const runtimeRoot = join(repoRoot, ".codex-runtime", "cad-takeoff");
const args = parseArgs(process.argv.slice(2));
const matrixPath = join(repoRoot, "tools", "integrations", "cad-takeoff", "run_cad_connector_scale_matrix.mjs");
const generatorPath = join(repoRoot, "tools", "integrations", "cad-takeoff", "generate_synthetic_cad_corpus.py");
const pythonPath = resolve(process.env.CAD_CONNECTOR_PYTHON_PATH ?? join(runtimeRoot, "python", "Scripts", "python.exe"));
const shards = intArg(args.shards, 3, 1, 16);
const concurrencyPerShard = intArg(args["concurrency-per-shard"], 4, 1, 16);
const count = intArg(args.count, 0, 0, 5000);
const dwgCount = intArg(args["dwg-count"], 0, 0, 5000);
const corpusDir = resolve(args["corpus-dir"] ?? join(runtimeRoot, "mega-corpus"));
const farmDir = resolve(args["farm-dir"] ?? join(runtimeRoot, `scale-farm-${shards}x${concurrencyPerShard}`));
const withSummary = flag(args, "with-summary");
const skipPreflight = !flag(args, "preflight");
const resume = flag(args, "resume");
if (!existsSync(matrixPath)) throw new Error(`Matrix runner missing: ${matrixPath}`);

const regenerating = count > 0;
if (regenerating) {
  if (!existsSync(pythonPath)) throw new Error(`Corpus generation requires the CAD venv python: ${pythonPath}`);
  console.error(`[cad-farm] regenerating ${count} drawings (${dwgCount} DWG) into ${corpusDir}`);
  rmSync(corpusDir, { recursive: true, force: true });
  const generation = spawnSync(pythonPath, [
    generatorPath,
    "--count", String(count),
    "--dwg-count", String(dwgCount),
    ...(dwgCount > 0 ? ["--ascii"] : []),
    "--output-dir", corpusDir
  ], { stdio: ["ignore", "inherit", "inherit"], cwd: repoRoot });
  if (generation.status !== 0) throw new Error(`Corpus generation failed with exit code ${generation.status}.`);
}
if (!existsSync(corpusDir)) throw new Error(`Corpus directory does not exist: ${corpusDir}`);
if (regenerating) rmSync(farmDir, { recursive: true, force: true });

const farmStartedAt = Date.now();
const shardResults = [];
let nextShard = 0;
await Promise.all(Array.from({ length: shards }, () => shardWorker()));
async function shardWorker() {
  while (nextShard < shards) {
    const index = nextShard++;
    const result = runShard(index);
    shardResults.push(result);
    console.error(`[cad-farm] shard ${index + 1}/${shards} finished: ok=${result.report?.ok === true} rows=${result.report?.aggregate?.totalRows ?? 0} wallMs=${result.report?.aggregate?.wallMs ?? "?"}`);
  }
}

const farmWallMs = Date.now() - farmStartedAt;
const reports = shardResults.map((entry) => entry.report).filter(Boolean);
const aggregate = reports.reduce((sums, report) => ({
  selected: sums.selected + report.aggregate.selected,
  completed: sums.completed + report.aggregate.completed,
  failed: sums.failed + report.aggregate.failed,
  totalRows: sums.totalRows + report.aggregate.totalRows,
  verifiedArtifacts: sums.verifiedArtifacts + report.aggregate.totalArtifactsVerified,
  busyMs: sums.busyMs + report.aggregate.wallMs
}), { selected: 0, completed: 0, failed: 0, totalRows: 0, verifiedArtifacts: 0, busyMs: 0 });
const minutes = farmWallMs / 60_000;
const output = {
  kind: "cad_takeoff_scale_farm",
  generatedAt: new Date().toISOString(),
  ok: aggregate.failed === 0 && reports.length === shards,
  config: { corpusDir, farmDir, shards, concurrencyPerShard, totalConcurrency: shards * concurrencyPerShard, withSummary, skipPreflight, resume },
  aggregate: {
    ...aggregate,
    farmWallMs,
    scalingEfficiency: aggregate.busyMs > 0 ? Number((aggregate.busyMs / farmWallMs).toFixed(3)) : null,
    rowsPerMinute: minutes > 0 ? Math.round(aggregate.totalRows / minutes) : 0
  },
  shards: shardResults.map((entry) => ({
    shard: entry.shard,
    ok: entry.report?.ok === true,
    rows: entry.report?.aggregate?.totalRows ?? 0,
    wallMs: entry.report?.aggregate?.wallMs ?? null,
    reportPath: entry.reportPath ?? null,
    ...(entry.error ? { error: entry.error } : {})
  }))
};
const farmReportPath = join(farmDir, `${new Date().toISOString().replace(/[:.]/g, "-")}-farm-report.json`);
writeFileSync(farmReportPath, `${JSON.stringify(output, null, 2)}\n`);
console.error(`[cad-farm] drawings=${aggregate.completed}/${aggregate.selected} failed=${aggregate.failed} rows=${aggregate.totalRows} artifacts=${aggregate.verifiedArtifacts} farmWallMs=${farmWallMs} efficiency=${output.aggregate.scalingEfficiency} rowsPerMin=${output.aggregate.rowsPerMinute}`);
console.log(JSON.stringify(output, null, 2));
if (!output.ok) process.exitCode = 1;

function runShard(index) {
  const shardDir = join(farmDir, `shard-${index + 1}`);
  const invocation = [
    matrixPath,
    `--source-root=${corpusDir}`,
    `--artifact-root=${join(shardDir, "artifacts")}`,
    `--report-dir=${shardDir}`,
    `--shard=${index}/${shards}`,
    `--concurrency=${concurrencyPerShard}`,
    "--timeout-ms=600000"
  ];
  if (withSummary) invocation.push("--with-summary");
  if (skipPreflight) invocation.push("--skip-preflight");
  if (resume) invocation.push("--resume");
  const outcome = spawnSync(process.execPath, invocation, { cwd: repoRoot, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });
  if (outcome.stderr && process.env.CAD_FARM_VERBOSE) process.stderr.write(outcome.stderr.split("\n").slice(-6).join("\n") + "\n");
  let reportPath = null;
  try {
    reportPath = readLatestReport(shardDir);
    return { shard: index, report: JSON.parse(readFileSync(reportPath, "utf8")), reportPath };
  } catch (error) {
    return { shard: index, report: null, reportPath, error: `${String(error)}; exit=${outcome.status}; stderr tail: ${(outcome.stderr ?? "").slice(-400)}` };
  }
}

function readLatestReport(dir) {
  const candidates = readdirSync(dir)
    .filter((name) => name.endsWith("-scale-report.json"))
    .map((name) => join(dir, name));
  if (candidates.length === 0) throw new Error(`no scale report produced under ${dir}`);
  return candidates.sort().at(-1);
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

function flag(options, key) {
  const value = options[key];
  return value === true || /^(1|true|yes)$/i.test(String(value ?? ""));
}

function intArg(value, fallback, minimum, maximum) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(parsed, minimum), maximum);
}
