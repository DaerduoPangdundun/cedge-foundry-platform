import type {
  LogicFunctionDefinition,
  LogicObjectQueryConfiguration,
  LogicParameterDefinition,
  LogicRunProblem,
  LogicValueType
} from "#shared/logic";
import {
  analyzeCalculationExpression,
  evaluateCalculationTable,
  isPlatformCollectionValueType,
  isPlatformNumericValueType,
  matchesPlatformNumericValueType,
  normalizeCalculationTemporal,
  normalizePlatformCollectionValue,
  parsePlatformNumericValue,
  tryParseCalculationExpression,
  validateCalculationAggregationDefinition,
  validateCalculationCollectionDefinition,
  validateCalculationJoinDefinition,
  validateCalculationExpression,
  validateObjectSetOperationDefinition
} from "#shared";
import {
  validatePlatformObjectFilterExpression,
  type PlatformObjectAggregationGroupBy,
  type PlatformObjectFilterExpression
} from "#shared/objects";
import { appendDeterministicDefinitionProblems } from "../support/platform_logic_deterministic_validation.js";
import { ontologySqlDefinitionProblems } from "../support/platform_logic_ontology_sql_validation.js";

export function logicInputFromDrafts(
  definition: LogicFunctionDefinition,
  inputDrafts: Record<string, string> | undefined
): Record<string, unknown> {
  if (!inputDrafts) return {};
  const input: Record<string, unknown> = {};
  for (const parameter of definition.inputs) {
    const raw = inputDrafts[parameter.id]?.trim();
    if (!raw) continue;
    const parsed = parseLogicDraftInputValue(parameter.type, raw, parameter);
    if (parsed.ok) input[parameter.id] = parsed.value;
  }
  return input;
}

export function logicRunInputProblems(
  definition: LogicFunctionDefinition,
  input: Record<string, unknown>
): LogicRunProblem[] {
  const problems: LogicRunProblem[] = [];
  for (const parameter of definition.inputs) {
    const value = input[parameter.id];
    const missing = value === undefined || value === null || value === "";
    if (parameter.required && missing) {
      problems.push({
        id: `input.${parameter.id}.required`,
        severity: "error",
        code: "required_input_missing",
        message: `Required input ${parameter.id} is missing.`,
        details: { inputId: parameter.id, inputType: parameter.type }
      });
      continue;
    }
    if (!missing && !logicInputValueMatchesParameter(value, parameter)) {
      problems.push({
        id: `input.${parameter.id}.type`,
        severity: "error",
        code: "logic_input_type_mismatch",
        message: `Input ${parameter.id} must be ${parameter.type}.`,
        details: { inputId: parameter.id, inputType: parameter.type }
      });
    }
  }
  return problems;
}

export function logicDefinitionProblems(definition: LogicFunctionDefinition): LogicRunProblem[] {
  const problems: LogicRunProblem[] = [];
  const executionScope = definition.execution.scope;
  if (executionScope !== undefined && !["user_scoped", "project_scoped"].includes(executionScope)) {
    problems.push({
      id: "definition.execution.scope",
      severity: "error",
      code: "logic_execution_scope_invalid",
      message: "Logic execution scope must be user_scoped or project_scoped."
    });
  }
  if (
    executionScope === "project_scoped"
    && (!definition.projectBinding?.projectId || !definition.projectBinding.resourceId)
  ) {
    problems.push({
      id: "definition.execution.projectScopeBinding",
      severity: "error",
      code: "logic_project_scoped_execution_binding_required",
      message: "Project-scoped Logic execution requires a project and resource binding."
    });
  }
  for (const binding of definition.actionBindings) {
    if (
      binding.proposalPersistence !== undefined
      && !["preview_only", "persist"].includes(binding.proposalPersistence)
    ) {
      problems.push({
        id: `actionBinding.${binding.actionTypeId}.proposalPersistence`,
        severity: "error",
        code: "logic_action_proposal_persistence_invalid",
        message: `Action binding ${binding.actionTypeId} proposal persistence must be preview_only or persist.`
      });
    }
    if (binding.proposalPersistence === "persist" && binding.mode !== "proposal_only") {
      problems.push({
        id: `actionBinding.${binding.actionTypeId}.proposalPersistenceMode`,
        severity: "error",
        code: "logic_action_proposal_persistence_mode_invalid",
        message: `Persisted Action proposals require proposal_only binding mode for ${binding.actionTypeId}.`
      });
    }
    if (binding.proposalPersistence === "persist" && binding.reviewPolicy === "none") {
      problems.push({
        id: `actionBinding.${binding.actionTypeId}.proposalPersistenceReview`,
        severity: "error",
        code: "logic_action_proposal_persistence_review_required",
        message: `Persisted Action proposals require a review policy for ${binding.actionTypeId}.`
      });
    }
  }
  if (!definition.blocks.length) {
    problems.push({
      id: "definition.no-blocks",
      severity: "warning",
      code: "logic_has_no_blocks",
      message: "Logic function has no blocks to execute."
    });
  }
  if (!definition.outputs.length) {
    problems.push({
      id: "definition.no-outputs",
      severity: "info",
      code: "logic_has_no_outputs",
      message: "Logic function does not declare an output."
    });
  }
  const searchAroundCount = definition.blocks.filter((block) =>
    Boolean(block.objectQuery?.searchAround)
  ).length;
  if (searchAroundCount > 3) {
    problems.push({
      id: "definition.objectQuery.searchAround.limit",
      severity: "error",
      code: "logic_object_search_around_limit_exceeded",
      message: "A Function may contain at most three ObjectSet Search Around traversals.",
      details: { searchAroundCount, limit: 3 }
    });
  }
  for (const [blockIndex, block] of definition.blocks.entries()) {
    if (block.llmConfiguration && block.kind !== "use_llm") {
      problems.push({
        id: `block.${block.id}.llmConfiguration.kind`,
        severity: "error",
        code: "logic_llm_configuration_kind_invalid",
        message: `LLM configuration on block ${block.id} requires a Use LLM block.`,
        blockId: block.id
      });
    }
    if (block.kind === "use_llm" && block.llmConfiguration) {
      const { temperature, maxTokens, thinkingMode } = block.llmConfiguration;
      if (temperature !== undefined && (!Number.isFinite(temperature) || temperature < 0 || temperature > 2)) {
        problems.push({
          id: `block.${block.id}.llmConfiguration.temperature`,
          severity: "error",
          code: "logic_llm_temperature_invalid",
          message: `Use LLM block ${block.id} temperature must be a finite number from 0 to 2.`,
          blockId: block.id
        });
      }
      if (maxTokens !== undefined && (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 1_000_000)) {
        problems.push({
          id: `block.${block.id}.llmConfiguration.maxTokens`,
          severity: "error",
          code: "logic_llm_max_tokens_invalid",
          message: `Use LLM block ${block.id} maxTokens must be an integer from 1 to 1000000.`,
          blockId: block.id
        });
      }
      if (thinkingMode !== undefined && thinkingMode !== "enabled" && thinkingMode !== "disabled") {
        problems.push({
          id: `block.${block.id}.llmConfiguration.thinkingMode`,
          severity: "error",
          code: "logic_llm_thinking_mode_invalid",
          message: `Use LLM block ${block.id} thinkingMode must be enabled or disabled.`,
          blockId: block.id
        });
      }
    }
    if (
      block.actionProposalPersistence !== undefined
      && !["preview_only", "persist"].includes(block.actionProposalPersistence)
    ) {
      problems.push({
        id: `block.${block.id}.actionProposalPersistence`,
        severity: "error",
        code: "logic_action_proposal_persistence_invalid",
        message: `Action proposal persistence on block ${block.id} must be preview_only or persist.`,
        blockId: block.id
      });
    }
    if (block.actionProposalPersistence !== undefined && block.kind !== "apply_action") {
      problems.push({
        id: `block.${block.id}.actionProposalPersistenceKind`,
        severity: "error",
        code: "logic_action_proposal_persistence_kind_invalid",
        message: `Action proposal persistence on block ${block.id} requires an Apply action block.`,
        blockId: block.id
      });
    }
    if (block.actionProposalPersistence === "persist" && block.kind === "apply_action") {
      const binding = definition.actionBindings.find((candidate) => candidate.actionTypeId === block.actionTypeId);
      if (!binding || binding.mode !== "proposal_only" || binding.reviewPolicy === "none") {
        problems.push({
          id: `block.${block.id}.actionProposalPersistencePolicy`,
          severity: "error",
          code: "logic_action_proposal_persistence_policy_invalid",
          message: `Persisted Action proposal block ${block.id} requires a proposal_only Action binding with review enabled.`,
          blockId: block.id,
          details: { actionTypeId: block.actionTypeId }
        });
      }
    }
    const calculationConfigured = block.kind === "create_variable"
      && Boolean(
        block.calculation
        || block.calculationSource !== undefined
        || block.batchCalculation
    );
    for (const [bindingId, valueRef] of Object.entries(block.inputBindings ?? {})) {
      if (
        !knownLogicValueRef(definition, blockIndex, block.outputKey, valueRef)
        && !knownLoopScopedValueRef(definition, block, valueRef)
      ) {
        problems.push({
          id: `block.${block.id}.binding.${bindingId}`,
          severity: "error",
          code: calculationConfigured
            ? "logic_calculation_binding_source_unknown"
            : "logic_input_binding_source_unknown",
          message: `Binding ${bindingId} on block ${block.id} must reference a declared input or prior block output.`,
          blockId: block.id,
          details: { bindingId, valueRef }
        });
      }
    }
    const explicitlyBoundInputs = new Set(Object.keys(block.inputBindings ?? {}));
    for (const [refIndex, valueRef] of (block.inputRefs ?? []).entries()) {
      if (
        !explicitlyBoundInputs.has(valueRef)
        && !knownLogicValueRef(definition, blockIndex, block.outputKey, valueRef)
      ) {
        problems.push({
          id: `block.${block.id}.inputRef.${refIndex}`,
          severity: "error",
          code: "logic_input_reference_unknown",
          message: `Input reference ${valueRef} on block ${block.id} must reference a declared input or prior block output.`,
          blockId: block.id,
          details: { valueRef }
        });
      }
    }
    for (const [refIndex, valueRef] of (block.contentInputRefs ?? []).entries()) {
      if (!knownLogicValueRef(definition, blockIndex, block.outputKey, valueRef)) {
        problems.push({
          id: `block.${block.id}.contentInputRef.${refIndex}`,
          severity: "error",
          code: "logic_content_input_reference_unknown",
          message: `Content input reference ${valueRef} on block ${block.id} must reference a declared input or prior block output.`,
          blockId: block.id,
          details: { valueRef }
        });
      }
    }
    if (block.objectQuery && block.kind !== "query_objects") {
      problems.push({
        id: `block.${block.id}.objectQuery.kind`,
        severity: "error",
        code: "logic_object_query_requires_query_objects",
        message: `Object query configuration on block ${block.id} requires a Query objects block.`,
        blockId: block.id
      });
    }
    if (block.kind === "query_objects") {
      const query = block.objectQuery;
      if (!query) {
        problems.push({
          id: `block.${block.id}.objectQuery.required`,
          severity: "error",
          code: "logic_object_query_configuration_missing",
          message: `Query objects block ${block.id} must declare object query configuration.`,
          blockId: block.id
        });
      } else {
        problems.push(...ontologySqlDefinitionProblems(definition, block));
        if (!block.outputKey || !safeCalculationSourceRef(block.outputKey)) {
          problems.push({
            id: `block.${block.id}.objectQuery.output`,
            severity: "error",
            code: "logic_object_query_output_missing",
            message: `Query objects block ${block.id} must declare a safe output key.`,
            blockId: block.id
          });
        }
        if (
          !query.objectTypeId.trim()
          || !definition.ontologyBinding.objectTypeIds.includes(query.objectTypeId)
        ) {
          problems.push({
            id: `block.${block.id}.objectQuery.objectType`,
            severity: "error",
            code: "logic_object_query_type_not_bound",
            message: `Query objects block ${block.id} must use an object type declared by the Function ontology binding.`,
            blockId: block.id,
            details: { objectTypeId: query.objectTypeId }
          });
        }
        const searchAround = query.searchAround;
        if (searchAround) {
          if (
            !safeCalculationSourceRef(searchAround.sourceRef)
            || !knownLogicValueRef(definition, blockIndex, block.outputKey, searchAround.sourceRef)
          ) {
            problems.push({
              id: `block.${block.id}.objectQuery.searchAround.source`,
              severity: "error",
              code: "logic_object_search_around_source_unknown",
              message: `Search Around source ${searchAround.sourceRef} on block ${block.id} must reference a declared input or prior block output.`,
              blockId: block.id,
              details: { sourceRef: searchAround.sourceRef }
            });
          }
          if (
            !searchAround.linkTypeId.trim()
            || !definition.ontologyBinding.linkTypeIds?.includes(searchAround.linkTypeId)
          ) {
            problems.push({
              id: `block.${block.id}.objectQuery.searchAround.linkType`,
              severity: "error",
              code: "logic_object_search_around_link_not_bound",
              message: `Search Around link ${searchAround.linkTypeId} on block ${block.id} must be declared by the Function ontology binding.`,
              blockId: block.id,
              details: { linkTypeId: searchAround.linkTypeId }
            });
          }
          if (!["outgoing", "incoming"].includes(searchAround.direction)) {
            problems.push({
              id: `block.${block.id}.objectQuery.searchAround.direction`,
              severity: "error",
              code: "logic_object_search_around_direction_invalid",
              message: `Search Around direction on block ${block.id} must be outgoing or incoming.`,
              blockId: block.id
            });
          }
          if (
            !Number.isInteger(searchAround.sourceLimit)
            || searchAround.sourceLimit < 1
            || searchAround.sourceLimit > 100
          ) {
            problems.push({
              id: `block.${block.id}.objectQuery.searchAround.sourceLimit`,
              severity: "error",
              code: "logic_object_search_around_source_limit_invalid",
              message: `Search Around source limit on block ${block.id} must be an integer from 1 to 100.`,
              blockId: block.id
            });
          }
          if (
            query.filterExpression
            && !searchAroundFilterSupported(query.filterExpression)
          ) {
            problems.push({
              id: `block.${block.id}.objectQuery.searchAround.filter`,
              severity: "error",
              code: "logic_object_search_around_filter_unsupported",
              message: `Search Around on block ${block.id} supports target property and spatial filters; linked-object filters require a separate governed query.`,
              blockId: block.id
            });
          }
        }
        if (
          !Number.isInteger(query.limit)
          || query.limit < (query.resultMode === "aggregation" ? 0 : 1)
          || query.limit > 10_000
        ) {
          problems.push({
            id: `block.${block.id}.objectQuery.limit`,
            severity: "error",
            code: "logic_object_query_limit_invalid",
            message: query.resultMode === "aggregation"
              ? `Query objects aggregation ${block.id} bucket limit must be an integer from 0 to 10000.`
              : `Query objects block ${block.id} limit must be an integer from 1 to 10000.`,
            blockId: block.id
          });
        }
        const scanLimit = query.scanLimit ?? query.limit;
        if (
          query.resultMode !== "aggregation"
          && (
          !Number.isInteger(scanLimit)
          || scanLimit < query.limit
          || scanLimit > 10_000
          )
        ) {
          problems.push({
            id: `block.${block.id}.objectQuery.scanLimit`,
            severity: "error",
            code: "logic_object_query_scan_limit_invalid",
            message: `Query objects block ${block.id} scan limit must be between its result limit and 10000.`,
            blockId: block.id
          });
        }
        if (!["records", "first", "aggregation"].includes(query.resultMode)) {
          problems.push({
            id: `block.${block.id}.objectQuery.resultMode`,
            severity: "error",
            code: "logic_object_query_result_mode_invalid",
            message: `Query objects block ${block.id} result mode must be records, first, or aggregation.`,
            blockId: block.id
          });
        }
        if (query.resultMode === "aggregation") {
          const aggregationError = objectAggregationConfigurationError(query.aggregation);
          if (aggregationError) {
            problems.push({
              id: `block.${block.id}.objectQuery.aggregation`,
              severity: "error",
              code: "logic_object_aggregation_configuration_invalid",
              message: `Object aggregation on block ${block.id} is invalid: ${aggregationError}`,
              blockId: block.id
            });
          }
          if (!aggregationError && query.aggregation && !query.aggregation.groupBy && block.outputKey) {
            const output = definition.outputs.find((candidate) => candidate.id === block.outputKey);
            const expectedType = objectAggregationScalarValueType(query.aggregation.metric);
            const compatible = expectedType === "number"
              ? output && ["number", "double", "float", "integer", "long", "short"].includes(output.type)
              : output?.type === expectedType;
            if (output && !compatible) {
              problems.push({
                id: `block.${block.id}.objectQuery.aggregation.output`,
                severity: "error",
                code: "logic_object_scalar_aggregation_output_invalid",
                message: `Scalar Object aggregation on block ${block.id} requires a ${expectedType} output.`,
                blockId: block.id
              });
            }
          }
          if (query.searchAround) {
            problems.push({
              id: `block.${block.id}.objectQuery.aggregation.searchAround`,
              severity: "error",
              code: "logic_object_aggregation_search_around_unsupported",
              message: `Object aggregation on block ${block.id} must start from an indexed object type, not Search Around.`,
              blockId: block.id
            });
          }
        } else if (query.aggregation) {
          problems.push({
            id: `block.${block.id}.objectQuery.aggregation.mode`,
            severity: "error",
            code: "logic_object_aggregation_mode_required",
            message: `Object aggregation configuration on block ${block.id} requires aggregation result mode.`,
            blockId: block.id
          });
        }
        if ((query.orderBy?.length ?? 0) > 4) {
          problems.push({
            id: `block.${block.id}.objectQuery.orderBy`,
            severity: "error",
            code: "logic_object_query_order_invalid",
            message: `Query objects block ${block.id} supports at most four order expressions.`,
            blockId: block.id
          });
        }
        for (const [orderIndex, order] of (query.orderBy ?? []).entries()) {
          if (
            !safeCalculationSourceRef(order.propertyPath)
            || !["ascending", "descending"].includes(order.direction)
            || (order.nulls !== undefined && !["first", "last"].includes(order.nulls))
          ) {
            problems.push({
              id: `block.${block.id}.objectQuery.orderBy.${orderIndex}`,
              severity: "error",
              code: "logic_object_query_order_invalid",
              message: `Query objects block ${block.id} contains an invalid order expression.`,
              blockId: block.id
            });
          }
        }
        const filterError = validatePlatformObjectFilterExpression(query.filterExpression);
        if (filterError) {
          problems.push({
            id: `block.${block.id}.objectQuery.filter`,
            severity: "error",
            code: "logic_object_query_filter_invalid",
            message: `Query objects block ${block.id} has an invalid filter: ${filterError}.`,
            blockId: block.id
          });
        }
        if (!definition.projectBinding?.projectId?.trim()) {
          problems.push({
            id: `block.${block.id}.objectQuery.project`,
            severity: "error",
            code: "logic_object_query_project_binding_required",
            message: `Query objects block ${block.id} requires a project-bound Function.`,
            blockId: block.id
          });
        }
      }
    }
    if (block.kind === "create_array") {
      const output = block.outputKey
        ? definition.outputs.find((item) => item.id === block.outputKey)
        : undefined;
      if (!output || output.type !== "array") {
        problems.push({
          id: `block.${block.id}.createArray.output`,
          severity: "error",
          code: "logic_create_array_output_must_be_array",
          message: `Create Array block ${block.id} must target an array output.`,
          blockId: block.id
        });
      }
    }
    if (block.kind === "array_to_list") {
      const output = block.outputKey
        ? definition.outputs.find((item) => item.id === block.outputKey)
        : undefined;
      if (!output || output.type !== "list") {
        problems.push({
          id: `block.${block.id}.arrayToList.output`,
          severity: "error",
          code: "logic_array_to_list_output_must_be_list",
          message: `Array to List block ${block.id} must target a list output.`,
          blockId: block.id
        });
      }
      const sourceRef = block.condition?.trim() || block.inputRefs?.[0];
      const source = sourceRef ? logicParameterForValueRef(definition, sourceRef) : undefined;
      if (!sourceRef || !knownLogicValueRef(definition, blockIndex, block.outputKey, sourceRef)) {
        problems.push({
          id: `block.${block.id}.arrayToList.source`,
          severity: "error",
          code: "logic_array_to_list_source_unknown",
          message: `Array to List block ${block.id} must reference a declared array.`,
          blockId: block.id
        });
      } else if (source && source.type !== "array") {
        problems.push({
          id: `block.${block.id}.arrayToList.sourceType`,
          severity: "error",
          code: "logic_array_to_list_source_must_be_array",
          message: `Array to List source ${sourceRef} must have array type.`,
          blockId: block.id
        });
      }
    }
    if (block.kind === "loop") {
      const sourceRef = block.loop?.collectionRef?.trim() || block.condition?.trim() || block.inputRefs?.[0];
      const source = sourceRef ? logicParameterForValueRef(definition, sourceRef) : undefined;
      if (source && source.type !== "list") {
        problems.push({
          id: `block.${block.id}.loop.sourceType`,
          severity: "error",
          code: "logic_loop_source_must_be_list",
          message: `Loop source ${sourceRef} must have list type. Convert arrays with Array to List first.`,
          blockId: block.id
        });
      }
      if (block.loop?.inputKind && block.loop.inputKind !== "list") {
        problems.push({
          id: `block.${block.id}.loop.inputKind`,
          severity: "error",
          code: "logic_loop_input_kind_must_be_list",
          message: `Loop block ${block.id} accepts list input.`,
          blockId: block.id
        });
      }
    }
    appendDeterministicDefinitionProblems(definition, blockIndex, problems);
    if (block.kind !== "synthesize_speech") continue;
    if (!block.speech) {
      problems.push({
        id: `block.${block.id}.speech.required`,
        severity: "error",
        code: "logic_speech_configuration_missing",
        message: `Speech block ${block.id} must declare speech options.`,
        blockId: block.id
      });
    }
    if (!block.inputRefs?.length && !block.inputBindings) {
      problems.push({
        id: `block.${block.id}.input.required`,
        severity: "error",
        code: "logic_speech_input_missing",
        message: `Speech block ${block.id} must reference text input.`,
        blockId: block.id
      });
    }
    const output = block.outputKey ? definition.outputs.find((item) => item.id === block.outputKey) : undefined;
    if (!output || output.type !== "media") {
      problems.push({
        id: `block.${block.id}.output.media`,
        severity: "error",
        code: "logic_speech_output_must_be_media",
        message: `Speech block ${block.id} must target a media output.`,
        blockId: block.id
      });
    }
  }
  return problems;
}

function objectAggregationConfigurationError(
  aggregation: LogicObjectQueryConfiguration["aggregation"]
): string | undefined {
  if (!aggregation) return "metric is required.";
  const { groupBy, metric, segmentBy } = aggregation;
  if (segmentBy && !groupBy) return "segmentBy requires groupBy.";
  const groupByError = groupBy
    ? objectAggregationGroupingError(groupBy, "groupBy")
    : undefined;
  if (groupByError) return groupByError;
  const segmentByError = segmentBy
    ? objectAggregationGroupingError(segmentBy, "segmentBy")
    : undefined;
  if (segmentByError) return segmentByError;
  if (!["count", "sum", "average", "min", "max", "cardinality"].includes(metric?.operation)) {
    return "metric.operation is unsupported.";
  }
  if (metric.valueType && !["number", "date", "timestamp"].includes(metric.valueType)) {
    return "metric.valueType is unsupported.";
  }
  if (metric.operation === "count") {
    if (metric.propertyId) return "count metric must not declare propertyId.";
    return metric.valueType ? "count metric must not declare valueType." : undefined;
  }
  if (metric.operation === "cardinality" && metric.valueType) {
    return "cardinality metric must not declare valueType.";
  }
  if (metric.operation === "sum" && metric.valueType && metric.valueType !== "number") {
    return "sum metric only supports number valueType.";
  }
  return metric.propertyId && safeCalculationSourceRef(metric.propertyId)
    ? undefined
    : `${metric.operation} metric requires a safe property id.`;
}

function objectAggregationScalarValueType(
  metric: NonNullable<LogicObjectQueryConfiguration["aggregation"]>["metric"]
): "number" | "date" | "timestamp" {
  return ["average", "min", "max"].includes(metric.operation)
    ? metric.valueType ?? "number"
    : "number";
}

function objectAggregationGroupingError(
  grouping: PlatformObjectAggregationGroupBy,
  name: "groupBy" | "segmentBy"
): string | undefined {
  if (!grouping || !safeCalculationSourceRef(grouping.propertyId)) {
    return `${name}.propertyId must be a safe property id.`;
  }
  if (!["values", "ranges", "fixed_width", "temporal"].includes(grouping.kind)) {
    return `${name}.kind must be values, ranges, fixed_width, or temporal.`;
  }
  if (grouping.kind === "values") {
    return grouping.selection === "top" || grouping.selection === "exact"
      ? undefined
      : `${name}.selection must be top or exact.`;
  }
  if (grouping.kind === "fixed_width") {
    return Number.isFinite(grouping.width) && grouping.width > 0
      ? undefined
      : `${name}.width must be positive and finite.`;
  }
  if (grouping.kind === "temporal") {
    if (grouping.valueType !== "date" && grouping.valueType !== "timestamp") {
      return `${name}.valueType must be date or timestamp.`;
    }
    const units = grouping.valueType === "date"
      ? ["year", "quarter", "month", "week", "day"]
      : ["year", "quarter", "month", "week", "day", "hour", "minute", "second"];
    if (!units.includes(grouping.unit)) {
      return `${name} ${grouping.valueType} grouping does not support unit ${String(grouping.unit)}.`;
    }
    const size = grouping.size ?? 1;
    if (!Number.isInteger(size) || size < 1 || size > 10_000) {
      return `${name}.size must be an integer between 1 and 10000.`;
    }
    return !["day", "hour", "minute", "second"].includes(grouping.unit) && size !== 1
      ? `${name} unit ${grouping.unit} only supports size 1.`
      : undefined;
  }
  if (!Array.isArray(grouping.ranges) || grouping.ranges.length < 1 || grouping.ranges.length > 100) {
    return `${name} range grouping requires between 1 and 100 ranges.`;
  }
  const ordered = [...grouping.ranges].sort((left, right) => left.min - right.min || left.max - right.max);
  for (let index = 0; index < ordered.length; index += 1) {
    const range = ordered[index]!;
    if (!Number.isFinite(range.min) || !Number.isFinite(range.max) || range.max <= range.min) {
      return `${name} range ${index + 1} must have finite min < max.`;
    }
    if (index > 0 && range.min < ordered[index - 1]!.max) {
      return `${name} ranges must not overlap.`;
    }
  }
  return undefined;
}

function aggregationScalarOutputType(
  definition: NonNullable<LogicFunctionDefinition["blocks"][number]["aggregation"]>["definition"]
): LogicValueType {
  return ["average", "max", "min"].includes(definition.reducer)
    ? definition.valueType ?? "number"
    : "number";
}

function appendCalculationDefinitionProblems(
  problems: LogicRunProblem[],
  blockId: string,
  expression: Parameters<typeof validateCalculationExpression>[0],
  outputType: LogicValueType | undefined
): void {
  const validation = validateCalculationExpression(expression);
  if (!validation.ok) {
    validation.problems.forEach((entry, index) => {
      problems.push({
        id: `block.${blockId}.calculation.definition.${index}`,
        severity: "error",
        code: entry.code,
        message: `${entry.message} (${entry.expressionPath})`,
        blockId
      });
    });
    return;
  }
  if (!outputType) return;
  const inferredType = analyzeCalculationExpression(expression).inferredType;
  const compatible = inferredType === "unknown"
    || inferredType === outputType
    || (inferredType === "number" && isPlatformNumericValueType(outputType))
    || (inferredType === "null" && outputType === "void");
  if (!compatible) {
    problems.push({
      id: `block.${blockId}.calculation.outputType`,
      severity: "error",
      code: "logic_calculation_output_type_mismatch",
      message: `Calculation expression infers ${inferredType}, but output ${outputType} is declared.`,
      blockId
    });
  }
}

function appendBatchCalculationDefinitionProblems(
  problems: LogicRunProblem[],
  blockId: string,
  expression: Parameters<typeof validateCalculationExpression>[0]
): void {
  const validation = validateCalculationExpression(expression);
  if (!validation.ok) {
    validation.problems.forEach((entry, index) => {
      problems.push({
        id: `block.${blockId}.batchCalculation.definition.${index}`,
        severity: "error",
        code: entry.code,
        message: `${entry.message} (${entry.expressionPath})`,
        blockId
      });
    });
    return;
  }
  const inferredType = analyzeCalculationExpression(expression).inferredType;
  if (!["number", "string", "unknown"].includes(inferredType)) {
    problems.push({
      id: `block.${blockId}.batchCalculation.valueType`,
      severity: "error",
      code: "logic_batch_calculation_value_type_mismatch",
      message: `Batch calculation values must be string or number; inferred ${inferredType}.`,
      blockId
    });
  }
}

function safeCalculationSourceRef(valueRef: string): boolean {
  return valueRef.split(".").every((segment) =>
    Boolean(segment)
    && segment !== "__proto__"
    && segment !== "prototype"
    && segment !== "constructor"
  );
}

function knownLogicValueRef(
  definition: LogicFunctionDefinition,
  blockIndex: number,
  currentOutputKey: string | undefined,
  valueRef: string
): boolean {
  if (valueRef.startsWith("literal:")) return true;
  if (!safeCalculationSourceRef(valueRef)) return false;
  const root = valueRef.split(".", 1)[0]!;
  if (definition.inputs.some((input) => input.id === root)) return true;
  if (root === currentOutputKey) return false;
  const producerIndex = definition.blocks.findIndex((candidate) => candidate.outputKey === root);
  return producerIndex >= 0 && producerIndex < blockIndex;
}

function logicParameterForValueRef(
  definition: LogicFunctionDefinition,
  valueRef: string
): LogicFunctionDefinition["inputs"][number] | undefined {
  const root = valueRef.split(".", 1)[0]!;
  return definition.inputs.find((parameter) => parameter.id === root)
    ?? definition.outputs.find((parameter) => parameter.id === root);
}

function knownLoopScopedValueRef(
  definition: LogicFunctionDefinition,
  block: LogicFunctionDefinition["blocks"][number],
  valueRef: string
): boolean {
  if (!block.parentBlockId || !safeCalculationSourceRef(valueRef)) return false;
  const parent = definition.blocks.find((candidate) =>
    candidate.id === block.parentBlockId && candidate.kind === "loop");
  if (!parent) return false;
  const root = valueRef.split(".", 1)[0]!;
  return root === (parent.loop?.elementVariable?.trim() || "element")
    || root === (parent.loop?.indexVariable?.trim() || "index");
}

export function parseLogicDraftInputValue(
  type: LogicValueType,
  raw: string,
  schema: Pick<LogicParameterDefinition, "elementType" | "mapValueType" | "rangeValueType"> = {}
): { ok: true; value: unknown } | { ok: false } {
  switch (type) {
    case "string":
      return { ok: true, value: raw };
    case "number":
    case "double":
    case "float":
    case "integer":
    case "long":
    case "short":
      return parsePlatformNumericValue(raw, type);
    case "boolean": {
      const normalized = raw.toLowerCase();
      if (["true", "1", "yes", "y"].includes(normalized)) return { ok: true, value: true };
      if (["false", "0", "no", "n"].includes(normalized)) return { ok: true, value: false };
      return { ok: false };
    }
    case "date":
    case "timestamp": {
      const parsed = normalizeCalculationTemporal(type, raw);
      return parsed.ok ? { ok: true, value: parsed.value } : { ok: false };
    }
    case "object":
    case "media":
    case "action_proposal": {
      try {
        const value = JSON.parse(raw) as unknown;
        return isPlainObject(value) ? { ok: true, value } : { ok: false };
      } catch {
        return { ok: false };
      }
    }
    case "object_set": {
      try {
        const value = JSON.parse(raw) as unknown;
        return Array.isArray(value) ? { ok: true, value } : { ok: false };
      } catch {
        return { ok: false };
      }
    }
    case "array":
    case "list":
    case "set":
    case "map":
    case "range": {
      try {
        const value = JSON.parse(raw) as unknown;
        const normalized = normalizePlatformCollectionValue(type, value, schema);
        return normalized.ok ? { ok: true, value: normalized.value } : { ok: false };
      } catch {
        return { ok: false };
      }
    }
    case "void":
      return { ok: true, value: null };
  }
}

function logicInputValueMatchesParameter(
  value: unknown,
  parameter: LogicParameterDefinition
): boolean {
  const type = parameter.type;
  if (type === "void") return value === null;
  if (isPlatformNumericValueType(type)) {
    return matchesPlatformNumericValueType(value, type);
  }
  if (type === "string" || type === "boolean") return typeof value === type;
  if (type === "date" || type === "timestamp") {
    return normalizeCalculationTemporal(type, value).ok;
  }
  if (type === "object_set") return Array.isArray(value);
  if (isPlatformCollectionValueType(type)) {
    return normalizePlatformCollectionValue(type, value, parameter).ok;
  }
  return isPlainObject(value);
}

function collectionSourceCount(
  operation: NonNullable<LogicFunctionDefinition["blocks"][number]["collectionCalculation"]>["definition"]["operation"]
): [number, number] {
  if (operation === "concat" || operation.startsWith("set_")) return [1, 20];
  if (operation === "range_contains") return [2, 2];
  return [1, 1];
}

function collectionSourceTypeAllowed(
  operation: NonNullable<LogicFunctionDefinition["blocks"][number]["collectionCalculation"]>["definition"]["operation"],
  sourceIndex: number,
  type: LogicValueType
): boolean {
  if (operation.startsWith("map_")) return type === "map";
  if (operation === "range_contains") {
    return sourceIndex === 0 ? type === "range" : type !== "void";
  }
  return type === "array" || type === "list" || type === "set";
}

function joinSourceTypeAllowed(parameter: LogicParameterDefinition): boolean {
  if (parameter.type === "object_set") return true;
  return (
    parameter.type === "array"
    || parameter.type === "list"
    || parameter.type === "set"
  ) && (!parameter.elementType || parameter.elementType === "object");
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function searchAroundFilterSupported(expression: PlatformObjectFilterExpression): boolean {
  if (
    expression.kind === "property"
    || expression.kind === "spatial_point"
    || expression.kind === "spatial_shape"
  ) return true;
  if (expression.kind === "not") return searchAroundFilterSupported(expression.clause);
  if (expression.kind === "group") {
    return expression.clauses.every(searchAroundFilterSupported);
  }
  return false;
}
