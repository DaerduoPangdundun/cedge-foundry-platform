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

describe("Windchill incremental connector package contract", () => {
  it("proves inherited customer-specific cursor fields from live metadata", () => {
    const capability = windchillIncrementalCapabilityFromMetadata(
      "ProdMgmt",
      "Parts",
      customizedMetadata(),
      { modifiedField: "ChangedOn", keyField: "ObjectKey" }
    );

    assert.equal(capability.supported, true, capability.blockers.join("\n"));
    assert.equal(capability.entityType, "Acme.Prod.CustomPart");
    assert.equal(capability.modifiedField, "ChangedOn");
    assert.equal(capability.keyField, "ObjectKey");
  });

  it("round-trips a scoped composite cursor and rejects cross-entity replay", () => {
    const capability = provenCapability("Parts");
    const cursor = windchillIncrementalCursorForRecord(capability, {
      ObjectKey: "ACME:PART:1001",
      ChangedOn: "2026-07-14T06:00:00Z"
    });
    const encoded = encodeWindchillIncrementalCursor(cursor);

    assert.deepEqual(decodeWindchillIncrementalCursor(encoded, capability), cursor);
    assert.throws(
      () => decodeWindchillIncrementalCursor(encoded, provenCapability("Documents")),
      /not entityset:ProdMgmt\/Documents/
    );
  });

  it("uses strict keyset paging and never offset paging", () => {
    const capability = provenCapability("Parts");
    const before = decodeWindchillIncrementalCursor("2026-07-14T05:00:00Z", capability);
    const after = windchillIncrementalCursorForRecord(capability, {
      ObjectKey: "ACME:PART:1001",
      ChangedOn: "2026-07-14T06:00:00Z"
    });
    const path = decodeURIComponent(windchillIncrementalRecordsPath(
      "ProdMgmt",
      "Parts",
      capability,
      before,
      100
    ));

    assert.match(path, /\$filter=\(ChangedOn gt 2026-07-14T05:00:00\.000Z\)/);
    assert.match(path, /\$orderby=ChangedOn asc,ObjectKey asc/);
    assert.doesNotMatch(path, /\$skip=/);
    assert.equal(compareWindchillIncrementalCursors(after, before) > 0, true);
    assert.equal(compareWindchillIncrementalCursors(after, after), 0);
  });

  it("fails closed when metadata cannot prove the configured cursor", () => {
    const capability = windchillIncrementalCapabilityFromMetadata(
      "ProdMgmt",
      "Parts",
      customizedMetadata(),
      { modifiedField: "MissingModifiedAt", keyField: "ObjectKey" }
    );

    assert.equal(capability.supported, false);
    assert.match(capability.blockers.join(" "), /does not expose the configured MissingModifiedAt cursor property/);
    assert.throws(() => initialWindchillIncrementalCursor(capability), /capability is not proven/);
  });
});

function provenCapability(entitySet: string) {
  return windchillIncrementalCapabilityFromMetadata(
    "ProdMgmt",
    entitySet,
    customizedMetadata(entitySet),
    { modifiedField: "ChangedOn", keyField: "ObjectKey" }
  );
}

function customizedMetadata(entitySet = "Parts"): string {
  return `
    <Schema Namespace="Acme.Base" Alias="Base">
      <EntityType Name="BaseThing">
        <Key><PropertyRef Name="ObjectKey" /></Key>
        <Property Name="ObjectKey" Type="Edm.String" Nullable="false" />
      </EntityType>
    </Schema>
    <Schema Namespace="Acme.Prod" Alias="Custom">
      <EntityType Name="CustomPart" BaseType="Base.BaseThing">
        <Property Name="ChangedOn" Type="Edm.DateTimeOffset" Nullable="false" />
      </EntityType>
      <EntityContainer><EntitySet Name="${entitySet}" EntityType="Custom.CustomPart" /></EntityContainer>
    </Schema>
  `;
}
