import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  compareWindchillIncrementalCursors,
  decodeWindchillIncrementalCursor,
  encodeWindchillIncrementalCursor,
  initialWindchillIncrementalCursor,
  windchillIncrementalCapabilityFromMetadata,
  windchillIncrementalCursorForRecord,
  windchillIncrementalRecordsPath
} from "./windchill_incremental.js";

const CUSTOM_METADATA = `
  <edmx:Edmx xmlns:edmx="http://docs.oasis-open.org/odata/ns/edmx">
    <edmx:DataServices>
      <Schema Namespace="Customer.Foundation" Alias="Foundation">
        <EntityType Name="Persistable">
          <Key><PropertyRef Name="ObjectKey" /></Key>
          <Property Name="ObjectKey" Type="Edm.String" Nullable="false" />
          <Property Name="ChangedOn" Type="Edm.DateTimeOffset" Nullable="false" />
        </EntityType>
      </Schema>
      <Schema Namespace="Customer.ProdMgmt" Alias="CustomProd">
        <EntityType Name="CustomPart" BaseType="Foundation.Persistable">
          <Property Name="Name" Type="Edm.String" />
        </EntityType>
        <EntityContainer Name="CustomContainer">
          <EntitySet Name="CustomParts" EntityType="CustomProd.CustomPart" />
        </EntityContainer>
      </Schema>
    </edmx:DataServices>
  </edmx:Edmx>
`;

describe("Windchill incremental capability contract", () => {
  it("proves a customized inherited DateTimeOffset plus single-string-key cursor from live metadata", () => {
    const capability = windchillIncrementalCapabilityFromMetadata(
      "ProdMgmt",
      "CustomParts",
      CUSTOM_METADATA,
      { modifiedField: "ChangedOn", keyField: "ObjectKey" }
    );

    assert.equal(capability.supported, true, capability.blockers.join("\n"));
    assert.equal(capability.entityType, "Customer.ProdMgmt.CustomPart");
    assert.equal(capability.modifiedField, "ChangedOn");
    assert.equal(capability.keyField, "ObjectKey");
    assert.deepEqual(capability.blockers, []);
  });

  it("blocks nullable timestamps and unproven configured tie-breakers instead of inferring incremental support", () => {
    const metadata = CUSTOM_METADATA
      .replace('Name="ChangedOn" Type="Edm.DateTimeOffset" Nullable="false"', 'Name="ChangedOn" Type="Edm.DateTimeOffset" Nullable="true"');
    const capability = windchillIncrementalCapabilityFromMetadata(
      "ProdMgmt",
      "CustomParts",
      metadata,
      { modifiedField: "ChangedOn", keyField: "Number" }
    );

    assert.equal(capability.supported, false);
    assert.match(capability.blockers.join(" "), /nullable/);
    assert.match(capability.blockers.join(" "), /not the single metadata entity key ObjectKey/);
    assert.match(capability.blockers.join(" "), /does not expose configured incremental key property Number/);
  });

  it("blocks composite keys because one-field tie-breaking would lose same-timestamp rows", () => {
    const metadata = CUSTOM_METADATA
      .replace('<PropertyRef Name="ObjectKey" />', '<PropertyRef Name="ObjectKey" /><PropertyRef Name="Branch" />')
      .replace('<Property Name="ObjectKey"', '<Property Name="Branch" Type="Edm.String" Nullable="false" /><Property Name="ObjectKey"');
    const capability = windchillIncrementalCapabilityFromMetadata(
      "ProdMgmt",
      "CustomParts",
      metadata,
      { modifiedField: "ChangedOn" }
    );

    assert.equal(capability.supported, false);
    assert.match(capability.blockers.join(" "), /exactly one metadata entity key/);
  });

  it("round-trips a source-scoped composite cursor and rejects cross-entity reuse", () => {
    const capability = windchillIncrementalCapabilityFromMetadata(
      "ProdMgmt",
      "CustomParts",
      CUSTOM_METADATA,
      { modifiedField: "ChangedOn" }
    );
    const cursor = windchillIncrementalCursorForRecord(capability, {
      ObjectKey: "OR:wt.part.WTPart:1002",
      ChangedOn: "2026-07-14T10:11:12Z"
    });
    const encoded = encodeWindchillIncrementalCursor(cursor);

    assert.deepEqual(decodeWindchillIncrementalCursor(encoded, capability), cursor);
    const otherCapability = { ...capability, objectRef: "entityset:ProdMgmt/OtherParts" };
    assert.throws(() => decodeWindchillIncrementalCursor(encoded, otherCapability), /scoped to/);
  });

  it("builds a keyset query and requires strict composite cursor progress", () => {
    const capability = windchillIncrementalCapabilityFromMetadata(
      "ProdMgmt",
      "CustomParts",
      CUSTOM_METADATA,
      { modifiedField: "ChangedOn" }
    );
    const initial = initialWindchillIncrementalCursor(capability);
    const next = windchillIncrementalCursorForRecord(capability, {
      ObjectKey: "part-2",
      ChangedOn: "2026-07-14T10:11:12.000Z"
    });
    const path = decodeURIComponent(windchillIncrementalRecordsPath("ProdMgmt", "CustomParts", capability, next, 250));

    assert.match(path, /\$filter=\(ChangedOn gt 2026-07-14T10:11:12\.000Z\) or \(ChangedOn eq 2026-07-14T10:11:12\.000Z and ObjectKey gt 'part-2'\)/);
    assert.match(path, /\$orderby=ChangedOn asc,ObjectKey asc/);
    assert.match(path, /\$top=250$/);
    assert.equal(compareWindchillIncrementalCursors(next, initial) > 0, true);
  });

  it("upgrades a legacy timestamp checkpoint without skipping keys tied at that timestamp", () => {
    const capability = windchillIncrementalCapabilityFromMetadata(
      "ProdMgmt",
      "CustomParts",
      CUSTOM_METADATA,
      { modifiedField: "ChangedOn" }
    );
    const cursor = decodeWindchillIncrementalCursor("2026-07-14T10:11:12Z", capability);

    assert.equal(cursor.modifiedAt, "2026-07-14T10:11:12.000Z");
    assert.equal(cursor.key, "");
  });
});
