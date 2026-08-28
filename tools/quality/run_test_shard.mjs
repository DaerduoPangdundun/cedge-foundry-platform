import { spawn } from "node:child_process";
import { globSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const DEFAULT_MAX_WORKERS = 4;
const MAX_WORKERS_CEILING = 16;
const MAX_TEST_INVOCATION_ARGUMENT_CHARACTERS = 20_000;

export function parseTestShard(value = "1/1") {
  const match = /^(\d+)\/(\d+)$/u.exec(String(value).trim());
  if (!match) throw new Error("test shard must use the form <index>/<total>");
  const index = Number(match[1]);
  const total = Number(match[2]);
  if (!Number.isInteger(index) || !Number.isInteger(total) || index < 1 || total < 1 || index > total) {
    throw new Error("test shard index and total must be positive integers with index <= total");
  }
  return `${index}/${total}`;
}

export function parseTestMaxWorkers(value = String(DEFAULT_MAX_WORKERS)) {
  const workers = Number(value);
  if (!Number.isInteger(workers) || workers < 1 || workers > MAX_WORKERS_CEILING) {
    throw new Error(`test max workers must be an integer between 1 and ${MAX_WORKERS_CEILING}`);
  }
  return workers;
}

export function buildTestShardCommand({ suite, shard = "1/1", maxWorkers = DEFAULT_MAX_WORKERS }) {
  const normalizedShard = parseTestShard(shard);
  const normalizedWorkers = parseTestMaxWorkers(maxWorkers);
  if (suite === "api") {
    return buildApiTestShardCommands(normalizedShard, normalizedWorkers)[0];
  }
  if (suite === "frontend") {
    return {
      command: process.execPath,
      args: [
        resolve(workspaceRoot, "node_modules", "vitest", "vitest.mjs"),
        "run",
        "--config",
        resolve(workspaceRoot, "vitest.config.ts"),
        `--maxWorkers=${normalizedWorkers}`,
        `--shard=${normalizedShard}`,
        "apps/foundry-web/src"
      ]
    };
  }
  throw new Error("test suite must be api or frontend");
}

export function buildApiTestShardCommands(shard = "1/1", maxWorkers = DEFAULT_MAX_WORKERS) {
  const normalizedShard = parseTestShard(shard);
  const normalizedWorkers = parseTestMaxWorkers(maxWorkers);
  const [index, total] = normalizedShard.split("/").map(Number);
  const files = globSync("apps/api/src/**/*.test.ts", { cwd: workspaceRoot }).sort();
  const vitestFiles = files.filter((file) => /from\s+["']vitest["']/u.test(readFileSync(resolve(workspaceRoot, file), "utf8")));
  const nodeFiles = files.filter((file) => !vitestFiles.includes(file));
  const selectShard = (candidates) => candidates.filter((_file, position) => position % total === index - 1);
  const commands = [];
  const selectedNodeFiles = selectShard(nodeFiles);
  if (selectedNodeFiles.length > 0) {
    const baseArgs = [
      resolve(workspaceRoot, "node_modules", "tsx", "dist", "cli.mjs"),
      `--import=${pathToFileURL(resolve(workspaceRoot, "apps", "api", "src", "test", "platform_test_tenant_preload.ts")).href}`,
      "--test",
      "--test-shard=1/1",
      `--test-concurrency=${normalizedWorkers}`
    ];
    for (const batch of boundedArgumentBatches(baseArgs, selectedNodeFiles)) {
      commands.push({
        command: process.execPath,
        env: { FOUNDRY_TEST_TENANT_PRELOAD: "enabled" },
        args: [...baseArgs, ...batch]
      });
    }
  }
  const selectedVitestFiles = selectShard(vitestFiles);
  if (selectedVitestFiles.length > 0) {
    const baseArgs = [
      resolve(workspaceRoot, "node_modules", "vitest", "vitest.mjs"),
      "run",
      "--config",
      resolve(workspaceRoot, "vitest.config.ts"),
      `--maxWorkers=${normalizedWorkers}`
    ];
    for (const batch of boundedArgumentBatches(baseArgs, selectedVitestFiles)) {
      commands.push({ command: process.execPath, args: [...baseArgs, ...batch] });
    }
  }
  return commands;
}

function boundedArgumentBatches(baseArgs, files) {
  const baseLength = baseArgs.reduce((total, argument) => total + argument.length + 3, 0);
  const batches = [];
  let batch = [];
  let length = baseLength;
  for (const file of files) {
    const argumentLength = file.length + 3;
    if (batch.length > 0 && length + argumentLength > MAX_TEST_INVOCATION_ARGUMENT_CHARACTERS) {
      batches.push(batch);
      batch = [];
      length = baseLength;
    }
    batch.push(file);
    length += argumentLength;
  }
  if (batch.length > 0) batches.push(batch);
  return batches;
}

function argumentValue(args, name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

async function main() {
  const suite = argumentValue(process.argv.slice(2), "--suite");
  const shard = argumentValue(process.argv.slice(2), "--shard") ?? process.env.FOUNDRY_TEST_SHARD ?? "1/1";
  const maxWorkers = argumentValue(process.argv.slice(2), "--max-workers")
    ?? process.env.FOUNDRY_TEST_MAX_WORKERS
    ?? String(DEFAULT_MAX_WORKERS);
  const invocations = suite === "api"
    ? buildApiTestShardCommands(shard, maxWorkers)
    : [buildTestShardCommand({ suite, shard, maxWorkers })];
  for (const invocation of invocations) {
    const code = await spawnTestInvocation(invocation);
    if (code !== 0) {
      process.exitCode = code;
      return;
    }
  }
}

function spawnTestInvocation(invocation) {
  return new Promise((resolveExit) => {
  const child = spawn(invocation.command, invocation.args, {
    cwd: workspaceRoot,
    env: { ...process.env, ...invocation.env },
    stdio: "inherit",
    windowsHide: true
  });
  child.on("error", (error) => {
    console.error(error instanceof Error ? error.message : String(error));
    resolveExit(1);
  });
  child.on("exit", (code, signal) => {
    if (signal) console.error(`test shard terminated by ${signal}`);
    resolveExit(typeof code === "number" ? code : 1);
  });
  });
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  await main();
}
