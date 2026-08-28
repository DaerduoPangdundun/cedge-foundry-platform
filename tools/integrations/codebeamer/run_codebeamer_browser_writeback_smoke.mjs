#!/usr/bin/env node

import { Buffer } from "node:buffer";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const scriptPath = fileURLToPath(import.meta.url);
const root = dirname(dirname(dirname(dirname(scriptPath))));
const connectorCwd = join(root, "apps", "connectors");
const foundryWebCwd = join(root, "apps", "foundry-web");
const tsxRequire = join(root, "node_modules", "tsx", "dist", "preflight.cjs");
const tsxLoader = `file:///${join(root, "node_modules", "tsx", "dist", "loader.mjs").replace(/\\/g, "/")}`;
const viteBin = join(root, "node_modules", "vite", "bin", "vite.js");

const codebeamerBaseUrl = normalizeBaseUrl(process.env.CODEBEAMER_BASE_URL ?? process.env.CB_BASE_URL ?? "http://127.0.0.1:8080/cb");
const codebeamerApiRoot = normalizeApiRoot(process.env.CODEBEAMER_API_ROOT ?? process.env.CB_API_ROOT ?? "/api/v1/v3");
const codebeamerUsername = requiredEnvironment("CODEBEAMER_USERNAME", "CB_USERNAME");
const codebeamerPassword = requiredEnvironment("CODEBEAMER_PASSWORD", "CB_PASSWORD");
const platformUsername = process.env.PLATFORM_SMOKE_USERNAME ?? process.env.PLATFORM_AUTH_DEV_ADMIN_USERNAME ?? "admin";
const platformPassword = requiredEnvironment("PLATFORM_SMOKE_PASSWORD", "PLATFORM_AUTH_DEV_ADMIN_PASSWORD");
const projectId = process.env.CODEBEAMER_SMOKE_PROJECT_ID ?? "demo-manufacturing-ops";
const trackerRef = process.env.CODEBEAMER_SMOKE_TRACKER_REF ?? "tracker:3538";
let sourceId = process.env.CODEBEAMER_SMOKE_SOURCE_ID ?? "";
const workflowMode = normalizeWorkflowMode(process.env.CODEBEAMER_BROWSER_WRITEBACK_MODE ?? "execute");
const liveExecution = workflowMode === "execute";
const confirmed = /^(1|true|yes|on)$/i.test(process.env.CODEBEAMER_LIVE_WRITE_CONFIRM ?? "");
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);

const result = {
  ok: false,
  generatedAt: new Date().toISOString(),
  codebeamerBaseUrl,
  codebeamerApiRoot,
  codebeamerUsername,
  projectId,
  trackerRef,
  sourceId,
  workflowMode,
  confirmed,
  checks: {}
};

const children = [];
let browser;

try {
  assert(!liveExecution || confirmed, "Set CODEBEAMER_LIVE_WRITE_CONFIRM=true to allow this browser smoke to create a live Codebeamer item.");
  const connectorPort = await freePort(Number(process.env.CODEBEAMER_CONNECTOR_SERVICE_PORT) || 8891);
  const apiPort = await freePort(Number(process.env.PLATFORM_API_PORT) || 8811);
  const webPort = await freePort(Number(process.env.PLAYWRIGHT_FOUNDRY_PORT) || 5175);
  const connectorUrl = `http://127.0.0.1:${connectorPort}`;
  const apiBaseUrl = `http://127.0.0.1:${apiPort}`;
  const webBaseUrl = `http://127.0.0.1:${webPort}`;
  result.connectorUrl = connectorUrl;
  result.apiBaseUrl = apiBaseUrl;
  result.webBaseUrl = webBaseUrl;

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
      CODEBEAMER_ENABLE_WRITEBACK: liveExecution ? "true" : "false",
      CODEBEAMER_CONNECTOR_SERVICE_HOST: "127.0.0.1",
      CODEBEAMER_CONNECTOR_SERVICE_PORT: String(connectorPort)
    }
  });
  children.push(connector);
  await waitForJson(`${connectorUrl}/health`, 30000);
  result.checks.connectorReady = await connectorReady(connectorUrl);
  assert(result.checks.connectorReady.ok, "Codebeamer connector service did not report ready");

  const api = startNodeService({
    name: "platform-api",
    cwd: root,
    script: "apps/api/src/server.ts",
    env: {
      PLATFORM_API_PORT: String(apiPort),
      PLATFORM_PERSISTENCE_MODE: "memory",
      PLATFORM_PRESET_ID: "foundry-platform",
      CODEBEAMER_CONNECTOR_SERVICE_URL: connectorUrl,
      PLATFORM_AUTH_DEV_ADMIN_USERNAME: platformUsername,
      PLATFORM_AUTH_DEV_ADMIN_PASSWORD: platformPassword,
      PLATFORM_AUTH_DEV_ADMIN_BYPASS: "true"
    }
  });
  children.push(api);
  await waitForJson(`${apiBaseUrl}/api/v1/auth/status`, 45000);

  const web = startCommandService({
    name: "foundry-web",
    cwd: foundryWebCwd,
    command: process.execPath,
    args: [viteBin, "--host", "127.0.0.1", "--port", String(webPort)],
    env: {
      FOUNDRY_API_PROXY_TARGET: apiBaseUrl,
      PLATFORM_FOUNDRY_API_PROXY_TARGET: apiBaseUrl
    }
  });
  children.push(web);
  await waitForText(`${webBaseUrl}/`, 45000, "html");

  const platform = createPlatformClient(apiBaseUrl);
  await platform.login();
  result.checks.platformLogin = { ok: true, user: platformUsername };

  const itemName = `Codex browser governed write smoke ${stamp}`;
  const planned = await platform.post(withProject("/api/v1/data-connection/writeback"), {
    sourceTypeId: "codebeamer-rest",
    objectRef: trackerRef,
    action: "create",
    dryRun: true,
    justification: `Codex browser governed write smoke ${stamp}`,
    records: [{
      fields: {
        Name: itemName
      }
    }]
  });
  const proposalId = planned.proposal?.proposalId;
  assert(planned.ok, "Browser writeback smoke dry-run failed");
  assert(proposalId, "Browser writeback smoke did not create a proposal");
  result.checks.prepareProposal = {
    ok: true,
    proposalId,
    operationId: planned.operation?.operationId,
    status: planned.proposal?.status
  };

  browser = await chromium.launch({ headless: process.env.CODEBEAMER_BROWSER_HEADLESS !== "false" });
  const context = await browser.newContext({
    baseURL: webBaseUrl,
    viewport: { width: 1440, height: 900 }
  });
  await loginBrowserContext(context, webBaseUrl);
  const page = await context.newPage();
  await page.addInitScript(({ projectId: initProjectId, sourceId: initSourceId }) => {
    window.localStorage.setItem("platform-foundry-locale", "en-US");
    window.localStorage.setItem("platform-foundry-project-context", initProjectId);
    if (initSourceId) {
      window.localStorage.setItem(`platform-foundry-data-connection-recents:${initProjectId}`, JSON.stringify([initSourceId]));
    }
  }, { projectId, sourceId });

  await page.goto("/foundry/?section=dataConnection", { waitUntil: "domcontentloaded" });
  await page.locator(".dc-app").waitFor({ state: "visible", timeout: 30000 });
  await page.getByLabel("Writeback proposals").waitFor({ state: "visible", timeout: 30000 });
  await page.getByText(proposalId).waitFor({ state: "visible", timeout: 30000 });

  if (!liveExecution) {
    await page.getByLabel("Review reason").fill(`Codex browser review smoke ${stamp}`);
    await page.getByLabel("Change ticket").fill(`CODEX-REVIEW-SMOKE-${stamp}`);
    await page.getByRole("button", { name: "Analytics" }).click();
    await page.getByText("Proposal analytics").waitFor({ state: "visible", timeout: 10000 });
    await page.getByRole("button", { name: "Queue" }).click();
    const exportHref = await page.locator("a[download='data-connection-writeback-proposals-audit.json']").getAttribute("href");
    const exported = parseAuditExportHref(exportHref);
    assert(exported.proposals?.some((proposal) => proposal.proposalId === proposalId), "Audit export did not include the prepared proposal");
    await page.getByLabel(`Reject ${proposalId}`).click();
    const rejectedProposal = await waitForProposal(platform, proposalId, (proposal) => proposal.status === "rejected", "rejected");
    result.checks.browserWorkflow = {
      ok: true,
      proposalId,
      rejectedAt: rejectedProposal.decidedAt,
      pageUrl: page.url()
    };
    result.checks.auditExport = {
      ok: true,
      proposalId,
      kind: exported.kind,
      proposalCount: exported.proposals?.length ?? 0
    };
    result.checks.proposalAfterBrowser = {
      ok: true,
      proposalId,
      status: rejectedProposal.status,
      decisionReason: rejectedProposal.decisionReason,
      changeTicket: rejectedProposal.changeTicket
    };
    assert(rejectedProposal.decisionReason === `Codex browser review smoke ${stamp}`, "Rejected proposal did not retain the browser-entered review reason");
    assert(rejectedProposal.changeTicket === `CODEX-REVIEW-SMOKE-${stamp}`, "Rejected proposal did not retain the browser-entered change ticket");
    result.ok = true;
    console.log(JSON.stringify(result, null, 2));
  } else {
  await page.getByLabel(`Approve ${proposalId}`).click();
  const approvedProposal = await waitForProposal(platform, proposalId, (proposal) => proposal.status === "approved", "approved");
  await page.getByLabel(`Execute ${proposalId}`).waitFor({ state: "visible", timeout: 30000 });
  await page.getByLabel(`Execute ${proposalId}`).click();
  const executedProposal = await waitForProposal(platform, proposalId, (proposal) => proposal.status === "execution_recorded", "execution_recorded");
  await page.getByRole("button", { name: "Analytics" }).click();
  await page.getByText("Proposal analytics").waitFor({ state: "visible", timeout: 10000 });
  result.checks.browserWorkflow = {
    ok: true,
    proposalId,
    approvedAt: approvedProposal.decidedAt,
    executedAt: executedProposal.executedAt,
    pageUrl: page.url()
  };

  const proposal = executedProposal;
  const attempt = proposal?.executionAttempts?.at(-1);
  const write = attempt?.writes?.[0];
  assert(proposal?.status === "execution_recorded", `Browser-executed proposal status was ${proposal?.status}`);
  assert(attempt?.status === "completed", `Browser-executed attempt status was ${attempt?.status}`);
  assert(write?.status === "completed", `Browser-executed write status was ${write?.status}`);
  assert(write.recordId, "Browser-executed write did not include a Codebeamer item id");
  result.checks.proposalAfterBrowser = {
    ok: true,
    proposalId,
    status: proposal.status,
    attemptStatus: attempt.status,
    recordId: write.recordId,
    objectRef: write.objectRef,
    detail: write.detail
  };

  const item = await waitForCodebeamerItem(write.recordId, { expectedName: itemName });
  assert(item.ok, `Browser-created Codebeamer item ${write.recordId} was not readable`);
  assert(item.name === itemName, `Browser-created Codebeamer item name mismatch: ${item.name}`);
  result.checks.codebeamerReadback = item;

  result.ok = true;
  console.log(JSON.stringify(result, null, 2));
  }
} catch (error) {
  result.error = error instanceof Error ? error.message : String(error);
  result.childLogs = Object.fromEntries(children.map((child) => [child.name, child.output()]));
  console.error(JSON.stringify(result, null, 2));
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => undefined);
  for (const child of children.reverse()) {
    child.stop();
  }
}

function createPlatformClient(apiBaseUrl) {
  let cookie = "";
  return {
    login: async () => {
      const status = await request("/api/v1/auth/status");
      const endpoint = status.bootstrapRequired ? "/api/v1/auth/bootstrap" : "/api/v1/auth/login";
      return request(endpoint, {
        method: "POST",
        body: JSON.stringify(status.bootstrapRequired ? {
          username: platformUsername,
          password: platformPassword,
          displayName: process.env.PLATFORM_AUTH_DEV_ADMIN_DISPLAY_NAME ?? "Platform Admin",
          email: process.env.PLATFORM_AUTH_DEV_ADMIN_EMAIL
        } : {
          usernameOrEmail: platformUsername,
          password: platformPassword
        })
      });
    },
    post: (path, body) => request(path, {
      method: "POST",
      body: JSON.stringify(body)
    }),
    get: (path) => request(path)
  };

  async function request(path, options = {}) {
    const response = await fetch(`${apiBaseUrl}${path}`, {
      ...options,
      headers: {
        "content-type": "application/json",
        "x-requested-with": "XMLHttpRequest",
        ...(cookie ? { cookie } : {}),
        ...(options.headers ?? {})
      }
    });
    const setCookie = response.headers.get("set-cookie");
    if (setCookie) cookie = setCookie.split(";")[0];
    const text = await response.text();
    const body = text ? JSON.parse(text) : {};
    if (!response.ok) throw new Error(`${options.method ?? "GET"} ${path} failed with HTTP ${response.status}: ${text}`);
    return body;
  }
}

async function loginBrowserContext(context, webBaseUrl) {
  const statusResponse = await context.request.get(`${webBaseUrl}/api/v1/auth/status`, {
    headers: { "x-requested-with": "XMLHttpRequest" }
  });
  assert(statusResponse.ok(), `Browser auth status failed with HTTP ${statusResponse.status()}`);
  const status = await statusResponse.json();
  const endpoint = status.bootstrapRequired ? "/api/v1/auth/bootstrap" : "/api/v1/auth/login";
  const response = await context.request.post(`${webBaseUrl}${endpoint}`, {
    data: status.bootstrapRequired ? {
      username: platformUsername,
      password: platformPassword,
      displayName: process.env.PLATFORM_AUTH_DEV_ADMIN_DISPLAY_NAME ?? "Platform Admin",
      email: process.env.PLATFORM_AUTH_DEV_ADMIN_EMAIL
    } : {
      usernameOrEmail: platformUsername,
      password: platformPassword
    },
    headers: { "x-requested-with": "XMLHttpRequest" }
  });
  assert(response.ok(), `Browser login failed with HTTP ${response.status()}: ${await response.text()}`);
}

async function connectorReady(connectorUrl) {
  const response = await fetch(`${connectorUrl}/dispatch`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      operation: "testConnection",
      connectorId: "platform.codebeamer",
      sourceTypeId: "codebeamer-rest"
    })
  });
  const body = await response.json();
  return {
    ok: response.ok && body.ok === true,
    status: body.status,
    summary: body.summary,
    diagnostics: body.diagnostics ?? []
  };
}

async function getCodebeamerItem(itemId) {
  const response = await fetch(`${codebeamerBaseUrl}${codebeamerApiRoot}/items/${encodeURIComponent(itemId)}`, {
    headers: {
      accept: "application/json",
      authorization: `Basic ${Buffer.from(`${codebeamerUsername}:${codebeamerPassword}`).toString("base64")}`
    }
  });
  const body = await response.json().catch(() => ({}));
  return {
    ok: response.ok,
    status: response.status,
    itemId,
    name: body.name ?? body.summary ?? body.subject,
    version: body.version,
    trackerId: body.tracker?.id
  };
}

async function waitForCodebeamerItem(itemId, options = {}) {
  const deadline = Date.now() + positiveInt(process.env.CODEBEAMER_LIVE_WRITE_READBACK_TIMEOUT_MS, 15000);
  let latest = await getCodebeamerItem(itemId);
  while (Date.now() < deadline) {
    if (latest.ok && (!options.expectedName || latest.name === options.expectedName)) return latest;
    await sleep(750);
    latest = await getCodebeamerItem(itemId);
  }
  return latest;
}

async function waitForProposal(platform, proposalId, predicate, expectedStatus) {
  const deadline = Date.now() + positiveInt(process.env.CODEBEAMER_BROWSER_PROPOSAL_TIMEOUT_MS, 45000);
  let latest;
  while (Date.now() < deadline) {
    const response = await platform.get(withProject("/api/v1/data-connection/writeback/proposals?limit=20"));
    latest = response.proposals?.find((candidate) => candidate.proposalId === proposalId);
    if (latest && predicate(latest)) return latest;
    await sleep(750);
  }
  throw new Error(`Proposal ${proposalId} did not reach ${expectedStatus}; latest status was ${latest?.status ?? "missing"}`);
}

function startNodeService(options) {
  return startCommandService({
    name: options.name,
    cwd: options.cwd,
    command: process.execPath,
    args: [
      "--require",
      tsxRequire,
      "--import",
      tsxLoader,
      options.script
    ],
    env: options.env
  });
}

function startCommandService(options) {
  const output = [];
  const child = spawn(options.command, options.args, {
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
    output: () => output.slice(-60)
  };
}

async function runNodeScript(script, env) {
  const output = [];
  const child = spawn(process.execPath, [join(root, script)], {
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
  return { ok: code === 0, exitCode: code, output: output.slice(-80) };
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

async function waitForText(url, timeoutMs, text) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      const body = await response.text();
      if (response.ok && body.includes(text)) return body;
      lastError = new Error(`${url} was not ready: HTTP ${response.status}`);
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

function withProject(path) {
  const separator = path.includes("?") ? "&" : "?";
  return `${path}${separator}projectId=${encodeURIComponent(projectId)}`;
}

function normalizeBaseUrl(value) {
  return value.trim().replace(/\/+$/, "");
}

function normalizeApiRoot(value) {
  const trimmed = value.trim();
  return `/${trimmed.replace(/^\/+|\/+$/g, "")}`;
}

function normalizeWorkflowMode(value) {
  const normalized = value.trim().toLowerCase();
  if (normalized === "execute" || normalized === "review") return normalized;
  throw new Error(`Unsupported CODEBEAMER_BROWSER_WRITEBACK_MODE=${value}. Expected execute or review.`);
}

function parseAuditExportHref(href) {
  assert(href?.startsWith("data:application/json;charset=utf-8,"), "Audit export href was not a JSON data URL");
  return JSON.parse(decodeURIComponent(href.slice("data:application/json;charset=utf-8,".length)));
}

function positiveInt(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function pushOutput(output, chunk) {
  for (const line of String(chunk).split(/\r?\n/)) {
    if (line.trim()) output.push(line);
  }
  if (output.length > 300) output.splice(0, output.length - 300);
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
