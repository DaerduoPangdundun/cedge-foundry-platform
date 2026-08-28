import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { processConfig } from "./simulation_worker_process.js";

describe("standalone simulation worker process config", () => {
  it("requires a dedicated API key and project scope", () => {
    assert.throws(() => processConfig({
      PLATFORM_SIMULATION_WORKER_API_BASE: "https://foundry.example.test",
      PLATFORM_SIMULATION_WORKER_PROJECT_ID: "project-1"
    }), /API_KEY or PLATFORM_SIMULATION_WORKER_API_KEY_FILE is required/);
    assert.throws(() => processConfig({
      PLATFORM_SIMULATION_WORKER_API_BASE: "https://foundry.example.test",
      PLATFORM_SIMULATION_WORKER_API_KEY: "key",
      PLATFORM_SIMULATION_WORKER_POOL_ID: "pool-1",
      PLATFORM_SIMULATION_WORKER_VERSION: "worker-build-1"
    }), /PROJECT_ID is required/);
    assert.throws(() => processConfig({
      PLATFORM_SIMULATION_WORKER_API_KEY: "key",
      PLATFORM_SIMULATION_WORKER_PROJECT_ID: "project-1",
      PLATFORM_SIMULATION_WORKER_POOL_ID: "pool-1",
      PLATFORM_SIMULATION_WORKER_VERSION: "worker-build-1"
    }), /PLATFORM_SIMULATION_WORKER_API_BASE is required/);
    assert.throws(() => processConfig({
      PLATFORM_SIMULATION_WORKER_API_BASE: "https://foundry.example.test",
      PLATFORM_SIMULATION_WORKER_API_KEY: "key",
      PLATFORM_SIMULATION_WORKER_PROJECT_ID: "project-1",
      PLATFORM_SIMULATION_WORKER_VERSION: "worker-build-1"
    }), /PLATFORM_SIMULATION_WORKER_POOL_ID is required/);
    assert.throws(() => processConfig({
      PLATFORM_SIMULATION_WORKER_API_BASE: "https://foundry.example.test",
      PLATFORM_SIMULATION_WORKER_API_KEY: "key",
      PLATFORM_SIMULATION_WORKER_POOL_ID: "pool-1",
      PLATFORM_SIMULATION_WORKER_PROJECT_ID: "project-1"
    }), /PLATFORM_SIMULATION_WORKER_VERSION is required/);
  });
  it("accepts a secret-file source but rejects simultaneous environment and file credentials", () => {
    assert.equal(processConfig({
      PLATFORM_SIMULATION_WORKER_API_KEY_FILE: "/run/secrets/simulation-worker-api-key",
      PLATFORM_SIMULATION_WORKER_API_BASE: "https://foundry.example.test",
      PLATFORM_SIMULATION_WORKER_POOL_ID: "pool-1",
      PLATFORM_SIMULATION_WORKER_PROJECT_ID: "project-1",
      PLATFORM_SIMULATION_WORKER_VERSION: "worker-build-1"
    }).apiKeySource.kind, "file");
    assert.throws(() => processConfig({
      PLATFORM_SIMULATION_WORKER_API_KEY: "key",
      PLATFORM_SIMULATION_WORKER_API_KEY_FILE: "/run/secrets/simulation-worker-api-key",
      PLATFORM_SIMULATION_WORKER_API_BASE: "https://foundry.example.test",
      PLATFORM_SIMULATION_WORKER_POOL_ID: "pool-1",
      PLATFORM_SIMULATION_WORKER_PROJECT_ID: "project-1",
      PLATFORM_SIMULATION_WORKER_VERSION: "worker-build-1"
    }), /mutually exclusive/);
  });
  it("allows private HTTP only for loopback or the compose API service", () => {
    assert.throws(() => processConfig({ PLATFORM_SIMULATION_WORKER_API_KEY: "key", PLATFORM_SIMULATION_WORKER_PROJECT_ID: "project-1", PLATFORM_SIMULATION_WORKER_POOL_ID: "pool-1", PLATFORM_SIMULATION_WORKER_VERSION: "worker-build-1",
      PLATFORM_SIMULATION_WORKER_API_BASE: "http://public.example.test" }), /requires HTTPS/);
    assert.equal(processConfig({ PLATFORM_SIMULATION_WORKER_API_KEY: "key", PLATFORM_SIMULATION_WORKER_PROJECT_ID: "project-1", PLATFORM_SIMULATION_WORKER_POOL_ID: "pool-1", PLATFORM_SIMULATION_WORKER_VERSION: "worker-build-1",
      PLATFORM_SIMULATION_WORKER_API_BASE: "http://127.0.0.1:8790" }).apiBase, "http://127.0.0.1:8790");
  });
});
