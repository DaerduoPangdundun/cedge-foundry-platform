import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  normalizeSimulationCapabilityProfile,
  simulationCapabilityProfileDigest
} from "./simulation_profile_contract.js";

describe("Simulation capability profile contract", () => {
  it("supports an evidence-only profile without inventing ActionTypes", () => {
    const profile = normalizeSimulationCapabilityProfile({
      profileId: "evidence.only/v1",
      profileVersion: "1",
      aliases: [],
      inputSchemaVersion: "1",
      executionMode: "inline",
      rulePack: { id: "evidence.rule", version: "1" },
      supportedObjectTypeIds: ["EvidenceProjection"],
      allowedActionTypeIds: []
    });
    assert.deepEqual(profile.allowedActionTypeIds, []);
    assert.match(simulationCapabilityProfileDigest(profile), /^sha256:[a-f0-9]{64}$/);
  });

  it("includes the sorted exchange compatibility matrix in the immutable digest", () => {
    const profile = {
      profileId: "exchange.profile/v1",
      profileVersion: "1",
      aliases: [],
      inputSchemaVersion: "internal/v1",
      executionMode: "hybrid",
      rulePack: { id: "exchange.rule", version: "1" },
      supportedObjectTypeIds: ["Projection"],
      allowedActionTypeIds: [],
      exchange: {
        requestSchemaVersions: ["request/v2", "request/v1"],
        jobSchemaVersions: ["job/v1"],
        inputSchemaVersions: ["input/v1"],
        projectionSchemaVersions: ["projection/v1"]
      }
    };
    const normalized = normalizeSimulationCapabilityProfile(profile);
    assert.deepEqual(normalized.exchange?.requestSchemaVersions, ["request/v1", "request/v2"]);
    assert.notEqual(
      simulationCapabilityProfileDigest(profile),
      simulationCapabilityProfileDigest({
        ...profile,
        exchange: { ...profile.exchange, projectionSchemaVersions: ["projection/v2"] }
      })
    );
  });
});
