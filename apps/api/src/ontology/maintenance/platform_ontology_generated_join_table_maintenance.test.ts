import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformProjectResourceRecord } from "../../platform/projects/platform_project_contract.js";
import { PlatformGeneratedJoinTableError } from "./platform_ontology_generated_join_table_errors.js";
import {
  decodeGeneratedJoinEdgeCursor,
  encodeGeneratedJoinEdgeCursor,
  normalizeGeneratedJoinEdgeMutations,
  platformGeneratedJoinTableContract
} from "./platform_ontology_generated_join_table_maintenance.js";

describe("generated join edge maintenance", () => {
  it("recognizes only generated resources with a stable two-column contract", () => {
    assert.deepEqual(platformGeneratedJoinTableContract(resource()), {
      version: 1,
      linkId: "asset-work-order",
      dataSourceId: "dataset:project-one:asset-work-order-join",
      columns: ["asset_id", "work_order_id"]
    });
    assert.throws(
      () => platformGeneratedJoinTableContract(resource({
        metadata: { generatedJoinTable: { version: 1, linkId: "link", dataSourceId: "dataset", columns: ["id", "id"] } }
      })),
      (error: unknown) => error instanceof PlatformGeneratedJoinTableError && error.status === 409
    );
  });

  it("fails closed on blank, duplicate and invalid bounded mutations", () => {
    const normalized = normalizeGeneratedJoinEdgeMutations([
      { operation: "upsert", fromValue: "A-1", toValue: "WO-1" },
      { operation: "delete", fromValue: "A-1", toValue: "WO-1" },
      { operation: "invented", fromValue: "A-2", toValue: "WO-2" },
      { operation: "upsert", fromValue: "", toValue: "WO-3" }
    ]);
    assert.deepEqual(normalized.issues.map((issue) => issue.code), [
      "duplicate_pair", "invalid_operation", "blank_value"
    ]);
  });

  it("round-trips opaque keyset cursors and rejects malformed cursors", () => {
    const cursor = { fromValue: "asset/一", toValue: "work-order:2" };
    assert.deepEqual(decodeGeneratedJoinEdgeCursor(encodeGeneratedJoinEdgeCursor(cursor)), cursor);
    assert.throws(() => decodeGeneratedJoinEdgeCursor("not-a-cursor"), PlatformGeneratedJoinTableError);
  });
});

function resource(overrides: Partial<PlatformProjectResourceRecord> = {}): PlatformProjectResourceRecord {
  return {
    projectId: "project-one",
    resourceId: "asset-work-order-join",
    name: "Asset work orders relationship data",
    kind: "file",
    resourceType: "upload-files",
    status: "active",
    icon: "th",
    createdAt: "2026-07-28T12:00:00.000Z",
    createdBy: "modeler",
    updatedAt: "2026-07-28T12:00:00.000Z",
    updatedBy: "modeler",
    tags: ["ontology", "join-table", "generated"],
    metadata: {
      generatedJoinTable: {
        version: 1,
        linkId: "asset-work-order",
        dataSourceId: "dataset:project-one:asset-work-order-join",
        columns: ["asset_id", "work_order_id"]
      }
    },
    ...overrides
  };
}
