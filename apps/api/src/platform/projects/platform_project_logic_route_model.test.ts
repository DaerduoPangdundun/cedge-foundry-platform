import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicDraftRecord, LogicFunctionDefinition } from "#shared/logic";
import type { PlatformProjectResourceRecord } from "./platform_project_contract.js";
import {
  bindProjectLogicDefinition,
  projectLogicBinding,
  projectLogicDraftUpsertRequest,
  projectLogicListRouteResponse,
  projectLogicMutationRouteResponse,
  projectLogicResourceCreateRequest,
  projectLogicResourceMetadata,
  projectLogicResourceUpdateRequest,
  projectLogicTitle
} from "./platform_project_logic_route_model.js";

describe("platform project logic route model", () => {
  it("derives project logic resource titles and create requests", () => {
    const definition = makeLogicDefinition({ title: "Definition Title" });

    assert.equal(projectLogicTitle({ definition, resourceName: " Resource Title " }), "Resource Title");
    assert.equal(projectLogicTitle({ definition, title: " Body Title " }), "Body Title");
    assert.equal(projectLogicTitle({ definition }), "Definition Title");
    assert.equal(projectLogicTitle({ definition: makeLogicDefinition({ title: "" }), draftId: " draft-id " }), "draft-id");

    assert.deepEqual(projectLogicResourceCreateRequest({ definition, resourceName: "Triage" }, "project-owner"), {
      name: "Triage",
      kind: "repository",
      resourceType: "runtime-logic",
      icon: "function",
      status: "draft",
      section: "aipLogic",
      actor: "project-owner",
      tags: ["aip-logic"],
      metadata: {
        artifactType: "aip-logic"
      }
    });
  });

  it("binds logic definitions and upsert requests to project resources", () => {
    const binding = projectLogicBinding("project-1", "resource-1");
    const definition = makeLogicDefinition({ tags: ["aip-logic", "triage"] });
    const bound = bindProjectLogicDefinition(definition, binding);

    assert.deepEqual(bound.projectBinding, binding);
    assert.deepEqual(bound.tags, ["aip-logic", "triage", "project:project-1", "resource:resource-1"]);
    assert.deepEqual(definition.tags, ["aip-logic", "triage"]);

    const request = projectLogicDraftUpsertRequest({
      draftId: "draft-1",
      actor: "request-actor",
      definition
    }, "route-actor", binding);

    assert.equal(request.actor, "route-actor");
    assert.equal(request.projectId, "project-1");
    assert.equal(request.resourceId, "resource-1");
    assert.deepEqual(request.definition.projectBinding, binding);
  });

  it("builds project logic resource metadata and update requests", () => {
    const draft = makeDraft({
      status: "publish_ready",
      publishedFunctionId: "logic.project.triage@1.0.0"
    });

    assert.deepEqual(projectLogicResourceMetadata(draft, { retained: true }), {
      retained: true,
      artifactType: "aip-logic",
      draftId: "draft-1",
      definitionId: "logic.project.triage",
      publishedFunctionId: "logic.project.triage@1.0.0",
      ontologyObjectTypeIds: ["part"],
      updatedAt: "2026-05-24T00:00:00.000Z"
    });

    assert.deepEqual(projectLogicResourceUpdateRequest(draft, { retained: true }, "publisher"), {
      status: "active",
      section: "aipLogic",
      actor: "publisher",
      tags: ["aip-logic", "publish_ready"],
      metadata: {
        retained: true,
        artifactType: "aip-logic",
        draftId: "draft-1",
        definitionId: "logic.project.triage",
        publishedFunctionId: "logic.project.triage@1.0.0",
        ontologyObjectTypeIds: ["part"],
        updatedAt: "2026-05-24T00:00:00.000Z"
      }
    });
  });

  it("builds project logic list and mutation route responses", () => {
    const logicResource = makeResource({ resourceId: "logic-resource", resourceType: "runtime-logic" });
    const fileResource = makeResource({ resourceId: "file-resource", resourceType: "upload-files" });
    const draft = makeDraft();

    assert.deepEqual(projectLogicListRouteResponse(
      "project-1",
      [logicResource, fileResource],
      [draft],
      "2026-05-24T01:00:00.000Z"
    ), {
      ok: true,
      kind: "platform_project_logic",
      generatedAt: "2026-05-24T01:00:00.000Z",
      projectId: "project-1",
      resources: [logicResource],
      drafts: [draft]
    });

    assert.deepEqual(projectLogicMutationRouteResponse(
      "project-1",
      logicResource,
      draft,
      "2026-05-24T01:00:00.000Z"
    ), {
      ok: true,
      kind: "platform_project_logic",
      generatedAt: "2026-05-24T01:00:00.000Z",
      projectId: "project-1",
      resource: logicResource,
      draft
    });
  });
});

function makeLogicDefinition(patch: Partial<LogicFunctionDefinition> = {}): LogicFunctionDefinition {
  return {
    id: "logic.project.triage",
    title: "Project Triage",
    description: "Route model test logic",
    version: "0.1.0",
    status: "draft",
    inputs: [],
    outputs: [],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: {
      objectTypeIds: ["part"],
      readPolicy: "current_user"
    },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "summary"
    },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-05-24T00:00:00.000Z",
    ...patch
  };
}

function makeDraft(patch: Partial<LogicDraftRecord> = {}): LogicDraftRecord {
  return {
    draftId: "draft-1",
    projectId: "project-1",
    resourceId: "resource-1",
    status: "draft",
    title: "Project Triage",
    definition: makeLogicDefinition(),
    validationProblems: [],
    createdBy: "author",
    createdAt: "2026-05-24T00:00:00.000Z",
    updatedAt: "2026-05-24T00:00:00.000Z",
    ...patch
  };
}

function makeResource(patch: Partial<PlatformProjectResourceRecord> = {}): PlatformProjectResourceRecord {
  return {
    resourceId: "resource-1",
    projectId: "project-1",
    name: "Project Logic",
    kind: "repository",
    resourceType: "runtime-logic",
    status: "draft",
    icon: "function",
    createdAt: "2026-05-24T00:00:00.000Z",
    createdBy: "author",
    updatedAt: "2026-05-24T00:00:00.000Z",
    updatedBy: "author",
    tags: ["aip-logic"],
    section: "aipLogic",
    ...patch
  };
}
