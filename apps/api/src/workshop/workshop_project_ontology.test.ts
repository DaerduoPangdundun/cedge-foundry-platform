import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import type { OntologyObjectTypeDefinition } from "#shared/ontology";
import { projectScopedWorkshopCandidateObjectTypes } from "./workshop_project_ontology.js";

describe("project-scoped Workshop ontology candidates", () => {
  it("includes only validated same-project ontology drafts", async () => {
    const drafts = [
      draft("candidate", "project-one", "in_review", true),
      draft("unvalidated", "project-one", "draft", true),
      draft("invalid", "project-one", "validated", false),
      draft("other-project", "project-two", "in_review", true)
    ];
    const objectTypes = await projectScopedWorkshopCandidateObjectTypes({
      projectId: "project-one",
      ontology: {
        registry: () => registry([objectType("ActiveType")])
      } as never,
      foundryConfig: {
        forTenant() {
          return this;
        },
        async listDrafts() {
          return drafts;
        }
      } as never
    });

    assert.deepEqual(objectTypes.map((objectType) => objectType.id).sort(), [
      "ActiveType",
      "candidate"
    ]);
  });
});

function draft(
  id: string,
  projectId: string,
  status: FoundryConfigDraftRecord["status"],
  valid: boolean
): FoundryConfigDraftRecord {
  return {
    draftId: `draft-${id}`,
    kind: "ontology_object_type",
    title: id,
    status,
    createdAt: "2026-07-23T00:00:00.000Z",
    updatedAt: "2026-07-23T00:00:00.000Z",
    createdBy: "tester",
    projectId,
    payload: objectType(id) as unknown as Record<string, unknown>,
    notes: [],
    validation: {
      ok: valid,
      checkedAt: "2026-07-23T00:00:00.000Z",
      errors: valid ? [] : ["invalid"],
      warnings: []
    }
  };
}

function objectType(id: string): OntologyObjectTypeDefinition {
  return {
    id,
    label: { default: id },
    description: { default: "" },
    category: "test",
    primaryKey: "id",
    displayField: "name",
    dataSources: [],
    properties: [],
    tools: []
  };
}

function registry(objectTypes: OntologyObjectTypeDefinition[]) {
  return {
    objectTypes,
    links: [],
    dataSources: [],
    sourceMappings: [],
    queryPatterns: [],
    sharedProperties: [],
    groups: [],
    interfaces: [],
    valueTypes: [],
    ontologyCodeRepositories: []
  } as never;
}
