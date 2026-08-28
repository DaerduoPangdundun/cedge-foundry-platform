import { describe, expect, it } from "vitest";
import {
  SIMULATION_LAUNCH_MIME_TYPE,
  extractLaunchedRun,
  extractLaunchedRunOutcome,
  gothamSimulationLaunchPersistence,
  parseGothamSimulationLaunchTemplate,
  selectLatestGothamSimulationLaunchFiles,
  selectLatestGothamSimulationLaunchTemplates
} from "./gothamSimulationLaunchClient";

const provenance = {
  projectId: "project-one",
  resourceId: "application-one",
  resourceType: "runtime-application",
  fileId: "launch-file-one",
  fileName: "decision.simulation-launch.json",
  sha256: "a".repeat(64),
  createdAt: "2026-07-22T00:00:00.000Z"
};

function launchTemplate() {
  return {
    schemaVersion: "platform.simulation-launch/v1",
    launchId: "decision-v1",
    title: "Decision scenario",
    description: "Frozen facts with explicit assumptions",
    profileId: "domain.decision/v1",
    inputClassification: {
      facts: ["Object identities"],
      assumptions: ["Operating conditions"]
    },
    truthBoundary: {
      baseline: "Current governed objects",
      assumptions: "Scenario-only operating conditions",
      outputs: "Version-frozen solver outputs",
      governance: "Proposal-only persistence"
    },
    bootstrap: {
      path: "/api/simulations/domain/bootstrap",
      body: {
        savedObjectSetId: "object-set-one",
        runId: "run-one",
        snapshotId: "snapshot-one",
        parameters: { value: 1 }
      }
    },
    comparison: {
      mode: "scenario_delta",
      label: "Scenario delta",
      disclaimer: "Both runs use assumptions, not actual outcomes.",
      identityDimensionKeys: [],
      baseline: {
        path: "/api/simulations/domain/bootstrap",
        body: { savedObjectSetId: "object-set-one", runId: "baseline-one", snapshotId: "snapshot-one", parameters: { value: 0 } }
      },
      metrics: [{ metricKey: "domain.option.wait", label: "Wait", favorable: "lower" }]
    },
    resultView: {
      title: "Option comparison",
      stateObjectTypeId: "DecisionOption",
      labelField: "label",
      feasibleField: "feasible",
      paretoField: "pareto",
      metrics: [
        { field: "metrics.waitMinutes", label: "Wait", unit: "minutes", digits: 0 }
      ]
    },
    proposal: { create: true, question: "Review this option" }
  };
}

describe("Gotham Simulation launch assets", () => {
  it("extracts a standard Run from both legacy bootstrap and generic exchange responses", () => {
    const run = { runId: "run-one", scenarioId: "scenario-one", currentTick: 1 };
    expect(extractLaunchedRun({ run: { ok: true, kind: "simulation_run", run } }).runId).toBe("run-one");
    expect(extractLaunchedRun({ kind: "simulation_run_exchange", run }).runId).toBe("run-one");
    expect(extractLaunchedRunOutcome({ kind: "simulation_run_exchange", run, reused: { run: true } })).toEqual({ run, reusedRun: true });
  });

  it("selects the latest append-only file version before parsing launch content", () => {
    const file = (fileId: string, fileName: string, createdAt: string, mimeType?: string) => ({
      projectId: "project-one",
      resourceId: "application-one",
      fileId,
      fileName,
      ...(mimeType ? { mimeType } : {}),
      sizeBytes: 1,
      sha256: fileId.padEnd(64, "a").slice(0, 64),
      createdAt,
      createdBy: "test"
    });
    expect(selectLatestGothamSimulationLaunchFiles([
      file("old-invalid", "decision.simulation-launch.json", "2026-07-21T00:00:00.000Z"),
      file("new-governed", "decision.simulation-launch.json", "2026-07-22T00:00:00.000Z"),
      file("other", "other.json", "2026-07-23T00:00:00.000Z", SIMULATION_LAUNCH_MIME_TYPE)
    ]).map((entry) => entry.fileId)).toEqual(["new-governed", "other"]);
  });

  it("selects the newest valid asset when multiple filenames declare one launch", () => {
    const older = parseGothamSimulationLaunchTemplate(
      launchTemplate(),
      { ...provenance, fileId: "older-file", fileName: "z-legacy.simulation-launch.json", createdAt: "2026-07-21T00:00:00.000Z" },
      new Set(["domain.decision/v1"]),
      new Set(["object-set-one"])
    );
    const newer = parseGothamSimulationLaunchTemplate(
      { ...launchTemplate(), title: "Current decision scenario" },
      { ...provenance, fileId: "newer-file", fileName: "a-current.simulation-launch.json", createdAt: "2026-07-22T00:00:00.000Z" },
      new Set(["domain.decision/v1"]),
      new Set(["object-set-one"])
    );

    expect(selectLatestGothamSimulationLaunchTemplates([older, newer])).toEqual([newer]);
  });
  it("accepts only an installed Profile and an ObjectSet bound to the current application", () => {
    const result = parseGothamSimulationLaunchTemplate(
      launchTemplate(),
      provenance,
      new Set(["domain.decision/v1"]),
      new Set(["object-set-one"])
    );

    expect(result.profileId).toBe("domain.decision/v1");
    expect(result.bootstrap.body.savedObjectSetId).toBe("object-set-one");
    expect(result.provenance.sha256).toBe("a".repeat(64));
    expect(result.inputClassification).toEqual({
      facts: ["Object identities"],
      assumptions: ["Operating conditions"]
    });
    expect(result.resultView).toEqual({
      title: "Option comparison",
      stateObjectTypeId: "DecisionOption",
      labelField: "label",
      feasibleField: "feasible",
      paretoField: "pareto",
      metrics: [{ field: "metrics.waitMinutes", label: "Wait", unit: "minutes", digits: 0 }]
    });
    expect(result.truthBoundary).toEqual({
      baseline: "Current governed objects",
      assumptions: "Scenario-only operating conditions",
      outputs: "Version-frozen solver outputs",
      governance: "Proposal-only persistence"
    });
    expect(result.comparison).toMatchObject({
      mode: "scenario_delta",
      identityDimensionKeys: [],
      baseline: { body: { runId: "baseline-one", snapshotId: "snapshot-one" } },
      metrics: [{ metricKey: "domain.option.wait", label: "Wait", favorable: "lower" }]
    });
  });

  it("fails closed for an unbound ObjectSet or an unavailable Profile", () => {
    expect(() => parseGothamSimulationLaunchTemplate(
      launchTemplate(), provenance, new Set(["domain.decision/v1"]), new Set()
    )).toThrow(/not bound to application/);
    expect(() => parseGothamSimulationLaunchTemplate(
      launchTemplate(), provenance, new Set(), new Set(["object-set-one"])
    )).toThrow(/not installed and ready/);
  });

  it("fails closed when a governed launch binding does not match the live Profile digest", () => {
    const digest = `sha256:${"a".repeat(64)}`;
    const template = launchTemplate();
    const governed = {
      ...template,
      bootstrap: {
        ...template.bootstrap,
        body: {
          ...template.bootstrap.body,
          simulationBinding: {
            schemaVersion: "platform.simulation-profile-binding/v1",
            profileId: template.profileId,
            actionTypeIds: ["domain.decision"],
            manifestDigest: digest
          }
        }
      }
    };
    expect(parseGothamSimulationLaunchTemplate(
      governed,
      provenance,
      new Map([[governed.profileId, digest]]),
      new Set(["object-set-one"])
    ).profileId).toBe(governed.profileId);

    const stale = {
      ...governed,
      bootstrap: {
        ...governed.bootstrap,
        body: {
          ...governed.bootstrap.body,
          simulationBinding: {
            ...governed.bootstrap.body.simulationBinding,
            manifestDigest: `sha256:${"b".repeat(64)}`
          }
        }
      }
    };
    expect(() => parseGothamSimulationLaunchTemplate(
      stale,
      provenance,
      new Map([[governed.profileId, digest]]),
      new Set(["object-set-one"])
    )).toThrow(/manifest digest is stale/);
  });

  it("accepts an evidence-only exchange launch without requiring an ActionType", () => {
    const digest = `sha256:${"c".repeat(64)}`;
    const base = launchTemplate();
    const exchange = {
      ...base,
      profileId: "domain.resilience/v1",
      bootstrap: {
        path: "/api/simulations/exchanges/runs",
        body: {
          savedObjectSetId: "object-set-one",
          runId: "resilience-run-one",
          schemaVersion: "platform.simulation-preview-exchange/v1",
          source: { kind: "saved_object_set", savedObjectSetId: "object-set-one", selectedObjects: [] },
          scenario: { profileId: "domain.resilience/v1", assumptions: {} },
          governance: { mode: "shadow", externalWrites: false },
          simulationBinding: {
            schemaVersion: "platform.simulation-profile-binding/v1",
            profileId: "domain.resilience/v1",
            actionTypeIds: [],
            manifestDigest: digest
          }
        }
      },
      comparison: undefined,
      proposal: { create: false }
    };
    const parsed = parseGothamSimulationLaunchTemplate(
      exchange,
      provenance,
      new Map([["domain.resilience/v1", digest]]),
      new Set(["object-set-one"])
    );
    expect(parsed.bootstrap.path).toBe("/api/simulations/exchanges/runs");
    expect(parsed.proposal?.create).toBe(false);
    expect(gothamSimulationLaunchPersistence(parsed)).toBe("evidence_only");
    expect(gothamSimulationLaunchPersistence({ proposal: { create: true } })).toBe("proposal");
  });

  it("separates an async job transport envelope from the governed logical exchange", () => {
    const digest = `sha256:${"d".repeat(64)}`;
    const base = launchTemplate();
    const profile = {
      profileId: base.profileId,
      profileVersion: "2",
      manifestDigest: digest,
      aliases: [],
      inputSchemaVersion: "internal/v2",
      executionMode: "hybrid" as const,
      rulePack: { id: "rules", version: "2" },
      supportedObjectTypeIds: ["DecisionOption"],
      allowedActionTypeIds: [],
      exchange: {
        requestSchemaVersions: ["platform.simulation-preview-exchange/v1"],
        jobSchemaVersions: ["platform.simulation-exchange-job/v1"],
        inputSchemaVersions: ["domain.input/v2"],
        projectionSchemaVersions: ["domain.projection/v2"]
      },
      status: "ready" as const
    };
    const exchange = {
      ...base.bootstrap.body,
      schemaVersion: "platform.simulation-preview-exchange/v1",
      scenario: { profileId: base.profileId, inputSchemaVersion: "domain.input/v2", assumptions: {} },
      governance: { mode: "shadow", externalWrites: false },
      simulationBinding: {
        schemaVersion: "platform.simulation-profile-binding/v1",
        profileId: base.profileId,
        profileVersion: "2",
        manifestDigest: digest,
        inputSchemaVersion: "domain.input/v2",
        acceptedProjectionSchemaVersions: ["domain.projection/v2"],
        actionTypeIds: []
      }
    };
    const transport = {
      schemaVersion: "platform.simulation-exchange-job/v1",
      exchange,
      execution: { jobId: "job-one", maxAttempts: 3 }
    };
    const parsed = parseGothamSimulationLaunchTemplate({
      ...base,
      proposal: { create: false },
      comparison: undefined,
      bootstrap: {
        path: "/api/simulations/exchanges/jobs",
        body: transport,
        polling: { intervalMs: 1_000, timeoutMs: 120_000 }
      }
    }, provenance, new Map([[base.profileId, profile]]), new Set(["object-set-one"]));

    expect(parsed.bootstrap.body).toMatchObject({ runId: "run-one", savedObjectSetId: "object-set-one" });
    expect(parsed.bootstrap.requestBody).toEqual(transport);
    expect(parsed.bootstrap.polling).toEqual({ intervalMs: 1_000, timeoutMs: 120_000 });
    expect(() => parseGothamSimulationLaunchTemplate({
      ...base,
      proposal: { create: false },
      bootstrap: { path: "/api/simulations/exchanges/jobs", body: transport }
    }, provenance, new Map([[base.profileId, profile]]), new Set(["object-set-one"]))).toThrow(/do not yet support a comparison/);
  });

  it("rejects malformed or unbounded async transport configuration", () => {
    const base = launchTemplate();
    expect(() => parseGothamSimulationLaunchTemplate({
      ...base,
      bootstrap: { path: "/api/simulations/exchanges/jobs", body: { exchange: base.bootstrap.body } }
    }, provenance, new Set([base.profileId]), new Set(["object-set-one"]))).toThrow(/versioned exchange-job/);
  });

  it("fails closed when evidence-only persistence is not shadow-only", () => {
    const digest = `sha256:${"c".repeat(64)}`;
    const base = launchTemplate();
    const unsafe = {
      ...base,
      proposal: { create: false },
      bootstrap: {
        path: "/api/simulations/exchanges/runs",
        body: {
          ...base.bootstrap.body,
          governance: { mode: "actual", externalWrites: true },
          simulationBinding: {
            profileId: base.profileId,
            manifestDigest: digest,
            actionTypeIds: []
          }
        }
      }
    };
    expect(() => parseGothamSimulationLaunchTemplate(
      unsafe,
      provenance,
      new Map([[base.profileId, digest]]),
      new Set(["object-set-one"])
    )).toThrow(/shadow-only/);
  });

  it("rejects arbitrary URLs and traversal instead of treating a resource file as executable code", () => {
    expect(() => parseGothamSimulationLaunchTemplate(
      { ...launchTemplate(), bootstrap: { ...launchTemplate().bootstrap, path: "https://example.test/write" } },
      provenance,
      new Set(["domain.decision/v1"]),
      new Set(["object-set-one"])
    )).toThrow(/unsafe bootstrap path/);
    expect(() => parseGothamSimulationLaunchTemplate(
      { ...launchTemplate(), bootstrap: { ...launchTemplate().bootstrap, path: "/api/simulations/../actions" } },
      provenance,
      new Set(["domain.decision/v1"]),
      new Set(["object-set-one"])
    )).toThrow(/unsafe bootstrap path/);
  });

  it("fails closed for executable or unbounded result-view field declarations", () => {
    expect(() => parseGothamSimulationLaunchTemplate(
      {
        ...launchTemplate(),
        resultView: { ...launchTemplate().resultView, labelField: "constructor.prototype" }
      },
      provenance,
      new Set(["domain.decision/v1"]),
      new Set(["object-set-one"])
    )).toThrow(/safe dotted field path/);
    expect(() => parseGothamSimulationLaunchTemplate(
      {
        ...launchTemplate(),
        resultView: { ...launchTemplate().resultView, metrics: [] }
      },
      provenance,
      new Set(["domain.decision/v1"]),
      new Set(["object-set-one"])
    )).toThrow(/between 1 and 12 metrics/);
  });

  it("rejects a scenario comparison that reuses the candidate run or changes its frozen snapshot", () => {
    expect(() => parseGothamSimulationLaunchTemplate(
      {
        ...launchTemplate(),
        comparison: {
          ...launchTemplate().comparison,
          baseline: { ...launchTemplate().comparison.baseline, body: { ...launchTemplate().comparison.baseline.body, runId: "run-one" } }
        }
      },
      provenance,
      new Set(["domain.decision/v1"]),
      new Set(["object-set-one"])
    )).toThrow(/distinct runId/);
    expect(() => parseGothamSimulationLaunchTemplate(
      {
        ...launchTemplate(),
        comparison: {
          ...launchTemplate().comparison,
          baseline: { ...launchTemplate().comparison.baseline, body: { ...launchTemplate().comparison.baseline.body, snapshotId: "other" } }
        }
      },
      provenance,
      new Set(["domain.decision/v1"]),
      new Set(["object-set-one"])
    )).toThrow(/same frozen snapshot identity/);
  });

  it("accepts only an explicitly bounded runtime-agent explanation binding", () => {
    const result = parseGothamSimulationLaunchTemplate(
      {
        ...launchTemplate(),
        explanation: {
          agentId: "agent-one",
          resourceId: "runtime-agent-one",
          resourceType: "runtime-agent",
          contextVariable: "decisionContext",
          prompt: "Explain the current decision envelope.",
          runtimeBudget: {
            maxModelTurns: 1,
            maxProviderCalls: 1,
            maxToolCalls: 0,
            maxWallClockMs: 30000,
            maxInputTokens: 12000,
            maxOutputTokens: 2000,
            maxTotalTokens: 14000,
            maxEstimatedCostUsd: 0.05
          }
        }
      },
      provenance,
      new Set(["domain.decision/v1"]),
      new Set(["object-set-one"])
    );

    expect(result.explanation).toMatchObject({
      agentId: "agent-one",
      resourceType: "runtime-agent",
      contextVariable: "decisionContext",
      runtimeBudget: { maxToolCalls: 0, maxEstimatedCostUsd: 0.05 }
    });

    expect(() => parseGothamSimulationLaunchTemplate(
      {
        ...launchTemplate(),
        explanation: {
          ...result.explanation,
          contextVariable: "constructor.prototype",
          runtimeBudget: result.explanation?.runtimeBudget
        }
      },
      provenance,
      new Set(["domain.decision/v1"]),
      new Set(["object-set-one"])
    )).toThrow(/safe Agent variable name/);
  });
});
