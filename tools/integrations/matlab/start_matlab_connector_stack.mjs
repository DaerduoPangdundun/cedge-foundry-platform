#!/usr/bin/env node
import { spawn } from "node:child_process";
import {
  bridgeServerEnv,
  parseArgs,
  REPO_ROOT,
  resolvePython,
  stopServer,
  TSX,
  waitForUrl
} from "./matlab_smoke_helpers.mjs";

const args = parseArgs(process.argv.slice(2));
const host = args.host ?? process.env.MATLAB_CONNECTOR_STACK_HOST ?? "127.0.0.1";
const python = resolvePython(args.python);
const pythonPort = String(args.port ?? process.env.MATLAB_BRIDGE_PORT ?? "8765");
const connectorPort = String(args["connector-port"] ?? process.env.MATLAB_CONNECTOR_SERVICE_PORT ?? "8875");
const children = [];
let stopping = false;

const pythonServer = spawn(python, [
  "-m",
  "apps.connectors.python.matlab_bridge.server",
  "--host",
  host,
  "--port",
  pythonPort
], {
  cwd: REPO_ROOT,
  env: bridgeServerEnv(args, "foundry-matlab-connector-stack"),
  windowsHide: true,
  stdio: ["ignore", "pipe", "pipe"]
});
children.push({ label: "MATLAB Python bridge", process: pythonServer });
watchChild("MATLAB Python bridge", pythonServer);

const bridgeUrl = await waitForUrl(
  pythonServer,
  /MATLAB Python bridge listening on (http:\/\/[^\s]+)/,
  "MATLAB Python bridge",
  args.timeoutMs
);

if (!bridgeUrl) {
  stopAll();
  process.exit(1);
}

const connectorServer = spawn(process.execPath, [
  TSX,
  "apps/connectors/src/vendors/matlab/server.ts"
], {
  cwd: REPO_ROOT,
  env: {
    ...process.env,
    MATLAB_PYTHON_BRIDGE_URL: bridgeUrl,
    MATLAB_CONNECTOR_SERVICE_HOST: host,
    MATLAB_CONNECTOR_SERVICE_PORT: connectorPort
  },
  windowsHide: true,
  stdio: ["ignore", "pipe", "pipe"]
});
children.push({ label: "MATLAB connector service", process: connectorServer });
watchChild("MATLAB connector service", connectorServer);

const connectorUrl = await waitForUrl(
  connectorServer,
  /MATLAB connector service listening on (http:\/\/[^\s]+)/,
  "MATLAB connector service",
  args.timeoutMs
);

if (!connectorUrl) {
  stopAll();
  process.exit(1);
}

console.log("");
console.log("[matlab-connector-stack] ready");
console.log(`[matlab-connector-stack] Python bridge: ${bridgeUrl}`);
console.log(`[matlab-connector-stack] Connector service: ${connectorUrl}`);
console.log(`[matlab-connector-stack] PowerShell API env: $env:MATLAB_CONNECTOR_SERVICE_URL = "${connectorUrl}"`);
console.log(`[matlab-connector-stack] POSIX API env: export MATLAB_CONNECTOR_SERVICE_URL="${connectorUrl}"`);
console.log("[matlab-connector-stack] Press Ctrl+C to stop.");

await waitUntilStopped();

function watchChild(label, child) {
  child.on("exit", (code, signal) => {
    if (stopping) return;
    console.error(`[matlab-connector-stack] ${label} exited: ${signal ?? code ?? "unknown"}`);
    stopAll();
    process.exit(code ?? 1);
  });
  child.on("error", (error) => {
    if (stopping) return;
    console.error(`[matlab-connector-stack] ${label} failed: ${error.message}`);
    stopAll();
    process.exit(1);
  });
}

function stopAll() {
  if (stopping) return;
  stopping = true;
  for (const child of [...children].reverse()) {
    stopServer(child.process);
  }
}

function waitUntilStopped() {
  return new Promise((resolve) => {
    const stop = () => {
      stopAll();
      resolve();
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  });
}
