import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformObjectRecord, PlatformSavedObjectSetResponse } from "#shared/objects";
import {
  materializeMaritimePortCallScenario,
  type MaritimePortCallObjectReader
} from "./maritime_port_call_ontology_materializer.js";
import { maritimePortCallPerturbationsFixture } from "./maritime_port_call_test_support.js";

const PORT_CALL_ID = "name:tenaga-baru-i:id:2026-07-21T23:59:00+08:00:SGSIN:WJFP";
const PROJECT_ID = "project-singapore-maritime-operations-english-86949451";

describe("maritime PortCall ontology materializer", () => {
  it("freezes the real project objects while keeping vessel dimensions in scenario assumptions", async () => {
    const records = maritimeRecords();
    const materialized = await materializeMaritimePortCallScenario({
      savedObjectSetId: "saved-object-set:14qeom8",
      portCallId: PORT_CALL_ID,
      perturbations: maritimePortCallPerturbationsFixture(),
      ontologyBindings: ontologyBindings(),
      objects: objectService(records),
      objectSetAccess: { mode: "use", projectId: PROJECT_ID, scope: "project" }
    });

    assert.equal(materialized.scenario.baseline.portCallId, PORT_CALL_ID);
    assert.equal(materialized.scenario.baseline.vesselId, "name:tenaga-baru-i:id");
    assert.equal(materialized.scenario.baseline.originLocationId, "SEAE");
    assert.equal(materialized.scenario.baseline.destinationLocationId, "WJFP");
    assert.equal(materialized.scenario.baseline.membershipVersion, "membership-port-calls-v1");
    assert.equal(materialized.scenario.vesselAssumptions.dataClass, "scenario_assumption");
    assert.equal(materialized.scenario.vesselAssumptions.draughtMeters, 8.5);
    assert.equal(Object.keys(materialized.lineage.objectRecordDigests).length, 5);
    assert.ok(Object.values(materialized.lineage.objectRecordDigests).every((value) => value.includes(":") && value.length > 64));
    assert.equal(materialized.lineage.relationshipEvidence.length, 4);
    assert.match(materialized.lineage.evidenceDigest, /^sha256:[a-f0-9]{64}$/);
    assert.match(materialized.lineage.materializationDigest, /^sha256:[a-f0-9]{64}$/);
    assert.equal(materialized.lineage.ontologyBindingContract.source, "request_v1");
    assert.match(materialized.lineage.ontologyBindingContract.digest, /^sha256:[a-f0-9]{64}$/);
    assert.equal(materialized.subject.displayName, "TENAGA BARU I");
  });

  it("counts only observed Ontology links and deduplicates repeated referenced objects", async () => {
    const records = maritimeRecords();
    const portCall = records[0]!;
    portCall.properties.destinationLocationId = "SEAE";
    const { "portcall-origin-location": _removedOriginLink, ...remainingLinks } = portCall.links ?? {};
    portCall.links = {
      ...remainingLinks,
      "portcall-destination-location": ["SEAE"]
    };
    const materialized = await materializeMaritimePortCallScenario({
      savedObjectSetId: "saved-object-set:14qeom8",
      portCallId: PORT_CALL_ID,
      perturbations: maritimePortCallPerturbationsFixture(),
      ontologyBindings: ontologyBindings(),
      objects: objectService(records),
      objectSetAccess: { mode: "use", projectId: PROJECT_ID, scope: "project" }
    });

    assert.equal(materialized.records.length, 4);
    assert.equal(materialized.lineage.relationshipEvidence.length, 3);
    assert.equal(materialized.lineage.relationshipEvidence.some((edge) => edge.linkTypeId === "portcall-origin-location"), false);
  });

  it("fails closed when the selected PortCall is not in the frozen Saved ObjectSet", async () => {
    const records = maritimeRecords();
    await assert.rejects(
      () => materializeMaritimePortCallScenario({
        savedObjectSetId: "saved-object-set:14qeom8",
        portCallId: "port-call-not-in-set",
        perturbations: maritimePortCallPerturbationsFixture(),
        ontologyBindings: ontologyBindings(),
        objects: objectService(records),
        objectSetAccess: { mode: "use", projectId: PROJECT_ID, scope: "project" }
      }),
      /not a member of the frozen Saved ObjectSet/
    );
  });

  it("fails closed on incomplete or duplicated Ontology binding roles", async () => {
    const records = maritimeRecords();
    const invalid = ontologyBindings();
    invalid.relations[3] = { ...invalid.relations[3]!, role: "origin_location" };
    await assert.rejects(
      () => materializeMaritimePortCallScenario({
        savedObjectSetId: "saved-object-set:14qeom8",
        portCallId: PORT_CALL_ID,
        perturbations: maritimePortCallPerturbationsFixture(),
        ontologyBindings: invalid,
        objects: objectService(records),
        objectSetAccess: { mode: "use", projectId: PROJECT_ID, scope: "project" }
      }),
      /unknown or duplicated/
    );
  });

  it("rejects disagreement between a PortCall property and its governed relation", async () => {
    const records = maritimeRecords();
    const portCall = records[0]!;
    portCall.links = { ...portCall.links, "portcall-vessel": ["different-vessel"] };
    await assert.rejects(
      () => materializeMaritimePortCallScenario({
        savedObjectSetId: "saved-object-set:14qeom8",
        portCallId: PORT_CALL_ID,
        perturbations: maritimePortCallPerturbationsFixture(),
        ontologyBindings: ontologyBindings(),
        objects: objectService(records),
        objectSetAccess: { mode: "use", projectId: PROJECT_ID, scope: "project" }
      }),
      /property and link disagree/
    );
  });

  it("freezes configured official observations as context without changing weather assumptions", async () => {
    const records = maritimeRecords();
    const evidence = weatherObservation();
    const materialized = await materializeMaritimePortCallScenario({
      savedObjectSetId: "saved-object-set:14qeom8",
      portCallId: PORT_CALL_ID,
      perturbations: maritimePortCallPerturbationsFixture(),
      ontologyBindings: ontologyBindings(),
      evidenceBindings: [{
        bindingId: "nea-sentosa-wind-speed",
        purpose: "observed_context",
        interpretation: "Ambient station wind for context only; not berth crosswind.",
        query: {
          objectTypeId: "WeatherObservation",
          filters: { sourceId: "source-wind", areaName: "Sentosa" }
        },
        selection: { kind: "latest_by_timestamp", timestampProperty: "validFrom" },
        projection: { propertyIds: ["areaName", "windSpeedKnots", "latitude", "longitude"] },
        freshness: { maxAgeMinutes: 30 }
      }],
      objects: objectService(records, [evidence]),
      objectSetAccess: { mode: "use", projectId: PROJECT_ID, scope: "project" }
    });

    assert.equal(materialized.scenario.weather.crosswindKnots, 26);
    assert.equal(materialized.scenario.observedContext?.[0]?.properties.windSpeedKnots, 0.6);
    assert.equal(materialized.scenario.observedContext?.[0]?.freshness, "stale");
    assert.match(materialized.scenario.governance.observationEvidenceDigest ?? "", /^sha256:[a-f0-9]{64}$/);
    assert.equal(materialized.records.length, 6);
  });
});

function objectService(records: PlatformObjectRecord[], evidence: PlatformObjectRecord[] = []): MaritimePortCallObjectReader {
  return {
    async query(request) {
      const matching = evidence.filter((record) => record.objectTypeId === request.objectTypeId && Object.entries(request.filters ?? {}).every(
        ([propertyId, value]) => record.properties[propertyId] === value
      ));
      return {
        ok: true,
        kind: "object_query",
        generatedAt: "2026-07-22T00:00:00.000Z",
        total: matching.length,
        items: matching, page: { limit: 100, nextCursor: null }
      };
    },
    async get(objectTypeId, objectId) {
      return records.find((record) => record.objectTypeId === objectTypeId && record.objectId === objectId) ?? null;
    },
    async getSavedObjectSet() {
      return savedObjectSet(records[0]!);
    }
  };
}

function ontologyBindings() {
  return {
    schemaVersion: "platform.simulation-maritime-ontology-bindings/v1",
    primaryObjectTypeId: "PortCall",
    relations: [
      { role: "vessel", propertyId: "vesselId", linkTypeId: "portcall-vessel", targetObjectTypeId: "Vessel" },
      { role: "arrival_port", propertyId: "portId", linkTypeId: "portcall-arrival-port", targetObjectTypeId: "Port" },
      { role: "origin_location", propertyId: "originLocationId", linkTypeId: "portcall-origin-location", targetObjectTypeId: "MaritimeLocation" },
      { role: "destination_location", propertyId: "destinationLocationId", linkTypeId: "portcall-destination-location", targetObjectTypeId: "MaritimeLocation" }
    ]
  };
}

function savedObjectSet(portCall: PlatformObjectRecord): PlatformSavedObjectSetResponse {
  return {
    ok: true,
    kind: "saved_object_set",
    generatedAt: "2026-07-22T00:00:00.000Z",
    objectSet: {
      objectSetId: "saved-object-set:14qeom8",
      sourceObjectSetId: "object-set:port-calls",
      name: "Port calls",
      projectId: PROJECT_ID,
      query: { objectTypeId: "PortCall", projectId: PROJECT_ID, scope: "project" },
      objectTypeId: "PortCall",
      total: 1,
      objectIds: [PORT_CALL_ID],
      membershipVersion: "membership-port-calls-v1",
      savedAt: "2026-07-22T00:00:00.000Z",
      updatedAt: "2026-07-22T00:00:00.000Z"
    },
    records: [portCall],
    access: { ok: true, mode: "use", checkedAt: "2026-07-22T00:00:00.000Z" }
  };
}

function maritimeRecords(): PlatformObjectRecord[] {
  const updatedAt = "2026-07-22T05:38:24.060Z";
  const licensed = { dataClass: "licensed" };
  return [{
    objectTypeId: "PortCall",
    objectId: PORT_CALL_ID,
    displayName: "TENAGA BARU I",
    updatedAt,
    properties: {
      ...licensed,
      ata: "2026-07-21T23:59:00+08:00",
      portCallId: PORT_CALL_ID,
      vesselId: "name:tenaga-baru-i:id",
      portId: "SGSIN",
      originLocationId: "SEAE",
      destinationLocationId: "WJFP"
    },
    links: {
      "portcall-vessel": ["name:tenaga-baru-i:id"],
      "portcall-arrival-port": ["SGSIN"],
      "portcall-origin-location": ["SEAE"],
      "portcall-destination-location": ["WJFP"]
    }
  }, {
    objectTypeId: "Vessel", objectId: "name:tenaga-baru-i:id", displayName: "TENAGA BARU I", updatedAt, properties: licensed
  }, {
    objectTypeId: "Port", objectId: "SGSIN", displayName: "Singapore", updatedAt, properties: licensed
  }, {
    objectTypeId: "MaritimeLocation", objectId: "SEAE", displayName: "SEAE", updatedAt, properties: licensed
  }, {
    objectTypeId: "MaritimeLocation", objectId: "WJFP", displayName: "WJFP", updatedAt, properties: licensed
  }];
}

function weatherObservation(): PlatformObjectRecord {
  return {
    objectTypeId: "WeatherObservation",
    objectId: "source-wind:S60:2026-07-21T08:49:00+08:00",
    displayName: "Sentosa",
    updatedAt: "2026-07-22T17:10:51.837Z",
    properties: {
      sourceId: "source-wind",
      areaName: "Sentosa",
      dataClass: "public",
      validFrom: "2026-07-21T08:49:00+08:00",
      latitude: 1.2504,
      longitude: 103.8275,
      windSpeedKnots: 0.6
    }
  };
}
