#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import { resolve } from "node:path";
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
const bridgeUrl = args.url ?? process.env.MATLAB_SMOKE_PYTHON_BRIDGE_URL;

if (bridgeUrl) {
  process.exitCode = runConnectorSmoke(bridgeUrl);
} else {
  process.exitCode = await runTransientBridgeE2eSmoke();
}

async function runTransientBridgeE2eSmoke() {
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
    env: bridgeServerEnv(args, "foundry-matlab-e2e-smoke"),
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"]
  });

  const url = await waitForUrl(
    server,
    /MATLAB Python bridge listening on (http:\/\/[^\s]+)/,
    "MATLAB Python bridge",
    args.timeoutMs
  );
  if (!url) {
    stopServer(server);
    return 1;
  }
  try {
    return runConnectorSmoke(url);
  } finally {
    stopServer(server);
  }
}

function runConnectorSmoke(url) {
  const result = spawnSync(process.execPath, [
    resolve(REPO_ROOT, "tools/integrations/matlab/run_matlab_connector_smoke.mjs"),
    "--python-bridge-url",
    url,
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
