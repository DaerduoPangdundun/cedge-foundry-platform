#!/usr/bin/env node

import { Buffer } from "node:buffer";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);
const root = dirname(dirname(dirname(dirname(scriptPath))));
const connectorCwd = join(root, "apps", "connectors");
const tsxRequire = join(root, "node_modules", "tsx", "dist", "preflight.cjs");
const tsxLoader = `file:///${join(root, "node_modules", "tsx", "dist", "loader.mjs").replace(/\\/g, "/")}`;

const codebeamerBaseUrl = normalizeBaseUrl(process.env.CODEBEAMER_BASE_URL ?? process.env.CB_BASE_URL ?? "http://127.0.0.1:8080/cb");
const codebeamerApiRoot = normalizeApiRoot(process.env.CODEBEAMER_API_ROOT ?? process.env.CB_API_ROOT ?? "/api/v1/v3");
const codebeamerUsername = requiredEnvironment("CODEBEAMER_USERNAME", "CB_USERNAME");
const codebeamerPassword = requiredEnvironment("CODEBEAMER_PASSWORD", "CB_PASSWORD");
const platformUsername = process.env.PLATFORM_SMOKE_USERNAME ?? process.env.PLATFORM_AUTH_DEV_ADMIN_USERNAME ?? "admin";
const platformPassword = requiredEnvironment("PLATFORM_SMOKE_PASSWORD", "PLATFORM_AUTH_DEV_ADMIN_PASSWORD");
const projectId = process.env.CODEBEAMER_SMOKE_PROJECT_ID ?? "demo-manufacturing-ops";
const trackerRef = process.env.CODEBEAMER_SMOKE_TRACKER_REF ?? "tracker:3538";
const expectedBlockedTrackerRef = normalizeOptionalEnv(process.env.CODEBEAMER_EXPECT_BLOCKED_TRACKER_REF ?? "tracker:3253");
const expectedBlockedPattern = new RegExp(
  process.env.CODEBEAMER_EXPECT_BLOCKED_PATTERN ?? "HTTP 403|not writable|Field with 3 id is not writable",
  "i"
);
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
  expectedBlockedTrackerRef,
  confirmed,
  checks: {}
};

const children = [];

try {
  assert(confirmed, "Set CODEBEAMER_LIVE_WRITE_CONFIRM=true to allow this smoke to create a live Codebeamer item.");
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
      CODEBEAMER_ENABLE_WRITEBACK: "true",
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

  const platform = createPlatformClient(apiBaseUrl);
  await platform.login();
  result.checks.platformLogin = { ok: true, user: platformUsername };

  const name = `Codex governed live write smoke ${stamp}`;
  const planned = await platform.post(withProject("/api/v1/data-connection/writeback"), {
    sourceTypeId: "codebeamer-rest",
    objectRef: trackerRef,
    action: "create",
    dryRun: true,
    justification: `Codex governed live write smoke ${stamp}`,
    records: [{
      fields: {
        Name: name
      }
    }]
  });
  const proposalId = planned.proposal?.proposalId;
  assert(planned.ok, "Live write smoke dry-run failed");
  assert(proposalId, "Live write smoke did not create a proposal");
  result.checks.dryRun = {
    ok: true,
    proposalId,
    operationId: planned.operation?.operationId,
    status: planned.proposal?.status,
    writeStatus: planned.connector?.writes?.[0]?.status
  };

  const approved = await platform.post(withProject(`/api/v1/data-connection/writeback/proposals/${encodeURIComponent(proposalId)}/approve`), {
    reason: `Codex approve governed live write smoke ${stamp}`,
    changeTicket: `CODEX-LIVE-SMOKE-${stamp}`
  });
  assert(approved.proposal?.status === "approved", `Proposal was not approved: ${approved.proposal?.status}`);
  result.checks.approve = {
    ok: true,
    status: approved.proposal.status
  };

  const executed = await platform.post(withProject(`/api/v1/data-connection/writeback/proposals/${encodeURIComponent(proposalId)}/execute`), {
    reason: `Codex execute governed live write smoke ${stamp}`
  });
  const attempt = executed.proposal?.executionAttempts?.at(-1);
  const write = attempt?.writes?.[0];
  assert(executed.proposal?.status === "execution_recorded", `Proposal execution did not record success: ${executed.proposal?.status}`);
  assert(attempt?.status === "completed", `Execution attempt did not complete: ${attempt?.status}`);
  assert(write?.status === "completed", `Live write did not complete: ${write?.status}`);
  assert(write.recordId, "Live write response did not include a Codebeamer item id");
  result.checks.execute = {
    ok: true,
    proposalId,
    proposalStatus: executed.proposal.status,
    executionOperationId: executed.proposal.executionOperationId,
    recordId: write.recordId,
    objectRef: write.objectRef,
    detail: write.detail
  };

  const item = await waitForCodebeamerItem(write.recordId, { expectedName: name });
  assert(item.ok, `Codebeamer item ${write.recordId} was not readable after live write`);
  assert(item.name === name, `Codebeamer item name mismatch: ${item.name}`);
  assert(item.version !== undefined, `Codebeamer item ${write.recordId} did not return a revision/version for update preflight`);
  result.checks.codebeamerReadback = item;

  const updatedName = `Codex governed live update smoke ${stamp}`;
  const updatePlanned = await platform.post(withProject("/api/v1/data-connection/writeback"), {
    sourceTypeId: "codebeamer-rest",
    objectRef: trackerRef,
    action: "update",
    dryRun: true,
    justification: `Codex governed live update smoke ${stamp}`,
    records: [{
      recordId: write.recordId,
      expectedRevision: String(item.version),
      currentFields: {
        Name: item.name
      },
      fields: {
        Name: updatedName
      }
    }]
  });
  const updateProposalId = updatePlanned.proposal?.proposalId;
  assert(updatePlanned.ok, "Live update smoke dry-run failed");
  assert(updateProposalId, "Live update smoke did not create a proposal");
  result.checks.updateDryRun = {
    ok: true,
    proposalId: updateProposalId,
    operationId: updatePlanned.operation?.operationId,
    status: updatePlanned.proposal?.status,
    writeStatus: updatePlanned.connector?.writes?.[0]?.status,
    expectedRevision: String(item.version)
  };

  const updateApproved = await platform.post(withProject(`/api/v1/data-connection/writeback/proposals/${encodeURIComponent(updateProposalId)}/approve`), {
    reason: `Codex approve governed live update smoke ${stamp}`,
    changeTicket: `CODEX-LIVE-UPDATE-SMOKE-${stamp}`
  });
  assert(updateApproved.proposal?.status === "approved", `Update proposal was not approved: ${updateApproved.proposal?.status}`);
  result.checks.updateApprove = {
    ok: true,
    status: updateApproved.proposal.status
  };

  const updateExecuted = await platform.post(withProject(`/api/v1/data-connection/writeback/proposals/${encodeURIComponent(updateProposalId)}/execute`), {
    reason: `Codex execute governed live update smoke ${stamp}`
  });
  const updateAttempt = updateExecuted.proposal?.executionAttempts?.at(-1);
  const updateWrite = updateAttempt?.writes?.[0];
  result.checks.updateExecute = {
    ok: updateExecuted.proposal?.status === "execution_recorded" && updateAttempt?.status === "completed" && updateWrite?.status === "completed",
    proposalId: updateProposalId,
    proposalStatus: updateExecuted.proposal?.status,
    executionOperationId: updateExecuted.proposal?.executionOperationId,
    attemptStatus: updateAttempt?.status,
    recordId: updateWrite?.recordId,
    objectRef: updateWrite?.objectRef,
    detail: updateWrite?.detail,
    blockers: updateWrite?.blockers ?? [],
    expectedRevision: updateWrite?.expectedRevision,
    currentRevision: updateWrite?.currentRevision,
    fieldConflicts: updateWrite?.fieldConflicts ?? []
  };
  assert(updateExecuted.proposal?.status === "execution_recorded", `Update execution did not record success: ${updateExecuted.proposal?.status}`);
  assert(updateAttempt?.status === "completed", `Update execution attempt did not complete: ${updateAttempt?.status}`);
  assert(updateWrite?.status === "completed", `Live update did not complete: ${updateWrite?.status}`);
  assert(updateWrite.recordId === write.recordId, `Updated record id mismatch: ${updateWrite.recordId}`);
  result.checks.updateExecute = {
    ...result.checks.updateExecute,
    ok: true,
    proposalId: updateProposalId,
    proposalStatus: updateExecuted.proposal.status,
    executionOperationId: updateExecuted.proposal.executionOperationId,
    recordId: updateWrite.recordId,
    objectRef: updateWrite.objectRef,
    detail: updateWrite.detail
  };

  const updatedItem = await waitForCodebeamerItem(write.recordId, { expectedName: updatedName });
  assert(updatedItem.ok, `Codebeamer item ${write.recordId} was not readable after live update`);
  assert(updatedItem.name === updatedName, `Updated Codebeamer item name mismatch: ${updatedItem.name}`);
  result.checks.codebeamerUpdateReadback = updatedItem;

  const proposals = await platform.get(withProject("/api/v1/data-connection/writeback/proposals?limit=20"));
  const createAudit = proposalAuditEvidence(proposals, proposalId);
  const updateAudit = proposalAuditEvidence(proposals, updateProposalId);
  result.checks.proposalAuditTrail = {
    ok: createAudit.ok && updateAudit.ok,
    create: createAudit,
    update: updateAudit
  };
  assert(createAudit.ok, `Create proposal ${proposalId} did not have a complete audit trail`);
  assert(updateAudit.ok, `Update proposal ${updateProposalId} did not have a complete audit trail`);

  result.checks.proposalDrain = await verifyLiveProposalDrain(platform, trackerRef, stamp);
  assert(result.checks.proposalDrain.ok, "Live proposal drain did not create a readable Codebeamer item");

  result.checks.projectionDrain = await verifyProjectionWorkerDrain(platform, trackerRef, stamp);
  assert(result.checks.projectionDrain.ok, "Projection worker drain did not create a readable Codebeamer item");

  if (expectedBlockedTrackerRef) {
    result.checks.expectedBlockedTracker = await verifyExpectedBlockedTracker(
      platform,
      expectedBlockedTrackerRef,
      stamp,
      expectedBlockedPattern
    );
    assert(
      result.checks.expectedBlockedTracker.ok,
      `Expected blocked tracker ${expectedBlockedTrackerRef} did not produce the configured blocker evidence`
    );
  }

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

function createPlatformClient(apiBaseUrl) {
  let cookie = "";
  return {
    login: async () => {
      const status = await request("/api/v1/auth/status");
      const endpoint = status.bootstrapRequired ? "/api/v1/auth/bootstrap" : "/api/v1/auth/login";
      return request(endpoint, {
        method: "POST",
        body: JSON.stringify({
          username: platformUsername,
          password: platformPassword,
          displayName: process.env.PLATFORM_AUTH_DEV_ADMIN_DISPLAY_NAME ?? "Platform Admin",
          email: process.env.PLATFORM_AUTH_DEV_ADMIN_EMAIL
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

async function verifyProjectionWorkerDrain(platform, objectRef, runStamp) {
  const workerId = process.env.CODEBEAMER_WRITEBACK_PROJECTION_WORKER_ID ?? "foundry-platform:data-connection-writeback-proposals";
  const workers = await platform.get("/api/v1/runtime/projections");
  const worker = workers.workers?.find((candidate) => candidate.workerId === workerId);
  assert(worker, `Data Connection writeback projection worker was not registered: ${workerId}`);

  const name = `Codex governed projection drain smoke ${runStamp}`;
  const planned = await platform.post(withProject("/api/v1/data-connection/writeback"), {
    sourceTypeId: "codebeamer-rest",
    objectRef,
    action: "create",
    dryRun: true,
    justification: `Codex governed projection drain smoke ${runStamp}`,
    records: [{
      fields: {
        Name: name
      }
    }]
  });
  const proposalId = planned.proposal?.proposalId;
  assert(planned.ok, "Projection drain dry-run failed");
  assert(proposalId, "Projection drain dry-run did not create a proposal");

  const approved = await platform.post(withProject(`/api/v1/data-connection/writeback/proposals/${encodeURIComponent(proposalId)}/approve`), {
    reason: `Codex approve projection drain smoke ${runStamp}`,
    changeTicket: `CODEX-PROJECTION-DRAIN-SMOKE-${runStamp}`
  });
  assert(approved.proposal?.status === "approved", `Projection-drain proposal was not approved: ${approved.proposal?.status}`);

  const drained = await platform.post("/api/v1/runtime/projections/drain", {
    maxBatchesPerWorker: 1
  });
  const workerRun = drained.workers?.find((candidate) => candidate.workerId === workerId);
  assert(workerRun?.status === "completed", `Projection worker did not complete: ${workerRun?.status}`);
  assert((workerRun.transactionCount ?? 0) >= 1, `Projection worker did not record a writeback transaction: ${workerRun.transactionCount}`);

  const proposals = await platform.get(withProject("/api/v1/data-connection/writeback/proposals?limit=50"));
  const proposal = proposals.proposals?.find((candidate) => candidate.proposalId === proposalId);
  const attempt = proposal?.executionAttempts?.at(-1);
  const write = attempt?.writes?.[0];
  assert(proposal?.status === "execution_recorded", `Projection-drained proposal did not record success: ${proposal?.status}`);
  assert(attempt?.status === "completed", `Projection-drained attempt did not complete: ${attempt?.status}`);
  assert(write?.status === "completed", `Projection-drained write did not complete: ${write?.status}`);
  assert(write.recordId, "Projection-drained write did not include a Codebeamer item id");

  const item = await waitForCodebeamerItem(write.recordId, { expectedName: name });
  assert(item.ok, `Projection-drained Codebeamer item ${write.recordId} was not readable`);
  assert(item.name === name, `Projection-drained Codebeamer item name mismatch: ${item.name}`);

  return {
    ok: true,
    workerId,
    workerStatus: workerRun.status,
    transactionCount: workerRun.transactionCount,
    proposalId,
    operationId: planned.operation?.operationId,
    proposalStatus: proposal.status,
    recordId: write.recordId,
    objectRef: write.objectRef,
    detail: write.detail,
    readback: item
  };
}

async function verifyLiveProposalDrain(platform, objectRef, runStamp) {
  const name = `Codex governed live drain smoke ${runStamp}`;
  const planned = await platform.post(withProject("/api/v1/data-connection/writeback"), {
    sourceTypeId: "codebeamer-rest",
    objectRef,
    action: "create",
    dryRun: true,
    justification: `Codex governed live drain smoke ${runStamp}`,
    records: [{
      fields: {
        Name: name
      }
    }]
  });
  const proposalId = planned.proposal?.proposalId;
  assert(planned.ok, "Live proposal drain dry-run failed");
  assert(proposalId, "Live proposal drain dry-run did not create a proposal");

  const approved = await platform.post(withProject(`/api/v1/data-connection/writeback/proposals/${encodeURIComponent(proposalId)}/approve`), {
    reason: `Codex approve governed live drain smoke ${runStamp}`,
    changeTicket: `CODEX-LIVE-DRAIN-SMOKE-${runStamp}`
  });
  assert(approved.proposal?.status === "approved", `Drain proposal was not approved: ${approved.proposal?.status}`);

  const drained = await platform.post(withProject("/api/v1/data-connection/writeback/proposals/drain"), {
    reason: `Codex drain governed live write smoke ${runStamp}`,
    limit: 1
  });
  const execution = drained.executions?.find((candidate) => candidate.proposal?.proposalId === proposalId);
  const attempt = execution?.proposal?.executionAttempts?.at(-1);
  const write = attempt?.writes?.[0];
  assert(drained.summary?.requested === 1, `Drain requested unexpected proposal count: ${drained.summary?.requested}`);
  assert(drained.summary?.executed === 1, `Drain executed unexpected proposal count: ${drained.summary?.executed}`);
  assert(drained.summary?.completed === 1, `Drain completed unexpected proposal count: ${drained.summary?.completed}`);
  assert(execution?.proposal?.status === "execution_recorded", `Drain proposal execution did not record success: ${execution?.proposal?.status}`);
  assert(attempt?.status === "completed", `Drain execution attempt did not complete: ${attempt?.status}`);
  assert(write?.status === "completed", `Drain live write did not complete: ${write?.status}`);
  assert(write.recordId, "Drain live write response did not include a Codebeamer item id");

  const item = await waitForCodebeamerItem(write.recordId, { expectedName: name });
  assert(item.ok, `Drain-created Codebeamer item ${write.recordId} was not readable`);
  assert(item.name === name, `Drain-created Codebeamer item name mismatch: ${item.name}`);

  return {
    ok: true,
    proposalId,
    operationId: planned.operation?.operationId,
    proposalStatus: execution.proposal.status,
    executionOperationId: execution.proposal.executionOperationId,
    summary: drained.summary,
    recordId: write.recordId,
    objectRef: write.objectRef,
    detail: write.detail,
    readback: item
  };
}

async function verifyExpectedBlockedTracker(platform, objectRef, runStamp, blockerPattern) {
  const planned = await platform.post(withProject("/api/v1/data-connection/writeback"), {
    sourceTypeId: "codebeamer-rest",
    objectRef,
    action: "create",
    dryRun: true,
    justification: `Codex expected blocked live write smoke ${runStamp}`,
    records: [{
      fields: {
        Name: `Codex expected blocked live write smoke ${runStamp}`
      }
    }]
  });
  const proposalId = planned.proposal?.proposalId;
  assert(planned.ok, `Expected-blocked tracker dry-run failed for ${objectRef}`);
  assert(proposalId, `Expected-blocked tracker dry-run did not create a proposal for ${objectRef}`);

  const approved = await platform.post(withProject(`/api/v1/data-connection/writeback/proposals/${encodeURIComponent(proposalId)}/approve`), {
    reason: `Codex approve expected-blocked live write smoke ${runStamp}`,
    changeTicket: `CODEX-LIVE-BLOCKED-SMOKE-${runStamp}`
  });
  assert(approved.proposal?.status === "approved", `Expected-blocked proposal was not approved: ${approved.proposal?.status}`);

  const executed = await platform.post(withProject(`/api/v1/data-connection/writeback/proposals/${encodeURIComponent(proposalId)}/execute`), {
    reason: `Codex execute expected-blocked live write smoke ${runStamp}`
  });
  const attempt = executed.proposal?.executionAttempts?.at(-1);
  const write = attempt?.writes?.[0];
  const blockers = [
    ...(attempt?.blockers ?? []),
    ...(write?.blockers ?? [])
  ];
  const evidence = [
    executed.proposal?.status,
    attempt?.status,
    attempt?.detail,
    ...blockers,
    write?.status,
    write?.detail,
    ...(executed.connector?.diagnostics ?? []).map((diagnostic) => `${diagnostic.code ?? ""} ${diagnostic.message ?? ""}`)
  ].filter(Boolean).join("\n");
  const ok = executed.proposal?.status === "execution_failed"
    && attempt?.status === "blocked"
    && write?.status === "blocked"
    && blockerPattern.test(evidence);

  return {
    ok,
    objectRef,
    proposalId,
    dryRunStatus: planned.proposal?.status,
    approveStatus: approved.proposal?.status,
    executionStatus: executed.proposal?.status,
    attemptStatus: attempt?.status,
    writeStatus: write?.status,
    blockers,
    detail: write?.detail ?? attempt?.detail,
    evidencePattern: blockerPattern.source
  };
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

function proposalAuditEvidence(proposals, proposalId) {
  const proposal = proposals.proposals?.find((candidate) => candidate.proposalId === proposalId);
  const events = (proposals.auditTrail ?? [])
    .filter((entry) => entry.proposalId === proposalId)
    .map((entry) => entry.event);
  const requiredEvents = ["created", "approved", "execution_attempted", "execution_recorded"];
  return {
    ok: Boolean(proposal) && requiredEvents.every((event) => events.includes(event)),
    proposalId,
    status: proposal?.status,
    operationId: proposal?.operationId,
    events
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

function normalizeOptionalEnv(value) {
  const trimmed = String(value ?? "").trim();
  return /^(0|false|no|off|skip)$/i.test(trimmed) ? "" : trimmed;
}

function positiveInt(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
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
