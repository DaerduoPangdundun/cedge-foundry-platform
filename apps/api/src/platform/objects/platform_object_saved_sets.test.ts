import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  PlatformObjectRecord,
  PlatformSavedObjectSetRecord
} from "../../core/runtime/platform_runtime_services.js";
import { platformDatasetKernelMetadata } from "#shared/platform-dataset-kernel";
import {
  assertRequiredSavedObjectSetMembership,
  assertSavedObjectSetDeletionAllowed,
  hashObjectSetRequest,
  objectSetSaveRequestWithAccessScope,
  objectSetQuery,
  recordsForSavedObjectSet,
  savedObjectSetRecordForPage,
  savedObjectSetResponse
} from "./platform_object_saved_sets.js";

describe("platform object saved sets", () => {
  it("hashes large stable payloads incrementally without changing the legacy signature", () => {
    const payload = {
      z: Array.from({ length: 20_000 }, (_, index) => ({
        id: `record-${index}`,
        properties: { district: "Central and Western", value: index }
      })),
      a: { enabled: true, optional: undefined }
    };

    assert.equal(hashObjectSetRequest(payload), legacyStableHash(payload));
    assert.equal(
      hashObjectSetRequest({ b: 2, a: [3, 1] }),
      hashObjectSetRequest({ a: [3, 1], b: 2 })
    );
  });

  it("deletes only an unchanged empty Saved ObjectSet without derived dependents", () => {
    const empty = { ...savedSet(), total: 0, objectIds: [] };
    assert.doesNotThrow(() => assertSavedObjectSetDeletionAllowed(empty, {
      expectedMembershipVersion: empty.membershipVersion,
      requireEmpty: true
    }, [empty]));
    assert.throws(() => assertSavedObjectSetDeletionAllowed(empty, {
      expectedMembershipVersion: "membership-v3:stale",
      requireEmpty: true
    }, [empty]), /membership changed/);
    assert.throws(() => assertSavedObjectSetDeletionAllowed(empty, {
      expectedMembershipVersion: empty.membershipVersion,
      requireEmpty: true
    }, [empty, {
      ...savedSet(),
      objectSetId: "derived-set",
      derivation: {
        kind: "link_targets",
        sourceObjectSetId: empty.objectSetId,
        linkTypeIds: ["reading-unit"],
        targetObjectTypeId: "Unit",
        direction: "outgoing"
      }
    }]), /referenced by derived ObjectSet derived-set/);
  });

  it("fails closed before saving an explicitly non-empty ObjectSet request", () => {
    assert.throws(
      () => assertRequiredSavedObjectSetMembership({
        requireNonEmpty: true,
        query: { objectTypeId: "Reading" }
      }, 0),
      /no members; no ObjectSet was saved/
    );
    assert.doesNotThrow(() => assertRequiredSavedObjectSetMembership({
      requireNonEmpty: true,
      query: { objectTypeId: "Reading" }
    }, 1));
  });

  it("projects current membership metadata onto a Saved ObjectSet page", () => {
    const projected = savedObjectSetRecordForPage(savedSet(), {
      objectIds: ["current-row"],
      total: 88,
      membershipVersion: "membership-v2:current-snapshot",
      totalMode: "exact",
      hasMore: true,
      limit: 1,
      nextCursor: "next-page",
      records: []
    });

    assert.equal(projected.total, 88);
    assert.equal(projected.membershipVersion, "membership-v2:current-snapshot");
    assert.deepEqual(projected.objectIds, ["current-row"]);
    assert.equal(projected.nextObjectIdsCursor, "next-page");
  });

  it("carries object query kernel metadata into ObjectSet query responses", () => {
    const objectSet = objectSetQuery([
      salesRecord("project-one-row", "project-one", "resource-one", {
        kernel: objectKernel("SO-1")
      })
    ], {
      objectTypeId: "Sales",
      projectId: "project-one",
      resourceId: "resource-one"
    });

    assert.equal(objectSet.kernel?.adapters?.[0]?.provider, "object_index");
    assert.deepEqual(objectSet.kernel?.lineage.downstream.map((ref) => ref.datasetId), ["dataset:sales"]);
    assert.deepEqual(objectSet.kernel?.lineage.evidence, ["object-record:SO-1"]);
  });

  it("partitions materialized ObjectSet identities by the server authorization context", () => {
    const records = [salesRecord("project-one-row", "project-one", "resource-one")];
    const first = objectSetQuery(records, {
      objectTypeId: "Sales",
      projectId: "project-one",
      securityContextDigest: "principal-a-policy-v1"
    });
    const second = objectSetQuery(records, {
      objectTypeId: "Sales",
      projectId: "project-one",
      securityContextDigest: "principal-b-policy-v1"
    });

    assert.notEqual(first.objectSetId, second.objectSetId);
  });

  it("rebuilds saved ObjectSet response kernel metadata from returned records", () => {
    const response = savedObjectSetResponse(savedSet(), [
      salesRecord("project-one-row", "project-one", "resource-one", {
        kernel: objectKernel("SO-1")
      })
    ]);

    assert.equal(response.kernel?.adapters?.[0]?.provider, "object_index");
    assert.deepEqual(response.kernel?.lineage.downstream.map((ref) => ref.datasetId), ["dataset:sales"]);
    assert.equal(response.objectSet.lineage, undefined);
  });

  it("hydrates saved ObjectSet records from the saved project resource scope", () => {
    const records: PlatformObjectRecord[] = [
      salesRecord("project-one-row", "project-one", "resource-one"),
      salesRecord("project-two-row", "project-two", "resource-two"),
      {
        objectTypeId: "Sales",
        objectId: "SO-1",
        displayName: "Unscoped duplicate",
        properties: { order_id: "SO-1", source: "unscoped-row" }
      }
    ];

    const hydrated = recordsForSavedObjectSet(records, savedSet());

    assert.deepEqual(hydrated.map((record) => record.properties.source), ["project-one-row"]);
  });

  it("hydrates project-query members independently of the saved set owning resource", () => {
    const records: PlatformObjectRecord[] = [
      salesRecord("project-one-row", "project-one", "pipeline-one"),
      salesRecord("project-two-row", "project-two", "pipeline-two")
    ];
    const saved = {
      ...savedSet(),
      resourceId: "workshop-one",
      resourceType: "runtime-workshop",
      query: {
        objectTypeId: "Sales",
        projectId: "project-one"
      }
    };

    const hydrated = recordsForSavedObjectSet(records, saved);

    assert.deepEqual(hydrated.map((record) => record.properties.source), ["project-one-row"]);
  });

  it("allows a project-authorized save to retain distinct narrower owner and data resources", () => {
    const scoped = objectSetSaveRequestWithAccessScope({
      name: "Workshop statistics",
      projectId: "project-one",
      resourceId: "workshop-one",
      resourceType: "runtime-workshop",
      query: {
        objectTypeId: "PortTrafficStatistic",
        projectId: "project-one",
        resourceId: "pipeline-one",
        resourceType: "data-pipeline"
      }
    }, {
      mode: "write",
      projectId: "project-one"
    });

    assert.equal(scoped.projectId, "project-one");
    assert.equal(scoped.resourceId, "workshop-one");
    assert.equal(scoped.resourceType, "runtime-workshop");
    assert.deepEqual(scoped.query, {
      objectTypeId: "PortTrafficStatistic",
      projectId: "project-one",
      resourceId: "pipeline-one",
      resourceType: "data-pipeline"
    });
  });

  it("does not retain a requested data resource from another project", () => {
    const scoped = objectSetSaveRequestWithAccessScope({
      name: "Foreign statistics",
      projectId: "project-one",
      query: {
        objectTypeId: "PortTrafficStatistic",
        projectId: "project-two",
        resourceId: "pipeline-two",
        resourceType: "dataset"
      }
    }, {
      mode: "write",
      projectId: "project-one"
    });

    assert.deepEqual(scoped.query, {
      objectTypeId: "PortTrafficStatistic",
      projectId: "project-one"
    });
  });
});

function legacyStableHash(value: unknown): string {
  const text = legacyStableStringify(value);
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function legacyStableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(legacyStableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${legacyStableStringify(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "undefined";
}

function salesRecord(
  source: string,
  projectId: string,
  resourceId: string,
  properties: Record<string, unknown> = {}
): PlatformObjectRecord {
  return {
    objectTypeId: "Sales",
    objectId: "SO-1",
    displayName: source,
    properties: { order_id: "SO-1", source, ...properties },
    source: {
      sourceSystem: "foundry-project-files",
      dataSourceId: `dataset:${projectId}:${resourceId}`,
      recordId: "SO-1"
    }
  };
}

function objectKernel(objectId: string) {
  return platformDatasetKernelMetadata({
    adapters: [{
      provider: "object_index",
      module: "platform_dataset_kernel_metadata",
      label: "Object Index",
      capabilities: ["lineage_contract", "read_model"]
    }],
    lineage: {
      upstream: [{
        provider: "object_index",
        sourceId: objectId
      }],
      downstream: [{
        datasetId: "dataset:sales",
        objectTypeId: "Sales"
      }],
      evidence: [`object-record:${objectId}`]
    }
  });
}

function savedSet(): PlatformSavedObjectSetRecord {
  return {
    objectSetId: "saved-1",
    sourceObjectSetId: "object-set-1",
    name: "Scoped set",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-agent",
    query: {
      objectTypeId: "Sales",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "project-file"
    },
    objectTypeId: "Sales",
    total: 1,
    objectIds: ["SO-1"],
    membershipVersion: "v1",
    savedAt: "2026-05-31T00:00:00.000Z",
    updatedAt: "2026-05-31T00:00:00.000Z"
  };
}
