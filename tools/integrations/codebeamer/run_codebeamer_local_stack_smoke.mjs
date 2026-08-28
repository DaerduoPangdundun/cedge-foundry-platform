#!/usr/bin/env node

import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);
const root = dirname(dirname(dirname(dirname(scriptPath))));
const connectorCwd = join(root, "apps", "connectors");
const tsxRequire = join(root, "node_modules", "tsx", "dist", "preflight.cjs");
const tsxLoader = `file:///${join(root, "node_modules", "tsx", "dist", "loader.mjs").replace(/\\/g, "/")}`;

const codebeamerBaseUrl = process.env.CODEBEAMER_BASE_URL ?? process.env.CB_BASE_URL ?? "http://127.0.0.1:8080/cb";
const codebeamerApiRoot = process.env.CODEBEAMER_API_ROOT ?? process.env.CB_API_ROOT ?? "/api/v3";
const codebeamerUsername = requiredEnvironment("CODEBEAMER_USERNAME", "CB_USERNAME");
const codebeamerPassword = requiredEnvironment("CODEBEAMER_PASSWORD", "CB_PASSWORD");
const platformUsername = process.env.PLATFORM_SMOKE_USERNAME ?? process.env.PLATFORM_AUTH_DEV_ADMIN_USERNAME ?? "admin";
const platformPassword = requiredEnvironment("PLATFORM_SMOKE_PASSWORD", "PLATFORM_AUTH_DEV_ADMIN_PASSWORD");
const trackerRef = process.env.CODEBEAMER_SMOKE_TRACKER_REF ?? "tracker:3538";
const recordId = process.env.CODEBEAMER_SMOKE_RECORD_ID ?? "1552";
const expectedRevision = process.env.CODEBEAMER_SMOKE_EXPECTED_REVISION ?? "0";

const result = {
  ok: false,
  generatedAt: new Date().toISOString(),
  codebeamerBaseUrl,
  codebeamerApiRoot,
  codebeamerUsername,
  trackerRef,
  recordId,
  checks: {}
};

const children = [];

try {
  const connectorPort = await freePort(Number(process.env.CODEBEAMER_CONNECTOR_SERVICE_PORT) || 8891);
  const apiPort = await freePort(Number(process.env.PLATFORM_API_PORT) || 8811);
  const connectorUrl = `http://127.0.0.1:${connectorPort}`;
  const apiBaseUrl = `http://127.0.0.1:${apiPort}`;
  result.connectorUrl = connectorUrl;
  result.apiBaseUrl = apiBaseUrl;

  result.checks.credentials = await runNodeScript("tools/integrations/codebeamer/probe_codebeamer_credentials.mjs", {
    CODEBEAMER_BASE_URL: codebeamerBaseUrl,
    CODEBEAMER_API_ROOT: codebeamerApiRoot,
    CODEBEAMER_USERNAME: codebeamerUsername,
    CODEBEAMER_PASSWORD: codebeamerPassword
  });
  assert(result.checks.credentials.ok, "Codebeamer credentials are not accepted by the live server");

  const connector = startNodeService({
    name: "codebeamer-connector-service",
    cwd: connectorCwd,
    script: "src/vendors/codebeamer/server.ts",
    env: {
      CODEBEAMER_BASE_URL: codebeamerBaseUrl,
      CODEBEAMER_API_ROOT: codebeamerApiRoot,
      CODEBEAMER_USERNAME: codebeamerUsername,
      CODEBEAMER_PASSWORD: codebeamerPassword,
      CODEBEAMER_CONNECTOR_SERVICE_HOST: "127.0.0.1",
      CODEBEAMER_CONNECTOR_SERVICE_PORT: String(connectorPort)
    }
  });
  children.push(connector);
  await waitForJson(`${connectorUrl}/health`, 30000);

  result.checks.connectorService = await runNodeScript("tools/integrations/codebeamer/run_codebeamer_connector_service_smoke.mjs", {
    CODEBEAMER_CONNECTOR_SERVICE_URL: connectorUrl,
    CODEBEAMER_SMOKE_REQUIRE_READY: "true",
    CODEBEAMER_SMOKE_TRACKER_REF: trackerRef,
    CODEBEAMER_SMOKE_RECORD_ID: recordId,
    CODEBEAMER_SMOKE_EXPECTED_REVISION: expectedRevision
  });
  assert(result.checks.connectorService.ok, "Codebeamer connector service smoke failed");

  const api = startNodeService({
    name: "platform-api",
    cwd: root,
    script: "apps/api/src/server.ts",
    env: {
      PLATFORM_API_PORT: String(apiPort),
      CODEBEAMER_CONNECTOR_SERVICE_URL: connectorUrl,
      PLATFORM_AUTH_DEV_ADMIN_USERNAME: platformUsername,
      PLATFORM_AUTH_DEV_ADMIN_PASSWORD: platformPassword,
      PLATFORM_AUTH_DEV_ADMIN_BYPASS: "true"
    }
  });
  children.push(api);
  await waitForJson(`${apiBaseUrl}/api/auth/status`, 45000);

  result.checks.platformWritebackDryRun = await runNodeScript("tools/integrations/codebeamer/run_codebeamer_platform_writeback_dry_run_smoke.mjs", {
    PLATFORM_API_BASE_URL: apiBaseUrl,
    PLATFORM_SMOKE_USERNAME: platformUsername,
    PLATFORM_SMOKE_PASSWORD: platformPassword,
    CODEBEAMER_SMOKE_TRACKER_REF: trackerRef,
    CODEBEAMER_SMOKE_RECORD_ID: recordId,
    CODEBEAMER_SMOKE_EXPECTED_REVISION: expectedRevision
  });
  assert(result.checks.platformWritebackDryRun.ok, "Platform writeback dry-run smoke failed");

  result.ok = true;
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  result.error = error instanceof Error ? error.message : String(error);
  result.childLogs = Object.fromEntries(children.map((child) => [child.name, child.output()]));
  console.error(JSON.stringify(result, null, 2));
  process.exitCode = 1;
} finally {
  for (const child of children.reverse()) {
    child.stop();
  }
}

function startNodeService(options) {
  const output = [];
  const child = spawn(process.execPath, [
    "--require",
    tsxRequire,
    "--import",
    tsxLoader,
    options.script
  ], {
    cwd: options.cwd,
    env: {
      ...process.env,
      ...options.env
    },
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"]
  });
  child.stdout.on("data", (chunk) => pushOutput(output, chunk));
  child.stderr.on("data", (chunk) => pushOutput(output, chunk));
  return {
    name: options.name,
    stop: () => {
      if (!child.killed && child.exitCode === null) child.kill("SIGTERM");
    },
    output: () => output.slice(-40)
  };
}

async function runNodeScript(script, env) {
  const output = [];
  const child = spawn(process.execPath, [resolve(root, script)], {
    cwd: root,
    env: {
      ...process.env,
      ...env
    },
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"]
  });
  child.stdout.on("data", (chunk) => pushOutput(output, chunk));
  child.stderr.on("data", (chunk) => pushOutput(output, chunk));
  const code = await new Promise((resolveExit) => {
    child.on("exit", (exitCode) => resolveExit(exitCode ?? 1));
    child.on("error", () => resolveExit(1));
  });
  const text = output.join("\n");
  const json = parseLastJson(text);
  return {
    ok: code === 0,
    exitCode: code,
    summary: json ? summarizeScriptResult(json) : undefined,
    output: json ? undefined : output.slice(-40)
  };
}

function summarizeScriptResult(payload) {
  return {
    ok: Boolean(payload.ok),
    checks: payload.checks,
    connectorUrl: payload.connectorUrl,
    apiBaseUrl: payload.apiBaseUrl,
    error: payload.error
  };
}

async function waitForJson(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return await response.json();
      lastError = new Error(`${url} returned HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await sleep(500);
  }
  throw lastError ?? new Error(`${url} did not become ready`);
}

async function freePort(preferred) {
  if (await canListen(preferred)) return preferred;
  return new Promise((resolveFree, rejectFree) => {
    const server = createServer();
    server.once("error", rejectFree);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => {
        if (address && typeof address === "object") resolveFree(address.port);
        else rejectFree(new Error("Could not allocate a free port"));
      });
    });
  });
}

function canListen(port) {
  return new Promise((resolveCanListen) => {
    const server = createServer();
    server.once("error", () => resolveCanListen(false));
    server.listen(port, "127.0.0.1", () => {
      server.close(() => resolveCanListen(true));
    });
  });
}

function parseLastJson(text) {
  const start = text.lastIndexOf("\n{");
  const candidate = start >= 0 ? text.slice(start + 1) : text;
  try {
    return JSON.parse(candidate);
  } catch {
    return undefined;
  }
}

function pushOutput(output, chunk) {
  for (const line of String(chunk).split(/\r?\n/)) {
    if (line.trim()) output.push(line);
  }
  if (output.length > 200) output.splice(0, output.length - 200);
}

function sleep(ms) {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function requiredEnvironment(...names) {
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  throw new Error(`Set one of: ${names.join(", ")}`);
}
