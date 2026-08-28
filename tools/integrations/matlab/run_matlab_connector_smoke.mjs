#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const cliArgs = process.argv.slice(2);
const smokeArgs = [...cliArgs];

appendOptionFromEnv(smokeArgs, "--variable", "MATLAB_SMOKE_VARIABLE");
appendOptionFromEnv(smokeArgs, "--limit", "MATLAB_SMOKE_LIMIT");
appendOptionFromEnv(smokeArgs, "--python-bridge-url", "MATLAB_SMOKE_PYTHON_BRIDGE_URL");

if (!smokeArgs.includes("--assume-running") && truthy(process.env.MATLAB_SMOKE_ASSUME_RUNNING)) {
  smokeArgs.push("--assume-running");
}

const result = spawnSync(process.execPath, [
  resolve(REPO_ROOT, "node_modules/tsx/dist/cli.mjs"),
  "apps/connectors/src/vendors/matlab/smoke.ts",
  ...smokeArgs
], {
  cwd: REPO_ROOT,
  env: process.env,
  stdio: "inherit",
  windowsHide: true
});

if (result.error) {
  console.error(result.error.message);
  process.exitCode = 1;
} else {
  process.exitCode = result.status ?? 1;
}

function appendOptionFromEnv(args, flag, envName) {
  if (args.includes(flag)) return;
  const value = process.env[envName]?.trim();
  if (value) args.push(flag, value);
}

function truthy(value) {
  return /^(1|true|yes|on)$/i.test(value ?? "");
}
