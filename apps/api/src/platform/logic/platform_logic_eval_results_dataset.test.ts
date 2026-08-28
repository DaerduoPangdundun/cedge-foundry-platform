import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  LogicEvalRunRecord,
  LogicEvalSuiteDefinition,
  LogicFunctionDefinition,
  LogicFunctionRunRecord
} from "#shared/logic";
import type { PlatformProjectService } from "../projects/platform_project_contract.js";
import { appendLogicEvalResultsDataset } from "./platform_logic_eval_results_dataset.js";

describe("Logic Evaluation result Dataset", () => {
  it("appends one governed JSONL row per case iteration", async () => {
    let appended: { projectId: string; resourceId: string; fileName: string; content: string } | undefined;
    const projects = {
      getResource: async (projectId: string, resourceId: string) => ({
        resource: { projectId, resourceId, resourceType: "dataset", status: "active" }
      }),
      appendResourceFiles: async (projectId: string, resourceId: string, request: {
        files: Array<{ fileName: string; contentBase64: string }>;
      }) => {
        const file = request.files[0]!;
        appended = {
          projectId,
          resourceId,
          fileName: file.fileName,
          content: Buffer.from(file.contentBase64, "base64").toString("utf8")
        };
        return { activeView: { transactionId: "dataset-transaction-one" } };
      }
    } as unknown as PlatformProjectService;

    const receipt = await appendLogicEvalResultsDataset({
      suite: suite(),
      definition: definition(),
      evalRun: evalRun(),
      functionRuns: [functionRun()],
      projects,
      projectCredential: credential(),
      tenant: { organizationId: "organization-one", spaceId: "space-one" },
      now: new Date("2026-08-23T12:01:00.000Z")
    });

    assert.deepEqual(receipt, {
      projectId: "project-one",
      resourceId: "eval-results-one",
      schemaVersion: "1",
      fileName: "logic-eval-result-eval-run-one.jsonl",
      rowCount: 1,
      transactionId: "dataset-transaction-one"
    });
    assert.equal(appended?.projectId, "project-one");
    assert.equal(appended?.resourceId, "eval-results-one");
    const rows = (appended?.content.trim().split("\n") ?? []).map((line) => JSON.parse(line));
    assert.equal(rows[0]?.rowKind, "case_iteration");
    assert.equal(rows[0]?.caseRunId, "case-one:iteration-2");
    assert.deepEqual(rows[0]?.input, { prompt: "ready?" });
    assert.deepEqual(rows[0]?.output, { answer: "yes" });
    assert.deepEqual(rows[0]?.expected, { answer: "yes" });
    assert.deepEqual(rows[0]?.evaluatorValues, { completes_read_only: true });
    assert.deepEqual(rows[0]?.evaluatorResults, { completes_read_only: true });
    assert.equal(rows[0]?.executionPrincipal.principalId, "project-runtime-one");
  });

  it("fails closed when the Dataset is not in the project runtime import set", async () => {
    await assert.rejects(appendLogicEvalResultsDataset({
      suite: suite(),
      definition: definition(),
      evalRun: evalRun(),
      functionRuns: [functionRun()],
      projects: {} as PlatformProjectService,
      projectCredential: { ...credential(), importedResourceIds: ["repository-one"] },
      tenant: { organizationId: "organization-one", spaceId: "space-one" },
      now: new Date("2026-08-23T12:01:00.000Z")
    }), /result Dataset service is unavailable/);

    const projects = {
      getResource: async () => ({ resource: { projectId: "project-one", resourceType: "dataset", status: "active" } }),
      appendResourceFiles: async () => ({ activeView: { transactionId: "unused" } })
    } as unknown as PlatformProjectService;
    await assert.rejects(appendLogicEvalResultsDataset({
      suite: suite(),
      definition: definition(),
      evalRun: evalRun(),
      functionRuns: [functionRun()],
      projects,
      projectCredential: { ...credential(), importedResourceIds: ["repository-one"] },
      tenant: { organizationId: "organization-one", spaceId: "space-one" },
      now: new Date("2026-08-23T12:01:00.000Z")
    }), /not imported by the project runtime/);
  });

  it("commits all experiment combinations in one Dataset file", async () => {
    let content = "";
    const projects = {
      getResource: async (projectId: string, resourceId: string) => ({
        resource: { projectId, resourceId, resourceType: "dataset", status: "active" }
      }),
      appendResourceFiles: async (_projectId: string, _resourceId: string, request: {
        files: Array<{ fileName: string; contentBase64: string }>;
      }) => {
        content = Buffer.from(request.files[0]!.contentBase64, "base64").toString("utf8");
        return { activeView: { transactionId: "experiment-dataset-transaction" } };
      }
    } as unknown as PlatformProjectService;
    const first = experimentResult(1, "short");
    const second = experimentResult(2, "detailed");
    const receipt = await appendLogicEvalResultsDataset({
      suite: suite(),
      definition: definition(),
      evalRun: second.evalRun,
      functionRuns: second.functionRuns,
      experimentRuns: [first, second],
      projects,
      projectCredential: credential(),
      tenant: { organizationId: "organization-one", spaceId: "space-one" },
      now: new Date("2026-08-23T12:01:00.000Z")
    });

    assert.equal(receipt?.fileName, "logic-eval-experiment-experiment-one.jsonl");
    assert.equal(receipt?.rowCount, 2);
    const rows = content.trim().split("\n").map((line) => JSON.parse(line));
    assert.deepEqual(rows.map((row) => row.experiment.parameters), [
      { prompt: "short" },
      { prompt: "detailed" }
    ]);
  });
});

function experimentResult(combinationIndex: number, prompt: string) {
  const runId = `eval-run-${combinationIndex}`;
  const functionRunId = `function-run-${combinationIndex}`;
  const base = evalRun();
  return {
    evalRun: {
      ...base,
      evalRunId: runId,
      experiment: {
        experimentId: "experiment-one",
        name: "Prompt variants",
        combinationIndex,
        combinationCount: 2,
        parameters: { prompt }
      },
      cases: base.cases.map((evalCase) => ({ ...evalCase, functionRunId }))
    },
    functionRuns: [{ ...functionRun(), runId: functionRunId, input: { prompt } }]
  };
}

function suite(): LogicEvalSuiteDefinition {
  return {
    id: "suite-one",
    functionId: "function-one",
    title: "Suite one",
    status: "active",
    cases: 1,
    metrics: ["completes_read_only"],
    resultDataset: { projectId: "project-one", resourceId: "eval-results-one", schemaVersion: "1" }
  };
}

function definition(): LogicFunctionDefinition {
  return {
    id: "function-one",
    execution: {
      scope: "project_scoped",
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "full"
    },
    projectBinding: { projectId: "project-one", resourceId: "repository-one" }
  } as LogicFunctionDefinition;
}

function evalRun(): LogicEvalRunRecord {
  return {
    evalRunId: "eval-run-one",
    suiteId: "suite-one",
    functionId: "function-one",
    projectId: "project-one",
    status: "passing",
    executionScope: "project_scoped",
    executionPrincipal: { kind: "project", principalId: "project-runtime-one", projectId: "project-one" },
    actor: "initiator-one",
    startedAt: "2026-08-23T12:00:00.000Z",
    completedAt: "2026-08-23T12:00:01.000Z",
    mode: "read_only",
    dryRun: true,
    cases: [{
      caseId: "case-one",
      caseRunId: "case-one:iteration-2",
      iteration: 2,
      title: "Case one",
      expected: { answer: "yes" },
      status: "passed",
      functionRunId: "function-run-one",
      metrics: { completes_read_only: true },
      metricValues: { completes_read_only: true },
      durationMs: 1000,
      problems: []
    }],
    summary: {
      total: 1,
      passed: 1,
      failed: 0,
      blocked: 0,
      metrics: { completes_read_only: { passed: 1, total: 1 } }
    },
    problems: []
  };
}

function functionRun(): LogicFunctionRunRecord {
  return {
    runId: "function-run-one",
    functionId: "function-one",
    status: "completed",
    mode: "read_only",
    startedAt: "2026-08-23T12:00:00.000Z",
    completedAt: "2026-08-23T12:00:01.000Z",
    input: { prompt: "ready?" },
    outputs: { answer: "yes" },
    blocks: [],
    trace: [],
    problems: [],
    proposalRequired: false,
    audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 0 }
  };
}

function credential() {
  return {
    kind: "project_scope" as const,
    projectId: "project-one",
    principalId: "project-runtime-one",
    importedResourceIds: ["eval-results-one", "repository-one"],
    issuedAt: "2026-08-23T12:00:00.000Z",
    expiresAt: "2026-08-23T12:05:00.000Z"
  };
}
