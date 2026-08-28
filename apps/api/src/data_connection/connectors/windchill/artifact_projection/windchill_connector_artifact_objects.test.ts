import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionSyncArtifact,
  DataConnectionSyncSnapshot
} from "#shared/data-connection";
import { createStaticObjectService } from "../../../../platform/objects/platform_object_service.js";
import { materializeWindchillObjectsFromSyncSnapshots } from "./windchill_connector_artifact_objects.js";

describe("Windchill sync artifact object materialization", () => {
  it("materializes part and BOM sample artifacts into platform object records with lineage", () => {
    const records = materializeWindchillObjectsFromSyncSnapshots([
      snapshot([
        artifact("parts", "entityset:ProdMgmt/Parts", ["Number", "Name", "State", "Version"], [
          ["P-1000", "Brake Assembly", "Released", "A.1"]
        ]),
        artifact("uses", "entityset:ProdMgmt/PartUses", ["Parent Part", "Child Part", "Quantity", "Unit", "Find Number"], [
          ["P-1000", "P-2000", "2", "ea", "20"]
        ])
      ])
    ]);

    const part = records.find((record) => record.objectTypeId === "WindchillPart");
    const usage = records.find((record) => record.objectTypeId === "WindchillBomUsage");

    assert.equal(records.length, 2);
    assert.equal(part?.objectId, "P-1000");
    assert.equal(part?.properties.state, "Released");
    assert.equal(part?.source?.dataConnectionSourceId, "source-windchill-wrs-core");
    assert.equal(part?.source?.latestSyncSnapshotId, "snapshot-windchill");
    assert.equal(usage?.objectId, "P-1000:P-2000:20");
    assert.equal(usage?.properties.quantity, 2);
    assert.deepEqual(usage?.links?.["windchill-bom-parent-part"], ["P-1000"]);
    assert.deepEqual(usage?.links?.["windchill-bom-child-part"], ["P-2000"]);
  });

  it("materializes live Windchill WRS part artifact rows using Number as object identity", () => {
    const records = materializeWindchillObjectsFromSyncSnapshots([
      snapshot([
        artifact("live-parts", "entityset:ProdMgmt/Parts", [
          "Object ID",
          "Number",
          "Name",
          "State",
          "Version",
          "Default Unit",
          "Source",
          "End Item"
        ], [[
          "OR:wt.part.WTPart:116713",
          "WCAI-ROB-OT-ACTUATOR",
          "WCAI OpenTorque Actuator BOM Root",
          "In Work",
          "A.5",
          "each",
          "Make",
          "true"
        ]])
      ])
    ]);

    const part = records.find((record) => record.objectTypeId === "WindchillPart");

    assert.equal(part?.objectId, "WCAI-ROB-OT-ACTUATOR");
    assert.equal(part?.displayName, "WCAI OpenTorque Actuator BOM Root");
    assert.equal(part?.properties.endItem, true);
    assert.equal(part?.properties.defaultUnit, "each");
    assert.equal(part?.properties.artifactId, "artifact-live-parts");
  });

  it("materializes connector-service snapshot tables for Agent object queries", () => {
    const liveArtifact = artifact("maritime-parts", "entityset:ProdMgmt/Parts", [
      "Object ID",
      "Number",
      "Name",
      "State",
      "Version"
    ], [[
      "OR:wt.part.WTPart:200001",
      "SGMAR-TEST-NAV-ASM-001",
      "Singapore maritime navigation readiness assembly",
      "In Work",
      "A.4"
    ]]);
    const records = materializeWindchillObjectsFromSyncSnapshots([
      snapshot([{ ...liveArtifact, kind: "snapshot_table" }])
    ]);

    assert.equal(records.length, 1);
    assert.equal(records[0]?.objectTypeId, "WindchillPart");
    assert.equal(records[0]?.objectId, "SGMAR-TEST-NAV-ASM-001");
    assert.equal(records[0]?.properties.version, "A.4");
    assert.equal(records[0]?.properties.state, "In Work");
  });

  it("keeps the latest object record when repeated sync snapshots contain the same Windchill identity", () => {
    const records = materializeWindchillObjectsFromSyncSnapshots([
      snapshot([
        artifact("older-parts", "entityset:ProdMgmt/Parts", ["Number", "Name", "State"], [
          ["P-1000", "Brake Assembly", "Released"]
        ])
      ], {
        snapshotId: "snapshot-older",
        startedAt: "2026-06-13T00:00:01.000Z",
        finishedAt: "2026-06-13T00:00:02.000Z"
      }),
      snapshot([
        artifact("newer-parts", "entityset:ProdMgmt/Parts", ["Number", "Name", "State"], [
          ["P-1000", "Brake Assembly", "In Work"]
        ])
      ], {
        snapshotId: "snapshot-newer",
        startedAt: "2026-06-13T00:00:02.000Z",
        finishedAt: "2026-06-13T00:00:02.000Z"
      })
    ]);

    assert.equal(records.length, 1);
    assert.equal(records[0]?.objectId, "P-1000");
    assert.equal(records[0]?.properties.state, "In Work");
    assert.equal(records[0]?.source?.latestSyncSnapshotId, "snapshot-newer");
  });


  it("materializes documents, CAD, CAD relationships, document content, and change items", () => {
    const records = materializeWindchillObjectsFromSyncSnapshots([
      snapshot([
        artifact("document", "entityset:DocMgmt/Documents", ["Number", "Name", "Document Type", "Folder"], [
          ["DOC-1", "Brake spec", "Reference", "/Default"]
        ]),
        artifact("content", "entityset:DocMgmt/DocumentContents", ["Document Number", "File Name", "Content Role", "Mime Type"], [
          ["DOC-1", "spec.pdf", "PRIMARY", "application/pdf"]
        ]),
        artifact("cad", "entityset:CADDocumentMgmt/CADDocuments", ["Number", "Name", "CAD Type", "Authoring Application", "Related Part"], [
          ["CAD-1", "bracket.prt", "Part", "CREO", "P-1000"]
        ]),
        artifact("cad-uses", "entityset:CADDocumentMgmt/CADDocumentUses", ["Parent CAD", "Child CAD", "Relationship Type"], [
          ["CAD-ASM", "CAD-CHILD", "member"]
        ]),
        artifact("change", "entityset:ChangeMgmt/ChangeRequests", ["Number", "Name", "State", "Affected Count", "Resulting Count"], [
          ["CR-1", "Brake issue", "Open", "2", "1"]
        ])
      ])
    ]);

    assert.deepEqual(records.map((record) => record.objectTypeId), [
      "WindchillDocument",
      "WindchillDocumentContent",
      "WindchillCadDocument",
      "WindchillCadRelationship",
      "WindchillChangeItem"
    ]);
    assert.equal(records[0]?.objectId, "DOC-1");
    assert.equal(records[0]?.properties.documentType, "Reference");
    assert.equal(records[1]?.objectId, "DOC-1:spec.pdf:1");
    assert.deepEqual(records[1]?.links?.["windchill-content-document"], ["DOC-1"]);
    assert.deepEqual(records[2]?.links?.["windchill-cad-related-part"], ["P-1000"]);
    assert.deepEqual(records[3]?.links?.["windchill-cad-parent"], ["CAD-ASM"]);
    assert.equal(records[4]?.properties.affectedCount, 2);
    assert.equal(records[4]?.properties.resultingCount, 1);
  });

  it("projects Windchill relationship artifacts into traversable object links", async () => {
    const records = materializeWindchillObjectsFromSyncSnapshots([
      snapshot([
        artifact("document", "entityset:DocMgmt/Documents", ["Number", "Name"], [
          ["DOC-100", "Assembly drawing"]
        ]),
        artifact("content", "entityset:DocMgmt/DocumentContents", ["Document Number", "File Name", "Content Role"], [
          ["DOC-100", "assembly.pdf", "PRIMARY"]
        ]),
        artifact("cad-parent", "entityset:CADDocumentMgmt/CADDocuments", ["Number", "Name"], [
          ["CAD-ASM", "assembly.asm"]
        ]),
        artifact("cad-child", "entityset:CADDocumentMgmt/CADDocuments", ["Number", "Name"], [
          ["CAD-BRACKET", "bracket.prt"]
        ]),
        artifact("cad-uses", "entityset:CADDocumentMgmt/CADDocumentUses", ["Parent CAD", "Child CAD", "Relationship Type"], [
          ["CAD-ASM", "CAD-BRACKET", "references"]
        ])
      ])
    ]);
    const service = createStaticObjectService(records);

    const documentContent = await service.traverse({
      objectTypeId: "WindchillDocumentContent",
      objectId: "DOC-100:assembly.pdf:1",
      linkTypeId: "windchill-content-document",
      direction: "outgoing"
    });
    const documentIncoming = await service.traverse({
      objectTypeId: "WindchillDocument",
      objectId: "DOC-100",
      linkTypeId: "windchill-content-document",
      direction: "incoming"
    });
    const cadParent = await service.traverse({
      objectTypeId: "WindchillCadRelationship",
      objectId: "CAD-ASM:CAD-BRACKET:references",
      linkTypeId: "windchill-cad-parent",
      direction: "outgoing"
    });
    const cadChild = await service.traverse({
      objectTypeId: "WindchillCadRelationship",
      objectId: "CAD-ASM:CAD-BRACKET:references",
      linkTypeId: "windchill-cad-child",
      direction: "outgoing"
    });
    const cadIncoming = await service.traverse({
      objectTypeId: "WindchillCadDocument",
      objectId: "CAD-BRACKET",
      linkTypeId: "windchill-cad-child",
      direction: "incoming"
    });

    assert.deepEqual(documentContent.objectIds, ["DOC-100"]);
    assert.equal(documentContent.records[0]?.objectTypeId, "WindchillDocument");
    assert.deepEqual(documentIncoming.objectIds, ["DOC-100:assembly.pdf:1"]);
    assert.equal(documentIncoming.records[0]?.objectTypeId, "WindchillDocumentContent");
    assert.deepEqual(cadParent.objectIds, ["CAD-ASM"]);
    assert.deepEqual(cadChild.objectIds, ["CAD-BRACKET"]);
    assert.equal(cadParent.records[0]?.objectTypeId, "WindchillCadDocument");
    assert.equal(cadChild.records[0]?.objectTypeId, "WindchillCadDocument");
    assert.deepEqual(cadIncoming.objectIds, ["CAD-ASM:CAD-BRACKET:references"]);
    assert.equal(cadIncoming.records[0]?.objectTypeId, "WindchillCadRelationship");
  });

  it("materializes live-shaped document, CAD, and change artifacts into object records", () => {
    const records = materializeWindchillObjectsFromSyncSnapshots([
      snapshot([
        artifact("live-documents", "entityset:DocMgmt/Documents", [
          "Object ID",
          "Number",
          "Name",
          "State",
          "Version",
          "Document Type",
          "Folder",
          "Life Cycle",
          "Modified At",
          "Raw Type"
        ], [[
          "OR:wt.doc.WTDocument:100956",
          "0000000085",
          "WCAI-CREO-SW-MICRO - sw_micro_",
          "In Work",
          "A.1",
          "General",
          "/WCAI Creo Native Engineering",
          "Basic",
          "2026-05-02T22:21:10+08:00",
          "#PTC.DocMgmt.General"
        ]]),
        artifact("live-cad", "entityset:CADDocumentMgmt/CADDocuments", [
          "Object ID",
          "Number",
          "Name",
          "State",
          "Version",
          "CAD Type",
          "Authoring Application",
          "File Name",
          "Related Part",
          "Modified At",
          "Raw Type"
        ], [[
          "OR:wt.epm.EPMDocument:56811",
          "ECAD-CONTENT-DEFINITION_TEMPLATE",
          "ECAD - Content Definition",
          "In Work",
          "A.1",
          "ECAD Definition",
          "ECAD Neutral",
          "ECAD - Content Definition",
          "",
          "2018-12-15T12:41:04+08:00",
          "#PTC.CADDocumentMgmt.ECADDefinition"
        ]]),
        artifact("live-change", "entityset:ChangeMgmt/ChangeRequests", [
          "Object ID",
          "Number",
          "Name",
          "State",
          "Version",
          "Category",
          "Priority",
          "Affected Count",
          "Resulting Count",
          "Raw Type"
        ], [[
          "OR:wt.change2.WTChangeRequest2:9001",
          "CR-WCAI-001",
          "WCAI sample change",
          "Open",
          "A.1",
          "Problem",
          "High",
          "2",
          "1",
          "#PTC.ChangeMgmt.ChangeRequest"
        ]])
      ])
    ]);

    const document = records.find((record) => record.objectTypeId === "WindchillDocument");
    const cad = records.find((record) => record.objectTypeId === "WindchillCadDocument");
    const change = records.find((record) => record.objectTypeId === "WindchillChangeItem");

    assert.equal(document?.objectId, "0000000085");
    assert.equal(document?.properties.folder, "/WCAI Creo Native Engineering");
    assert.equal(document?.properties.lifeCycle, "Basic");
    assert.equal(cad?.objectId, "ECAD-CONTENT-DEFINITION_TEMPLATE");
    assert.equal(cad?.properties.cadType, "ECAD Definition");
    assert.equal(cad?.properties.authoringApplication, "ECAD Neutral");
    assert.equal(change?.objectId, "CR-WCAI-001");
    assert.equal(change?.properties.affectedCount, 2);
    assert.equal(change?.properties.resultingCount, 1);
  });
});

function snapshot(
  artifacts: DataConnectionSyncArtifact[],
  patch: Partial<DataConnectionSyncSnapshot> = {}
): DataConnectionSyncSnapshot {
  return {
    snapshotId: "snapshot-windchill",
    runId: "run-windchill",
    syncId: "sync-windchill-parts-bom",
    syncName: "Windchill parts",
    sourceId: "source-windchill-wrs-core",
    sourceInstanceId: "source-instance:source-windchill-wrs-core",
    status: "completed",
    mode: "batch",
    target: "Windchill",
    dryRun: true,
    rows: artifacts.reduce((total, item) => total + (item.rowCount ?? item.rows?.length ?? 0), 0),
    startedAt: "2026-06-13T00:00:00.000Z",
    finishedAt: "2026-06-13T00:00:01.000Z",
    ontologyDataSources: ["ontology/windchill"],
    toolNames: ["windchill.connector_service"],
    blockers: [],
    artifacts,
    schemaDigest: "schema",
    contentDigest: "content",
    providerVersion: "windchill:test",
    diagnostics: [],
    provenance: {
      provider: "sync_run",
      registryVersion: "test",
      sourceInstanceId: "source-instance:source-windchill-wrs-core"
    },
    ...patch
  };
}

function artifact(
  id: string,
  entityRef: string,
  fieldNames: string[],
  rows: string[][]
): DataConnectionSyncArtifact {
  return {
    artifactId: `artifact-${id}`,
    kind: "sample_table",
    name: id,
    entityRef,
    fields: fieldNames.map((name) => ({
      name,
      type: "CHAR",
      origin: "Windchill WRS/OData",
      linked: 4
    })),
    rows,
    rowCount: rows.length,
    truncated: false,
    generatedAt: "2026-06-13T00:00:01.000Z"
  };
}
