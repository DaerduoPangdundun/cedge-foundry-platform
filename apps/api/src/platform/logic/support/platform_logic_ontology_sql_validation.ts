import {
  parseOntologySqlFunctionSource
} from "#shared";
import type {
  LogicBlockDefinition,
  LogicFunctionDefinition,
  LogicRunProblem
} from "#shared/logic";

export function ontologySqlDefinitionProblems(
  definition: LogicFunctionDefinition,
  block: LogicBlockDefinition
): LogicRunProblem[] {
  const query = block.objectQuery;
  const source = query?.ontologySql;
  if (!query || !source) return [];
  const problems: LogicRunProblem[] = [];
  let parsed: ReturnType<typeof parseOntologySqlFunctionSource> | null = null;
  try {
    parsed = parseOntologySqlFunctionSource(source.statement);
  } catch (error) {
    problems.push(problem(
      block,
      errorCode(error),
      error instanceof Error ? error.message : "Ontology SQL source is invalid."
    ));
  }
  if (parsed && (
    parsed.query !== source.query
    || JSON.stringify(parsed.parameters) !== JSON.stringify(source.parameters)
  )) {
    problems.push(problem(
      block,
      "logic_ontology_sql_contract_mismatch",
      "Ontology SQL parsed parameters and query must match the persisted Function contract."
    ));
  }
  if (
    query.searchAround
    || query.aggregation
    || query.filterExpression
    || query.orderBy?.length
    || query.resultMode !== "records"
  ) {
    problems.push(problem(
      block,
      "logic_ontology_sql_query_mode_invalid",
      "Ontology SQL must own filtering, ordering, and projection and use records result mode."
    ));
  }
  if (definition.source?.kind !== "sql_studio" || definition.source.language !== "ontology_sql") {
    problems.push(problem(
      block,
      "logic_ontology_sql_source_invalid",
      "Published Ontology SQL must retain its SQL Studio source reference."
    ));
  }
  if (
    definition.runtime?.kind !== "ontology_sql"
    || definition.runtime.language !== "ontology_sql"
    || definition.runtime.deployment !== "in_process"
    || definition.runtime.supportsConfiguration
    || definition.runtime.configurableResources.length > 0
    || definition.runtime.isolated
  ) {
    problems.push(problem(
      block,
      "logic_ontology_sql_runtime_invalid",
      "Ontology SQL Functions must use the non-configurable in-process Ontology SQL runtime."
    ));
  }
  const readOnly = definition.execution.defaultMode === "read_only"
    && definition.execution.allowedModes.length === 1
    && definition.execution.allowedModes[0] === "read_only"
    && definition.execution.reviewPolicy === "none"
    && definition.actionBindings.length === 0
    && definition.toolBindings.every((binding) => binding.permission === "read");
  if (!readOnly) {
    problems.push(problem(
      block,
      "logic_ontology_sql_read_only_required",
      "Ontology SQL Functions must be strictly read-only."
    ));
  }
  for (const parameter of source.parameters) {
    const input = definition.inputs.find((candidate) => candidate.id === parameter.inputId);
    if (!input || input.type !== parameter.valueType || !input.required) {
      problems.push(problem(
        block,
        "logic_ontology_sql_input_invalid",
        `Ontology SQL parameter @${parameter.name} requires a matching required ${parameter.valueType} Function input.`,
        { parameterName: parameter.name, inputId: parameter.inputId }
      ));
    }
  }
  const parameterInputIds = new Set(source.parameters.map((parameter) => parameter.inputId));
  const unexpectedInputs = definition.inputs.filter((input) => !parameterInputIds.has(input.id));
  if (unexpectedInputs.length) {
    problems.push(problem(
      block,
      "logic_ontology_sql_input_unbound",
      "Every Ontology SQL Function input must bind to a declared SQL parameter.",
      { inputIds: unexpectedInputs.map((input) => input.id) }
    ));
  }
  const output = block.outputKey
    ? definition.outputs.find((candidate) => candidate.id === block.outputKey)
    : undefined;
  if (definition.outputs.length !== 1 || !output || output.type !== "list") {
    problems.push(problem(
      block,
      "logic_ontology_sql_output_invalid",
      "Ontology SQL Functions must declare one list output matching the SQL projection."
    ));
  }
  return problems;
}

function problem(
  block: LogicBlockDefinition,
  code: string,
  message: string,
  details?: unknown
): LogicRunProblem {
  return {
    id: `${block.id}.${code}`,
    severity: "error",
    code,
    message,
    blockId: block.id,
    details
  };
}

function errorCode(error: unknown): string {
  return error && typeof error === "object" && "code" in error
    ? String((error as { code: unknown }).code)
    : "logic_ontology_sql_source_invalid";
}
