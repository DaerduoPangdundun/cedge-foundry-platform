#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import process from "node:process";
import { workshopSavedObjectSetBindingMatches } from "../lib/platform_workshop_saved_object_set_binding_contract.mjs";

await loadDotEnv();

const args = parseArgs(process.argv.slice(2));
const configPath = required(args.config, "--config is required");
const config = JSON.parse(await readFile(configPath, "utf8"));
validateConfig(config);

const apiBase = (args.api ?? process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/, "");
const session = await authenticate(apiBase);
const apply = args.apply === "true";
const binding = config.workshopBinding;
const workshopScope = new URLSearchParams({
  projectId: config.projectId,
  resourceId: binding.resourceId,
  resourceType: binding.resourceType
});
const draftResponse = await requestJson(
  apiBase,
  `/api/v1/workshop/drafts/${encodeURIComponent(binding.draftId)}?${workshopScope}`,
  { cookie: session.cookie }
);
if (!draftResponse.ok) throw new Error(`Workshop draft lookup returned HTTP ${draftResponse.status}`);
const draft = draftResponse.body?.draft;
if (!draft?.payload || typeof draft.payload !== "object") throw new Error("Workshop draft payload is unavailable");

const existingVariables = Array.isArray(draft.payload.objectVariables) ? draft.payload.objectVariables : [];
const existingWidgets = Array.isArray(draft.payload.placedWidgets) ? draft.payload.placedWidgets : [];
const desiredVariable = {
  id: binding.variable.id,
  objectTypeId: binding.variable.objectTypeId,
  name: binding.variable.name,
  source: "saved_object_set",
  defaultValue: "empty_object_set",
  savedObjectSetId: config.objectSetId,
  operationalRole: binding.variable.operationalRole
};
const variableById = new Map(existingVariables.map((variable) => [variable.id, { ...variable }]));
const changes = [];
const currentDesiredVariable = variableById.get(desiredVariable.id);
if (!workshopSavedObjectSetBindingMatches(currentDesiredVariable, desiredVariable)) {
  changes.push({
    variableId: desiredVariable.id,
    objectSetId: desiredVariable.savedObjectSetId,
    before: currentDesiredVariable ?? null,
    after: desiredVariable
  });
}
variableById.set(desiredVariable.id, { ...(variableById.get(desiredVariable.id) ?? {}), ...desiredVariable });

const observations = [];
for (const variable of variableById.values()) {
  if (!variable.savedObjectSetId) continue;
  const response = await requestJson(
    apiBase,
    `/api/v1/object-sets/saved/${encodeURIComponent(variable.savedObjectSetId)}?${new URLSearchParams({
      projectId: config.projectId,
      resourceId: binding.resourceId,
      resourceType: binding.resourceType,
      objectIdsLimit: "100"
    })}`,
    { cookie: session.cookie }
  );
  if (!response.ok || !response.body?.objectSet) {
    throw new Error(`Saved ObjectSet ${variable.savedObjectSetId} is not readable from the Workshop project scope`);
  }
  const objectSet = response.body.objectSet;
  if (objectSet.objectTypeId !== variable.objectTypeId) {
    throw new Error(`Workshop variable ${variable.id} expects ${variable.objectTypeId} but ${variable.savedObjectSetId} contains ${objectSet.objectTypeId}`);
  }
  if ((objectSet.total ?? 0) === 0 && variable.operationalRole) {
    throw new Error(`Operational Workshop variable ${variable.id} cannot bind an empty Saved ObjectSet`);
  }
  observations.push({
    variableId: variable.id,
    objectSetId: variable.savedObjectSetId,
    total: objectSet.total,
    totalMode: objectSet.objectIdsTotalMode ?? "exact",
    membershipVersion: objectSet.membershipVersion,
    observedAt: objectSet.updatedAt ?? objectSet.savedAt
  });
}

const widgetById = new Map(existingWidgets.map((widget) => [widget.id, { ...widget }]));
for (const repair of binding.actionBindings ?? []) {
  const widget = widgetById.get(repair.widgetId);
  const inputVariable = variableById.get(repair.variableId);
  const outputVariable = variableById.get(repair.outputVariableId);
  if (!widget || widget.kind !== "actionForm") throw new Error(`Action widget ${repair.widgetId} is unavailable`);
  if (!inputVariable || inputVariable.objectTypeId !== repair.primaryObjectTypeId) {
    throw new Error(`Action input variable ${repair.variableId} must use ${repair.primaryObjectTypeId}`);
  }
  if (!outputVariable) throw new Error(`Action output variable ${repair.outputVariableId} is unavailable`);
  const before = {
    variableId: widget.variableId,
    outputVariableId: widget.outputVariableId,
    outputObjectTypeId: outputVariable.objectTypeId
  };
  widget.variableId = repair.variableId;
  widget.outputVariableId = repair.outputVariableId;
  outputVariable.objectTypeId = repair.primaryObjectTypeId;
  const after = {
    variableId: widget.variableId,
    outputVariableId: widget.outputVariableId,
    outputObjectTypeId: outputVariable.objectTypeId
  };
  if (JSON.stringify(before) !== JSON.stringify(after)) {
    changes.push({ actionWidgetId: repair.widgetId, actionId: widget.actionId, before, after });
  }
}

const payload = {
  ...draft.payload,
  objectVariables: Array.from(variableById.values()),
  placedWidgets: Array.from(widgetById.values())
};
let savedDraft;
if (apply && changes.length) {
  const response = await requestJson(
    apiBase,
    `/api/v1/workshop/drafts/${encodeURIComponent(binding.draftId)}?${workshopScope}`,
    {
      method: "PUT",
      cookie: session.cookie,
      csrfToken: session.csrfToken,
      body: {
        appId: draft.appId,
        resourceName: draft.resourceName,
        title: draft.title,
        purpose: draft.purpose,
        draft: payload
      }
    }
  );
  if (!response.ok) throw new Error(`Workshop draft update returned HTTP ${response.status}: ${JSON.stringify(response.body)}`);
  savedDraft = response.body?.draft;
}

let approval;
if (args["request-approval"] === "true") {
  if (!apply) throw new Error("--request-approval true requires --apply true");
  const response = await requestJson(
    apiBase,
    `/api/v1/workshop/drafts/${encodeURIComponent(binding.draftId)}/publish-approval?${workshopScope}`,
    {
      method: "POST",
      cookie: session.cookie,
      csrfToken: session.csrfToken,
      body: {
        notes: binding.approvalNotes ?? "Publish governed Saved ObjectSet bindings after independent review."
      }
    }
  );
  if (!response.ok) throw new Error(`Workshop approval request returned HTTP ${response.status}: ${JSON.stringify(response.body)}`);
  approval = response.body?.approval;
}

console.log(JSON.stringify({
  ok: true,
  kind: "platform_workshop_saved_object_set_reconciliation",
  mode: apply ? "applied" : "dry_run",
  projectId: config.projectId,
  draftId: binding.draftId,
  beforeVersion: draft.version,
  afterVersion: savedDraft?.version ?? draft.version,
  changes,
  observations,
  ...(approval ? {
    approval: {
      approvalId: approval.approvalId,
      status: approval.status,
      requestedBy: approval.requestedBy
    }
  } : {})
}, null, 2));

function validateConfig(value) {
  required(value?.projectId, "config.projectId is required");
  required(value?.objectSetId, "config.objectSetId is required");
  const binding = value?.workshopBinding;
  if (!binding || typeof binding !== "object") throw new Error("config.workshopBinding is required");
  for (const field of ["draftId", "resourceId", "resourceType"]) required(binding[field], `config.workshopBinding.${field} is required`);
  for (const field of ["id", "objectTypeId", "name", "operationalRole"]) {
    required(binding.variable?.[field], `config.workshopBinding.variable.${field} is required`);
  }
  if (binding.actionBindings !== undefined && !Array.isArray(binding.actionBindings)) {
    throw new Error("config.workshopBinding.actionBindings must be an array");
  }
  for (const [index, repair] of (binding.actionBindings ?? []).entries()) {
    for (const field of ["widgetId", "variableId", "outputVariableId", "primaryObjectTypeId"]) {
      required(repair?.[field], `config.workshopBinding.actionBindings[${index}].${field} is required`);
    }
  }
}

async function authenticate(base) {
  const status = await requestJson(base, "/api/v1/auth/status");
  if (!status.body?.requireLogin) return { cookie: "", csrfToken: "" };
  const username = process.env.PLATFORM_AUTH_ADMIN_USERNAME
    ?? process.env.PLATFORM_AUTH_DEV_ADMIN_USERNAME
    ?? "admin";
  const password = process.env.PLATFORM_AUTH_ADMIN_PASSWORD
    ?? process.env.PLATFORM_AUTH_DEV_ADMIN_PASSWORD;
  if (!password) throw new Error("A local platform admin password is required in .env.");
  const endpoint = status.body.bootstrapRequired ? "/api/v1/auth/bootstrap" : "/api/v1/auth/login";
  const body = status.body.bootstrapRequired
    ? { username, displayName: "Platform Admin", password }
    : { usernameOrEmail: username, password };
  const response = await requestJson(base, endpoint, { method: "POST", body });
  if (!response.ok) throw new Error(`authentication returned HTTP ${response.status}`);
  const cookies = typeof response.headers.getSetCookie === "function"
    ? response.headers.getSetCookie()
    : [response.headers.get("set-cookie")].filter(Boolean);
  const pairs = cookies.map((value) => value.split(";", 1)[0]).filter(Boolean);
  const csrf = pairs.find((value) => value.startsWith("platform_csrf="));
  return {
    cookie: pairs.join("; "),
    csrfToken: csrf ? decodeURIComponent(csrf.slice("platform_csrf=".length)) : ""
  };
}

async function requestJson(base, route, options = {}) {
  const method = options.method ?? "GET";
  const response = await fetch(`${base}${route}`, {
    method,
    headers: {
      Accept: "application/json",
      "X-Requested-With": "XMLHttpRequest",
      ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(options.cookie ? { Cookie: options.cookie } : {}),
      ...(options.csrfToken && method !== "GET" ? { "X-Platform-CSRF-Token": options.csrfToken } : {})
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) })
  });
  const text = await response.text();
  let body;
  try { body = text ? JSON.parse(text) : {}; } catch { body = { error: "non-JSON response" }; }
  return { ok: response.ok, status: response.status, body, headers: response.headers };
}

async function loadDotEnv() {
  let content = "";
  try { content = await readFile(new URL("../../.env", import.meta.url), "utf8"); } catch { return; }
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator <= 0) continue;
    const key = line.slice(0, separator).trim();
    if (process.env[key] !== undefined) continue;
    let value = line.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    process.env[key] = value;
  }
}

function parseArgs(values) {
  const parsed = {};
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (!value?.startsWith("--")) continue;
    parsed[value.slice(2)] = values[index + 1]?.startsWith("--") ? "true" : values[++index] ?? "true";
  }
  return parsed;
}

function required(value, message) {
  if (typeof value !== "string" || !value.trim()) throw new Error(message);
  return value.trim();
}
