import { describe, expect, it } from "vitest";
import type { ObjectType } from "../../../shared/types";
import {
  conflictStrategyFor,
  datasourceTimestampProperties,
  objectEditPolicyIssues,
  objectTypeEditPolicyRevision,
  objectUserEditPolicy,
  updateConflictStrategy
} from "./ObjectEditPolicyModel";
import type { OntologySourceMapping } from "../../../shared/types";

describe("ObjectEditPolicyModel", () => {
  it("defaults every datasource to applying user edits", () => {
    expect(conflictStrategyFor(objectUserEditPolicy(objectType()), "source-one"))
      .toBe("apply_user_edits");
  });

  it("persists a per-datasource strategy in the governed object type revision", () => {
    const policy = updateConflictStrategy(
      objectUserEditPolicy(objectType()),
      "source-one",
      ["status", "priority", "status"],
      "apply_most_recent",
      "updatedAt"
    );
    const revision = objectTypeEditPolicyRevision(objectType(), {
      ...policy,
      historyEnabled: true,
      requireActionLogs: true
    }, sourceMappings());

    expect(revision.sourceBlueprint).toEqual({
      manualEditsAllowed: true,
      userEditPolicy: {
        historyEnabled: true,
        storeAllProperties: false,
        requireActionLogs: true,
        conflictResolution: [{
          dataSourceId: "source-one",
          propertyIds: ["status", "priority"],
          strategy: "apply_most_recent",
          sourceTimestampPropertyId: "updatedAt"
        }]
      }
    });
  });

  it("can disable manual edits without fabricating a valid conflict policy", () => {
    const incomplete = updateConflictStrategy(
      objectUserEditPolicy(objectType()),
      "source-one",
      ["status"],
      "apply_most_recent"
    );
    const revision = objectTypeEditPolicyRevision(objectType(), incomplete, sourceMappings(), false);

    expect(revision.sourceBlueprint?.manualEditsAllowed).toBe(false);
    expect(revision.sourceBlueprint?.userEditPolicy?.conflictResolution[0]?.strategy)
      .toBe("apply_most_recent");
  });

  it("only offers datasource-backed datetime properties and fails closed without one", () => {
    const target = objectType();
    expect(datasourceTimestampProperties(target, "source-one", sourceMappings()).map((property) => property.id))
      .toEqual(["updatedAt"]);
    const incomplete = updateConflictStrategy(
      objectUserEditPolicy(target),
      "source-one",
      ["status"],
      "apply_most_recent"
    );
    expect(objectEditPolicyIssues(target, incomplete, sourceMappings())).toEqual([
      "Datasource 'source-one' requires a source-backed UTC datetime property."
    ]);
    expect(() => objectTypeEditPolicyRevision(target, incomplete, sourceMappings()))
      .toThrow(/requires a source-backed UTC datetime property/);
  });
});

function objectType(): ObjectType {
  return {
    id: "DemoTicket",
    label: "Demo ticket",
    description: "Demo ticket",
    category: "business_object",
    primaryKey: "id",
    displayField: "id",
    dataSources: ["source-one"],
    properties: [
      { id: "status", label: "Status", type: "string" },
      { id: "updatedAt", label: "Updated at", type: "datetime", sourceField: "updated_at" },
      { id: "editedAt", label: "Edited at", type: "datetime" }
    ],
    tools: []
  };
}

function sourceMappings(): OntologySourceMapping[] {
  return [{
    id: "mapping-one",
    label: "Mapping one",
    description: "",
    sourceId: "source-one",
    artifactId: "artifact-one",
    entityId: "entity-one",
    dataSourceId: "source-one",
    fieldFingerprint: "fingerprint",
    status: "active",
    targetObjectTypeId: "DemoTicket",
    fields: [
      { sourceField: "status", targetPropertyId: "status" },
      { sourceField: "updated_at", sourceType: "timestamp", targetPropertyId: "updatedAt" }
    ],
    evidence: []
  }];
}
