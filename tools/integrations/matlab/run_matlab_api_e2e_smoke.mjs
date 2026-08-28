#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import {
  bridgeServerEnv,
  matlabSmokeDefaults,
  parseArgs,
  REPO_ROOT,
  resolvePython,
  stopServer,
  TSX,
  waitForUrl
} from "./matlab_smoke_helpers.mjs";

const args = parseArgs(process.argv.slice(2));
const python = resolvePython(args.python);
const { variableName, limit } = matlabSmokeDefaults(args);

const pythonBridgeUrl = args["python-bridge-url"] ?? process.env.MATLAB_PYTHON_BRIDGE_URL;
const connectorServiceUrl = args["connector-service-url"] ?? process.env.MATLAB_CONNECTOR_SERVICE_URL;

if (connectorServiceUrl) {
  process.exitCode = runApiAdapterSmoke(connectorServiceUrl);
} else if (pythonBridgeUrl) {
  process.exitCode = await runTransientConnectorServiceSmoke(pythonBridgeUrl);
} else {
  process.exitCode = await runTransientFullStackSmoke();
}

async function runTransientFullStackSmoke() {
  const pythonServer = spawn(python, [
    "-m",
    "apps.connectors.python.matlab_bridge.server",
    "--host",
    args.host ?? "127.0.0.1",
    "--port",
    String(args.port ?? "0")
  ], {
    cwd: REPO_ROOT,
    env: bridgeServerEnv(args, "foundry-matlab-api-e2e-smoke"),
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"]
  });
  const bridgeUrl = await waitForUrl(
    pythonServer,
    /MATLAB Python bridge listening on (http:\/\/[^\s]+)/,
    "MATLAB Python bridge",
    args.timeoutMs
  );
  if (!bridgeUrl) {
    stopServer(pythonServer);
    return 1;
  }
  try {
    return await runTransientConnectorServiceSmoke(bridgeUrl);
  } finally {
    stopServer(pythonServer);
  }
}

async function runTransientConnectorServiceSmoke(bridgeUrl) {
  const connectorServer = spawn(process.execPath, [
    TSX,
    "apps/connectors/src/vendors/matlab/server.ts"
  ], {
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      MATLAB_PYTHON_BRIDGE_URL: bridgeUrl,
      MATLAB_CONNECTOR_SERVICE_HOST: args.host ?? "127.0.0.1",
      MATLAB_CONNECTOR_SERVICE_PORT: String(args["connector-port"] ?? "0")
    },
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"]
  });
  const serviceUrl = await waitForUrl(
    connectorServer,
    /MATLAB connector service listening on (http:\/\/[^\s]+)/,
    "MATLAB connector service",
    args.timeoutMs
  );
  if (!serviceUrl) {
    stopServer(connectorServer);
    return 1;
  }
  try {
    return runApiAdapterSmoke(serviceUrl);
  } finally {
    stopServer(connectorServer);
  }
}

function runApiAdapterSmoke(serviceUrl) {
  const smokeArgs = [
    TSX,
    "tools/integrations/matlab/run_matlab_api_adapter_smoke.ts",
    "--variable",
    variableName,
    "--limit",
    String(limit)
  ];
  if (args["live-writeback"]) smokeArgs.push("--live-writeback");
  if (args["complex-compute"]) smokeArgs.push("--complex-compute");
  if (args["complex-size"]) smokeArgs.push("--complex-size", String(args["complex-size"]));
  if (args["complex-matrix-size"]) smokeArgs.push("--complex-matrix-size", String(args["complex-matrix-size"]));
  if (args["linear-system-size"]) smokeArgs.push("--linear-system-size", String(args["linear-system-size"]));
  const result = spawnSync(process.execPath, smokeArgs, {
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      MATLAB_CONNECTOR_SERVICE_URL: serviceUrl
    },
    stdio: "inherit",
    windowsHide: true
  });
  if (result.error) {
    console.error(result.error.message);
    return 1;
  }
  return result.status ?? 1;
}
