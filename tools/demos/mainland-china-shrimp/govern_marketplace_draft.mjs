#!/usr/bin/env node

import process from "node:process";
import {
  createPlatformApiKeySession,
  createPlatformAuthenticatedSession,
  loadPlatformDotEnv,
  platformSessionRequestJson,
} from "../../lib/platform_authenticated_api.mjs";

const args = new Map(
  process.argv.slice(2).map((argument) => {
    const separator = argument.indexOf("=");
    return separator === -1
      ? [argument.replace(/^--/u, ""), "true"]
      : [argument.slice(0, separator).replace(/^--/u, ""), argument.slice(separator + 1)];
  }),
);
const action = requiredArgument("action");
const projectId = requiredArgument("project-id");
const draftId = requiredArgument("draft-id");
const apiBase = (process.env.PLATFORM_API_BASE_URL ?? "http://127.0.0.1:8790").replace(/\/+$/u, "");

if (!["inspect", "validate", "review", "publish"].includes(action)) {
  throw new Error("--action must be inspect, validate, review, or publish");
}

await loadPlatformDotEnv(new URL("../../../.env", import.meta.url));
const session = process.env.PLATFORM_API_KEY?.trim()
  ? createPlatformApiKeySession(apiBase, process.env.PLATFORM_API_KEY)
  : await createPlatformAuthenticatedSession(apiBase);
const route = `/api/v1/foundry-config/drafts/${encodeURIComponent(draftId)}`;
const query = `projectId=${encodeURIComponent(projectId)}`;
const beforeResponse = await request(`${route}?${query}`);
const before = record(beforeResponse.draft, "draft");

let response = beforeResponse;
if (action === "validate") {
  response = await request(`${route}/validate?${query}`, { method: "POST" });
}
if (action === "review" || action === "publish") {
  const expectedStatuses = action === "review" ? ["draft", "validated"] : ["in_review"];
  if (!expectedStatuses.includes(before.status)) {
    throw new Error(`Marketplace draft must be ${expectedStatuses.join(" or ")} before ${action}; received ${String(before.status)}`);
  }
  const changeTicket = requiredArgument("change-ticket");
  const note = requiredArgument("note");
  response = await request(`${route}/${action}?${query}`, {
    method: "POST",
    body: {
      changeTicket,
      notes: [note],
      expectedStatus: before.status,
      expectedUpdatedAt: before.updatedAt,
      expectedRevision: before.revision,
    },
  });
}

const draft = record(response.draft, "response draft");
console.log(JSON.stringify({
  ok: true,
  action,
  draft: {
    draftId: draft.draftId,
    status: draft.status,
    revision: draft.revision,
    updatedAt: draft.updatedAt,
    validation: draft.validation,
    publishedVersion: draft.publishedVersion,
  },
  validation: response.validation,
}, null, 2));

async function request(path, options = {}) {
  const result = await platformSessionRequestJson(session, path, options);
  if (!result.ok) {
    throw new Error(`${options.method ?? "GET"} ${path} returned HTTP ${result.status}: ${JSON.stringify(result.body)}`);
  }
  return record(result.body, "response");
}

function requiredArgument(name) {
  const value = args.get(name)?.trim();
  if (!value) throw new Error(`--${name}=... is required`);
  return value;
}

function record(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
  return value;
}
