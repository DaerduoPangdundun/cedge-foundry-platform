import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DataConnectionMirroredDatasetRowRecord } from "#shared/data-connection";
import type { OntologyObjectTypeDefinition } from "#shared/ontology";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  discoverOntologyRelationshipCandidates,
  normalizeRelationshipSemanticKey,
  relationshipEndpointPair,
  relationshipObjectTypePair
} from "./ontology_relationship_candidate_discovery.js";

describe("Ontology relationship candidate discovery", () => {
  it("normalizes common source-field spellings without domain-specific object rules", () => {
    assert.equal(normalizeRelationshipSemanticKey("SCHOOL NO."), "school number");
    assert.equal(normalizeRelationshipSemanticKey("school_no"), "school number");
    assert.equal(normalizeRelationshipSemanticKey("SchoolNumber"), "school number");
    assert.equal(normalizeRelationshipSemanticKey("PremisesCode"), "premises code");
  });

  it("scores a contained master-to-detail identifier overlap as a high-confidence one-to-many link", async () => {
    const persistence = createMemoryPlatformPersistence().dataConnectionMirrorDataset;
    assert.ok(persistence);
    const rows = [
      row("SchoolMaster", "master-1", { "SCHOOL NO.": "100" }),
      row("SchoolMaster", "master-2", { "SCHOOL NO.": "200" }),
      row("SchoolMaster", "master-3", { "SCHOOL NO.": "300" }),
      row("SchoolFee", "fee-1", { SchoolNumber: 100 }),
      row("SchoolFee", "fee-2", { SchoolNumber: "100" }),
      row("SchoolFee", "fee-3", { SchoolNumber: 200 })
    ];
    persistence.listRowsPage = async (_namespace, options = {}) => options.cursor
      ? { rows: [], limit: 100 }
      : { rows, limit: 100 };

    const result = await discoverOntologyRelationshipCandidates(persistence, "foundry", {
      projectId: "project-hk",
      objectTypes: [
        objectType("SchoolMaster", "schoolNo", "SCHOOL NO."),
        objectType("SchoolFee", "schoolNumber", "SchoolNumber")
      ]
    });

    assert.equal(result.scannedRows, 6);
    assert.equal(result.candidateCount, 1);
    assert.deepEqual(result.candidates[0], assertCandidate({
      fromObjectTypeId: "SchoolMaster",
      toObjectTypeId: "SchoolFee",
      cardinality: "one-to-many",
      confidence: "high",
      overlap: 2,
      fromMatchedRows: 2,
      toMatchedRows: 3
    }));
  });

  it("marks generic district overlap for review and excludes already-linked endpoints", async () => {
    const persistence = createMemoryPlatformPersistence().dataConnectionMirrorDataset;
    assert.ok(persistence);
    const rows = [
      row("School", "s-1", { District: "Central" }),
      row("School", "s-2", { District: "North" }),
      row("Census", "c-1", { district: "Central" }),
      row("Census", "c-2", { district: "North" })
    ];
    persistence.listRowsPage = async () => ({ rows, limit: 100 });
    const objectTypes = [objectType("School", "district", "District"), objectType("Census", "district", "district")];

    const discovered = await discoverOntologyRelationshipCandidates(persistence, "foundry", {
      projectId: "project-hk",
      objectTypes
    });
    assert.equal(discovered.candidates[0]?.confidence, "review");
    assert.equal(discovered.candidates[0]?.recommendation, "shared_dimension");

    const excluded = await discoverOntologyRelationshipCandidates(persistence, "foundry", {
      projectId: "project-hk",
      objectTypes,
      existingLinkEndpointPairs: new Set([relationshipEndpointPair("School", "district", "Census", "district")])
    });
    assert.equal(excluded.candidateCount, 0);
  });

  it("groups localized dimension field names under a shared dimension semantic key", async () => {
    const persistence = createMemoryPlatformPersistence().dataConnectionMirrorDataset;
    assert.ok(persistence);
    persistence.listRowsPage = async () => ({ rows: [
      row("School", "s-1", { District: "Central and Western" }),
      row("School", "s-2", { District: "Eastern" }),
      row("DistrictCensus", "d-1", { dc_eng: "Central and Western" }),
      row("DistrictCensus", "d-2", { dc_eng: "Eastern" })
    ], limit: 100 });
    const result = await discoverOntologyRelationshipCandidates(persistence, "foundry", {
      projectId: "project-hk",
      objectTypes: [
        { id: "School", properties: [{ id: "district", sourceField: "District" }] },
        { id: "DistrictCensus", properties: [{ id: "districtNameEn", sourceField: "dc_eng" }] }
      ]
    });

    assert.equal(result.candidateCount, 1);
    assert.equal(result.candidates[0]?.semanticKey, "district");
    assert.equal(result.candidates[0]?.recommendation, "shared_dimension");
    assert.equal(result.dimensionPlans?.[0]?.semanticKey, "district");
    assert.equal(result.dimensionPlans?.[0]?.endpointCount, 2);
    assert.deepEqual(result.dimensionPlans?.[0]?.hubCandidates.map((endpoint) => endpoint.objectTypeId), [
      "DistrictCensus",
      "School"
    ]);
  });

  it("does not promote technical sequence ids, contact numbers, or many-to-many keys", async () => {
    const persistence = createMemoryPlatformPersistence().dataConnectionMirrorDataset;
    assert.ok(persistence);
    const rows = [
      row("Left", "l-1", { sourceRecordId: "1", FaxNumber: "1234", SchoolNumber: "100" }),
      row("Left", "l-2", { sourceRecordId: "2", FaxNumber: "5678", SchoolNumber: "100" }),
      row("Right", "r-1", { sourceRecordId: "1", FaxNumber: "1234", SchoolNumber: "100" }),
      row("Right", "r-2", { sourceRecordId: "2", FaxNumber: "5678", SchoolNumber: "100" })
    ];
    persistence.listRowsPage = async () => ({ rows, limit: 100 });
    const result = await discoverOntologyRelationshipCandidates(persistence, "foundry", {
      projectId: "project-hk",
      minimumIntersectingValues: 1,
      objectTypes: [{
        id: "Left",
        properties: [
          { id: "sourceRecordId", sourceField: "sourceRecordId" },
          { id: "faxNumber", sourceField: "FaxNumber" },
          { id: "schoolNumber", sourceField: "SchoolNumber" }
        ]
      }, {
        id: "Right",
        properties: [
          { id: "sourceRecordId", sourceField: "sourceRecordId" },
          { id: "faxNumber", sourceField: "FaxNumber" },
          { id: "schoolNumber", sourceField: "SchoolNumber" }
        ]
      }]
    });

    assert.equal(result.candidates.length, 3);
    assert.equal(result.candidates.every((candidate) => candidate.confidence === "review"), true);
  });

  it("keeps a bare sequential number key out of high confidence even when both sides are unique", async () => {
    const persistence = createMemoryPlatformPersistence().dataConnectionMirrorDataset;
    assert.ok(persistence);
    persistence.listRowsPage = async () => ({ rows: [
      row("Left", "l-1", { Number: "1" }),
      row("Left", "l-2", { Number: "2" }),
      row("Right", "r-1", { Number: "1" }),
      row("Right", "r-2", { Number: "2" })
    ], limit: 100 });
    const result = await discoverOntologyRelationshipCandidates(persistence, "foundry", {
      projectId: "project-hk",
      objectTypes: [
        { id: "Left", properties: [{ id: "number", sourceField: "Number" }] },
        { id: "Right", properties: [{ id: "number", sourceField: "Number" }] }
      ]
    });
    assert.equal(result.candidates[0]?.confidence, "review");
  });

  it("classifies technical, spatial, URL, row, and measure-column matches as review only", async () => {
    const persistence = createMemoryPlatformPersistence().dataConnectionMirrorDataset;
    assert.ok(persistence);
    persistence.listRowsPage = async () => ({ rows: [
      row("Left", "l-1", { OBJECTID: "1", Latitude: "22.3", Website: "https://school.test", Row: "1", "2024": "100" }),
      row("Left", "l-2", { OBJECTID: "2", Latitude: "22.4", Website: "https://school2.test", Row: "2", "2024": "200" }),
      row("Right", "r-1", { OBJECTID: "1", Latitude: "22.3", Website: "https://school.test", Row: "1", "2024": "100" }),
      row("Right", "r-2", { OBJECTID: "2", Latitude: "22.4", Website: "https://school2.test", Row: "2", "2024": "200" })
    ], limit: 100 });
    const result = await discoverOntologyRelationshipCandidates(persistence, "foundry", {
      projectId: "project-hk",
      objectTypes: ["Left", "Right"].map((id) => ({ id, properties: [
        { id: "objectId", sourceField: "OBJECTID" },
        { id: "latitude", sourceField: "Latitude" },
        { id: "website", sourceField: "Website" },
        { id: "rowNumber", sourceField: "Row" },
        { id: "year2024", sourceField: "2024" }
      ] }))
    });

    assert.equal(result.candidateCount, 5);
    assert.equal(result.candidates.every((candidate) =>
      candidate.recommendation === "review_only" && candidate.confidence === "review"
    ), true);
  });

  it("demotes an otherwise strong identifier candidate when a two-hop ontology path already exists", async () => {
    const persistence = createMemoryPlatformPersistence().dataConnectionMirrorDataset;
    assert.ok(persistence);
    persistence.listRowsPage = async () => ({ rows: [
      row("Profile", "p-1", { SchoolNumber: "100" }),
      row("Profile", "p-2", { SchoolNumber: "200" }),
      row("Premises", "x-1", { SchoolNumber: "100" }),
      row("Premises", "x-2", { SchoolNumber: "200" })
    ], limit: 100 });
    const result = await discoverOntologyRelationshipCandidates(persistence, "foundry", {
      projectId: "project-hk",
      objectTypes: [
        { id: "Profile", properties: [{ id: "schoolNumber", sourceField: "SchoolNumber" }] },
        { id: "Premises", properties: [{ id: "schoolNumber", sourceField: "SchoolNumber" }] }
      ],
      existingLinkObjectTypePairs: new Set([
        relationshipObjectTypePair("Profile", "School"),
        relationshipObjectTypePair("School", "Premises")
      ])
    });

    assert.equal(result.candidates[0]?.recommendation, "review_only");
    assert.equal(result.candidates[0]?.confidence, "review");
    assert.equal(result.candidates[0]?.evidence.reasons.some((reason) => reason.includes("two ontology hops")), true);
  });

  it("fails closed when persistence pagination stalls", async () => {
    const persistence = createMemoryPlatformPersistence().dataConnectionMirrorDataset;
    assert.ok(persistence);
    persistence.listRowsPage = async () => ({
      rows: [],
      limit: 100,
      nextCursor: { updatedAt: "2026-08-08T00:00:00.000Z", rowId: "stalled" }
    });
    await assert.rejects(
      discoverOntologyRelationshipCandidates(persistence, "foundry", {
        projectId: "project-hk",
        objectTypes: []
      }),
      /cursor did not advance/
    );
  });
});

function objectType(id: string, propertyId: string, sourceField: string): OntologyObjectTypeDefinition {
  return {
    id,
    label: { default: id },
    description: { default: id },
    category: "entity",
    primaryKey: propertyId,
    displayField: propertyId,
    dataSources: ["data-connection:mirror"],
    properties: [{ id: propertyId, label: { default: propertyId }, type: "string", sourceField }],
    tools: []
  };
}

function row(objectTypeId: string, rowId: string, payload: Record<string, unknown>): DataConnectionMirroredDatasetRowRecord {
  return {
    rowId,
    mirrorId: `mirror-${objectTypeId}`,
    projectId: "project-hk",
    resourceId: `resource-${objectTypeId}`,
    resourceType: "data-connection-source",
    sourceId: `source-${objectTypeId}`,
    sourceInstanceId: `instance-${objectTypeId}`,
    sourcePrimaryKey: rowId,
    targetDatasetId: `dataset-${objectTypeId}`,
    targetObjectTypeId: objectTypeId,
    schemaVersion: "v1",
    schemaDigest: "sha256:schema",
    contentDigest: `sha256:${rowId}`,
    payload,
    searchText: rowId,
    latestEventId: `event-${rowId}`,
    lastRunId: "run-one",
    active: true,
    firstSeenAt: "2026-08-08T00:00:00.000Z",
    updatedAt: "2026-08-08T00:00:00.000Z",
    diagnostics: [],
    provenance: { provider: "source_mirror", sourceSystem: "test" }
  };
}

function assertCandidate(expected: {
  fromObjectTypeId: string;
  toObjectTypeId: string;
  cardinality: string;
  confidence: string;
  overlap: number;
  fromMatchedRows: number;
  toMatchedRows: number;
}) {
  return {
    candidateId: `candidate:${expected.fromObjectTypeId}.schoolNo->${expected.toObjectTypeId}.schoolNumber`,
    semanticKey: "school number",
    from: {
      objectTypeId: expected.fromObjectTypeId,
      propertyId: "schoolNo",
      sourceField: "SCHOOL NO.",
      populatedRows: 3,
      distinctValues: 3,
      uniquenessRatio: 1
    },
    to: {
      objectTypeId: expected.toObjectTypeId,
      propertyId: "schoolNumber",
      sourceField: "SchoolNumber",
      populatedRows: 3,
      distinctValues: 2,
      uniquenessRatio: 2 / 3
    },
    suggestedCardinality: expected.cardinality,
    recommendation: "direct_link",
    confidence: expected.confidence,
    evidence: {
      intersectingDistinctValues: expected.overlap,
      fromDistinctCoverage: 2 / 3,
      toDistinctCoverage: 1,
      fromMatchedRows: expected.fromMatchedRows,
      toMatchedRows: expected.toMatchedRows,
      valuesTruncated: false,
      reasons: [
        "2 distinct values overlap.",
        "100.0% containment coverage.",
        "100.0% maximum endpoint uniqueness."
      ]
    }
  };
}
