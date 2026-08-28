import { describe, expect, it } from "vitest";
import type { CreateObjectTypeInitialState } from "../../../shared/create-object-type-model";
import type { ObjectType } from "../../../shared/types";
import { buildObjectTypeDatasourceAttachmentPlan } from "./ObjectTypeDatasourceAttachmentModel";

function vessel(): ObjectType {
  return {
    id: "Vessel",
    label: "Vessel",
    description: "Canonical vessel",
    category: "maritime",
    primaryKey: "vesselId",
    displayField: "name",
    dataSources: ["dataset:project-1:existing-pipeline"],
    properties: [
      { id: "vesselId", label: "Vessel ID", type: "string", required: true, sourceField: "vesselId" },
      { id: "name", label: "Vessel name", type: "string", sourceField: "name" }
    ],
    tools: [],
    projectBinding: {
      projectId: "project-1",
      resourceId: "ontology-resource",
      resourceType: "ontology"
    }
  };
}

function particulars(): CreateObjectTypeInitialState {
  return {
    id: "Vessel",
    name: "Vessel",
    primaryKey: "vesselId",
    datasourceId: "dataset:project-1:particulars-pipeline",
    datasource: {
      id: "dataset:project-1:particulars-pipeline",
      label: "vessel_particulars",
      name: "vessel_particulars",
      kind: "uploaded-dataset",
      status: "ready",
      description: "",
      evidence: [],
      objectBackingMode: "dataset",
      objectStorageVersion: "osv2",
      coverage: [],
      gaps: []
    },
    projectBinding: {
      projectId: "project-1",
      resourceId: "particulars-pipeline",
      resourceType: "data-pipeline"
    },
    properties: [
      { id: "vesselId", label: "Vessel ID", type: "String", required: true, sourceField: "vesselId" },
      { id: "yearBuilt", label: "Year built", type: "String", required: false, sourceField: "yearBuilt" },
      { id: "grossTonnageSourceValue", label: "Gross tonnage source value", type: "Double", required: false, sourceField: "grossTonnageSourceValue" }
    ]
  };
}

describe("buildObjectTypeDatasourceAttachmentPlan", () => {
  it("merges a same-project pipeline datasource using exact property ids", () => {
    const plan = buildObjectTypeDatasourceAttachmentPlan(vessel(), particulars());

    expect(plan.blockingReason).toBeUndefined();
    expect(plan.conflicts).toEqual([]);
    expect(plan.matchedPropertyIds).toEqual(["vesselId"]);
    expect(plan.addedProperties.map((property) => property.id)).toEqual(["yearBuilt", "grossTonnageSourceValue"]);
    expect(plan.mergedObjectType?.dataSources).toContain("dataset:project-1:particulars-pipeline");
    expect(plan.mergedObjectType?.properties).toHaveLength(4);
  });

  it("fails closed when a same-id property has an incompatible type", () => {
    const incoming = particulars();
    incoming.properties?.push({ id: "name", label: "Vessel name", type: "Double", required: true, sourceField: "name" });

    const plan = buildObjectTypeDatasourceAttachmentPlan(vessel(), incoming);

    expect(plan.mergedObjectType).toBeNull();
    expect(plan.conflicts).toEqual([{ propertyId: "name", existingType: "string", incomingType: "Double" }]);
  });

  it("fails closed when a non-primary property would be mapped by two datasources", () => {
    const incoming = particulars();
    incoming.properties?.push({ id: "name", label: "Vessel name", type: "String", required: true, sourceField: "name" });

    const plan = buildObjectTypeDatasourceAttachmentPlan(vessel(), incoming);

    expect(plan.blockingReason).toBe("property_ownership_conflict");
    expect(plan.propertyOwnershipConflicts).toEqual(["name"]);
    expect(plan.mergedObjectType).toBeNull();
  });

  it("requires an explicit OSv2 dataset or restricted-view contract", () => {
    const missingOsv2 = particulars();
    delete missingOsv2.datasource!.objectStorageVersion;
    expect(buildObjectTypeDatasourceAttachmentPlan(vessel(), missingOsv2).blockingReason).toBe("osv2_required");

    const streaming = particulars();
    streaming.datasource!.objectBackingMode = "streaming";
    expect(buildObjectTypeDatasourceAttachmentPlan(vessel(), streaming).blockingReason).toBe("unsupported_backing_mode");
  });

  it("fails closed across projects or primary keys", () => {
    const otherProject = particulars();
    otherProject.projectBinding = { projectId: "project-2" };
    expect(buildObjectTypeDatasourceAttachmentPlan(vessel(), otherProject).blockingReason).toBe("project_scope_mismatch");

    const otherKey = particulars();
    otherKey.primaryKey = "imoNumber";
    expect(buildObjectTypeDatasourceAttachmentPlan(vessel(), otherKey).blockingReason).toBe("primary_key_mismatch");
  });

  it("recognizes an already attached datasource without duplicating it", () => {
    const target = vessel();
    const incoming = particulars();
    target.dataSources.push(incoming.datasourceId!);

    const plan = buildObjectTypeDatasourceAttachmentPlan(target, incoming);

    expect(plan.alreadyAttached).toBe(true);
    expect(plan.mergedObjectType?.dataSources.filter((id) => id === incoming.datasourceId)).toHaveLength(1);
  });
});
