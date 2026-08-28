#!/usr/bin/env node

const configuration = {
  baseUrl: required("FOUNDRY_BASE_URL").replace(/\/$/, ""),
  projectId: required("FOUNDRY_PROJECT_ID"),
  functionId: required("FOUNDRY_LOGIC_FUNCTION_ID"),
  suiteId: required("FOUNDRY_LOGIC_EVAL_SUITE_ID"),
  tokenA: required("FOUNDRY_ACCEPTANCE_BEARER_TOKEN_A"),
  tokenB: required("FOUNDRY_ACCEPTANCE_BEARER_TOKEN_B"),
  expectedA: requiredInteger("FOUNDRY_EXPECTED_CASES_A"),
  expectedB: requiredInteger("FOUNDRY_EXPECTED_CASES_B")
};

if (configuration.expectedA === configuration.expectedB) {
  fail("Acceptance requires two users with different expected authorized ObjectSet case counts.");
}

const endpoint = `${configuration.baseUrl}/api/v1/logic/eval-runs?${new URLSearchParams({
  projectId: configuration.projectId
})}`;
const body = {
  suiteId: configuration.suiteId,
  functionId: configuration.functionId,
  projectId: configuration.projectId
};

const unsafe = await request(endpoint, configuration.tokenA, { ...body, dryRun: false }, false);
if (unsafe.status !== 400 || !publicError(unsafe.payload).includes("simulation-only")) {
  fail(`Expected dryRun=false to fail with the simulation-only contract; received HTTP ${unsafe.status}.`);
}

const [userA, userB] = await Promise.all([
  request(endpoint, configuration.tokenA, { ...body, dryRun: true }, true),
  request(endpoint, configuration.tokenB, { ...body, dryRun: true }, true)
]);
assertEvalRun(userA.payload, configuration.expectedA, "user A");
assertEvalRun(userB.payload, configuration.expectedB, "user B");

const summary = {
  ok: true,
  suiteId: configuration.suiteId,
  functionId: configuration.functionId,
  projectId: configuration.projectId,
  simulationOnlyRejected: true,
  users: {
    a: evalSummary(userA.payload),
    b: evalSummary(userB.payload)
  }
};
process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);

async function request(url, token, requestBody, expectOk) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify(requestBody)
  });
  const text = await response.text();
  let payload;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    fail(`Runtime returned non-JSON HTTP ${response.status}.`);
  }
  if (expectOk && (!response.ok || payload?.ok !== true)) {
    fail(`Evaluation request failed with HTTP ${response.status}: ${publicError(payload)}`);
  }
  return { status: response.status, payload };
}

function assertEvalRun(payload, expectedCases, label) {
  const run = payload?.evalRun;
  if (!run?.evalRunId) fail(`${label} did not return a persisted Evaluation run id.`);
  if (run.caseSource?.kind !== "object_set") fail(`${label} did not use an ObjectSet case source.`);
  if (run.caseSource?.resolution !== "current_authorized_records") {
    fail(`${label} did not record current authorized Ontology resolution.`);
  }
  if (run.caseSource.generatedCases !== expectedCases || run.summary?.total !== expectedCases) {
    fail(`${label} expected ${expectedCases} authorized cases but received ${run.caseSource.generatedCases}.`);
  }
  for (const functionRun of payload.functionRuns ?? []) {
    const audit = functionRun.audit?.ontologyInputs;
    if (audit && audit.resolution !== "current_authorized_records") {
      fail(`${label} returned an invalid Ontology input audit resolution.`);
    }
  }
}

function evalSummary(payload) {
  return {
    evalRunId: payload.evalRun.evalRunId,
    generatedCases: payload.evalRun.caseSource.generatedCases,
    status: payload.evalRun.status,
    passed: payload.evalRun.summary.passed,
    failed: payload.evalRun.summary.failed,
    blocked: payload.evalRun.summary.blocked
  };
}

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) fail(`Missing required environment variable ${name}.`);
  return value;
}

function requiredInteger(name) {
  const value = Number(required(name));
  if (!Number.isSafeInteger(value) || value < 0) fail(`${name} must be a non-negative integer.`);
  return value;
}

function publicError(payload) {
  return String(payload?.publicMessage ?? payload?.message ?? payload?.error ?? "unknown error");
}

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}
