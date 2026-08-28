import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  VERTEX_GRAPH_RESOURCE_TYPE,
  appendVertexGraphRevision,
  createVertexGraphDocument
} from "#shared/vertex";
import { PlatformProjectError } from "./platform_project_errors.js";
import { applyResourceUpdate, buildResourceRecord } from "./platform_project_model.js";

describe("Vertex project resource validation", () => {
  it("accepts the versioned reference-only graph contract", () => {
    const base = createVertexGraphDocument("graph-one", "Port network");
    const content = appendVertexGraphRevision(base, base.graph, {
      savedAt: "2026-08-13T00:00:00.000Z",
      savedBy: "operator-one"
    });
    const { resource } = buildResourceRecord("project-one", {
      name: "Port network",
      actor: "operator-one",
      kind: "workspace",
      resourceType: VERTEX_GRAPH_RESOURCE_TYPE,
      metadata: { content }
    });
    assert.equal(resource.resourceType, VERTEX_GRAPH_RESOURCE_TYPE);
    assert.deepEqual(resource.metadata?.content, content);
  });

  it("fails closed when graph metadata is missing or malformed", () => {
    assert.throws(() => buildResourceRecord("project-one", {
      name: "Broken graph",
      actor: "operator-one",
      kind: "workspace",
      resourceType: VERTEX_GRAPH_RESOURCE_TYPE,
      metadata: { content: { kind: "vertex_graph_document", version: 99 } }
    }), (error) => error instanceof PlatformProjectError && error.status === 400);
  });

  it("keeps the contract enforced after a resource type transition", () => {
    const { resource } = buildResourceRecord("project-one", {
      name: "File",
      actor: "operator-one",
      kind: "workspace",
      resourceType: "runtime-analysis",
      metadata: { source: "test" }
    });
    assert.throws(() => applyResourceUpdate(resource, {
      actor: "operator-one",
      resourceType: VERTEX_GRAPH_RESOURCE_TYPE
    }), (error) => error instanceof PlatformProjectError && error.status === 400);
  });
});
