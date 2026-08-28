import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { OntologyLinkDefinition, OntologyObjectTypeDefinition } from "#shared/ontology";
import {
  planPlatformOntologyLinkMetadataBackfills,
  planPlatformOntologyMetadataBackfill
} from "./platform_ontology_metadata_backfill.js";

function legacyObject(): OntologyObjectTypeDefinition {
  return {
    id: "Vessel",
    label: "Vessel",
    description: "A vessel",
    category: "custom",
    primaryKey: "id",
    displayField: "name",
    dataSources: [],
    properties: [
      { id: "id", label: "ID", type: "string", required: true },
      { id: "name", apiName: "vesselName", label: "Name", type: "string" }
    ],
    tools: [],
    projectId: "project-one",
    projectBinding: {
      projectId: "project-one",
      resourceId: "maritime-core",
      resourceType: "ontology-object"
    }
  };
}

describe("platform ontology metadata backfill", () => {
  it("plans only missing official identity, lifecycle, and visibility metadata", () => {
    const plan = planPlatformOntologyMetadataBackfill(legacyObject());
    assert.ok(plan);
    assert.equal(plan.objectType.apiName, "Vessel");
    assert.match(plan.objectType.rid ?? "", /^ri\.ontology\.main\.object-type\.[a-f0-9]{32}$/);
    assert.equal(plan.objectType.developmentStatus, "experimental");
    assert.equal(plan.objectType.displayVisibility, "normal");
    assert.equal(plan.objectType.properties[1]?.apiName, "vesselName");
    assert.match(plan.objectType.properties[0]?.rid ?? "", /^ri\.ontology\.main\.property\.[a-f0-9]{32}$/);
    assert.ok(!plan.changedFields.includes("properties.name.apiName"));
  });

  it("is idempotent once metadata has been explicitly published", () => {
    const first = planPlatformOntologyMetadataBackfill(legacyObject());
    assert.ok(first);
    assert.equal(planPlatformOntologyMetadataBackfill(first.objectType), null);
  });

  it("uses project scope to prevent same-id object RID collisions", () => {
    const first = planPlatformOntologyMetadataBackfill(legacyObject());
    const secondObject = legacyObject();
    secondObject.projectId = "project-two";
    secondObject.projectBinding = { ...secondObject.projectBinding!, projectId: "project-two" };
    const second = planPlatformOntologyMetadataBackfill(secondObject);
    assert.ok(first && second);
    assert.notEqual(first.objectType.rid, second.objectType.rid);
    assert.notEqual(first.objectType.properties[0]?.rid, second.objectType.properties[0]?.rid);
  });

  it("plans governed link side metadata without inventing missing plural names", () => {
    const vessel = legacyObject();
    vessel.pluralName = "Vessels";
    const event = { ...legacyObject(), id: "VesselMovementEvent", label: "Vessel movement event" };
    const link = legacyLink();

    const batch = planPlatformOntologyLinkMetadataBackfills([link], [vessel, event]);

    assert.equal(batch.publishable, false);
    assert.match(batch.plans[0]?.link.rid ?? "", /^ri\.ontology\.main\.link-type\.[a-f0-9]{32}$/);
    assert.equal(batch.plans[0]?.link.developmentStatus, "experimental");
    assert.deepEqual(batch.plans[0]?.link.fromSide, {
      objectTypeId: "Vessel",
      displayName: "Vessel",
      pluralDisplayName: "Vessels",
      apiName: "vessel",
      visibility: "normal"
    });
    assert.equal(batch.plans[0]?.link.toSide?.pluralDisplayName, undefined);
    assert.ok(batch.issues.some((issue) =>
      issue.code === "missing_plural_display_name" && issue.field === "toSide"
    ));
  });

  it("blocks link backfill when generated traversal API names collide", () => {
    const vessel = legacyObject();
    const event = { ...legacyObject(), id: "VesselMovementEvent", label: "Vessel movement event", pluralName: "Vessel movement events" };
    const first = legacyLink();
    const second = { ...legacyLink(), id: "vessel-has-secondary-events" };

    const batch = planPlatformOntologyLinkMetadataBackfills([first, second], [vessel, event]);

    assert.equal(batch.publishable, false);
    assert.equal(batch.issues.filter((issue) => issue.code === "duplicate_side_api_name").length, 4);
  });
});

function legacyLink(): OntologyLinkDefinition {
  return {
    id: "vessel-has-events",
    label: "Vessel has events",
    description: "Vessel movement events for a vessel",
    from: "Vessel",
    to: "VesselMovementEvent",
    cardinality: "one_to_many",
    dataSources: [],
    resolverTools: [],
    implemented: false,
    projectId: "project-one"
  };
}
