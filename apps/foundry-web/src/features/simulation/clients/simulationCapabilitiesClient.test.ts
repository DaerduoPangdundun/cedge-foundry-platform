import { afterEach, describe, expect, it, vi } from "vitest";
import {
  loadSimulationCapabilities,
  simulationCapabilitiesPath
} from "./simulationCapabilitiesClient";

describe("simulationCapabilitiesClient", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds the detached capabilities path", () => {
    expect(simulationCapabilitiesPath()).toBe("/api/simulations/capabilities");
  });

  it("loads typed runtime capability metadata through apiGet", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({
        adapters: {
          metricStore: "memory",
          persistence: "memory",
          proposalBridge: "none",
          ruleEngine: "none",
          snapshotMaterializer: "none",
          spatial: "none"
        },
        capabilityId: "core.simulation",
        generatedAt: "2026-06-26T00:00:00.000Z",
        isolation: {
          externalWrites: "proposal_only",
          mode: "detached"
        },
        kind: "simulation_capabilities",
        limits: {},
        ok: true,
        readiness: {
          migrations: { status: "not_configured" },
          runtime: { status: "ready" },
          schema: { status: "not_configured" },
          store: { mode: "memory", status: "ready" }
        },
        surfaces: {
          proposals: {
            mode: "read_only_evidence_bundle",
            status: "ready"
          },
          replayEvidence: { status: "ready" },
          rollups: { status: "ready" },
          spatial: { status: "ready" },
          workers: { status: "ready" }
        },
        warnings: []
      })
    }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await loadSimulationCapabilities();

    expect(result.kind).toBe("simulation_capabilities");
    expect(result.surfaces.proposals.mode).toBe("read_only_evidence_bundle");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/simulations/capabilities",
      expect.objectContaining({ credentials: "same-origin" })
    );
  });

  it("rejects non-capabilities responses", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({
        kind: "simulation_run",
        run: {}
      })
    })));

    await expect(loadSimulationCapabilities()).rejects.toThrow(
      "simulation capabilities client received invalid response"
    );
  });
});
