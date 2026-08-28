import { resolve } from "node:path";
import process from "node:process";
import {
  loadPlatformDotEnv,
  platformRequestJson,
  platformSessionRequestJson
} from "../lib/platform_authenticated_api.mjs";
import {
  assertActorScopedHistory,
  findPropertyRedaction,
  objectId,
  record,
  records,
  selectObjectVisibilityDifference,
  selectTraversal,
  text
} from "./aip_logic_ontology_acceptance_model.mjs";
import {
  acceptanceConfigStatus,
  acceptanceUsage,
  parseAcceptanceArgs
} from "./aip_logic_ontology_acceptance_cli.mjs";

process.on("uncaughtException", reportFatalError);

const args = parseAcceptanceArgs(process.argv.slice(2));
if (args.help) {
  process.stdout.write(`${acceptanceUsage()}\n`);
  process.exit(0);
}

await loadPlatformDotEnv(resolve(process.cwd(), ".env"));

if (args.checkConfig) {
  const status = acceptanceConfigStatus(process.env, args);
  process.stdout.write(`${JSON.stringify(status, null, 2)}\n`);
  process.exit(status.ok ? 0 : 2);
}
const apiBase = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");
const projectId = args.projectId ?? process.env.PLATFORM_AIP_LOGIC_ACCEPTANCE_PROJECT_ID ?? "project-singapore-maritime-operations-english-86949451";
const preferredObjectTypeId = args.objectTypeId ?? process.env.PLATFORM_AIP_LOGIC_ACCEPTANCE_OBJECT_TYPE_ID ?? "";
const configuredLinkTypeId = args.linkTypeId ?? process.env.PLATFORM_AIP_LOGIC_ACCEPTANCE_LINK_TYPE_ID ?? "";
const configuredDirection = args.direction ?? process.env.PLATFORM_AIP_LOGIC_ACCEPTANCE_LINK_DIRECTION ?? "";
const execute = args.execute === true;

const sessions = {
  a: await loginAcceptanceUser(apiBase, "PLATFORM_AIP_LOGIC_ACCEPTANCE_USER_A"),
  b: await loginAcceptanceUser(apiBase, "PLATFORM_AIP_LOGIC_ACCEPTANCE_USER_B")
};
const identities = {
  a: await request(sessions.a, "/api/v1/auth/session"),
  b: await request(sessions.b, "/api/v1/auth/session")
};
const userIds = {
  a: requiredText(record(identities.a.user ?? identities.a.session).userId, "acceptance user A id"),
  b: requiredText(record(identities.b.user ?? identities.b.session).userId, "acceptance user B id")
};
assert(userIds.a !== userIds.b, "acceptance requires two distinct authenticated users");

const scope = new URLSearchParams({ projectId });
const [projects, ontologies, logicRegistries, runHistories, evalHistories] = await Promise.all([
  Promise.all(["a", "b"].map((key) => request(sessions[key], `/api/v1/projects/${encodeURIComponent(projectId)}`))),
  Promise.all(["a", "b"].map((key) => request(sessions[key], `/api/v1/ontology?${scope}`))),
  Promise.all(["a", "b"].map((key) => request(sessions[key], `/api/v1/logic/functions?${scope}&limit=200`))),
  Promise.all(["a", "b"].map((key) => request(sessions[key], `/api/v1/logic/runs?${scope}&limit=100`))),
  Promise.all(["a", "b"].map((key) => request(sessions[key], `/api/v1/logic/eval-runs?${scope}&limit=100`)))
]);
for (const project of projects) assert(text(record(project.project).projectId) === projectId, `project ${projectId} is not readable by both users`);

const typeIds = ontologyTypeIds(ontologies, preferredObjectTypeId);
assert(typeIds.length > 0, "no common published ontology object type is available for acceptance");
const pagesByType = {};
for (const objectTypeId of typeIds) {
  const body = { projectId, objectTypeId, limit: 100 };
  const [a, b] = await Promise.all([request(sessions.a, `/api/v1/objects/query-page?${scope}`, { method: "POST", body }), request(sessions.b, `/api/v1/objects/query-page?${scope}`, { method: "POST", body })]);
  pagesByType[objectTypeId] = { a, b };
}

const visibility = selectObjectVisibilityDifference(pagesByType, preferredObjectTypeId);
assert(visibility, "object authorization did not produce a count difference with a concrete hidden object; configure a suitable object type or fixture");
const hiddenId = objectId(visibility.hiddenRecord);
const hiddenResponse = await rawRequest(sessions[visibility.hiddenFrom], `/api/v1/objects/${encodeURIComponent(visibility.objectTypeId)}/${encodeURIComponent(hiddenId)}?${scope}`);
assert([403, 404].includes(hiddenResponse.status), `hidden object direct read returned HTTP ${hiddenResponse.status}, expected 403 or 404`);

const redaction = findPropertyRedaction(pagesByType, preferredObjectTypeId);
assert(redaction, "no property redaction difference was found on a common authorized object");
const commonRecord = records(record(pagesByType[redaction.objectTypeId]).a.records).find((item) => objectId(item) === redaction.objectId);
assert(commonRecord, "redaction evidence object disappeared from the selected page");
const traversal = selectTraversal(record(ontologies[0]).links, redaction.objectTypeId, configuredLinkTypeId, configuredDirection);
assert(traversal, "no published ontology link can traverse from the redaction evidence object type");
const traversalBody = { projectId, objectTypeId: redaction.objectTypeId, objectId: redaction.objectId, linkTypeId: traversal.linkTypeId, direction: traversal.direction, limit: 25 };
const traversals = await Promise.all([request(sessions.a, `/api/v1/object-links/traverse?${scope}`, { method: "POST", body: traversalBody }), request(sessions.b, `/api/v1/object-links/traverse?${scope}`, { method: "POST", body: traversalBody })]);

const historyEvidence = {
  a: {
    runs: assertActorScopedHistory(runHistories[0].runs, userIds.a, "user A Logic runs"),
    evalRuns: assertActorScopedHistory(evalHistories[0].evalRuns, userIds.a, "user A Eval runs")
  },
  b: {
    runs: assertActorScopedHistory(runHistories[1].runs, userIds.b, "user B Logic runs"),
    evalRuns: assertActorScopedHistory(evalHistories[1].evalRuns, userIds.b, "user B Eval runs")
  }
};

const executionEvidence = execute ? await executeAcceptance({ sessions, logicRegistries, projectId, scope, args }) : undefined;
const evidence = {
  ok: true,
  mode: execute ? "execute" : "read_only",
  apiBase,
  projectId,
  users: { a: { userId: userIds.a }, b: { userId: userIds.b } },
  ontology: { commonObjectTypeCount: typeIds.length, userALinkCount: records(record(ontologies[0]).links).length },
  objectAuthorization: {
    objectTypeId: visibility.objectTypeId,
    userATotal: visibility.aTotal,
    userBTotal: visibility.bTotal,
    hiddenFrom: visibility.hiddenFrom,
    hiddenObjectDirectReadStatus: hiddenResponse.status
  },
  propertyRedaction: redaction,
  searchAround: {
    ...traversal,
    userAResultCount: traversalCount(traversals[0]),
    userBResultCount: traversalCount(traversals[1])
  },
  logic: {
    userAFunctionCount: records(logicRegistries[0].functions).length,
    userBFunctionCount: records(logicRegistries[1].functions).length,
    userAEvalSuiteCount: records(logicRegistries[0].evalSuites).length,
    userBEvalSuiteCount: records(logicRegistries[1].evalSuites).length,
    histories: historyEvidence,
    ...(executionEvidence ? { execution: executionEvidence } : {})
  }
};
process.stdout.write(`${JSON.stringify(evidence, null, 2)}\n`);

async function executeAcceptance(input) {
  const functionId = input.args.functionId ?? process.env.PLATFORM_AIP_LOGIC_ACCEPTANCE_FUNCTION_ID;
  const suiteId = input.args.suiteId ?? process.env.PLATFORM_AIP_LOGIC_ACCEPTANCE_SUITE_ID;
  const functionInputJson = input.args.functionInputJson ?? process.env.PLATFORM_AIP_LOGIC_ACCEPTANCE_FUNCTION_INPUT_JSON;
  assert(functionId, "--execute requires --function-id or PLATFORM_AIP_LOGIC_ACCEPTANCE_FUNCTION_ID");
  assert(suiteId, "--execute requires --suite-id or PLATFORM_AIP_LOGIC_ACCEPTANCE_SUITE_ID");
  assert(functionInputJson, "--execute requires --function-input-json or PLATFORM_AIP_LOGIC_ACCEPTANCE_FUNCTION_INPUT_JSON");
  const functionInput = record(JSON.parse(functionInputJson));
  for (const registry of input.logicRegistries) {
    assert(records(registry.functions).some((item) => text(item.id) === functionId), `Logic Function ${functionId} is not visible to both users`);
    assert(records(registry.evalSuites).some((item) => text(item.id) === suiteId), `Evaluation Suite ${suiteId} is not visible to both users`);
  }
  const runBody = { functionId, input: functionInput, mode: "read_only", dryRun: true };
  const runs = await Promise.all([request(input.sessions.a, `/api/v1/logic/runs?${input.scope}`, { method: "POST", body: runBody }), request(input.sessions.b, `/api/v1/logic/runs?${input.scope}`, { method: "POST", body: runBody })]);
  const evalBody = { suiteId, functionId, mode: "read_only", dryRun: true };
  const evalRuns = await Promise.all([request(input.sessions.a, `/api/v1/logic/eval-runs?${input.scope}`, { method: "POST", body: evalBody }), request(input.sessions.b, `/api/v1/logic/eval-runs?${input.scope}`, { method: "POST", body: evalBody })]);
  const receipts = [];
  for (let index = 0; index < evalRuns.length; index += 1) {
    const receipt = record(evalRuns[index].resultDatasetWrite);
    assert(text(receipt.resourceId), "Evaluation Suite did not return a resultDatasetWrite receipt");
    const files = await request(index === 0 ? input.sessions.a : input.sessions.b, `/api/v1/projects/${encodeURIComponent(input.projectId)}/resources/${encodeURIComponent(text(receipt.resourceId))}/files?limit=100`);
    const listedFiles = records(files.items);
    assert(listedFiles.some((file) => text(file.fileName) === text(receipt.fileName)), `result Dataset file ${text(receipt.fileName)} is absent from the project resource`);
    receipts.push({ resourceId: text(receipt.resourceId), fileName: text(receipt.fileName), rowCount: Number(receipt.rowCount ?? 0), fileVerified: true });
  }
  return {
    functionId,
    suiteId,
    runIds: runs.map((value) => text(record(value.run).runId)),
    evalRunIds: evalRuns.map((value) => text(record(value.evalRun).evalRunId)),
    resultDatasets: receipts
  };
}

async function loginAcceptanceUser(base, prefix) {
  const username = process.env[`${prefix}_USERNAME`];
  const password = process.env[`${prefix}_PASSWORD`];
  const organizationId = process.env[`${prefix}_ORGANIZATION_ID`];
  const spaceId = process.env[`${prefix}_SPACE_ID`];
  assert(username && password && organizationId && spaceId, `${prefix}_USERNAME, _PASSWORD, _ORGANIZATION_ID and _SPACE_ID are required`);
  const status = await platformRequestJson(base, "/api/v1/auth/status");
  assert(status.body?.requireLogin !== false, "two-user acceptance cannot run while authentication is disabled");
  assert(status.body?.bootstrapRequired !== true, "two-user acceptance refuses to bootstrap or mutate authentication state");
  const login = await platformRequestJson(base, "/api/v1/auth/login", {
    method: "POST",
    headers: { Origin: base, "Sec-Fetch-Site": "same-origin" },
    body: { organizationId, spaceId, usernameOrEmail: username, password }
  });
  assert(login.ok, `${prefix} login returned HTTP ${login.status}`);
  const setCookies = typeof login.headers.getSetCookie === "function" ? login.headers.getSetCookie() : [login.headers.get("set-cookie")].filter(Boolean);
  const pairs = setCookies.map((value) => value.split(";", 1)[0]).filter(Boolean);
  const csrfCookie = pairs.find((value) => value.startsWith("platform_csrf="));
  assert(pairs.length > 0, `${prefix} login did not set a session cookie`);
  return { base, cookie: pairs.join("; "), csrfToken: csrfCookie ? decodeURIComponent(csrfCookie.slice("platform_csrf=".length)) : "" };
}

async function request(session, route, options = {}) {
  const response = await platformSessionRequestJson(session, route, options);
  if (!response.ok) throw new Error(`${options.method ?? "GET"} ${route.split("?")[0]} returned HTTP ${response.status}: ${safeError(response.body)}`);
  return record(response.body);
}

async function rawRequest(session, route, options = {}) {
  return platformSessionRequestJson(session, route, options);
}

function ontologyTypeIds(ontologies, preferred) {
  const sets = ontologies.map((ontology) => new Set(records(record(ontology).objectTypes).map((item) => text(item.id)).filter(Boolean)));
  if (preferred) return sets.every((set) => set.has(preferred)) ? [preferred] : [];
  return [...sets[0]].filter((id) => sets.slice(1).every((set) => set.has(id))).sort();
}

function traversalCount(value) {
  const item = record(value);
  for (const key of ["records", "objects", "linkedObjects", "results"]) if (Array.isArray(item[key])) return item[key].length;
  return Number(item.total ?? item.count ?? 0);
}

function requiredText(value, label) {
  const normalized = text(value);
  if (!normalized) throw new Error(`${label} is required`);
  return normalized;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function safeError(value) {
  const body = record(value);
  return text(body.publicMessage) || text(body.error) || `response kind ${text(body.kind) || "unknown"}`;
}

function reportFatalError(error) {
  const message = error instanceof Error ? error.message : "unknown acceptance failure";
  process.stderr.write(`AIP Logic/Ontology acceptance failed: ${message}\n`);
  process.exitCode = 1;
}
