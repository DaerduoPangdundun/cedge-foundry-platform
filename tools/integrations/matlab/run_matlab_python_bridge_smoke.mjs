#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import {
  bridgeServerEnv,
  matlabSmokeDefaults,
  parseArgs,
  REPO_ROOT,
  resolvePython,
  stopServer,
  waitForUrl
} from "./matlab_smoke_helpers.mjs";

const args = parseArgs(process.argv.slice(2));
const python = resolvePython(args.python);
const { variableName, limit } = matlabSmokeDefaults(args);
const url = args.url ?? process.env.MATLAB_BRIDGE_SMOKE_URL;

if (url) {
  process.exitCode = runSmoke(url);
} else {
  process.exitCode = await runTransientBridgeSmoke();
}

function runSmoke(baseUrl) {
  const result = spawnSync(python, [
    "-m",
    "apps.connectors.python.matlab_bridge.smoke",
    "--url",
    baseUrl,
    "--variable",
    variableName,
    "--limit",
    String(limit)
  ], {
    cwd: REPO_ROOT,
    env: process.env,
    stdio: "inherit",
    windowsHide: true
  });
  if (result.error) {
    console.error(result.error.message);
    return 1;
  }
  return result.status ?? 1;
}

async function runTransientBridgeSmoke() {
  const host = args.host ?? "127.0.0.1";
  const port = args.port ?? "0";
  const server = spawn(python, [
    "-m",
    "apps.connectors.python.matlab_bridge.server",
    "--host",
    host,
    "--port",
    String(port)
  ], {
    cwd: REPO_ROOT,
    env: bridgeServerEnv(args, "foundry-matlab-python-bridge-smoke"),
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"]
  });

  const serverUrl = await waitForUrl(
    server,
    /MATLAB Python bridge listening on (http:\/\/[^\s]+)/,
    "MATLAB Python bridge",
    args.timeoutMs
  );
  if (!serverUrl) {
    stopServer(server);
    return 1;
  }
  try {
    return runSmoke(serverUrl);
  } finally {
    stopServer(server);
  }
}
