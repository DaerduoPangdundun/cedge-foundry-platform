#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const runtimeRoot = join(repoRoot, ".codex-runtime", "cad-takeoff");
const args = parseArgs(process.argv.slice(2));
const pythonPath = resolve(process.env.CAD_CONNECTOR_PYTHON_PATH ?? join(runtimeRoot, "python", "Scripts", "python.exe"));
const generatorPath = join(repoRoot, "tools", "integrations", "cad-takeoff", "generate_synthetic_cad_corpus.py");
const matrixPath = join(repoRoot, "tools", "integrations", "cad-takeoff", "run_cad_connector_scale_matrix.mjs");
const count = intArg(args.count, 40, 1, 5000);
const dwgCount = intArg(args["dwg-count"], 0, 0, count);
const asciiOnly = flag(args, "ascii") || dwgCount > 0;
const defaultCorpusDir = join(runtimeRoot, "synthetic-scale-corpus");
const corpusDir = resolve(args["corpus-dir"] ?? defaultCorpusDir);
if (!existsSync(pythonPath)) throw new Error(`Synthetic scale corpus requires the CAD venv python: ${pythonPath}`);
if (!existsSync(generatorPath)) throw new Error(`Generator missing: ${generatorPath}`);
if (corpusDir === resolve(defaultCorpusDir)) {
  rmSync(corpusDir, { recursive: true, force: true });
}

console.error(`[cad-scale-synthetic] generating ${count} drawings (${dwgCount} as DWG, ascii=${asciiOnly}) into ${corpusDir}`);
const generatorArgs = [generatorPath, "--count", String(count), "--output-dir", corpusDir];
if (dwgCount > 0) generatorArgs.push("--dwg-count", String(dwgCount));
if (flag(args, "ascii")) generatorArgs.push("--ascii");
const generation = spawnSync(pythonPath, generatorArgs, { stdio: ["ignore", "inherit", "inherit"], cwd: repoRoot });
if (generation.status !== 0) {
  throw new Error(`Corpus generation failed with exit code ${generation.status}.`);
}

console.error(`[cad-scale-synthetic] launching scale matrix`);
const matrixInvocation = [
  matrixPath,
  `--source-root=${corpusDir}`,
  `--artifact-root=${resolve(args["artifact-root"] ?? join(runtimeRoot, "scale-reports", "artifacts-synthetic-ci"))}`,
  ...passthroughArgs()
];
const result = spawnSync(process.execPath, matrixInvocation, { stdio: "inherit", cwd: repoRoot });
process.exitCode = result.status ?? 1;

function passthroughArgs() {
  const separator = process.argv.indexOf("--");
  if (separator < 0) return [];
  return process.argv.slice(separator + 1).filter((token) => token.length > 0);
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
