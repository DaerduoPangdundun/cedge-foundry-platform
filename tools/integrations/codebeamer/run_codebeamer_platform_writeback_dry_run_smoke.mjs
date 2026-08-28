#!/usr/bin/env node

const apiBase = normalizeUrl(process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8811");
const projectId = process.env.CODEBEAMER_SMOKE_PROJECT_ID ?? "demo-manufacturing-ops";
const trackerRef = process.env.CODEBEAMER_SMOKE_TRACKER_REF ?? "tracker:3538";
const recordId = process.env.CODEBEAMER_SMOKE_RECORD_ID ?? "1552";
const expectedRevision = process.env.CODEBEAMER_SMOKE_EXPECTED_REVISION ?? "0";
const username = process.env.PLATFORM_SMOKE_USERNAME ?? process.env.PLATFORM_AUTH_DEV_ADMIN_USERNAME ?? "admin";
const password = requiredEnvironment("PLATFORM_SMOKE_PASSWORD", "PLATFORM_AUTH_DEV_ADMIN_PASSWORD");
const stamp = new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);

let cookie = "";

const result = {
  ok: false,
  apiBase,
  projectId,
  trackerRef,
  generatedAt: new Date().toISOString(),
  checks: {}
};

try {
  const authStatus = await api("/api/auth/status");
  result.checks.authStatus = {
    ok: true,
    authenticated: Boolean(authStatus.authenticated),
    bootstrapRequired: Boolean(authStatus.bootstrapRequired)
  };

  const loginPath = authStatus.bootstrapRequired ? "/api/auth/bootstrap" : "/api/auth/login";
  const login = await post(loginPath, {
    username,
    password,
    displayName: process.env.PLATFORM_AUTH_DEV_ADMIN_DISPLAY_NAME ?? "Platform Admin",
    email: process.env.PLATFORM_AUTH_DEV_ADMIN_EMAIL
  });
  result.checks.login = {
    ok: true,
    endpoint: loginPath,
    user: login.user?.username ?? username
  };

  const planned = await post(withProject("/api/data-connection/writeback"), {
    sourceTypeId: "codebeamer-rest",
    objectRef: trackerRef,
    action: "update",
    dryRun: true,
    justification: `Codex platform writeback dry-run smoke ${stamp}`,
    records: [{
      recordId,
      expectedRevision,
      fields: {
        Name: `Codex platform dry-run smoke ${stamp}`
      }
    }]
  });

  const proposal = planned.proposal;
  const operation = planned.operation;
  const firstWrite = planned.connector?.writes?.[0];
  result.checks.writebackDryRun = {
    ok: Boolean(planned.ok),
    kind: planned.kind,
    operationId: operation?.operationId,
    operationStatus: operation?.status,
    operationProposalId: operation?.writeBackProposal?.proposalId,
    proposalId: proposal?.proposalId,
    proposalStatus: proposal?.status,
    writeStatus: firstWrite?.status,
    dryRun: planned.connector?.dryRun,
    detail: firstWrite?.detail,
    blockers: firstWrite?.blockers ?? [],
    diagnostics: planned.connector?.diagnostics ?? []
  };
  assert(planned.ok, "writeback dry-run response was not ok");
  assert(planned.kind === "data_connection_writeback", `unexpected response kind: ${planned.kind}`);
  assert(planned.connector?.dryRun === true, "writeback smoke must remain dry-run");
  assert(firstWrite?.status === "completed", `writeback dry-run did not complete: ${firstWrite?.status}`);
  assert(proposal?.proposalId, "writeback dry-run did not return proposal metadata");
  assert(proposal.executionMode === "dry_run", `unexpected proposal execution mode: ${proposal.executionMode}`);
  assert(
    proposal.status === "dry_run_ready" || proposal.status === "approval_required",
    `unexpected proposal status: ${proposal.status}`
  );
  assert(operation?.operationType === "writeback_records", `unexpected operation type: ${operation?.operationType}`);
  assert(operation.writeBackProposal?.proposalId === proposal.proposalId, "operation proposal summary does not match proposal id");

  result.checks.writebackDryRun = {
    ...result.checks.writebackDryRun,
    ok: true,
    operationId: operation.operationId,
    operationProposalId: operation.writeBackProposal?.proposalId,
    proposalId: proposal.proposalId,
    proposalStatus: proposal.status,
    writeStatus: firstWrite.status,
    dryRun: planned.connector.dryRun
  };

  const proposals = await api(withProject("/api/data-connection/writeback/proposals?limit=20"));
  const listed = proposals.proposals?.find((candidate) => candidate.proposalId === proposal.proposalId);
  assert(proposals.kind === "data_connection_writeback_proposals", `unexpected proposals kind: ${proposals.kind}`);
  assert(listed, `proposal ${proposal.proposalId} was not returned by proposal listing`);
  assert(listed.operationId === operation.operationId, "listed proposal operation id does not match dry-run operation");

  result.checks.proposalListing = {
    ok: true,
    proposalId: listed.proposalId,
    status: listed.status,
    operationId: listed.operationId,
    recordCount: listed.recordCount
  };

  result.ok = true;
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  result.error = error instanceof Error ? error.message : String(error);
  console.error(JSON.stringify(result, null, 2));
  process.exitCode = 1;
}

function withProject(path) {
  const separator = path.includes("?") ? "&" : "?";
  return `${path}${separator}projectId=${encodeURIComponent(projectId)}`;
}

async function post(path, body) {
  return api(path, {
    method: "POST",
    body: JSON.stringify(body)
  });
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
    throw new Error(`${options.method ?? "GET"} ${path} failed with HTTP ${response.status}: ${text}`);
  }
  return body;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function normalizeUrl(value) {
  return value.trim().replace(/\/+$/, "");
}

function requiredEnvironment(...names) {
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  throw new Error(`Set one of: ${names.join(", ")}`);
}
