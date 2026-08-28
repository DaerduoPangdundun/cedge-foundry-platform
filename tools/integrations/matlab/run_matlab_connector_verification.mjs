#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const TSX = resolve(REPO_ROOT, "node_modules/tsx/dist/cli.mjs");
const args = parseArgs(process.argv.slice(2));
const npmCli = process.env.npm_execpath;

const gates = [
  {
    name: "api MATLAB connector/plugin tests",
    command: process.execPath,
    args: [
      TSX,
      "--test",
      "apps/api/src/plugins/matlab_connector.test.ts",
      "apps/api/src/data_connection/connectors/matlab/matlab_connector.test.ts",
      "apps/api/src/data_connection/connectors/registry_materialization_service.test.ts",
      "apps/api/src/presets/core/platform_core_runtime_data_connections.test.ts"
    ]
  },
  {
    name: "connector service MATLAB tests",
    command: process.execPath,
    args: [
      TSX,
      "--test",
      "apps/connectors/src/vendors/matlab/service.test.ts",
      "apps/connectors/src/vendors/matlab/server.test.ts",
      "apps/connectors/src/index.test.ts"
    ]
  },
  {
    name: "python bridge unittest",
    command: resolvePython(args.python),
    args: [
      "-m",
      "unittest",
      "apps.connectors.python.matlab_bridge.test_provider",
      "apps.connectors.python.matlab_bridge.test_server"
    ]
  },
  {
    name: "connector service typecheck",
    command: npmCommand(),
    args: npmArgs("--prefix", "apps/connectors", "run", "typecheck")
  },
  {
    name: "MATLAB API e2e smoke",
    command: npmCommand(),
    args: npmArgs(
      "run",
      "smoke:matlab:api-e2e",
      "--",
      "--variable",
      args.variable ?? process.env.MATLAB_SMOKE_VARIABLE ?? "controllerGain",
      "--limit",
      args.limit ?? process.env.MATLAB_SMOKE_LIMIT ?? "2"
    )
  },
  {
    name: "root typecheck",
    command: npmCommand(),
    args: npmArgs("run", "typecheck"),
    optional: args["skip-root-typecheck"] === true
  },
  {
    name: "workspace whitespace check",
    command: "git",
    args: ["diff", "--check"]
  }
].filter((gate) => !gate.optional);

let exitCode = 0;
for (const gate of gates) {
  console.error(`\n[matlab:verify] ${gate.name}`);
  const result = spawnSync(gate.command, gate.args, {
    cwd: REPO_ROOT,
    env: process.env,
    stdio: "inherit",
    windowsHide: true
  });
  if (result.error) {
    console.error(`[matlab:verify] ${gate.name} failed to start: ${result.error.message}`);
    exitCode = 1;
    break;
  }
  if ((result.status ?? 1) !== 0) {
    console.error(`[matlab:verify] ${gate.name} failed with exit code ${result.status ?? 1}.`);
    exitCode = result.status ?? 1;
    break;
  }
}

removePythonCache();
if (exitCode === 0) {
  console.error("\n[matlab:verify] all MATLAB connector gates passed");
}
process.exitCode = exitCode;

function parseArgs(values) {
  const parsed = {};
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (!value.startsWith("--")) continue;
    const key = value.slice(2);
    const next = values[index + 1];
    if (!next || next.startsWith("--")) {
      parsed[key] = true;
    } else {
      parsed[key] = next;
      index += 1;
    }
  }
  return parsed;
}

function npmCommand() {
  return npmCli ? process.execPath : process.platform === "win32" ? "npm.cmd" : "npm";
}

function npmArgs(...values) {
  return npmCli ? [npmCli, ...values] : values;
}

function resolvePython(explicit) {
  if (explicit) return explicit;
  if (process.env.MATLAB_BRIDGE_PYTHON) return process.env.MATLAB_BRIDGE_PYTHON;
  const venvPython = resolve(REPO_ROOT, ".venv-matlab-bridge", "Scripts", "python.exe");
  if (existsSync(venvPython)) return venvPython;
  return process.platform === "win32" ? "python.exe" : "python3";
}

function removePythonCache() {
  const cachePath = resolve(REPO_ROOT, "apps/connectors/python/matlab_bridge/__pycache__");
  try {
    rmSync(cachePath, { recursive: true, force: true });
  } catch (error) {
    console.error(`[matlab:verify] warning: could not remove ${cachePath}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
