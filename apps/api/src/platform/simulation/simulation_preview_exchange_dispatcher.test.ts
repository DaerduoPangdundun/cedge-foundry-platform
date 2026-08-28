import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  SimulationPreviewExchangeDispatcher
} from "./simulation_preview_exchange_dispatcher.js";
import { simulationCapabilityProfileDigest } from "./profile-registry/simulation_profile_contract.js";
import type { SimulationProfileManifest } from "./profile-registry/simulation_profile.js";

describe("Simulation preview exchange dispatcher", () => {
  it("routes only by a registered profile contract", async () => {
    const calls: string[] = [];
    const profile = manifest("profile.one/v1");
    const dispatcher = new SimulationPreviewExchangeDispatcher([{
      profileId: "profile.one/v1",
      manifest: profile,
      async preview({ request }) {
        calls.push(request.exchangeId);
        return response(request.exchangeId);
      },
      async prepareRun() {
        return plan();
      }
    }]);
    const result = await dispatcher.preview({
      request: request("profile.one/v1", profile),
      objects: { async getSavedObjectSet() { return null; } },
      access: { mode: "use" }
    });
    assert.deepEqual(calls, ["exchange-one"]);
    assert.equal(result.exchangeId, "exchange-one");
  });

  it("fails closed for an unregistered profile", async () => {
    const dispatcher = new SimulationPreviewExchangeDispatcher([]);
    await assert.rejects(() => dispatcher.preview({
      request: request("unknown/v1", manifest("unknown/v1")),
      objects: { async getSavedObjectSet() { return null; } },
      access: { mode: "use" }
    }), /no simulation exchange adapter is registered/);
  });

  it("rejects duplicate profile ownership", () => {
    const adapter = {
      profileId: "duplicate/v1",
      manifest: manifest("duplicate/v1"),
      async preview() { return response("duplicate"); },
      async prepareRun() { return plan(); }
    };
    assert.throws(() => new SimulationPreviewExchangeDispatcher([adapter, adapter]), /duplicate simulation exchange adapter/);
  });
});

function request(profileId: string, profile: SimulationProfileManifest): any {
  return {
    schemaVersion: "platform.simulation-preview-exchange/v1",
    exchangeId: "exchange-one",
    simulationBinding: {
      schemaVersion: "platform.simulation-profile-binding/v1",
      profileId,
      profileVersion: profile.profileVersion,
      manifestDigest: simulationCapabilityProfileDigest(profile),
      inputSchemaVersion: "input/v1",
      acceptedProjectionSchemaVersions: ["projection/v1"],
      actionTypeIds: []
    },
    scenario: { profileId, inputSchemaVersion: "input/v1" }
  };
}

function response(exchangeId: string): any {
  return { ok: true, kind: "simulation_preview_exchange", exchangeId, projection: { schemaVersion: "projection/v1" } };
}

function plan(): any {
  return { preview: response("exchange-one"), scenario: { profileId: "profile.one/v1", projectId: "project-one", parameters: {} } };
}

function manifest(profileId: string): SimulationProfileManifest {
  return {
    profileId,
    profileVersion: "1",
    inputSchemaVersion: "input/v1",
    executionMode: "hybrid",
    rulePack: { id: "rules", version: "1" },
    supportedObjectTypeIds: ["Projection"],
    eventTypePrefixes: ["event."],
    metricKeyPrefixes: ["metric."],
    allowedActionTypeIds: [],
    exchange: {
      requestSchemaVersions: ["platform.simulation-preview-exchange/v1"],
      jobSchemaVersions: ["platform.simulation-exchange-job/v1"],
      inputSchemaVersions: ["input/v1"],
      projectionSchemaVersions: ["projection/v1"]
    }
  };
}
