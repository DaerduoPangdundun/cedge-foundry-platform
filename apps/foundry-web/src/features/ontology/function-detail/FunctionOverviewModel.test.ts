import { describe, expect, it } from "vitest";
import type { LogicFunctionDefinition, LogicFunctionMonitoringSummary } from "../../../shared/types";
import {
  functionDefinitionPreview,
  functionDailyMetrics,
  functionMonitoringDailyMetrics,
  functionObjectTypeBindings,
  functionOverviewSource,
  functionPublishedAt,
  functionUsageForVersion
} from "./FunctionOverviewModel";

describe("FunctionOverviewModel", () => {
  it("routes an AIP Logic source using its real project resource binding", () => {
    const definition = logicFunction({
      source: {
        kind: "aip_logic",
        language: "aip_logic",
        projectId: "project-1",
        resourceId: "logic-resource-1"
      }
    });

    expect(functionOverviewSource(definition)).toEqual({
      kind: "aip_logic",
      label: "logic-resource-1",
      detail: "project-1",
      filePath: undefined,
      className: undefined,
      targetSection: "aipLogic"
    });
  });

  it("routes a SQL Studio source back to its real workspace", () => {
    const definition = logicFunction({
      source: {
        kind: "sql_studio",
        language: "ontology_sql",
        projectId: "project-1",
        resourceId: "worksheet-1"
      }
    });

    expect(functionOverviewSource(definition)).toEqual({
      kind: "sql_studio",
      label: "worksheet-1",
      detail: "project-1",
      filePath: undefined,
      className: undefined,
      targetSection: "sqlStudio"
    });
  });

  it("uses registered source code and otherwise previews the real definition", () => {
    const sourceBacked = functionDefinitionPreview(logicFunction({
      source: {
        kind: "code_repository",
        repositoryId: "repo-1",
        language: "typescript",
        code: "export function add() { return 1; }"
      }
    }));
    expect(sourceBacked).toEqual({
      content: "export function add() { return 1; }",
      language: "typescript",
      sourceBacked: true
    });

    const definitionBacked = functionDefinitionPreview(logicFunction());
    expect(definitionBacked.sourceBacked).toBe(false);
    expect(JSON.parse(definitionBacked.content)).toMatchObject({
      id: "logic.test",
      version: "1.2.0",
      inputs: [{ id: "value" }],
      outputs: [{ id: "result" }]
    });
  });

  it("uses version and monitoring records without inventing publication or usage", () => {
    const definition = logicFunction();
    expect(functionPublishedAt(definition, [{
      functionId: definition.id,
      familyId: definition.id,
      version: definition.version,
      definition,
      publishedAt: "2026-07-27T08:00:00.000Z",
      publishedBy: "operator"
    }])).toBe("2026-07-27T08:00:00.000Z");
    expect(functionPublishedAt(definition, [])).toBeNull();

    const monitoring: LogicFunctionMonitoringSummary = {
      functionId: definition.id,
      from: "2026-07-26T08:00:00.000Z",
      to: "2026-07-27T08:00:00.000Z",
      runs: 4,
      completed: 3,
      failures: 1,
      userFacingFailures: 1,
      nonUserFacingFailures: 0,
      versions: [{ version: "1.2.0", runs: 4, failures: 1, userFacingFailures: 1, nonUserFacingFailures: 0 }]
    };
    expect(functionUsageForVersion(monitoring, "1.2.0")?.runs).toBe(4);
    expect(functionUsageForVersion(monitoring, "1.1.0")).toBeNull();
  });

  it("builds real daily success, failure, and p95 metrics from run history", () => {
    const runs = [
      logicRun("run-1", "completed", "2026-07-26T01:00:00.000Z", "2026-07-26T01:00:01.000Z"),
      logicRun("run-2", "failed", "2026-07-26T02:00:00.000Z", "2026-07-26T02:00:03.000Z"),
      logicRun("other", "completed", "2026-07-26T03:00:00.000Z", "2026-07-26T03:00:09.000Z", "logic.other")
    ];
    const metrics = functionDailyMetrics(runs, "logic.test", 2, new Date("2026-07-27T12:00:00.000Z"));
    expect(metrics).toEqual([
      { date: "2026-07-26", runs: 2, successes: 1, failures: 1, durationP95Ms: 3000 },
      { date: "2026-07-27", runs: 0, successes: 0, failures: 0, durationP95Ms: null }
    ]);
  });

  it("uses complete monitoring buckets instead of truncated run history for charts", () => {
    expect(functionMonitoringDailyMetrics([
      {
        date: "2026-07-26",
        runs: 917,
        completed: 906,
        failures: 11,
        durationP95Ms: 1528
      }
    ], 2, new Date("2026-07-27T12:00:00.000Z"))).toEqual([
      {
        date: "2026-07-26",
        runs: 917,
        successes: 906,
        failures: 11,
        durationP95Ms: 1528
      },
      {
        date: "2026-07-27",
        runs: 0,
        successes: 0,
        failures: 0,
        durationP95Ms: null
      }
    ]);
  });

  it("resolves function object bindings from the current registry without inventing missing targets", () => {
    const vessel = {
      id: "Vessel",
      name: "Vessel",
      label: { default: "Governed vessel" }
    } as never;

    expect(functionObjectTypeBindings(
      ["Vessel", "MissingType"],
      [vessel],
      "en-US"
    )).toEqual([
      { id: "Vessel", label: "Governed vessel", objectType: vessel },
      { id: "MissingType", label: "MissingType", objectType: null }
    ]);
  });
});

function logicFunction(patch: Partial<LogicFunctionDefinition> = {}): LogicFunctionDefinition {
  return {
    id: "logic.test",
    title: "Test function",
    description: "Test documentation",
    version: "1.2.0",
    status: "stable",
    inputs: [{ id: "value", label: "Value", type: "string", required: true }],
    outputs: [{ id: "result", label: "Result", type: "string", required: true }],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
    execution: {
      allowedModes: ["read_only"],
      defaultMode: "read_only",
      reviewPolicy: "none",
      auditLevel: "summary"
    },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-07-27T08:00:00.000Z",
    ...patch
  };
}

function logicRun(
  runId: string,
  status: "completed" | "failed",
  startedAt: string,
  completedAt: string,
  functionId = "logic.test"
) {
  return {
    runId,
    functionId,
    functionVersion: "1.2.0",
    status,
    mode: "read_only" as const,
    startedAt,
    completedAt,
    input: {},
    outputs: {},
    blocks: [],
    trace: [],
    problems: [],
    proposalRequired: false,
    audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 0 }
  };
}
