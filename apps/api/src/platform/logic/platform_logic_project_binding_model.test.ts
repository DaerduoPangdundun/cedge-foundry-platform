import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicDraftRecord, LogicFunctionDefinition } from "#shared/logic";
import {
  LogicProjectBindingModelError,
  archiveLogicDraftRecord,
  normalizeLogicProjectBinding,
  withLogicProjectBinding
} from "./platform_logic_project_binding_model.js";

describe("platform logic project binding model", () => {
  it("normalizes project binding from request ids before definition ids", () => {
    const binding = normalizeLogicProjectBinding({
      projectId: "project-request",
      resourceId: "resource-request",
      definition: {
        ...logicDefinition(),
        projectBinding: {
          projectId: "project-definition",
          resourceId: "resource-definition",
          resourceType: "runtime-logic"
        }
      }
    });

    assert.deepEqual(binding, {
      projectId: "project-request",
      resourceId: "resource-request",
      resourceType: "runtime-logic"
    });
  });

  it("requires projectId and resourceId together", () => {
    assert.throws(
      () => normalizeLogicProjectBinding({ projectId: "project-1", definition: logicDefinition() }),
      (error) => error instanceof LogicProjectBindingModelError && error.status === 400
    );
  });

  it("applies and omits project binding immutably", () => {
    const definition = logicDefinition();

    assert.equal(withLogicProjectBinding(definition, undefined), definition);
    assert.deepEqual(withLogicProjectBinding(definition, {
      projectId: "project-1",
      resourceId: "resource-1",
      resourceType: "runtime-logic"
    }).projectBinding, {
      projectId: "project-1",
      resourceId: "resource-1",
      resourceType: "runtime-logic"
    });
  });

  it("archives drafts with a deterministic actor and timestamp", () => {
    const archived = archiveLogicDraftRecord(logicDraft(), "logic-editor", "2026-05-26T00:00:00.000Z");

    assert.equal(archived.status, "draft");
    assert.equal(archived.archivedAt, "2026-05-26T00:00:00.000Z");
    assert.equal(archived.archivedBy, "logic-editor");
  });
});

function logicDraft(): LogicDraftRecord {
  return {
    draftId: "draft-1",
    title: "Draft",
    status: "publish_ready",
    definition: logicDefinition(),
    validationProblems: [],
    createdBy: "creator",
    createdAt: "2026-05-25T00:00:00.000Z",
    updatedAt: "2026-05-25T00:00:00.000Z",
    publishedBy: "publisher",
    publishedAt: "2026-05-25T00:00:00.000Z",
    publishedFunctionId: "logic.published.draft-1"
  };
}

function logicDefinition(): LogicFunctionDefinition {
  return {
    id: "logic.project.classifier",
    title: "Classifier",
    description: "Project-bound classifier",
    version: "1.0.0",
    status: "draft",
    inputs: [{ id: "query", label: "Query", type: "string", required: true }],
    outputs: [{ id: "answer", label: "Answer", type: "string", required: true }],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: ["WorkOrder"], readPolicy: "current_user" },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "summary"
    },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-05-25T00:00:00.000Z"
  };
}
