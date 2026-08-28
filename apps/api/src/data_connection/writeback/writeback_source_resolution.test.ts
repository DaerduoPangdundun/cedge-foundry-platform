import assert from "node:assert/strict";
import test from "node:test";
import type { DataConnectionRegistryResponse, DataConnectionSource } from "#shared/data-connection";
import { registryHasWriteBackSource, writeBackSourceId } from "./writeback_source_resolution.js";

test("writeback source resolution prefers the configured project resource binding", () => {
  const registry = {
    sources: [
      source("base-gmail", []),
      source("configured-gmail", [{
        projectId: "school-project",
        resourceId: "gmail-resource",
        resourceType: "data-connection-source",
        origin: "configured_source",
        configurationOwner: "project",
        configuration: {}
      }])
    ]
  } as DataConnectionRegistryResponse;
  const request = {
    sourceTypeId: "gmail-personal",
    objectRef: "gmail:me:messages",
    projectId: "school-project",
    resourceId: "gmail-resource",
    resourceType: "data-connection-source"
  };
  assert.equal(registryHasWriteBackSource(registry, request), true);
  assert.equal(writeBackSourceId(registry, request), "configured-gmail");
});

test("writeback source resolution preserves a proposal's recorded source identity", () => {
  const registry = { sources: [source("configured-gmail", [])] } as DataConnectionRegistryResponse;
  assert.equal(writeBackSourceId(registry, {
    sourceTypeId: "gmail-personal",
    objectRef: "gmail:me:messages",
    sourceId: "configured-gmail"
  }), "configured-gmail");
});

function source(id: string, projectBindings: NonNullable<DataConnectionSource["projectBindings"]>): DataConnectionSource {
  return {
    id,
    name: id,
    kind: "gmail-personal",
    status: "ready",
    runtime: { placement: "foundry_worker", workerTypes: ["foundry_worker"] },
    system: "Google Gmail",
    description: "test",
    owner: "test",
    authMode: "oauth2",
    ontologyDataSources: [],
    capabilities: [],
    syncIds: [],
    agentIds: [],
    webhookIds: [],
    objectRefs: ["gmail:me:messages"],
    security: { policyIds: [], principalIds: [], groupIds: [] },
    projectBindings,
    health: { configured: true, summary: "ready", diagnostics: [] }
  } as unknown as DataConnectionSource;
}
