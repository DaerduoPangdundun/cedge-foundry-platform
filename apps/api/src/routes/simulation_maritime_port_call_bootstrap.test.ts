import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformObjectRecord, PlatformSavedObjectSetResponse } from "#shared/objects";
import type { PlatformObjectService } from "../core/runtime/platform_runtime_services.js";
import { createPlatformSimulationService } from "../platform/simulation/platform_simulation.js";
import { createSimulationProfileDispatcher } from "../platform/simulation/profile-registry/simulation_profile_dispatcher.js";
import { createSimulationProfileRegistry } from "../platform/simulation/profile-registry/simulation_profile_registry.js";
import { createMaritimePortCallProfile } from "../platform/simulation/capabilities/maritime-port-call/maritime_port_call_profile.js";
import { maritimePortCallPerturbationsFixture } from "../platform/simulation/capabilities/maritime-port-call/maritime_port_call_test_support.js";
import {
  authService,
  projectService,
  type JsonObject,
  withSimulationApi
} from "./simulation_worker_closed_loop_test_helpers.js";

const PORT_CALL_ID = "name:tenaga-baru-i:id:2026-07-21T23:59:00+08:00:SGSIN:WJFP";

describe("maritime PortCall bootstrap route", () => {
  it("creates a committed run from current objects and ignores client baseline injection", async () => {
    const registry = createSimulationProfileRegistry([createMaritimePortCallProfile()]);
    const simulation = createPlatformSimulationService({
      adapters: { tickRunner: createSimulationProfileDispatcher(registry) },
      profileRegistry: registry
    });
    const perturbations = {
      ...maritimePortCallPerturbationsFixture(),
      baseline: { portCallId: "forged-client-baseline", vesselId: "forged-vessel" }
    };
    await withSimulationApi(async ({ request }) => {
      const response = await request("/api/simulations/maritime/port-call-bootstrap?projectId=project-one", {
        method: "POST",
        body: {
          savedObjectSetId: "saved-object-set:port-calls",
          portCallId: PORT_CALL_ID,
          scenarioName: "Current governed arrival",
          scenarioDescription: "Frozen current evidence with explicit assumptions.",
          scenarioId: "scenario-tenaga-real-baseline",
          runId: "run-tenaga-real-baseline",
          ontologyBindings: ontologyBindings(),
          simulationBinding: simulationBinding(simulation),
          perturbations
        }
      });

      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "simulation_maritime_port_call_bootstrap");
      const scenario = ((response.body.scenario as JsonObject).scenario as JsonObject);
      assert.equal(scenario.name, "Current governed arrival");
      assert.equal(scenario.description, "Frozen current evidence with explicit assumptions.");
      const scenarioInput = (scenario.parameters as JsonObject).maritimePortCallDecisionScenario as JsonObject;
      const baseline = scenarioInput.baseline as JsonObject;
      assert.equal(baseline.portCallId, PORT_CALL_ID);
      assert.equal(baseline.vesselId, "name:tenaga-baru-i:id");
      assert.equal(baseline.membershipVersion, "membership-port-calls-v1");
      const tick = response.body.tick as JsonObject;
      assert.equal(((tick.run as JsonObject).currentTick), 1);
      assert.ok((tick.events as JsonObject[]).some((event) => event.eventType === "simulation.decision_option.recommended"));
      const snapshot = (((response.body.run as JsonObject).run as JsonObject).snapshot as JsonObject);
      assert.equal(snapshot.objectCount, 5);
      assert.equal(snapshot.linkCount, 4);
      const lineage = snapshot.lineage as JsonObject;
      assert.match(String(lineage.evidenceDigest), /^sha256:[a-f0-9]{64}$/);
      assert.match(String(lineage.materializationDigest), /^sha256:[a-f0-9]{64}$/);
    }, {
      simulation,
      objects: objectService(maritimeRecords()),
      auth: authService("member_user", ["object-set:use"]),
      projects: projectService("member", "member_user")
    });
  });

  it("derives default identities and snapshot link count from frozen evidence", async () => {
    const registry = createSimulationProfileRegistry([createMaritimePortCallProfile()]);
    const simulation = createPlatformSimulationService({
      adapters: { tickRunner: createSimulationProfileDispatcher(registry) },
      profileRegistry: registry
    });
    const records = maritimeRecords();
    const portCall = records[0]!;
    const { "portcall-origin-location": _removedOriginLink, ...remainingLinks } = portCall.links ?? {};
    portCall.links = remainingLinks;

    await withSimulationApi(async ({ request }) => {
      const response = await request("/api/simulations/maritime/port-call-bootstrap?projectId=project-one", {
        method: "POST",
        body: {
          savedObjectSetId: "saved-object-set:port-calls",
          portCallId: PORT_CALL_ID,
          ontologyBindings: ontologyBindings(),
          simulationBinding: simulationBinding(simulation),
          perturbations: maritimePortCallPerturbationsFixture()
        }
      });

      assert.equal(response.status, 200, JSON.stringify(response.body));
      const scenario = ((response.body.scenario as JsonObject).scenario as JsonObject);
      const run = ((response.body.run as JsonObject).run as JsonObject);
      const snapshot = run.snapshot as JsonObject;
      assert.equal(scenario.name, "TENAGA BARU I");
      assert.match(String(scenario.scenarioId), /^maritime-port-call-scenario-[a-f0-9]{20}$/);
      assert.match(String(run.runId), /^maritime-port-call-run-[a-f0-9]{20}$/);
      assert.match(String(snapshot.snapshotId), /^maritime-port-call-snapshot-[a-f0-9]{20}$/);
      assert.equal(snapshot.linkCount, 3);
    }, {
      simulation,
      objects: objectService(records),
      auth: authService("member_user", ["object-set:use"]),
      projects: projectService("member", "member_user")
    });
  });

  it("previews the exact prepared snapshot without creating Simulation state", async () => {
    const registry = createSimulationProfileRegistry([createMaritimePortCallProfile()]);
    const simulation = createPlatformSimulationService({
      adapters: { tickRunner: createSimulationProfileDispatcher(registry) },
      profileRegistry: registry
    });
    const records = maritimeRecords();

    await withSimulationApi(async ({ request }) => {
      const before = await simulation.listScenarios(100, { projectId: "project-one" });
      const response = await request("/api/simulations/maritime/port-call-bootstrap/preview?projectId=project-one", {
        method: "POST",
        body: {
          savedObjectSetId: "saved-object-set:port-calls",
          portCallId: PORT_CALL_ID,
          scenarioName: "Prepared current arrival",
          ontologyBindings: ontologyBindings(),
          simulationBinding: simulationBinding(simulation),
          perturbations: maritimePortCallPerturbationsFixture()
        }
      });
      const after = await simulation.listScenarios(100, { projectId: "project-one" });

      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal(response.body.kind, "simulation_maritime_port_call_bootstrap_preview");
      assert.equal((response.body.scenario as JsonObject).name, "Prepared current arrival");
      assert.equal((response.body.snapshot as JsonObject).objectCount, 5);
      assert.equal((response.body.snapshot as JsonObject).linkCount, 4);
      assert.equal(((response.body.lineage as JsonObject).ontologyBindingContract as JsonObject).source, "request_v1");
      const profileContract = (response.body.lineage as JsonObject).simulationProfileContract as JsonObject;
      assert.equal(profileContract.source, "request_v1");
      assert.equal(profileContract.manifestDigest, simulationBinding(simulation).manifestDigest);
      assert.equal(before.scenarios.length, 0);
      assert.equal(after.scenarios.length, 0);
    }, {
      simulation,
      objects: objectService(records),
      auth: authService("member_user", ["object-set:use"]),
      projects: projectService("member", "member_user")
    });
  });

  it("rejects bootstrap requests that omit versioned ontology or Simulation bindings", async () => {
    const registry = createSimulationProfileRegistry([createMaritimePortCallProfile()]);
    const simulation = createPlatformSimulationService({
      adapters: { tickRunner: createSimulationProfileDispatcher(registry) },
      profileRegistry: registry
    });

    await withSimulationApi(async ({ request }) => {
      const missingOntology = await request("/api/simulations/maritime/port-call-bootstrap/preview?projectId=project-one", {
        method: "POST",
        body: {
          savedObjectSetId: "saved-object-set:port-calls",
          portCallId: PORT_CALL_ID,
          simulationBinding: simulationBinding(simulation),
          perturbations: maritimePortCallPerturbationsFixture()
        }
      });
      assert.equal(missingOntology.status, 400);
      assert.match(String(missingOntology.body.error), /ontologyBindings is required/);

      const missingSimulation = await request("/api/simulations/maritime/port-call-bootstrap/preview?projectId=project-one", {
        method: "POST",
        body: {
          savedObjectSetId: "saved-object-set:port-calls",
          portCallId: PORT_CALL_ID,
          ontologyBindings: ontologyBindings(),
          perturbations: maritimePortCallPerturbationsFixture()
        }
      });
      assert.equal(missingSimulation.status, 400);
      assert.match(String(missingSimulation.body.error), /simulationBinding is required/);

      const staleProfile = await request("/api/simulations/maritime/port-call-bootstrap/preview?projectId=project-one", {
        method: "POST",
        body: {
          savedObjectSetId: "saved-object-set:port-calls",
          portCallId: PORT_CALL_ID,
          ontologyBindings: ontologyBindings(),
          simulationBinding: {
            ...simulationBinding(simulation),
            manifestDigest: `sha256:${"0".repeat(64)}`
          },
          perturbations: maritimePortCallPerturbationsFixture()
        }
      });
      assert.equal(staleProfile.status, 409);
      assert.match(String(staleProfile.body.error), /manifest digest diverges from live profile/);
      assert.equal((await simulation.listScenarios(100, { projectId: "project-one" })).scenarios.length, 0);
    }, {
      simulation,
      objects: objectService(maritimeRecords()),
      auth: authService("member_user", ["object-set:use"]),
      projects: projectService("member", "member_user")
    });
  });
});

function objectService(records: PlatformObjectRecord[]): Pick<PlatformObjectService, "query" | "get" | "getSavedObjectSet"> {
  return {
    async query() {
      return {
        ok: true,
        kind: "object_query",
        generatedAt: "2026-07-22T00:00:00.000Z",
        total: 0,
        items: [], page: { limit: 100, nextCursor: null }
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

function savedObjectSet(portCall: PlatformObjectRecord): PlatformSavedObjectSetResponse {
  return {
    ok: true,
    kind: "saved_object_set",
    generatedAt: "2026-07-22T00:00:00.000Z",
    objectSet: {
      objectSetId: "saved-object-set:port-calls",
      sourceObjectSetId: "object-set:port-calls",
      name: "Port calls",
      projectId: "project-one",
      query: { objectTypeId: "PortCall", projectId: "project-one", scope: "project" },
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
    objectTypeId: "Vessel", objectId: "name:tenaga-baru-i:id", updatedAt, properties: licensed
  }, {
    objectTypeId: "Port", objectId: "SGSIN", updatedAt, properties: licensed
  }, {
    objectTypeId: "MaritimeLocation", objectId: "SEAE", updatedAt, properties: licensed
  }, {
    objectTypeId: "MaritimeLocation", objectId: "WJFP", updatedAt, properties: licensed
  }];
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

function simulationBinding(simulation: ReturnType<typeof createPlatformSimulationService>) {
  const capabilities = simulation.capabilities?.();
  assert.ok(capabilities);
  assert.ok(capabilities.profiles?.length);
  const profile = capabilities.profiles[0]!;
  return {
    schemaVersion: "platform.simulation-profile-binding/v1",
    profileId: profile.profileId,
    actionTypeIds: [...profile.allowedActionTypeIds].sort(),
    manifestDigest: profile.manifestDigest
  };
}
