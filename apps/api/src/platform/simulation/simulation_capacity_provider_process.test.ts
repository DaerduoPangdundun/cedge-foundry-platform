import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { capacityProviderProcessConfig } from "./simulation_capacity_provider_process.js";

describe("Simulation capacity provider process config", () => {
  it("requires two separately sourced machine credentials", () => {
    const config = capacityProviderProcessConfig({
      PLATFORM_SIMULATION_CAPACITY_PROVIDER_FOUNDRY_API_KEY_FILE: "/run/secrets/foundry-key",
      PLATFORM_SIMULATION_CAPACITY_PROVIDER_FOUNDRY_API_BASE: "https://foundry.example.test",
      PLATFORM_SIMULATION_CAPACITY_PROVIDER_API_KEY_FILE: "/run/secrets/provider-key",
      PLATFORM_SIMULATION_CAPACITY_PROVIDER_ENDPOINT: "https://capacity.example.test"
    });
    assert.equal(config.foundryApiKeySource.kind, "file");
    assert.equal(config.providerApiKeySource.kind, "file");
    assert.notEqual(config.foundryApiKeySource.path, config.providerApiKeySource.path);
  });

  it("fails closed on missing or ambiguous provider credentials", () => {
    assert.throws(() => capacityProviderProcessConfig({
      PLATFORM_SIMULATION_CAPACITY_PROVIDER_FOUNDRY_API_KEY: "foundry-key",
      PLATFORM_SIMULATION_CAPACITY_PROVIDER_API_KEY: "provider-key",
      PLATFORM_SIMULATION_CAPACITY_PROVIDER_ENDPOINT: "https://capacity.example.test"
    }), /PLATFORM_SIMULATION_CAPACITY_PROVIDER_FOUNDRY_API_BASE is required/);
    assert.throws(() => capacityProviderProcessConfig({
      PLATFORM_SIMULATION_CAPACITY_PROVIDER_FOUNDRY_API_KEY: "foundry-key",
      PLATFORM_SIMULATION_CAPACITY_PROVIDER_FOUNDRY_API_BASE: "https://foundry.example.test",
      PLATFORM_SIMULATION_CAPACITY_PROVIDER_ENDPOINT: "https://capacity.example.test"
    }), /CAPACITY_PROVIDER_API_KEY or PLATFORM_SIMULATION_CAPACITY_PROVIDER_API_KEY_FILE is required/);
    assert.throws(() => capacityProviderProcessConfig({
      PLATFORM_SIMULATION_CAPACITY_PROVIDER_FOUNDRY_API_KEY: "foundry-key",
      PLATFORM_SIMULATION_CAPACITY_PROVIDER_FOUNDRY_API_BASE: "https://foundry.example.test",
      PLATFORM_SIMULATION_CAPACITY_PROVIDER_API_KEY: "provider-key",
      PLATFORM_SIMULATION_CAPACITY_PROVIDER_API_KEY_FILE: "/run/secrets/provider-key",
      PLATFORM_SIMULATION_CAPACITY_PROVIDER_ENDPOINT: "https://capacity.example.test"
    }), /mutually exclusive/i);
  });
});
