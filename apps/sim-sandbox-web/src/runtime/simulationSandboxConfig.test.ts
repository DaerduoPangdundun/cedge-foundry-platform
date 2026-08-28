import { describe, expect, it } from "vitest";

import { resolveSimulationSandboxConfig, simulationScopeQuery } from "./simulationSandboxConfig";

describe("resolveSimulationSandboxConfig", () => {
  it("prefers query parameters over env defaults", () => {
    const config = resolveSimulationSandboxConfig(
      "?runId=run-url&projectId=project-url&pollIntervalMs=1200&savedObjectSetId=saved-url&ontologyVersion=ontology-url&snapshotId=snapshot-url&requireReady=true",
      {
        VITE_SIM_SANDBOX_RUN_ID: "run-env",
        VITE_SIM_SANDBOX_PROJECT_ID: "project-env",
        VITE_SIM_SANDBOX_SAVED_OBJECT_SET_ID: "saved-env",
        VITE_SIM_SANDBOX_ONTOLOGY_VERSION: "ontology-env",
        VITE_SIM_SANDBOX_SNAPSHOT_ID: "snapshot-env",
        VITE_SIM_SANDBOX_POLL_INTERVAL_MS: "5000",
        VITE_SIM_SANDBOX_REQUIRE_READY: "false"
      }
    );

    expect(config.runId).toBe("run-url");
    expect(config.projectId).toBe("project-url");
    expect(config.savedObjectSetId).toBe("saved-url");
    expect(config.ontologyVersion).toBe("ontology-url");
    expect(config.snapshotId).toBe("snapshot-url");
    expect(config.pollIntervalMs).toBe(1200);
    expect(config.requireReady).toBe(true);
  });

  it("reads requireReady from env when query omits it", () => {
    expect(resolveSimulationSandboxConfig("", { VITE_SIM_SANDBOX_REQUIRE_READY: "yes" }).requireReady).toBe(true);
    expect(resolveSimulationSandboxConfig("", { VITE_SIM_SANDBOX_REQUIRE_READY: "0" }).requireReady).toBe(false);
  });

  it("builds scoped query strings without empty fields", () => {
    expect(simulationScopeQuery({ projectId: "project-one", resourceId: "", resourceType: "simulation-sandbox" })).toBe(
      "projectId=project-one&resourceType=simulation-sandbox"
    );
  });
});
