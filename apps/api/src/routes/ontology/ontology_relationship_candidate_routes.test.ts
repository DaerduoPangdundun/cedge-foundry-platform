import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { FoundryConfigDraftRecord } from "#shared/foundry-config";
import {
  ontologyRelationshipCandidateObjectTypes,
  ontologyRelationshipExistingEndpointPairs,
  ontologyRelationshipExistingObjectTypePairs
} from "./ontology_relationship_candidate_routes.js";
import {
  relationshipEndpointPair,
  relationshipObjectTypePair
} from "../../ontology/relationships/ontology_relationship_candidate_discovery.js";

describe("Ontology relationship candidate route model", () => {
  it("overlays active project drafts onto published relationship field declarations", () => {
    const declarations = ontologyRelationshipCandidateObjectTypes({
      objectTypes: [{
        id: "School",
        projectId: "project-hk",
        label: { default: "School" },
        description: { default: "School" },
        category: "entity",
        primaryKey: "schoolNo",
        displayField: "schoolNo",
        dataSources: [],
        properties: [{ id: "schoolNo", label: { default: "School no" }, type: "string", sourceField: "OLD_FIELD" }],
        tools: []
      }]
    }, [draft({
      objectTypes: [{
        id: "School",
        properties: [{ id: "schoolNo", sourceField: "SCHOOL NO." }]
      }, {
        id: "SchoolFee",
        properties: [{ id: "schoolNumber", sourceField: "SchoolNumber" }]
      }]
    })], "project-hk");

    assert.deepEqual(declarations, [{
      id: "School",
      properties: [{ id: "schoolNo", sourceField: "SCHOOL NO." }]
    }, {
      id: "SchoolFee",
      properties: [{ id: "schoolNumber", sourceField: "SchoolNumber" }]
    }]);
  });

  it("excludes rejected drafts and records property-specific existing link pairs", () => {
    const active = draft({ links: [{
      id: "school-fee",
      from: "School",
      to: "SchoolFee",
      sourceProperty: "schoolNo",
      targetProperty: "schoolNumber"
    }] });
    const rejected = { ...draft({ objectTypes: [{ id: "Rejected", properties: [{ id: "id", sourceField: "ID" }] }] }), status: "rejected" as const };
    const declarations = ontologyRelationshipCandidateObjectTypes({ objectTypes: [] }, [active, rejected], "project-hk");
    const pairs = ontologyRelationshipExistingEndpointPairs({ links: [] }, [active, rejected], "project-hk");
    const objectPairs = ontologyRelationshipExistingObjectTypePairs({ links: [] }, [active, rejected], "project-hk");

    assert.deepEqual(declarations, []);
    assert.deepEqual([...pairs], [relationshipEndpointPair("School", "schoolNo", "SchoolFee", "schoolNumber")]);
    assert.deepEqual([...objectPairs], [relationshipObjectTypePair("School", "SchoolFee")]);
  });

  it("excludes cross-project and unvalidated drafts from discovery declarations", () => {
    const crossProject = {
      ...draft({ objectTypes: [{ id: "OtherProjectSchool", properties: [{ id: "schoolNo", sourceField: "SchoolNo" }] }] }),
      projectId: "project-sg",
      projectBinding: { projectId: "project-sg" }
    };
    const unvalidated = {
      ...draft({ objectTypes: [{ id: "InvalidSchool", properties: [{ id: "schoolNo", sourceField: "SchoolNo" }] }] }),
      validation: {
        ok: false,
        checkedAt: "2026-08-08T00:00:00.000Z",
        errors: ["invalid"],
        warnings: []
      }
    };

    assert.deepEqual(ontologyRelationshipCandidateObjectTypes(
      { objectTypes: [] },
      [crossProject, unvalidated],
      "project-hk"
    ), []);
  });
});

function draft(payload: Record<string, unknown>): FoundryConfigDraftRecord {
  return {
    draftId: "draft-one",
    kind: "ontology",
    title: "Draft",
    status: "validated",
    createdAt: "2026-08-08T00:00:00.000Z",
    updatedAt: "2026-08-08T00:00:00.000Z",
    createdBy: "test",
    projectId: "project-hk",
    projectBinding: { projectId: "project-hk" },
    payload,
    notes: [],
    validation: {
      ok: true,
      checkedAt: "2026-08-08T00:00:00.000Z",
      errors: [],
      warnings: []
    }
  };
}
