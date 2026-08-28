import { describe, expect, it } from "vitest";
import { createI18n } from "../../../i18n";
import type {
  LogicEvalRunComparisonRecord,
  LogicEvalRunRecord,
  LogicEvalSuiteDefinition,
  LogicFunctionDefinition,
  LogicFunctionRunRecord
} from "../../../shared/types";
import { displayedRunProblems, draftRunBlockTree, traceLayoutRows } from "../builder/debugger/LogicDebuggerModel";
import { configuredRunInputDraftsFromDefinition, displayProposalSummaries, summarizeRunResult } from "../builder/run-panel/LogicRunPanelModel";
import { logicProblemDetail, logicProblemIcon } from "../shared/logic-format";
import {
  aggregateEvalCaseProblems,
  changedComparisonCases,
  comparisonBaselineForSelection,
  countEvalCases,
  filterEvalCases,
  groupEvalRunsBySuiteId,
  initialExpandedEvalCaseId,
  selectedEvalRunForSuite,
  signedNumber,
  signedPercent
} from "./LogicEvalModel";

const i18n = createI18n("en-US");

describe("LogicEvalModel", () => {
  it("groups eval runs by suite and selects the comparison baseline", () => {
    const oldRun = evalRun({ evalRunId: "old", suiteId: "suite-a", startedAt: "2026-05-24T08:00:00.000Z" });
    const latestRun = evalRun({ evalRunId: "latest", suiteId: "suite-a", startedAt: "2026-05-24T09:00:00.000Z" });
    const otherSuiteRun = evalRun({ evalRunId: "other", suiteId: "suite-b", startedAt: "2026-05-24T10:00:00.000Z" });

    const grouped = groupEvalRunsBySuiteId([oldRun, otherSuiteRun, latestRun]);
    const suiteRuns = grouped.get("suite-a") ?? [];

    expect(suiteRuns.map((run) => run.evalRunId)).toEqual(["latest", "old"]);
    expect(selectedEvalRunForSuite(suiteRuns, undefined)?.evalRunId).toBe("latest");
    expect(comparisonBaselineForSelection(suiteRuns, latestRun)?.evalRunId).toBe("old");
    expect(comparisonBaselineForSelection(suiteRuns, oldRun)?.evalRunId).toBe("old");
  });

  it("filters cases, counts statuses, and aggregates repeated problems", () => {
    const run = evalRun({
      cases: [
        evalCase({ caseId: "pass", status: "passed", problems: [] }),
        evalCase({ caseId: "fail-a", status: "failed" }),
        evalCase({ caseId: "fail-b", status: "failed" }),
        evalCase({ caseId: "blocked", status: "blocked", problems: [{ id: "p3", severity: "warning", code: "WAIT", message: "Waiting" }] })
      ]
    });
    const suite = evalSuite({
      caseDefinitions: [
        { id: "fail-a", title: "Fail A", input: {} },
        { id: "fail-b", title: "Fail B", input: {} }
      ]
    });

    const groups = aggregateEvalCaseProblems(
      filterEvalCases(run.cases, "failed"),
      new Map((suite.caseDefinitions ?? []).map((item) => [item.id, item])),
      i18n
    );

    expect(countEvalCases(run.cases)).toEqual({ all: 4, passed: 1, failed: 2, blocked: 1 });
    expect(filterEvalCases(run.cases, "failed").map((item) => item.caseId)).toEqual(["fail-a", "fail-b"]);
    expect(initialExpandedEvalCaseId(run.cases)).toBe("fail-a");
    expect(groups).toMatchObject([{ severity: "error", code: "BAD", count: 2, caseTitles: ["Fail A", "Fail B"] }]);
  });

  it("formats comparison deltas and hides unchanged comparison cases", () => {
    const comparison = {
      comparisonId: "comparison",
      baselineEvalRunId: "baseline",
      candidateEvalRunId: "candidate",
      suiteId: "suite-a",
      functionId: "fn",
      generatedAt: "2026-05-24T09:00:00.000Z",
      summary: {
        baselinePassed: 1,
        baselineTotal: 1,
        candidatePassed: 0,
        candidateTotal: 2,
        passedDelta: -1,
        failedDelta: 1,
        blockedDelta: 0,
        passRateDelta: -1,
        recoveredCases: 0,
        regressedCases: 0,
        newFailedCases: 1,
        removedCases: 0,
        unchangedCases: 1,
        metricDeltas: [],
        problemCodeDeltas: []
      },
      cases: [
        { caseId: "same", title: "Same", status: "unchanged_passed", metricDeltas: [], problemCodes: { baseline: [], candidate: [], added: [], removed: [] } },
        { caseId: "new", title: "New", status: "new_failed", metricDeltas: [], problemCodes: { baseline: [], candidate: ["BAD"], added: ["BAD"], removed: [] } }
      ]
    } satisfies LogicEvalRunComparisonRecord;

    expect(changedComparisonCases(comparison).map((item) => item.caseId)).toEqual(["new"]);
    expect(signedNumber(3)).toBe("+3");
    expect(signedNumber(-1)).toBe("-1");
    expect(signedPercent(0.126)).toBe("+12.6%");
  });
});

describe("LogicDebuggerModel", () => {
  it("combines static and run problems and lays out non-run trace events", () => {
    const run = functionRun();
    const rows = traceLayoutRows(run, (blockId) => `Block ${blockId}`);

    expect(displayedRunProblems([{ id: "static", severity: "info", code: "STATIC", message: "Static" }], run).map((problem) => problem.id)).toEqual([
      "static",
      "run-problem"
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: "event-block", label: "Block block-a", top: 12 });
    expect(rows[0].left).toBeGreaterThanOrEqual(0);
    expect(rows[0].width).toBeGreaterThanOrEqual(6);
  });

  it("nests child action runs under their condition block", () => {
    const definition = logicDefinition({
      blocks: [
        { id: "llm", kind: "use_llm", label: "Categorize" },
        { id: "condition", kind: "condition", label: "Conditional", condition: "loyaltyStatus == Gold" },
        {
          id: "vip-action",
          kind: "apply_action",
          label: "Create Support Request VIP",
          parentBlockId: "condition",
          parentPath: "then"
        },
        {
          id: "standard-action",
          kind: "apply_action",
          label: "Create Support Request Not VIP",
          parentBlockId: "condition",
          parentPath: "else"
        }
      ]
    });
    const tree = draftRunBlockTree(definition, functionRun({
      blocks: [
        runBlock({ blockId: "llm", kind: "use_llm", label: "Categorize" }),
        runBlock({ blockId: "condition", kind: "condition", label: "Conditional" }),
        runBlock({ blockId: "vip-action", kind: "apply_action", label: "Create Support Request VIP", status: "proposed" }),
        runBlock({ blockId: "standard-action", kind: "apply_action", label: "Create Support Request Not VIP", status: "skipped" })
      ]
    }));

    expect(tree.map((node) => node.runBlock.blockId)).toEqual(["llm", "condition"]);
    expect(tree[1].children.map((node) => node.runBlock.blockId)).toEqual(["vip-action", "standard-action"]);
  });
});

describe("LogicRunPanelModel", () => {
  it("overlays configured draft input and summarizes run results", () => {
    const definition = logicDefinition();
    const drafts = configuredRunInputDraftsFromDefinition(definition, { name: "manual" });
    const result = summarizeRunResult(functionRun(), "Custom result");

    expect(drafts.name).toBe("manual");
    expect(drafts.count).toBe("");
    expect(result).toMatchObject({
      title: "Custom result",
      primaryOutput: "ok",
      status: "completed",
      blockSummaries: [{ id: "block-a", label: "Generated text", summary: "Done" }]
    });
  });

  it("summarizes action proposal inputs as new property rows", () => {
    const result = summarizeRunResult({
      ...functionRun(),
      outputs: {
        result: "ok",
        proposal: {
          proposed: true,
          actionTypeId: "ontology:SupportRequest:create",
          reviewPolicy: "proposal_required",
          rationale: "Create Support Request",
          input: {
            requestText: "the shower will not turn on",
            severity: "High"
          }
        }
      }
    }, "Custom result");

    expect(result.proposalSummaries[0]).toMatchObject({
      objectLabel: "the shower will not turn on",
      rationale: "Create Support Request",
      inputRows: [
        { label: "Severity", value: "High" },
        { label: "Request Text", value: "the shower will not turn on" }
      ]
    });
  });

  it("orders flight training proposal properties like modified ontology edits", () => {
    const result = summarizeRunResult({
      ...functionRun(),
      outputs: {
        proposal: {
          proposed: true,
          actionTypeId: "ontology:FlightTrainingIncidentReport:create",
          reviewPolicy: "proposal_required",
          input: {
            reportText: "At a complex intersection, lined up on RWY 18 instead of 36 before noticing.",
            reportTitle: "Flight Training Incident Report",
            hazardsFound: "Runway confusion risk",
            severity: "High",
            followUpSteps: "Review airport signage and runway alignment."
          }
        }
      }
    }, "Custom result");

    expect(result.proposalSummaries[0]).toMatchObject({
      objectLabel: "Flight Training Incident Report",
      inputRows: [
        { label: "Severity", value: "High" },
        { label: "Hazards Found", value: "Runway confusion risk" },
        { label: "Report Text", value: "At a complex intersection, lined up on RWY 18 instead of 36 before noticing." },
        { label: "Follow Up Steps", value: "Review airport signage and runway alignment." },
        { label: "Report Title", value: "Flight Training Incident Report" }
      ]
    });
  });

  it("shows array output contents in preview summary rows", () => {
    const result = summarizeRunResult({
      ...functionRun(),
      outputs: {
        memoryArray: ["I don't like oranges", "citrus preference"]
      }
    }, "Create array");

    expect(result.rawOutputRows).toEqual([
      { label: "memoryArray", value: "[I don't like oranges, citrus preference]" }
    ]);
    expect(result.primaryOutput).toEqual(["I don't like oranges", "citrus preference"]);
  });

  it("shows only the active condition branch proposal in preview summaries", () => {
    const definition = logicDefinition({
      blocks: [
        { id: "condition", kind: "condition", label: "Conditional", outputKey: "conditionResult" },
        {
          id: "vip-action",
          kind: "apply_action",
          label: "Create Support Request VIP",
          outputKey: "vipProposal",
          parentBlockId: "condition",
          parentPath: "then"
        },
        {
          id: "standard-action",
          kind: "apply_action",
          label: "Create Support Request Not VIP",
          outputKey: "standardProposal",
          parentBlockId: "condition",
          parentPath: "else"
        }
      ]
    });
    const run = functionRun({
      outputs: {
        vipProposal: actionProposal("VIP"),
        standardProposal: actionProposal("standard")
      },
      blocks: [
        runBlock({
          blockId: "condition",
          kind: "condition",
          outputKey: "conditionResult",
          outputPreview: { passed: false }
        }),
        runBlock({ blockId: "vip-action", kind: "apply_action", outputKey: "vipProposal", status: "proposed" }),
        runBlock({ blockId: "standard-action", kind: "apply_action", outputKey: "standardProposal", status: "proposed" })
      ]
    });
    const result = summarizeRunResult(run);
    const visible = displayProposalSummaries(run, result.proposalSummaries, {
      compact: true,
      dedupeObjectLabels: true,
      definition
    });

    expect(visible.map((proposal) => proposal.key)).toEqual(["standardProposal"]);
    expect(visible[0].inputRows).toContainEqual({ label: "Assigned Queue", value: "Standard" });
  });

  it("formats problem rows without component logic", () => {
    expect(logicProblemIcon("warning")).toBe("warning-sign");
    expect(logicProblemDetail({ id: "p", severity: "error", code: "BAD", message: "Broken", blockId: "block-a" })).toBe("BAD | block-a");
  });
});

function evalSuite(overrides: Partial<LogicEvalSuiteDefinition> = {}): LogicEvalSuiteDefinition {
  return {
    id: "suite-a",
    functionId: "fn",
    title: "Suite",
    status: "active",
    cases: 0,
    metrics: ["requires_evidence"],
    ...overrides
  };
}

function evalRun(overrides: Partial<LogicEvalRunRecord> = {}): LogicEvalRunRecord {
  return {
    evalRunId: "run",
    suiteId: "suite-a",
    functionId: "fn",
    status: "failing",
    startedAt: "2026-05-24T09:00:00.000Z",
    mode: "read_only",
    dryRun: false,
    cases: [evalCase()],
    summary: {
      total: 1,
      passed: 0,
      failed: 1,
      blocked: 0,
      metrics: { requires_evidence: { passed: 0, total: 1 } }
    },
    problems: [],
    ...overrides
  };
}

function evalCase(overrides: Partial<LogicEvalRunRecord["cases"][number]> = {}): LogicEvalRunRecord["cases"][number] {
  return {
    caseId: "fail-a",
    title: "Fail A",
    status: "failed",
    functionRunId: "function-run",
    metrics: { requires_evidence: false },
    durationMs: 25,
    problems: [{ id: "p1", severity: "error", code: "BAD", message: "Broken" }],
    ...overrides
  };
}

function logicDefinition(overrides: Partial<LogicFunctionDefinition> = {}): LogicFunctionDefinition {
  return {
    id: "fn",
    title: "Function",
    description: "Description",
    version: "0.1.0",
    status: "draft",
    inputs: [
      { id: "name", label: "Name", type: "string", required: true },
      { id: "count", label: "Count", type: "number", required: true }
    ],
    outputs: [],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
    execution: { defaultMode: "read_only", allowedModes: ["read_only"], reviewPolicy: "none", auditLevel: "summary" },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-05-24T09:00:00.000Z",
    ...overrides
  };
}

function functionRun(overrides: Partial<LogicFunctionRunRecord> = {}): LogicFunctionRunRecord {
  return {
    runId: "function-run",
    functionId: "fn",
    status: "completed",
    mode: "read_only",
    startedAt: "2026-05-24T09:00:00.000Z",
    completedAt: "2026-05-24T09:00:01.000Z",
    input: { name: "part" },
    outputs: { result: "ok" },
    blocks: [runBlock()],
    trace: [
      {
        id: "event-run",
        kind: "run",
        label: "Run",
        startedAt: "2026-05-24T09:00:00.000Z",
        durationMs: 1000
      },
      {
        id: "event-block",
        kind: "block",
        label: "Block",
        blockId: "block-a",
        startedAt: "2026-05-24T09:00:00.250Z",
        durationMs: 300
      }
    ],
    problems: [{ id: "run-problem", severity: "warning", code: "WARN", message: "Warning" }],
    proposalRequired: false,
    audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 1 },
    ...overrides
  };
}

function actionProposal(assignedQueue: string): Record<string, unknown> {
  return {
    proposed: true,
    actionTypeId: "ontology:SupportRequest:create",
    reviewPolicy: "proposal_required",
    input: {
      requestText: "the shower will not turn on",
      assignedQueue
    }
  };
}

function runBlock(overrides: Partial<LogicFunctionRunRecord["blocks"][number]> = {}): LogicFunctionRunRecord["blocks"][number] {
  return {
    blockId: "block-a",
    kind: "use_llm",
    status: "completed",
    label: "Generated text",
    summary: "Done",
    ...overrides
  };
}
