import { describe, expect, it } from "vitest";
import type { DataSource, LinkType } from "../../../shared/types";
import { linkTypeEditReadiness, linkTypeReadinessStatus } from "./LinkTypeReadinessModel";

describe("LinkTypeReadinessModel", () => {
  it("treats a generated many-to-many join table as governed and editable", () => {
    const readiness = linkTypeEditReadiness(link({
      joinMethod: "dataset",
      cardinality: "many_to_many",
      datasetJoin: {
        dataSourceId: "project-dataset:project-one:asset-work-order",
        fromColumn: "asset_id",
        toColumn: "work_order_id",
        fromProperty: "assetId",
        toProperty: "workOrderId",
        generatedResource: {
          projectId: "project-one",
          resourceId: "asset-work-order",
          resourceName: "Asset work orders"
        }
      }
    }), []);

    expect(readiness).toEqual({ state: "ready", reason: "generated_join_ready" });
    expect(linkTypeReadinessStatus(readiness)).toBe("ready");
  });

  it("does not infer write permissions from an existing ready datasource", () => {
    const readiness = linkTypeEditReadiness(link({
      joinMethod: "dataset",
      cardinality: "many_to_many",
      datasetJoin: {
        dataSourceId: "asset-work-order-dataset",
        fromColumn: "asset_id",
        toColumn: "work_order_id",
        fromProperty: "assetId",
        toProperty: "workOrderId"
      }
    }), [{ id: "asset-work-order-dataset", status: "ready" } as DataSource]);

    expect(readiness).toEqual({
      state: "verification_required",
      reason: "existing_datasource_requires_evidence"
    });
    expect(linkTypeReadinessStatus(readiness)).toBe("partial");
  });

  it("fails closed for legacy property joins and non-many-to-many links", () => {
    expect(linkTypeEditReadiness(link({ joinMethod: "property" }), [])).toEqual({
      state: "blocked",
      reason: "legacy_property_unsupported"
    });
    expect(linkTypeEditReadiness(link({ joinMethod: "foreign_key" }), [])).toEqual({
      state: "blocked",
      reason: "many_to_many_required"
    });
  });
});

function link(overrides: Partial<LinkType>): LinkType {
  return {
    id: "asset-work-order",
    label: "Asset work orders",
    from: "Asset",
    to: "WorkOrder",
    cardinality: "many_to_one",
    dataSources: [],
    description: "",
    resolverTools: [],
    implemented: true,
    ...overrides
  } as LinkType;
}
