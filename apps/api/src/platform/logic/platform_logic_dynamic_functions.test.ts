import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  LogicFunctionDefinition,
  LogicFunctionRunRecord,
  LogicFunctionRunRequest
} from "#shared/logic";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createPlatformProjectService } from "../projects/platform_projects.js";
import type { PlatformProjectService } from "../projects/platform_project_contract.js";
import { createStaticLogicService } from "./platform_logic.js";
import type { PlatformLogicEvalSuiteManagement } from "./platform_logic_eval_suites.js";

describe("platform logic dynamic functions", () => {
  it("forwards tenant scope when loading published agent functions", async () => {
    const observedScopes: unknown[] = [];
    const logic = createStaticLogicService({
      version: "logic-dynamic-tenant-test",
      functions: [],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      dynamicFunctions: async (filters) => {
        observedScopes.push(filters);
        return [];
      }
    });

    await logic.registry({
      projectId: "project-one",
      organizationId: "organization-one",
      spaceId: "space-one"
    });

    assert.deepEqual(observedScopes, [{
      projectId: "project-one",
      organizationId: "organization-one",
      spaceId: "space-one"
    }]);
  });

  it("registers and runs dynamically supplied published agent functions", async () => {
    let runCalls = 0;
    const dynamicFunction = agentFunctionDefinition();
    const logic = createStaticLogicService({
      version: "logic-dynamic-test",
      functions: [],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      projects: readableProjectService("runtime-agent"),
      dynamicFunctions: async () => [dynamicFunction],
      runDynamicFunction: async (request, definition, options) => {
        runCalls += 1;
        return dynamicLogicRun(request, definition, options.preview);
      }
    });

    const registry = await logic.registry();
    assert.equal(registry.functions.some((definition) => definition.id === dynamicFunction.id), true);
    assert.equal((await logic.getFunction(dynamicFunction.id))?.projectBinding?.resourceType, "runtime-agent");

    const preview = await logic.previewFunction({
      functionId: dynamicFunction.id,
      input: { userInput: "preview hospitals" },
      actor: "runner"
    }, {
      principal: { id: "runner", source: "verified_session" }
    });
    assert.equal(preview.preview, true);
    assert.equal(preview.run.outputs.markdownResponse, "preview hospitals: preview");

    const run = await logic.runFunction({
      functionId: dynamicFunction.id,
      input: { userInput: "run hospitals" },
      actor: "runner"
    }, {
      principal: { id: "runner", source: "verified_session" }
    });
    assert.equal(run.run.outputs.markdownResponse, "run hospitals: run");
    assert.equal((await logic.getRun(run.run.runId, { projectId: "project-one" }))?.functionId, dynamicFunction.id);
    assert.equal(runCalls, 2);
  });

  it("registers and runs tenant-scoped eval suites for dynamic chatbot Functions", async () => {
    const observedRequests: LogicFunctionRunRequest[] = [];
    const dynamicFunction = agentFunctionDefinition();
    const logic = createStaticLogicService({
      version: "logic-dynamic-eval-test",
      functions: [],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      projects: readableProjectService("runtime-agent"),
      dynamicFunctions: async () => [dynamicFunction],
      runDynamicFunction: async (request, definition, options) => {
        observedRequests.push(request);
        return dynamicLogicRun(request, definition, options.preview);
      }
    });

    const scope = {
      projectId: "project-one",
      organizationId: "organization-one",
      spaceId: "space-one",
      actor: "evaluator"
    };
    const registry = await logic.registry(scope);
    const suite = registry.evalSuites.find((candidate) => candidate.functionId === dynamicFunction.id);
    assert.ok(suite);
    assert.deepEqual(suite.caseDefinitions?.[0]?.input, {
      userInput: "Verify that the chatbot can produce a governed response."
    });

    const result = await logic.runEvalSuite({
      suiteId: suite.id,
      functionId: dynamicFunction.id,
      ...scope,
      actor: "evaluator",
      dryRun: true
    }, verifiedEvalRunOptions("project-one"));

    assert.equal(result.evalRun.status, "passing");
    assert.equal(result.evalRun.projectId, "project-one");
    assert.equal(result.evalRun.cases[0]?.status, "passed");
    assert.equal(observedRequests[0]?.organizationId, "organization-one");
    assert.equal(observedRequests[0]?.spaceId, "space-one");
  });

  it("runs a bounded parameter experiment as independently persisted Eval Runs", async () => {
    const observedInputs: unknown[] = [];
    const dynamicFunction = agentFunctionDefinition();
    const logic = createStaticLogicService({
      version: "logic-dynamic-experiment-test",
      functions: [],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      projects: readableProjectService("runtime-agent"),
      dynamicFunctions: async () => [dynamicFunction],
      runDynamicFunction: async (request, definition, options) => {
        observedInputs.push(structuredClone(request.input));
        return dynamicLogicRun(request, definition, options.preview);
      }
    });
    const scope = {
      projectId: "project-one",
      organizationId: "organization-one",
      spaceId: "space-one",
      actor: "evaluator"
    };
    const suite = (await logic.registry(scope)).evalSuites.find((candidate) => (
      candidate.functionId === dynamicFunction.id
    ));
    assert.ok(suite);
    const result = await logic.runEvalSuite({
      suiteId: suite.id,
      functionId: dynamicFunction.id,
      ...scope,
      dryRun: true,
      experiment: {
        name: "Prompt variants",
        parameters: {
          userInput: ["brief hospitals", "detailed hospitals"]
        }
      }
    }, verifiedEvalRunOptions("project-one"));

    assert.deepEqual(observedInputs, [
      { userInput: "brief hospitals" },
      { userInput: "detailed hospitals" }
    ]);
    assert.equal(result.experiment?.name, "Prompt variants");
    assert.equal(result.experiment?.runs.length, 2);
    assert.deepEqual(result.experiment?.runs.map((run) => run.experiment?.parameters), [
      { userInput: "brief hospitals" },
      { userInput: "detailed hospitals" }
    ]);
    assert.equal(result.evalRun.experiment?.combinationIndex, 2);
    assert.equal(result.evalRun.experiment?.combinationCount, 2);
    const persisted = await logic.listEvalRuns(10, {
      projectId: "project-one",
      actorId: "evaluator",
      organizationId: "organization-one",
      spaceId: "space-one"
    });
    assert.deepEqual(persisted.map((run) => run.experiment?.combinationIndex).sort(), [1, 2]);
    assert.equal(new Set(persisted.map((run) => run.experiment?.experimentId)).size, 1);
    const filtered = await logic.listEvalRuns(10, {
      projectId: "project-one",
      actorId: "evaluator",
      organizationId: "organization-one",
      spaceId: "space-one",
      experimentId: result.experiment?.experimentId
    });
    assert.equal(filtered.length, 2);
  });

  it("persists a project Evaluation Suite and resolves it after a cold service restart", async () => {
    const tenant = { organizationId: "organization-eval", spaceId: "space-eval" };
    const persistence = createMemoryPlatformPersistence();
    const storage = { namespace: "logic-persisted-eval-suite-test" };
    const projects = createPlatformProjectService(process.cwd(), storage, persistence);
    const project = (await projects.createProject({ name: "Evaluation project", actor: "evaluator", ...tenant })).project;
    assert.ok(project);
    await projects.createResource(project.projectId, {
      resourceId: "agent-resource-one",
      name: "Agent repository",
      kind: "repository",
      resourceType: "runtime-agent",
      status: "active",
      actor: "evaluator",
      ...tenant
    });
    await projects.createResource(project.projectId, {
      resourceId: "eval-results-one",
      name: "Evaluation results",
      kind: "file",
      resourceType: "dataset",
      status: "active",
      actor: "evaluator",
      ...tenant
    });
    await projects.createResource(project.projectId, {
      resourceId: "evaluator-resource-one",
      name: "Evaluator repository",
      kind: "repository",
      resourceType: "runtime-agent",
      status: "active",
      actor: "evaluator",
      ...tenant
    });
    const dynamicFunction: LogicFunctionDefinition = {
      ...agentFunctionDefinition(),
      inputs: [
        ...agentFunctionDefinition().inputs,
        { id: "priority", label: "Priority", type: "integer", required: true },
        { id: "confidence", label: "Confidence", type: "number", required: true },
        { id: "dueDate", label: "Due date", type: "date", required: true },
        { id: "observedAt", label: "Observed at", type: "timestamp", required: true }
      ],
      outputs: [
        ...agentFunctionDefinition().outputs,
        { id: "ready", label: "Ready", type: "boolean", required: true },
        { id: "flags", label: "Flags", type: "array", elementType: "boolean", required: true },
        { id: "labels", label: "Labels", type: "array", elementType: "string", required: true },
        { id: "score", label: "Score", type: "double", required: true },
        { id: "scores", label: "Scores", type: "array", elementType: "number", required: true },
        { id: "selectedAccount", label: "Selected account", type: "object", objectTypeId: "Account", required: false },
        { id: "candidateAccounts", label: "Candidate accounts", type: "object_set", objectTypeId: "Account", required: false }
      ],
      evalSuiteIds: [],
      execution: {
        ...agentFunctionDefinition().execution,
        scope: "project_scoped" as const
      },
      ontologyBinding: {
        ...agentFunctionDefinition().ontologyBinding,
        objectTypeIds: ["Account"]
      },
      publication: {
        ...agentFunctionDefinition().publication!,
        objectTypeIds: ["Account"]
      },
      projectBinding: {
        projectId: project.projectId,
        resourceId: "agent-resource-one",
        resourceType: "runtime-agent"
      }
    };
    const evaluatorFunction: LogicFunctionDefinition = {
      ...dynamicFunction,
      id: "agent-function:evaluator:releaseReady",
      title: "Release evaluator",
      inputs: [{ id: "response", label: "Response", type: "string", required: true }],
      outputs: [{ id: "passed", label: "Passed", type: "boolean", required: true }],
      blocks: [],
      evalSuiteIds: [],
      projectBinding: {
        projectId: project.projectId,
        resourceId: "evaluator-resource-one",
        resourceType: "runtime-agent"
      }
    };
    const serviceOptions = {
      version: "logic-persisted-eval-suite-test",
      functions: [],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      storage,
      persistence,
      projects,
      dynamicFunctions: async () => [dynamicFunction, evaluatorFunction],
      runDynamicFunction: async (request: LogicFunctionRunRequest, definition: LogicFunctionDefinition, options: { preview: boolean }) =>
        definition.id === evaluatorFunction.id
          ? {
              ...dynamicLogicRun(request, definition, options.preview),
              outputs: { passed: String(request.input.response).includes("release") }
            }
          : {
              ...dynamicLogicRun(request, definition, options.preview),
              outputs: {
                ...dynamicLogicRun(request, definition, options.preview).outputs,
                ready: true,
                flags: [true, false],
                labels: ["release", "ready"],
                score: 3,
                scores: [1, 2, 3],
                selectedAccount: { objectTypeId: "Account", objectId: "account-one" }
              }
            }
    };
    const logic = createStaticLogicService(serviceOptions);
    const management = logic as typeof logic & PlatformLogicEvalSuiteManagement;
    const suite = await management.createEvalSuite({
      title: "Hospital chatbot evaluation",
      functionId: dynamicFunction.id,
      projectId: project.projectId
    }, "evaluator", { projectId: project.projectId, ...tenant });

    assert.equal(suite.cases, 1);
    assert.deepEqual(suite.caseDefinitions?.[0]?.requiredOutputKeys, [
      "markdownResponse",
      "ready",
      "flags",
      "labels",
      "score",
      "scores"
    ]);
    const storedResourceId = (suite as typeof suite & { resourceId: string }).resourceId;
    const resource = (await projects.getResource!(project.projectId, storedResourceId, { actor: "evaluator", ...tenant })).resource;
    assert.equal(resource.metadata?.artifactType, "aip-eval-suite");

    const updatedSuite = await management.updateEvalSuite(suite.id, {
      title: "Hospital chatbot release evaluation",
      metrics: [
        "release_ready",
        "input_matches",
        "input_regex",
        "priority_range",
        "confidence_range",
        "due_date_range",
        "observed_at_range",
        "ready_matches",
        "flags_match",
        "labels_match",
        "response_length",
        "response_keywords",
        "score_matches",
        "scores_match",
        "input_distance",
        "selected_account_matches"
      ],
      builtInEvaluators: [{
        id: "exact-string-input",
        evaluatorId: "exact_string_match",
        outputMappings: { input_matches: { outputId: "value" } },
        actual: { kind: "tested_input", path: "userInput" },
        expected: { kind: "static", value: "is this release ready?" },
        options: { ignoreCase: true, trimWhitespace: false }
      }, {
        id: "input-regex",
        evaluatorId: "regex_match",
        outputMappings: { input_regex: { outputId: "value" } },
        actual: { kind: "tested_input", path: "userInput" },
        expected: { kind: "static", value: "^Is this release ready\\?$" }
      }, {
        id: "priority-range",
        evaluatorId: "integer_range",
        outputMappings: { priority_range: { outputId: "value" } },
        actual: { kind: "tested_input", path: "priority" },
        expected: { kind: "static", value: { min: 1, max: 5 } }
      }, {
        id: "confidence-range",
        evaluatorId: "floating_point_range",
        outputMappings: { confidence_range: { outputId: "value" } },
        actual: { kind: "tested_input", path: "confidence" },
        expected: { kind: "static", value: { min: 0, max: 1 } }
      }, {
        id: "due-date-range",
        evaluatorId: "temporal_range",
        outputMappings: { due_date_range: { outputId: "value" } },
        actual: { kind: "tested_input", path: "dueDate" },
        expected: { kind: "static", value: { min: "2026-08-01", max: "2026-08-31" } }
      }, {
        id: "observed-at-range",
        evaluatorId: "temporal_range",
        outputMappings: { observed_at_range: { outputId: "value" } },
        actual: { kind: "tested_input", path: "observedAt" },
        expected: {
          kind: "static",
          value: { min: "2026-08-24T00:00:00Z", max: "2026-08-24T23:59:59Z" }
        }
      }, {
        id: "ready-match",
        evaluatorId: "exact_boolean_match",
        outputMappings: { ready_matches: { outputId: "value" } },
        actual: { kind: "tested_output", path: "ready" },
        expected: { kind: "static", value: true }
      }, {
        id: "flags-match",
        evaluatorId: "exact_boolean_array_match",
        outputMappings: { flags_match: { outputId: "value" } },
        actual: { kind: "tested_output", path: "flags" },
        expected: { kind: "static", value: [false, true] },
        options: { orderIndependent: true }
      }, {
        id: "labels-match",
        evaluatorId: "exact_string_array_match",
        outputMappings: { labels_match: { outputId: "value" } },
        actual: { kind: "tested_output", path: "labels" },
        expected: { kind: "static", value: ["Release", "Ready"] },
        options: { ignoreCase: true, trimWhitespace: false, orderIndependent: false }
      }, {
        id: "response-length",
        evaluatorId: "string_length",
        outputMappings: { response_length: { outputId: "value" } },
        actual: { kind: "tested_output", path: "markdownResponse" },
        expected: { kind: "static", value: { min: 10, max: 100 } }
      }, {
        id: "response-keywords",
        evaluatorId: "keyword_checker",
        outputMappings: { response_keywords: { outputId: "value" } },
        actual: { kind: "tested_output", path: "markdownResponse" },
        expected: { kind: "static", value: ["release"] }
      }, {
        id: "score-match",
        evaluatorId: "exact_numeric_match",
        outputMappings: { score_matches: { outputId: "value" } },
        actual: { kind: "tested_output", path: "score" },
        expected: { kind: "static", value: 3 }
      }, {
        id: "scores-match",
        evaluatorId: "exact_numeric_array_match",
        outputMappings: { scores_match: { outputId: "value" } },
        actual: { kind: "tested_output", path: "scores" },
        expected: { kind: "static", value: [3, 2, 1] },
        options: { orderIndependent: true }
      }, {
        id: "selected-account-in-allowed-set",
        evaluatorId: "object_set_contains",
        outputMappings: { selected_account_allowed: { outputId: "value" } },
        actual: { kind: "tested_output", path: "selectedAccount" },
        expected: {
          kind: "static",
          value: [{ objectTypeId: "Account", objectId: "account-one" }]
        }
      }, {
        id: "candidate-account-count-range",
        evaluatorId: "object_set_size_range",
        outputMappings: { candidate_account_count_valid: { outputId: "value" } },
        actual: { kind: "tested_output", path: "candidateAccounts" },
        expected: { kind: "static", value: { min: 1, max: 10 } }
      }, {
        id: "input-distance",
        evaluatorId: "levenshtein_distance",
        outputMappings: { input_distance: { outputId: "value" } },
        actual: { kind: "tested_input", path: "userInput" },
        expected: { kind: "static", value: "Is this release ready?" }
      }, {
        id: "selected-account-match",
        evaluatorId: "exact_object_match",
        outputMappings: { selected_account_matches: { outputId: "value" } },
        actual: { kind: "tested_output", path: "selectedAccount" },
        expected: { kind: "static", value: { objectTypeId: "Account", objectId: "account-one" } }
      }],
      customEvaluators: [{
        id: "release-evaluator",
        functionId: evaluatorFunction.id,
        inputMappings: {
          response: { kind: "tested_output", path: "markdownResponse" }
        },
        outputMappings: {
          release_ready: { outputId: "passed" }
        }
      }],
      evaluatorObjectives: {
        release_ready: { kind: "boolean", expected: true },
        input_matches: { kind: "boolean", expected: true },
        input_regex: { kind: "boolean", expected: true },
        priority_range: { kind: "boolean", expected: true },
        confidence_range: { kind: "boolean", expected: true },
        due_date_range: { kind: "boolean", expected: true },
        observed_at_range: { kind: "boolean", expected: true },
        ready_matches: { kind: "boolean", expected: true },
        flags_match: { kind: "boolean", expected: true },
        labels_match: { kind: "boolean", expected: true },
        response_length: { kind: "boolean", expected: true },
        response_keywords: { kind: "boolean", expected: true },
        score_matches: { kind: "boolean", expected: true },
        scores_match: { kind: "boolean", expected: true },
        input_distance: { kind: "number", operator: "less_than_or_equal", target: 0 },
        selected_account_matches: { kind: "boolean", expected: true }
      },
      resultDataset: {
        projectId: project.projectId,
        resourceId: "eval-results-one",
        schemaVersion: "1"
      },
      caseDefinitions: [{
        id: `${suite.id}.release-readiness`,
        title: "Release readiness response",
        input: {
          userInput: "Is this release ready?",
          priority: 3,
          confidence: 0.75,
          dueDate: "2026-08-24",
          observedAt: "2026-08-24T08:00:00+08:00"
        },
        mode: "read_only",
        expectedStatus: "completed",
        requiredOutputKeys: ["markdownResponse"]
      }],
      expectedUpdatedAt: (suite as typeof suite & { updatedAt: string }).updatedAt
    }, "evaluator", { projectId: project.projectId, ...tenant });
    assert.equal(updatedSuite.title, "Hospital chatbot release evaluation");
    assert.deepEqual(updatedSuite.metrics, [
      "release_ready",
      "input_matches",
      "input_regex",
      "priority_range",
      "confidence_range",
      "due_date_range",
      "observed_at_range",
      "ready_matches",
      "flags_match",
      "labels_match",
      "response_length",
      "response_keywords",
      "score_matches",
      "scores_match",
      "input_distance",
      "selected_account_matches"
    ]);
    assert.deepEqual(updatedSuite.evaluatorObjectives, {
      release_ready: { kind: "boolean", expected: true },
      input_matches: { kind: "boolean", expected: true },
      input_regex: { kind: "boolean", expected: true },
      priority_range: { kind: "boolean", expected: true },
      confidence_range: { kind: "boolean", expected: true },
      due_date_range: { kind: "boolean", expected: true },
      observed_at_range: { kind: "boolean", expected: true },
      ready_matches: { kind: "boolean", expected: true },
      flags_match: { kind: "boolean", expected: true },
      labels_match: { kind: "boolean", expected: true },
      response_length: { kind: "boolean", expected: true },
      response_keywords: { kind: "boolean", expected: true },
      score_matches: { kind: "boolean", expected: true },
      scores_match: { kind: "boolean", expected: true },
      input_distance: { kind: "number", operator: "less_than_or_equal", target: 0 },
      selected_account_matches: { kind: "boolean", expected: true }
    });
    assert.equal(updatedSuite.builtInEvaluators?.[0]?.evaluatorId, "exact_string_match");
    assert.deepEqual(updatedSuite.builtInEvaluators?.[0]?.options, { ignoreCase: true, trimWhitespace: false });
    assert.equal(updatedSuite.builtInEvaluators?.[1]?.evaluatorId, "regex_match");
    assert.equal(updatedSuite.builtInEvaluators?.[2]?.evaluatorId, "integer_range");
    assert.equal(updatedSuite.builtInEvaluators?.[3]?.evaluatorId, "floating_point_range");
    assert.equal(updatedSuite.builtInEvaluators?.[4]?.evaluatorId, "temporal_range");
    assert.equal(updatedSuite.builtInEvaluators?.[5]?.evaluatorId, "temporal_range");
    assert.equal(updatedSuite.builtInEvaluators?.[6]?.evaluatorId, "exact_boolean_match");
    assert.equal(updatedSuite.builtInEvaluators?.[7]?.evaluatorId, "exact_boolean_array_match");
    assert.equal(updatedSuite.builtInEvaluators?.[8]?.evaluatorId, "exact_string_array_match");
    assert.equal(updatedSuite.builtInEvaluators?.[9]?.evaluatorId, "string_length");
    assert.equal(updatedSuite.builtInEvaluators?.[10]?.evaluatorId, "keyword_checker");
    assert.equal(updatedSuite.builtInEvaluators?.[11]?.evaluatorId, "exact_numeric_match");
    assert.equal(updatedSuite.builtInEvaluators?.[12]?.evaluatorId, "exact_numeric_array_match");
    assert.equal(updatedSuite.builtInEvaluators?.[13]?.evaluatorId, "object_set_contains");
    assert.equal(updatedSuite.builtInEvaluators?.[14]?.evaluatorId, "object_set_size_range");
    assert.equal(updatedSuite.builtInEvaluators?.[15]?.evaluatorId, "levenshtein_distance");
    assert.equal(updatedSuite.builtInEvaluators?.[16]?.evaluatorId, "exact_object_match");
    assert.equal(updatedSuite.customEvaluators?.[0]?.functionId, evaluatorFunction.id);
    assert.deepEqual(updatedSuite.resultDataset, {
      projectId: project.projectId,
      resourceId: "eval-results-one",
      schemaVersion: "1"
    });
    assert.equal(updatedSuite.caseDefinitions?.[0]?.input.userInput, "Is this release ready?");
    assert.notEqual((updatedSuite as typeof updatedSuite & { updatedAt: string }).updatedAt,
      (suite as typeof suite & { updatedAt: string }).updatedAt);
    await assert.rejects(() => management.updateEvalSuite(suite.id, {
      title: "Unsafe Regex Match",
      metrics: ["input_regex"],
      builtInEvaluators: [{
        id: "unsafe-input-regex",
        evaluatorId: "regex_match",
        outputMappings: { input_regex: { outputId: "value" } },
        actual: { kind: "tested_input", path: "userInput" },
        expected: { kind: "static", value: "(a+)+$" }
      }],
      evaluatorObjectives: { input_regex: { kind: "boolean", expected: true } },
      caseDefinitions: updatedSuite.caseDefinitions ?? [],
      expectedUpdatedAt: (updatedSuite as typeof updatedSuite & { updatedAt: string }).updatedAt
    }, "evaluator", { projectId: project.projectId, ...tenant }), /valid safe regular expression/);
    await assert.rejects(() => management.updateEvalSuite(suite.id, {
      title: "Invalid integer range",
      metrics: ["priority_range"],
      builtInEvaluators: [{
        id: "invalid-priority-range",
        evaluatorId: "integer_range",
        outputMappings: { priority_range: { outputId: "value" } },
        actual: { kind: "tested_input", path: "priority" },
        expected: { kind: "static", value: { min: 1.5, max: 3 } }
      }],
      evaluatorObjectives: { priority_range: { kind: "boolean", expected: true } },
      caseDefinitions: updatedSuite.caseDefinitions ?? [],
      expectedUpdatedAt: (updatedSuite as typeof updatedSuite & { updatedAt: string }).updatedAt
    }, "evaluator", { projectId: project.projectId, ...tenant }), /valid integer range/);
    await assert.rejects(() => management.updateEvalSuite(suite.id, {
      title: "Invalid temporal range",
      metrics: ["due_date_range"],
      builtInEvaluators: [{
        id: "invalid-due-date-range",
        evaluatorId: "temporal_range",
        outputMappings: { due_date_range: { outputId: "value" } },
        actual: { kind: "tested_input", path: "dueDate" },
        expected: { kind: "static", value: { min: "2026-02-30" } }
      }],
      evaluatorObjectives: { due_date_range: { kind: "boolean", expected: true } },
      caseDefinitions: updatedSuite.caseDefinitions ?? [],
      expectedUpdatedAt: (updatedSuite as typeof updatedSuite & { updatedAt: string }).updatedAt
    }, "evaluator", { projectId: project.projectId, ...tenant }), /valid date range/);
    await assert.rejects(() => management.updateEvalSuite(suite.id, {
      title: "Invalid ObjectSet size range",
      metrics: ["candidate_account_count_valid"],
      builtInEvaluators: [{
        id: "candidate-account-count-range",
        evaluatorId: "object_set_size_range",
        outputMappings: { candidate_account_count_valid: { outputId: "value" } },
        actual: { kind: "tested_output", path: "candidateAccounts" },
        expected: { kind: "static", value: { min: 2, max: 1 } }
      }],
      evaluatorObjectives: {
        candidate_account_count_valid: { kind: "boolean", expected: true }
      },
      caseDefinitions: updatedSuite.caseDefinitions ?? [],
      expectedUpdatedAt: (updatedSuite as typeof updatedSuite & { updatedAt: string }).updatedAt
    }, "evaluator", { projectId: project.projectId, ...tenant }), /non-negative integer size range/);
    await assert.rejects(() => management.updateEvalSuite(suite.id, {
      title: "Invalid ObjectSet size expected column",
      metrics: ["candidate_account_count_valid"],
      builtInEvaluators: [{
        id: "candidate-account-count-range",
        evaluatorId: "object_set_size_range",
        outputMappings: { candidate_account_count_valid: { outputId: "value" } },
        actual: { kind: "tested_output", path: "candidateAccounts" },
        expected: { kind: "expected", path: "accountCountRange" }
      }],
      objectSetCaseSources: [{
        id: "accounts",
        kind: "object_set",
        objectTypeId: "Account",
        limit: 1,
        inputMappings: {
          userInput: { kind: "static", value: "Is this release ready?" },
          priority: { kind: "static", value: 3 },
          confidence: { kind: "static", value: 0.75 },
          dueDate: { kind: "static", value: "2026-08-24" },
          observedAt: { kind: "static", value: "2026-08-24T08:00:00+08:00" }
        },
        expectedMappings: { accountCountRange: { kind: "property", propertyId: "countRange" } }
      }],
      evaluatorObjectives: {
        candidate_account_count_valid: { kind: "boolean", expected: true }
      },
      caseDefinitions: updatedSuite.caseDefinitions ?? [],
      expectedUpdatedAt: (updatedSuite as typeof updatedSuite & { updatedAt: string }).updatedAt
    }, "evaluator", { projectId: project.projectId, ...tenant }), /must map expected column accountCountRange to a static size range/);
    await assert.rejects(() => management.updateEvalSuite(suite.id, {
      title: "Stale update",
      metrics: ["completes_read_only"],
      caseDefinitions: updatedSuite.caseDefinitions ?? [],
      expectedUpdatedAt: (suite as typeof suite & { updatedAt: string }).updatedAt
    }, "evaluator", { projectId: project.projectId, ...tenant }), (error: unknown) => (
      Boolean(error && typeof error === "object" && "status" in error && error.status === 409)
    ));

    const restartedLogic = createStaticLogicService(serviceOptions);
    const registryScope = { projectId: project.projectId, actor: "evaluator", ...tenant };
    const registry = await restartedLogic.registry(registryScope);
    const restartedSuite = registry.evalSuites.find((candidate) => candidate.id === suite.id);
    assert.equal(restartedSuite?.title, "Hospital chatbot release evaluation");
    assert.equal(restartedSuite?.caseDefinitions?.[0]?.input.userInput, "Is this release ready?");
    const result = await restartedLogic.runEvalSuite({
      suiteId: suite.id,
      functionId: dynamicFunction.id,
      projectId: project.projectId,
      actor: "evaluator",
      dryRun: true,
      ...tenant
    }, verifiedProjectEvalRunOptions(project.projectId));
    assert.equal(result.evalRun.status, "passing");
    assert.equal(result.evalRun.cases[0]?.metricValues?.release_ready, true);
    assert.equal(result.evalRun.cases[0]?.metricValues?.input_matches, true);
    assert.equal(result.evalRun.cases[0]?.metricValues?.input_regex, true);
    assert.equal(result.evalRun.cases[0]?.metricValues?.priority_range, true);
    assert.equal(result.evalRun.cases[0]?.metricValues?.confidence_range, true);
    assert.equal(result.evalRun.cases[0]?.metricValues?.due_date_range, true);
    assert.equal(result.evalRun.cases[0]?.metricValues?.observed_at_range, true);
    assert.equal(result.evalRun.cases[0]?.metricValues?.ready_matches, true);
    assert.equal(result.evalRun.cases[0]?.metricValues?.flags_match, true);
    assert.equal(result.evalRun.cases[0]?.metricValues?.labels_match, true);
    assert.equal(result.evalRun.cases[0]?.metricValues?.response_length, true);
    assert.equal(result.evalRun.cases[0]?.metricValues?.response_keywords, true);
    assert.equal(result.evalRun.cases[0]?.metricValues?.score_matches, true);
    assert.equal(result.evalRun.cases[0]?.metricValues?.scores_match, true);
    assert.equal(result.evalRun.cases[0]?.metricValues?.input_distance, 0);
    assert.equal(result.evalRun.cases[0]?.metricValues?.selected_account_matches, true);
    assert.equal(result.resultDatasetWrite?.resourceId, "eval-results-one");
    assert.equal(result.resultDatasetWrite?.rowCount, 1);
    const resultFiles = await projects.listResourceFiles(project.projectId, "eval-results-one", { actor: "evaluator", ...tenant });
    assert.equal(resultFiles.items.some((file) => file.fileName === result.resultDatasetWrite?.fileName), true);
  });

  it("delegates publication surface updates for dynamically supplied agent functions", async () => {
    let dynamicFunction = agentFunctionDefinition();
    const logic = createStaticLogicService({
      version: "logic-dynamic-test",
      functions: [],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      dynamicFunctions: async () => [dynamicFunction],
      updateDynamicFunctionPublicationSurfaces: async (functionId, surfaces, options) => {
        assert.equal(functionId, dynamicFunction.id);
        assert.equal(options?.actor, "manager");
        assert.equal(options?.filters?.projectId, "project-one");
        dynamicFunction = {
          ...dynamicFunction,
          publication: {
            ...dynamicFunction.publication!,
            surfaces
          }
        };
        return dynamicFunction;
      },
      runDynamicFunction: async (request, definition, options) => dynamicLogicRun(request, definition, options.preview)
    });

    const updated = await logic.updateFunctionPublicationSurfaces(dynamicFunction.id, ["api", "agent_tool"], {
      actor: "manager",
      filters: { projectId: "project-one" }
    });

    assert.deepEqual(updated.publication?.surfaces, ["api", "agent_tool"]);
    assert.deepEqual((await logic.getFunction(dynamicFunction.id))?.publication?.surfaces, ["api", "agent_tool"]);
  });

  it("updates runtime configuration for statically installed functions", async () => {
    const staticFunction = agentFunctionDefinition();
    const logic = createStaticLogicService({
      version: "logic-runtime-config-test",
      functions: [staticFunction],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence()
    });

    const updated = await logic.updateFunctionRuntimeConfiguration(staticFunction.id, {
      timeoutMs: 180000,
      memoryMb: 2048
    }, {
      actor: "manager",
      filters: { projectId: "project-one" }
    });

    assert.deepEqual(updated.runtimeConfiguration, {
      timeoutMs: 180000,
      memoryMb: 2048,
      source: "version_override",
      updatedAt: updated.runtimeConfiguration?.updatedAt,
      updatedBy: "manager"
    });
    assert.equal((await logic.getFunction(staticFunction.id))?.runtimeConfiguration?.memoryMb, 2048);
  });

  it("manages a globally installed Function from an authorized project context", async () => {
    const globalFunction = {
      ...agentFunctionDefinition(),
      id: "platform.global.summary",
      projectBinding: undefined
    };
    const scopedFunction = agentFunctionDefinition();
    const logic = createStaticLogicService({
      version: "logic-global-management-test",
      functions: [globalFunction, scopedFunction],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence()
    });
    const filters = {
      projectId: "project-one",
      organizationId: "organization-one",
      spaceId: "space-one"
    };

    const monitoring = await logic.functionMonitoring!(
      globalFunction.id,
      "2026-07-24T00:00:00.000Z",
      "2026-07-25T00:00:00.000Z",
      filters
    );
    const listed = await logic.listFunctionMonitors!(globalFunction.id, filters);
    const updated = await logic.updateFunctionRuntimeConfiguration(globalFunction.id, {
      timeoutMs: 120000
    }, {
      actor: "manager",
      filters
    });

    assert.equal(monitoring.runs, 0);
    assert.deepEqual(listed.monitors, []);
    assert.equal(updated.runtimeConfiguration?.timeoutMs, 120000);

    await assert.rejects(
      logic.listFunctionMonitors!(scopedFunction.id, {
        ...filters,
        projectId: "project-two"
      }),
      /logic function not installed/
    );
  });

  it("delegates runtime configuration updates for dynamically supplied agent functions", async () => {
    let dynamicFunction = agentFunctionDefinition();
    const logic = createStaticLogicService({
      version: "logic-dynamic-test",
      functions: [],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      dynamicFunctions: async () => [dynamicFunction],
      updateDynamicFunctionRuntimeConfiguration: async (functionId, configuration, options) => {
        assert.equal(functionId, dynamicFunction.id);
        assert.equal(options?.actor, "manager");
        assert.equal(options?.filters?.projectId, "project-one");
        dynamicFunction = {
          ...dynamicFunction,
          runtimeConfiguration: configuration
        };
        return dynamicFunction;
      },
      runDynamicFunction: async (request, definition, options) => dynamicLogicRun(request, definition, options.preview)
    });

    const updated = await logic.updateFunctionRuntimeConfiguration(dynamicFunction.id, {
      timeoutMs: 240000,
      memoryMb: 4096
    }, {
      actor: "manager",
      filters: { projectId: "project-one" }
    });

    assert.equal(updated.runtimeConfiguration?.timeoutMs, 240000);
    assert.equal(updated.runtimeConfiguration?.memoryMb, 4096);
    assert.equal((await logic.getFunction(dynamicFunction.id))?.runtimeConfiguration?.memoryMb, 4096);
  });
});

function readableProjectService(resourceType: string): PlatformProjectService {
  return {
    listResources: async () => ({ items: [], page: { limit: 500, nextCursor: null } }),
    getResource: async (projectId: string, resourceId: string) => ({
      resource: {
        projectId,
        resourceId,
        resourceType,
        status: "active"
      }
    })
  } as unknown as PlatformProjectService;
}

function agentFunctionDefinition(): LogicFunctionDefinition {
  return {
    id: "agent-function:agent-one:hospitalAgent",
    title: { default: "Hospital agent" },
    description: { default: "Published agent function." },
    version: "1.0.0",
    status: "beta",
    inputs: [{
      id: "userInput",
      label: { default: "User input" },
      type: "string",
      required: true
    }],
    outputs: [{
      id: "markdownResponse",
      label: { default: "Markdown response" },
      type: "string",
      required: true
    }],
    blocks: [{
      id: "agent-runtime",
      kind: "execute_function",
      label: { default: "Run published agent" },
      outputKey: "markdownResponse",
      functionId: "agent-function:agent-one:hospitalAgent"
    }],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: {
      objectTypeIds: [],
      readPolicy: "current_user"
    },
    publication: {
      ontologySpaceId: "ontology-main",
      objectTypeIds: [],
      surfaces: ["api", "agent_tool"]
    },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "summary"
    },
    runtime: {
      kind: "typescript_v2",
      deployment: "serverless",
      language: "typescript",
      supportsConfiguration: true,
      configurableResources: ["timeout", "memory", "snapshot"],
      isolated: true
    },
    evalSuiteIds: ["agent-eval:agent-function:agent-one:hospitalAgent"],
    tags: ["agent-published-function"],
    projectBinding: {
      projectId: "project-one",
      resourceId: "agent-resource-one",
      resourceType: "runtime-agent"
    },
    updatedAt: "2026-06-09T00:00:00.000Z"
  };
}

function dynamicLogicRun(
  request: LogicFunctionRunRequest,
  definition: LogicFunctionDefinition,
  preview: boolean
): LogicFunctionRunRecord {
  return {
    runId: preview
      ? "00000000-0000-4000-8000-000000000101"
      : "00000000-0000-4000-8000-000000000102",
    functionId: definition.id,
    projectId: definition.projectBinding?.projectId,
    resourceId: definition.projectBinding?.resourceId,
    status: "completed",
    mode: "read_only",
    actor: request.actor,
    startedAt: "2026-06-09T00:00:00.000Z",
    completedAt: "2026-06-09T00:00:00.000Z",
    input: request.input,
    outputs: {
      markdownResponse: `${String(request.input.userInput)}: ${preview ? "preview" : "run"}`
    },
    blocks: [],
    trace: [],
    problems: [],
    proposalRequired: false,
    audit: {
      toolCalls: 0,
      actionProposals: 0,
      llmBlocks: 0
    }
  };
}

function verifiedEvalRunOptions(projectId: string) {
  const principal = { id: "evaluator", source: "verified_session" as const };
  return {
    principal,
    objectAccess: {
      projectId,
      scope: "project" as const,
      mode: "read" as const,
      principal
    }
  };
}

function verifiedProjectEvalRunOptions(projectId: string) {
  const principal = {
    id: "project-runtime-one",
    source: "function_runtime" as const,
    groups: [],
    permissions: [],
    markingIds: [],
    classificationIds: []
  };
  return {
    principal,
    objectAccess: {
      projectId,
      resourceId: "agent-resource-one",
      scope: "project" as const,
      mode: "use" as const,
      principal,
      datasourceAccess: {
        source: "project_acl" as const,
        projectIds: [projectId],
        verifiedAt: "2026-08-23T00:00:00.000Z"
      }
    },
    projectCredential: {
      kind: "project_scope" as const,
      projectId,
      principalId: principal.id,
      importedResourceIds: ["agent-resource-one", "eval-results-one"],
      issuedAt: "2026-08-23T00:00:00.000Z",
      expiresAt: "2099-08-23T00:05:00.000Z"
    }
  };
}
