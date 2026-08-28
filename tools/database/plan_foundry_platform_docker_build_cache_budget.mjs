import { mkdir, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import { runBoundedCommand } from "./check_foundry_platform_db_storage_host.mjs";
import {
  buildDockerBuildCacheBudgetPlan,
  normalizeDockerBuilder,
  parseDockerBuildCacheBudgetArgs,
  summarizeDockerBuildCache
} from "./platform_docker_build_cache_budget_contract.mjs";

function printHelp() {
  console.log([
    "Docker BuildKit shared-cache budget planner",
    "",
    "Usage:",
    "  npm run db:storage:build-cache:plan",
    "  npm run db:storage:build-cache:plan -- --max-used-space 60GiB --reserved-space 40GiB",
    "",
    "Behavior:",
    "  Reads the selected Buildx builder and all bounded cache records, then writes a hash-pinned",
    "  LRU budget plan. It never prunes cache, images, containers, or volumes.",
    "",
    "Options:",
    "  --builder NAME          Builder to inspect; defaults to the current builder.",
    "  --max-used-space SIZE   Target maximum cache size (default 60GiB).",
    "  --reserved-space SIZE   Cache space protected from pruning (default 40GiB).",
    "  --min-free-space SIZE   Builder-disk free-space target (default 300GiB).",
    "  --output-dir PATH       Artifact directory below the repository root.",
    "  --no-write              Print without writing an artifact."
  ].join("\n"));
}

function parseJsonLines(output, maximum) {
  const rows = [];
  for (const line of String(output ?? "").split(/\r?\n/u).filter(Boolean)) {
    if (rows.length >= maximum) throw new Error(`Docker JSON inventory exceeds ${maximum} records`);
    rows.push(JSON.parse(line));
  }
  return rows;
}

async function checked(runCommand, args, maximumBytes = 16 * 1024 * 1024) {
  const result = await runCommand("docker", args, { timeoutMs: 30_000, maxOutputBytes: maximumBytes });
  if (result.exitCode !== 0 || result.timedOut || result.overflow) {
    throw new Error(`docker ${args.slice(0, 2).join(" ")} failed or exceeded bounded execution`);
  }
  return result.stdout;
}

export async function readDockerBuildCacheBudgetEvidence(options = {}, dependencies = {}) {
  const runCommand = dependencies.runCommand ?? runBoundedCommand;
  const builders = parseJsonLines(await checked(runCommand, ["buildx", "ls", "--format", "{{json .}}"]), 100);
  const builder = normalizeDockerBuilder(builders, options.builder);
  const records = parseJsonLines(await checked(runCommand, [
    "buildx", "du", "--builder", builder.name, "--format", "json"
  ]), 5000);
  return { builder, cache: summarizeDockerBuildCache(records) };
}

function insideRoot(root, path) {
  const rel = relative(root, path);
  return rel && !rel.startsWith("..") && resolve(root, rel) === path;
}

async function writeArtifact(root, outputDir, plan) {
  const resolvedOutputDir = resolve(root, outputDir);
  if (!insideRoot(root, resolvedOutputDir)) throw new Error("outputDir must resolve below the repository root");
  await mkdir(resolvedOutputDir, { recursive: true });
  const timestamp = plan.generatedAt.replace(/[:.]/gu, "-");
  const reportPath = join(resolvedOutputDir, `${timestamp}-docker-build-cache-budget-plan.json`);
  const latestPath = join(resolvedOutputDir, "latest.json");
  const payload = `${JSON.stringify(plan, null, 2)}\n`;
  await writeFile(reportPath, payload, { flag: "wx", mode: 0o600 });
  await writeFile(latestPath, payload, { mode: 0o600 });
  return { outputDir: resolvedOutputDir, reportPath, latestPath };
}

export async function runDockerBuildCacheBudgetPlan(options, dependencies = {}) {
  const root = resolve(dependencies.root ?? resolveRepoRoot(process.cwd()));
  const evidence = await readDockerBuildCacheBudgetEvidence(options, dependencies);
  const checkedAt = new Date(dependencies.now?.() ?? new Date()).toISOString();
  const plan = buildDockerBuildCacheBudgetPlan({
    ...evidence,
    checkedAt,
    budget: options
  });
  const artifacts = options.writeArtifacts === false ? undefined : await writeArtifact(
    root,
    options.outputDir ?? "artifacts/docker-build-cache-budget-plans",
    plan
  );
  return { ...plan, artifacts };
}

async function main() {
  const options = parseDockerBuildCacheBudgetArgs(process.argv.slice(2));
  if (options.help) return printHelp();
  console.log(JSON.stringify(await runDockerBuildCacheBudgetPlan(options), null, 2));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
