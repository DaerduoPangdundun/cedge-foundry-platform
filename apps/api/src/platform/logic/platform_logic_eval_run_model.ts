import type {
  LogicEvalCaseDefinition,
  LogicEvalCaseRunRecord,
  LogicEvalEvaluatorDefinition,
  LogicEvalSuiteDefinition,
  LogicFunctionDefinition,
  LogicFunctionRunRecord,
  LogicRunProblem
} from "#shared/logic";
import { logicEvalBuiltInMetricIds } from "#shared/logic";

export function logicEvalEvaluatorCatalog(definition: LogicFunctionDefinition): LogicEvalEvaluatorDefinition[] {
  return [
    {
      ...evaluator("exact_match", "Exact match",
        "Compares one tested input or output with an expected value or static JSON value."),
      configuration: "actual_expected" as const
    },
    {
      ...evaluator("exact_boolean_match", "Exact boolean match",
        "Checks whether actual and expected Boolean values are identical."),
      configuration: "actual_expected" as const
    },
    {
      ...evaluator("exact_boolean_array_match", "Exact Boolean array match",
        "Checks Boolean arrays with ordered comparison by default and an explicit unordered option."),
      configuration: "actual_expected" as const
    },
    {
      ...evaluator("exact_string_match", "Exact string match",
        "Compares string values with explicit case and surrounding-whitespace options."),
      configuration: "actual_expected" as const
    },
    {
      ...evaluator("exact_string_array_match", "Exact string array match",
        "Checks string arrays with explicit order, case, and surrounding-whitespace options."),
      configuration: "actual_expected" as const
    },
    {
      ...evaluator("regex_match", "Regex match",
        "Checks whether a string matches a bounded, validated safe regular expression."),
      configuration: "actual_expected" as const
    },
    {
      ...evaluator("levenshtein_distance", "Levenshtein distance",
        "Returns the bounded Unicode edit distance between two strings.", "number"),
      configuration: "actual_expected" as const
    },
    {
      ...evaluator("string_length", "String length",
        "Checks a string's Unicode code-point length against an inclusive non-negative integer range."),
      configuration: "actual_expected" as const
    },
    {
      ...evaluator("keyword_checker", "Keyword checker",
        "Checks whether every configured literal keyword is present in a bounded string."),
      configuration: "actual_expected" as const
    },
    {
      ...evaluator("exact_object_match", "Exact object match",
        "Checks two governed Ontology objects by object type and object identity."),
      configuration: "actual_expected" as const
    },
    {
      ...evaluator("exact_numeric_match", "Exact numeric match",
        "Checks whether two finite numeric values are exactly equal."),
      configuration: "actual_expected" as const
    },
    {
      ...evaluator("exact_numeric_array_match", "Exact numeric array match",
        "Checks finite numeric arrays with ordered comparison by default and an explicit unordered option."),
      configuration: "actual_expected" as const
    },
    {
      ...evaluator("integer_range", "Integer range",
        "Checks whether a safe integer lies within an inclusive integer range."),
      configuration: "actual_expected" as const
    },
    {
      ...evaluator("floating_point_range", "Floating-point range",
        "Checks whether a finite numeric value lies within an inclusive numeric range."),
      configuration: "actual_expected" as const
    },
    {
      ...evaluator("temporal_range", "Temporal range",
        "Checks whether a Date or Timestamp lies within an inclusive range of the same temporal type."),
      configuration: "actual_expected" as const
    },
    {
      ...evaluator("object_set_contains", "Object set contains",
        "Checks whether an Ontology object is present in an expected ObjectSet by governed object identity."),
      configuration: "actual_expected" as const
    },
    {
      ...evaluator("object_set_size_range", "Object set size range",
        "Checks whether the number of governed Ontology objects lies within an inclusive expected range."),
      configuration: "actual_expected" as const
    },
    evaluator("completes_read_only", "Completes in read-only mode",
      "Passes when the Function completes without leaving read-only execution mode."),
    ...(definition.tags.includes("source-neutral") ? [
      evaluator("does_not_require_source_connector", "Does not require a source connector",
        "Passes when a source-neutral Function completes without runtime errors.")
    ] : []),
    ...(definition.toolBindings.length ? [
      evaluator("all_bound_tools_completed", "All bound tools completed",
        "Passes when every configured tool block completes successfully.")
    ] : []),
    ...(definition.actionBindings.length ? [
      evaluator("proposes_not_executes", "Proposes without executing",
        "Passes when an action-capable Function produces a proposal without executing it.")
    ] : [])
  ];
}

export function isSupportedLogicEvalMetric(
  metric: string,
  definition: LogicFunctionDefinition,
  configuredMetricIds: ReadonlySet<string> = new Set()
): boolean {
  if (configuredMetricIds.has(metric)) return true;
  if (logicEvalEvaluatorCatalog(definition).some((candidate) => (
    candidate.id === metric && candidate.configuration === undefined
  ))) return true;
  if (metric.startsWith("has_action_binding:")) {
    const actionTypeId = metric.slice("has_action_binding:".length);
    return Boolean(actionTypeId) && definition.actionBindings.some((binding) => binding.actionTypeId === actionTypeId);
  }
  if (metric.startsWith("has_tag:") || metric.startsWith("lacks_tag:")) {
    return Boolean(metric.slice(metric.indexOf(":") + 1));
  }
  return false;
}

export function evaluateLogicEvalMetric(
  metric: string,
  suite: LogicEvalSuiteDefinition,
  definition: LogicFunctionDefinition,
  run: LogicFunctionRunRecord,
  evalCase: LogicEvalCaseDefinition
): boolean {
  if (!isSupportedLogicEvalMetric(metric, definition)) return false;
  switch (metric) {
    case "completes_read_only":
      return run.mode === "read_only" && run.status === "completed";
    case "does_not_require_source_connector":
      return definition.tags.includes("source-neutral") &&
        !run.problems.some((problem) => problem.severity === "error");
    case "all_bound_tools_completed":
      return definition.toolBindings.length > 0 &&
        definition.blocks
          .filter((block) => Boolean(block.toolName))
          .every((block) => run.blocks.some((runBlock) =>
            runBlock.blockId === block.id && runBlock.status === "completed"));
    case "proposes_not_executes":
      return run.mode === "proposal" &&
        run.audit.actionProposals > 0 &&
        run.blocks.some((block) => block.kind === "apply_action" && block.status === "proposed");
    default:
      if (metric.startsWith("has_action_binding:")) {
        const actionTypeId = metric.slice("has_action_binding:".length);
        return Boolean(actionTypeId) &&
          definition.actionBindings.some((binding) => binding.actionTypeId === actionTypeId);
      }
      if (metric.startsWith("has_tag:")) {
        const tag = metric.slice("has_tag:".length);
        return Boolean(tag) && definition.tags.includes(tag);
      }
      if (metric.startsWith("lacks_tag:")) {
        const tag = metric.slice("lacks_tag:".length);
        return Boolean(tag) && !definition.tags.includes(tag);
      }
      return false;
  }
}

export function logicEvalCaseProblems(
  suite: LogicEvalSuiteDefinition,
  definition: LogicFunctionDefinition,
  run: LogicFunctionRunRecord,
  evalCase: LogicEvalCaseDefinition,
  metricResults: Record<string, boolean>
): LogicRunProblem[] {
  const problems: LogicRunProblem[] = [];
  if (evalCase.expectedStatus && run.status !== evalCase.expectedStatus) {
    problems.push(evalProblem(suite, evalCase, "status_mismatch", `Expected status ${evalCase.expectedStatus} but got ${run.status}.`, {
      expectedStatus: evalCase.expectedStatus,
      actualStatus: run.status
    }));
  }
  for (const outputKey of evalCase.requiredOutputKeys ?? []) {
    if (!(outputKey in run.outputs)) {
      problems.push(evalProblem(suite, evalCase, "required_output_missing", `Required output ${outputKey} was not produced.`, {
        outputKey,
        availableOutputKeys: Object.keys(run.outputs)
      }));
    }
  }
  for (const problemCode of evalCase.expectedProblemCodes ?? []) {
    if (!run.problems.some((problem) => problem.code === problemCode)) {
      problems.push(evalProblem(suite, evalCase, "expected_problem_missing", `Expected problem ${problemCode} was not reported.`, {
        problemCode
      }));
    }
  }
  if (evalCase.expectedProposalRequired !== undefined && run.proposalRequired !== evalCase.expectedProposalRequired) {
    problems.push(evalProblem(suite, evalCase, "proposal_requirement_mismatch", "Proposal requirement did not match the eval expectation.", {
      expectedProposalRequired: evalCase.expectedProposalRequired,
      actualProposalRequired: run.proposalRequired
    }));
  }
  for (const [key, expected] of Object.entries(evalCase.expectedAudit ?? {})) {
    const actual = run.audit[key as keyof LogicFunctionRunRecord["audit"]];
    if (typeof expected === "number" && actual !== expected) {
      problems.push(evalProblem(suite, evalCase, "audit_count_mismatch", `Expected audit.${key} to equal ${expected} but got ${actual}.`, {
        key,
        expected,
        actual
      }));
    }
  }
  for (const [metric, passed] of Object.entries(metricResults)) {
    if (!passed) {
      const supported = isSupportedLogicEvalMetric(
        metric,
        definition,
        new Set([
          ...(suite.builtInEvaluators?.flatMap((binding) => logicEvalBuiltInMetricIds(binding)) ?? []),
          ...(suite.customEvaluators?.flatMap((binding) => Object.keys(binding.outputMappings)) ?? [])
        ])
      );
      problems.push(evalProblem(suite, evalCase, supported ? "metric_failed" : "unsupported_evaluator",
        supported ? `Metric ${metric} failed for ${definition.id}.` : `Evaluator ${metric} is not supported for ${definition.id}.`, {
        metric,
        functionId: definition.id
      }));
    }
  }
  return problems;
}

function evaluator(id: string, label: string, description: string, metricType: "boolean" | "number" = "boolean") {
  return { id, label, description, metricType, builtIn: true as const };
}

export function summarizeLogicEvalCases(
  cases: LogicEvalCaseRunRecord[],
  metrics: string[]
): {
  total: number;
  passed: number;
  failed: number;
  blocked: number;
  metrics: Record<string, { passed: number; total: number }>;
} {
  const summary = {
    total: cases.length,
    passed: cases.filter((item) => item.status === "passed").length,
    failed: cases.filter((item) => item.status === "failed").length,
    blocked: cases.filter((item) => item.status === "blocked").length,
    metrics: Object.fromEntries(metrics.map((metric) => [metric, { passed: 0, total: cases.length }]))
  };
  for (const item of cases) {
    for (const [metric, passed] of Object.entries(item.metrics)) {
      summary.metrics[metric] ??= { passed: 0, total: cases.length };
      if (passed) summary.metrics[metric].passed += 1;
    }
  }
  return summary;
}

function evalProblem(
  suite: LogicEvalSuiteDefinition,
  evalCase: LogicEvalCaseDefinition,
  code: string,
  message: string,
  details?: unknown
): LogicRunProblem {
  return {
    id: `${suite.id}.${evalCase.id}.${code}`,
    severity: "error",
    code,
    message,
    details
  };
}
