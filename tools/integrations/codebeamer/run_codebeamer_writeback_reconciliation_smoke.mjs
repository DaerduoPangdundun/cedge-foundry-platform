#!/usr/bin/env node

const apiBase = process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8811";
const projectId = process.env.CODEBEAMER_SMOKE_PROJECT_ID ?? "demo-manufacturing-ops";
const trackerRef = process.env.CODEBEAMER_SMOKE_TRACKER_REF ?? "tracker:3538";
const recordId = process.env.CODEBEAMER_SMOKE_RECORD_ID ?? "1552";
const expectedRevision = process.env.CODEBEAMER_SMOKE_EXPECTED_REVISION ?? "0";
const username = process.env.PLATFORM_SMOKE_USERNAME ?? "admin";
const password = requiredEnvironment("PLATFORM_SMOKE_PASSWORD", "PLATFORM_AUTH_DEV_ADMIN_PASSWORD");
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);

let cookie = "";

function withProject(path) {
  const separator = path.includes("?") ? "&" : "?";
  return `${apiBase}${path}${separator}projectId=${encodeURIComponent(projectId)}`;
}

async function api(path, options = {}) {
  const response = await fetch(`${apiBase}${path}`, {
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
  if (!response.ok) {
    throw new Error(`${options.method ?? "GET"} ${path} failed with ${response.status}: ${text}`);
  }
  return body;
}

async function post(url, body) {
  const path = url.startsWith(apiBase) ? url.slice(apiBase.length) : url;
  return api(path, {
    method: "POST",
    body: JSON.stringify(body)
  });
}

function note(step, payload) {
  console.log(JSON.stringify({ step, ...payload }));
}

function requiredEnvironment(...names) {
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  throw new Error(`Set one of: ${names.join(", ")}`);
}

await post("/api/auth/login", { username, password });
note("login", { ok: true, user: username });

const planned = await post(withProject("/api/data-connection/writeback"), {
  sourceTypeId: "codebeamer-rest",
  objectRef: trackerRef,
  action: "update",
  dryRun: true,
  justification: `Codex live field reconciliation smoke ${stamp}`,
  records: [{
    recordId,
    expectedRevision,
    currentFields: {
      Name: "Codex baseline before field reconcile smoke"
    },
    fields: {
      Name: `Codex proposed stale update ${stamp}`
    }
  }]
});
const proposalId = planned.proposal.proposalId;
note("dry_run", {
  ok: planned.ok,
  proposalId,
  status: planned.proposal.status,
  operationId: planned.operation.operationId
});

const approved = await post(withProject(`/api/data-connection/writeback/proposals/${encodeURIComponent(proposalId)}/approve`), {
  reason: `Codex approve stale preflight smoke ${stamp}`,
  changeTicket: `CODEX-SMOKE-${stamp}`
});
note("approve", { ok: approved.ok, status: approved.proposal.status });

const executed = await post(withProject(`/api/data-connection/writeback/proposals/${encodeURIComponent(proposalId)}/execute`), {
  reason: `Codex stale preflight smoke ${stamp}`
});
const latestAttempt = executed.proposal.executionAttempts.at(-1);
const write = latestAttempt?.writes?.[0];
const conflict = write?.fieldConflicts?.[0];
if (executed.proposal.status !== "execution_failed" || latestAttempt?.status !== "blocked" || !conflict) {
  throw new Error(`Expected stale execution with field conflict, got ${JSON.stringify({
    proposalStatus: executed.proposal.status,
    attemptStatus: latestAttempt?.status,
    write
  })}`);
}
note("execute_stale", {
  ok: executed.ok,
  status: executed.proposal.status,
  expectedRevision: write.expectedRevision,
  currentRevision: write.currentRevision,
  field: conflict.field,
  currentValue: conflict.currentValue,
  proposedValue: conflict.proposedValue
});

const reconciled = await post(withProject(`/api/data-connection/writeback/proposals/${encodeURIComponent(proposalId)}/reconcile`), {
  reason: `Codex accept current fields smoke ${stamp}`,
  fieldResolutions: [{
    recordId,
    field: conflict.field,
    action: "accept_current",
    currentValue: conflict.currentValue,
    proposedValue: conflict.proposedValue,
    baselineValue: conflict.baselineValue
  }]
});
const record = reconciled.proposal.records[0];
if (Object.keys(record.fields ?? {}).length !== 0) {
  throw new Error(`Expected accept_current to remove retry fields, got ${JSON.stringify(record.fields)}`);
}
note("reconcile_accept_current", {
  ok: reconciled.ok,
  status: reconciled.proposal.status,
  proposalId,
  expectedRevision: record.expectedRevision,
  remainingFields: Object.keys(record.fields ?? {}),
  currentName: record.currentFields?.Name,
  fieldReconciliations: reconciled.proposal.fieldReconciliations
});
