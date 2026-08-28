import type {
  LogicFunctionDefinition,
  LogicParameterDefinition,
  LogicRunProblem,
  LogicValueType
} from "#shared/logic";
import {
  analyzeCalculationExpression,
  evaluateCalculationTable,
  isPlatformNumericValueType,
  tryParseCalculationExpression,
  validateCalculationAggregationDefinition,
  validateCalculationCollectionDefinition,
  validateCalculationExpression,
  validateCalculationJoinDefinition,
  validateCalculationTextProjectionDefinition,
  validateObjectSetOperationDefinition
} from "#shared";

export function appendDeterministicDefinitionProblems(
  definition: LogicFunctionDefinition,
  blockIndex: number,
  problems: LogicRunProblem[]
): void {
  const block = definition.blocks[blockIndex]!;
    if (block.kind === "create_variable") {
      const configuredModes = [
        block.calculationSource !== undefined ? "calculationSource" : undefined,
        block.calculation ? "calculation" : undefined,
        block.batchCalculation ? "batchCalculation" : undefined,
        block.aggregation ? "aggregation" : undefined,
        block.table ? "table" : undefined,
        block.objectSetOperation ? "objectSetOperation" : undefined,
        block.collectionCalculation ? "collectionCalculation" : undefined,
        block.joinCalculation ? "joinCalculation" : undefined,
        block.textProjection ? "textProjection" : undefined,
        block.semanticSearch ? "semanticSearch" : undefined,
        block.identityResolution ? "identityResolution" : undefined,
        block.governedMutationProposal ? "governedMutationProposal" : undefined
      ].filter((mode): mode is string => Boolean(mode));
      if (configuredModes.length !== 1) {
        problems.push({
          id: `block.${block.id}.computation.conflict`,
          severity: "error",
          code: configuredModes.length
            ? "logic_create_variable_computation_conflict"
            : "logic_create_variable_computation_missing",
          message: `Create variable block ${block.id} must configure exactly one system value-producing mode; found ${configuredModes.join(", ") || "none"}.`,
          blockId: block.id,
          details: { configuredModes }
        });
      }
    }
    if ((block.calculation || block.calculationSource !== undefined) && block.kind !== "create_variable") {
      problems.push({
        id: `block.${block.id}.calculation.kind`,
        severity: "error",
        code: "logic_calculation_requires_create_variable",
        message: `Calculation expression on block ${block.id} requires a Create variable block.`,
        blockId: block.id
      });
    }
    if (block.batchCalculation && block.kind !== "create_variable") {
      problems.push({
        id: `block.${block.id}.batchCalculation.kind`,
        severity: "error",
        code: "logic_batch_calculation_requires_create_variable",
        message: `Batch calculation on block ${block.id} requires a Create variable block.`,
        blockId: block.id
      });
    }
    if (block.aggregation && block.kind !== "create_variable") {
      problems.push({
        id: `block.${block.id}.aggregation.kind`,
        severity: "error",
        code: "logic_aggregation_requires_create_variable",
        message: `Aggregation on block ${block.id} requires a Create variable block.`,
        blockId: block.id
      });
    }
    if (block.table && block.kind !== "create_variable") {
      problems.push({
        id: `block.${block.id}.table.kind`,
        severity: "error",
        code: "logic_table_requires_create_variable",
        message: `Table projection on block ${block.id} requires a Create variable block.`,
        blockId: block.id
      });
    }
    if (block.objectSetOperation && block.kind !== "create_variable") {
      problems.push({
        id: `block.${block.id}.objectSetOperation.kind`,
        severity: "error",
        code: "logic_object_set_operation_requires_create_variable",
        message: `ObjectSet operation on block ${block.id} requires a Create variable block.`,
        blockId: block.id
      });
    }
    if (block.collectionCalculation && block.kind !== "create_variable") {
      problems.push({
        id: `block.${block.id}.collectionCalculation.kind`,
        severity: "error",
        code: "logic_collection_calculation_requires_create_variable",
        message: `Collection calculation on block ${block.id} requires a Create variable block.`,
        blockId: block.id
      });
    }
    if (block.joinCalculation && block.kind !== "create_variable") {
      problems.push({
        id: `block.${block.id}.joinCalculation.kind`,
        severity: "error",
        code: "logic_join_calculation_requires_create_variable",
        message: `Join calculation on block ${block.id} requires a Create variable block.`,
        blockId: block.id
      });
    }
    if (block.textProjection && block.kind !== "create_variable") {
      problems.push({
        id: `block.${block.id}.textProjection.kind`,
        severity: "error",
        code: "logic_text_projection_requires_create_variable",
        message: `Text projection on block ${block.id} requires a Create variable block.`,
        blockId: block.id
      });
    }
    if (block.semanticSearch?.citations) {
      const citations = block.semanticSearch.citations;
      const requiredMappings = [
        citations.documentIdPropertyId,
        citations.chunkIdPropertyId,
        citations.titlePropertyId,
        citations.versionPropertyId,
        citations.sourceUriPropertyId,
        citations.citationLabelPropertyId
      ];
      if (requiredMappings.some((value) => !value?.trim())) {
        problems.push({
          id: `block.${block.id}.semanticSearch.citations.mappings`,
          severity: "error",
          code: "logic_semantic_citation_property_mapping_required",
          message: "Governed semantic search requires all core citation property mappings.",
          blockId: block.id
        });
      }
      if (citations.statusPropertyId?.trim() && !citations.allowedStatusValues?.some((value) => value.trim())) {
        problems.push({
          id: `block.${block.id}.semanticSearch.citations.status`,
          severity: "error",
          code: "logic_semantic_citation_status_values_required",
          message: "A governed citation approval-status mapping requires at least one allowed value.",
          blockId: block.id
        });
      }
      if (citations.sensitivityPropertyId?.trim() && !citations.allowedSensitivityValues?.some((value) => value.trim())) {
        problems.push({
          id: `block.${block.id}.semanticSearch.citations.sensitivity`,
          severity: "error",
          code: "logic_semantic_citation_sensitivity_values_required",
          message: "A governed citation sensitivity mapping requires at least one allowed value.",
          blockId: block.id
        });
      }
    }
    if (block.identityResolution) {
      const configuration = block.identityResolution;
      if (!configuration.objectTypeId.trim() || !definition.ontologyBinding.objectTypeIds.includes(configuration.objectTypeId)) {
        problems.push({
          id: `block.${block.id}.identityResolution.objectType`,
          severity: "error",
          code: "logic_identity_resolution_object_type_unbound",
          message: "Identity resolution requires a configured object type declared by the Function ontology binding.",
          blockId: block.id
        });
      }
      const signalIds = new Set<string>();
      const invalidSignals = configuration.signals.filter((signal) => {
        const duplicate = signalIds.has(signal.id.trim());
        signalIds.add(signal.id.trim());
        return !signal.id.trim()
          || duplicate
          || !signal.sourceRef.trim()
          || !knownLogicValueRef(definition, blockIndex, block.outputKey, signal.sourceRef)
          || !signal.targetPropertyId.trim()
          || !Number.isFinite(signal.weight)
          || signal.weight <= 0
          || signal.weight > 1;
      });
      if (!configuration.signals.length || invalidSignals.length) {
        problems.push({
          id: `block.${block.id}.identityResolution.signals`,
          severity: "error",
          code: "logic_identity_resolution_signals_invalid",
          message: "Identity resolution requires unique, configured signals with weights greater than zero and at most one.",
          blockId: block.id
        });
      }
      if (
        configuration.candidateMinimumScore < 0
        || configuration.candidateMinimumScore > 1
        || configuration.matchedMinimumScore < configuration.candidateMinimumScore
        || configuration.matchedMinimumScore > 1
        || configuration.uniqueMatchMargin < 0
        || configuration.uniqueMatchMargin > 1
        || !Number.isInteger(configuration.minimumMatchedSignals)
        || configuration.minimumMatchedSignals < 1
        || configuration.minimumMatchedSignals > configuration.signals.length
        || !Number.isInteger(configuration.maxCandidates)
        || configuration.maxCandidates < 1
        || configuration.maxCandidates > 25
        || !Number.isInteger(configuration.scanLimit)
        || configuration.scanLimit < 1
        || configuration.scanLimit > 10_000
      ) {
        problems.push({
          id: `block.${block.id}.identityResolution.thresholds`,
          severity: "error",
          code: "logic_identity_resolution_thresholds_invalid",
          message: "Identity resolution thresholds and limits are outside their governed bounds.",
          blockId: block.id
        });
      }
    }
    if (block.governedMutationProposal) {
      const configuration = block.governedMutationProposal;
      if (block.kind !== "create_variable") {
        problems.push({
          id: `block.${block.id}.governedMutationProposal.kind`,
          severity: "error",
          code: "logic_governed_mutation_proposal_requires_create_variable",
          message: "Governed mutation proposals require a Create variable block.",
          blockId: block.id
        });
      }
      const refs = [
        configuration.identityRef,
        configuration.changesRef,
        configuration.evidenceIdRef,
        configuration.evidenceDigestRef,
        configuration.sourceUriRef
      ];
      if (refs.some((ref) => !ref.trim() || !knownLogicValueRef(definition, blockIndex, block.outputKey, ref))) {
        problems.push({
          id: `block.${block.id}.governedMutationProposal.refs`,
          severity: "error",
          code: "logic_governed_mutation_proposal_refs_invalid",
          message: "Governed mutation proposal references must resolve to Function inputs or prior block outputs.",
          blockId: block.id
        });
      }
      const fields = configuration.allowedTargetFieldIds.map((field) => field.trim()).filter(Boolean);
      if (!fields.length || new Set(fields).size !== fields.length) {
        problems.push({
          id: `block.${block.id}.governedMutationProposal.fields`,
          severity: "error",
          code: "logic_governed_mutation_proposal_fields_invalid",
          message: "Governed mutation proposal requires a non-empty, unique target-field allowlist.",
          blockId: block.id
        });
      }
      if (
        !Number.isFinite(configuration.minimumChangeConfidence)
        || configuration.minimumChangeConfidence < 0
        || configuration.minimumChangeConfidence > 1
        || !Number.isInteger(configuration.maximumChanges)
        || configuration.maximumChanges < 1
        || configuration.maximumChanges > 100
      ) {
        problems.push({
          id: `block.${block.id}.governedMutationProposal.limits`,
          severity: "error",
          code: "logic_governed_mutation_proposal_limits_invalid",
          message: "Governed mutation proposal confidence and change-count limits are outside their allowed bounds.",
          blockId: block.id
        });
      }
    }
    if (block.kind === "create_variable" && block.batchCalculation) {
      const configuration = block.batchCalculation;
      const output = block.outputKey
        ? definition.outputs.find((item) => item.id === block.outputKey)
        : undefined;
      if (!block.outputKey) {
        problems.push({
          id: `block.${block.id}.batchCalculation.output`,
          severity: "error",
          code: "logic_calculation_output_missing",
          message: `Batch calculation block ${block.id} must declare an output key.`,
          blockId: block.id
        });
      } else if (output && output.type !== "object") {
        problems.push({
          id: `block.${block.id}.batchCalculation.outputType`,
          severity: "error",
          code: "logic_batch_calculation_output_must_be_object",
          message: `Batch calculation block ${block.id} must target an object output.`,
          blockId: block.id,
          details: { outputId: output.id, outputType: output.type }
        });
      }
      if (!safeCalculationSourceRef(configuration.sourceRef)) {
        problems.push({
          id: `block.${block.id}.batchCalculation.source`,
          severity: "error",
          code: "logic_batch_calculation_source_missing",
          message: `Batch calculation block ${block.id} must declare a safe source reference.`,
          blockId: block.id
        });
      } else if (!knownLogicValueRef(
        definition,
        blockIndex,
        block.outputKey,
        configuration.sourceRef
      )) {
        problems.push({
          id: `block.${block.id}.batchCalculation.source.unknown`,
          severity: "error",
          code: "logic_batch_calculation_source_unknown",
          message: `Batch calculation source ${configuration.sourceRef} must reference a declared input or prior block output.`,
          blockId: block.id,
          details: { sourceRef: configuration.sourceRef }
        });
      }
      if (!safeCalculationSourceRef(configuration.identityPath)) {
        problems.push({
          id: `block.${block.id}.batchCalculation.identityPath`,
          severity: "error",
          code: "logic_batch_calculation_identity_path_invalid",
          message: `Batch calculation block ${block.id} must declare a safe identity path.`,
          blockId: block.id,
          details: { identityPath: configuration.identityPath }
        });
      }
      const expressions = [
        configuration.calculationSource !== undefined ? "calculationSource" : undefined,
        configuration.calculation ? "calculation" : undefined
      ].filter(Boolean);
      if (expressions.length !== 1) {
        problems.push({
          id: `block.${block.id}.batchCalculation.expression`,
          severity: "error",
          code: "logic_batch_calculation_expression_invalid",
          message: `Batch calculation block ${block.id} must configure exactly one expression representation.`,
          blockId: block.id,
          details: { configuredExpressions: expressions }
        });
      } else if (configuration.calculationSource !== undefined) {
        const parsed = tryParseCalculationExpression(configuration.calculationSource);
        if (!parsed.ok) {
          problems.push({
            id: `block.${block.id}.batchCalculation.sourceExpression`,
            severity: "error",
            code: "logic_calculation_parse_error",
            message: `Batch calculation expression on block ${block.id} is invalid at offset ${parsed.offset}: ${parsed.error}`,
            blockId: block.id
          });
        } else {
          appendBatchCalculationDefinitionProblems(problems, block.id, parsed.expression);
        }
      } else if (configuration.calculation) {
        appendBatchCalculationDefinitionProblems(problems, block.id, configuration.calculation);
      }
    }
    if (block.kind === "create_variable" && block.aggregation) {
      const output = block.outputKey
        ? definition.outputs.find((item) => item.id === block.outputKey)
        : undefined;
      if (!block.outputKey) {
        problems.push({
          id: `block.${block.id}.aggregation.output`,
          severity: "error",
          code: "logic_calculation_output_missing",
          message: `Aggregation block ${block.id} must declare an output key.`,
          blockId: block.id
        });
      }
      const aggregationOutputType = block.aggregation.definition.dimensions.length === 0
        ? aggregationScalarOutputType(block.aggregation.definition)
        : "object";
      if (output && output.type !== aggregationOutputType) {
        problems.push({
          id: `block.${block.id}.aggregation.outputType`,
          severity: "error",
          code: aggregationOutputType === "number"
            ? "logic_aggregation_output_must_be_number"
            : aggregationOutputType === "object"
              ? "logic_aggregation_output_must_be_object"
              : "logic_aggregation_output_type_mismatch",
          message: `Aggregation block ${block.id} with ${block.aggregation.definition.dimensions.length} dimensions must target a ${aggregationOutputType} output.`,
          blockId: block.id,
          details: { outputId: output.id, outputType: output.type }
        });
      }
      if (!safeCalculationSourceRef(block.aggregation.sourceRef)) {
        problems.push({
          id: `block.${block.id}.aggregation.source`,
          severity: "error",
          code: "logic_aggregation_source_missing",
          message: `Aggregation block ${block.id} must declare a safe source reference.`,
          blockId: block.id
        });
      } else if (!knownLogicValueRef(
        definition,
        blockIndex,
        block.outputKey,
        block.aggregation.sourceRef
      )) {
        problems.push({
          id: `block.${block.id}.aggregation.source.unknown`,
          severity: "error",
          code: "logic_aggregation_source_unknown",
          message: `Aggregation source ${block.aggregation.sourceRef} must reference a declared input or prior block output.`,
          blockId: block.id,
          details: { sourceRef: block.aggregation.sourceRef }
        });
      }
      const aggregationProblems = validateCalculationAggregationDefinition(
        block.aggregation.definition
      );
      if (aggregationProblems.length > 0) {
        aggregationProblems.forEach((entry, index) => {
          problems.push({
            id: `block.${block.id}.aggregation.definition.${index}`,
            severity: "error",
            code: entry.code,
            message: `${entry.message} (${entry.expressionPath})`,
            blockId: block.id
          });
        });
      }
    }
    if (block.kind === "create_variable" && block.table) {
      const output = block.outputKey
        ? definition.outputs.find((item) => item.id === block.outputKey)
        : undefined;
      if (!block.outputKey) {
        problems.push({
          id: `block.${block.id}.table.output`,
          severity: "error",
          code: "logic_calculation_output_missing",
          message: `Table projection block ${block.id} must declare an output key.`,
          blockId: block.id
        });
      }
      if (output && output.type !== "object_set") {
        problems.push({
          id: `block.${block.id}.table.outputType`,
          severity: "error",
          code: "logic_table_output_must_be_object_set",
          message: `Table projection block ${block.id} must target an object_set output.`,
          blockId: block.id,
          details: { outputId: output.id, outputType: output.type }
        });
      }
      if (!safeCalculationSourceRef(block.table.sourceRef)) {
        problems.push({
          id: `block.${block.id}.table.source`,
          severity: "error",
          code: "logic_table_source_missing",
          message: `Table projection block ${block.id} must declare a safe source reference.`,
          blockId: block.id
        });
      } else if (!knownLogicValueRef(
        definition,
        blockIndex,
        block.outputKey,
        block.table.sourceRef
      )) {
        problems.push({
          id: `block.${block.id}.table.source.unknown`,
          severity: "error",
          code: "logic_table_source_unknown",
          message: `Table source ${block.table.sourceRef} must reference a declared input or prior block output.`,
          blockId: block.id,
          details: { sourceRef: block.table.sourceRef }
        });
      }
      const tableValidation = evaluateCalculationTable(block.table.definition, []);
      if (!tableValidation.ok) {
        tableValidation.problems.forEach((entry, index) => {
          problems.push({
            id: `block.${block.id}.table.definition.${index}`,
            severity: "error",
            code: entry.code,
            message: `${entry.message} (${entry.expressionPath})`,
            blockId: block.id
          });
        });
      }
    }
    if (block.kind === "create_variable" && block.objectSetOperation) {
      const configuration = block.objectSetOperation;
      const output = block.outputKey
        ? definition.outputs.find((item) => item.id === block.outputKey)
        : undefined;
      if (!block.outputKey) {
        problems.push({
          id: `block.${block.id}.objectSetOperation.output`,
          severity: "error",
          code: "logic_calculation_output_missing",
          message: `ObjectSet operation block ${block.id} must declare an output key.`,
          blockId: block.id
        });
      }
      if (output && output.type !== "object_set") {
        problems.push({
          id: `block.${block.id}.objectSetOperation.outputType`,
          severity: "error",
          code: "logic_object_set_operation_output_must_be_object_set",
          message: `ObjectSet operation block ${block.id} must target an object_set output.`,
          blockId: block.id,
          details: { outputId: output.id, outputType: output.type }
        });
      }
      if (
        !Array.isArray(configuration.sourceRefs)
        || configuration.sourceRefs.length < 2
        || configuration.sourceRefs.length > 20
      ) {
        problems.push({
          id: `block.${block.id}.objectSetOperation.sources`,
          severity: "error",
          code: "logic_object_set_operation_sources_invalid",
          message: `ObjectSet operation block ${block.id} requires between 2 and 20 source references.`,
          blockId: block.id
        });
      } else {
        const knownTypes = new Set<string>();
        configuration.sourceRefs.forEach((sourceRef, sourceIndex) => {
          if (
            !safeCalculationSourceRef(sourceRef)
            || !knownLogicValueRef(definition, blockIndex, block.outputKey, sourceRef)
          ) {
            problems.push({
              id: `block.${block.id}.objectSetOperation.source.${sourceIndex}`,
              severity: "error",
              code: "logic_object_set_operation_source_unknown",
              message: `ObjectSet source ${sourceRef} must reference a declared input or prior block output.`,
              blockId: block.id,
              details: { sourceRef }
            });
            return;
          }
          const sourceParameter = logicParameterForValueRef(definition, sourceRef);
          if (sourceParameter && sourceParameter.type !== "object_set") {
            problems.push({
              id: `block.${block.id}.objectSetOperation.sourceType.${sourceIndex}`,
              severity: "error",
              code: "logic_object_set_operation_source_must_be_object_set",
              message: `ObjectSet source ${sourceRef} must have object_set type.`,
              blockId: block.id,
              details: { sourceRef, sourceType: sourceParameter.type }
            });
          }
          if (sourceParameter?.objectTypeId) knownTypes.add(sourceParameter.objectTypeId);
        });
        if (knownTypes.size > 1) {
          problems.push({
            id: `block.${block.id}.objectSetOperation.objectType`,
            severity: "error",
            code: "logic_object_set_operation_type_mismatch",
            message: `ObjectSet operation block ${block.id} cannot combine different declared object types.`,
            blockId: block.id,
            details: { objectTypeIds: [...knownTypes].sort() }
          });
        }
        if (output?.objectTypeId && knownTypes.size === 1 && !knownTypes.has(output.objectTypeId)) {
          problems.push({
            id: `block.${block.id}.objectSetOperation.outputObjectType`,
            severity: "error",
            code: "logic_object_set_operation_type_mismatch",
            message: `ObjectSet output ${output.id} must preserve the source object type.`,
            blockId: block.id,
            details: { outputObjectTypeId: output.objectTypeId, sourceObjectTypeId: [...knownTypes][0] }
          });
        }
      }
      validateObjectSetOperationDefinition(configuration.definition).forEach((entry, index) => {
        problems.push({
          id: `block.${block.id}.objectSetOperation.definition.${index}`,
          severity: "error",
          code: entry.code,
          message: `${entry.message} (${entry.expressionPath})`,
          blockId: block.id
        });
      });
    }
    if (block.kind === "create_variable" && block.collectionCalculation) {
      const configuration = block.collectionCalculation;
      const output = block.outputKey
        ? definition.outputs.find((item) => item.id === block.outputKey)
        : undefined;
      if (!block.outputKey) {
        problems.push({
          id: `block.${block.id}.collectionCalculation.output`,
          severity: "error",
          code: "logic_calculation_output_missing",
          message: `Collection calculation block ${block.id} must declare an output key.`,
          blockId: block.id
        });
      } else if (output && output.type !== configuration.definition.outputType) {
        problems.push({
          id: `block.${block.id}.collectionCalculation.outputType`,
          severity: "error",
          code: "logic_collection_calculation_output_type_mismatch",
          message: `Collection calculation block ${block.id} must target a ${configuration.definition.outputType} output.`,
          blockId: block.id,
          details: { outputId: output.id, outputType: output.type }
        });
      }
      if (output && output.type === configuration.definition.outputType) {
        const schemaPairs = [
          ["elementType", output.elementType, configuration.definition.elementType],
          ["mapValueType", output.mapValueType, configuration.definition.mapValueType],
          ["rangeValueType", output.rangeValueType, configuration.definition.rangeValueType]
        ] as const;
        for (const [schemaKey, outputValue, definitionValue] of schemaPairs) {
          if (outputValue && definitionValue && outputValue !== definitionValue) {
            problems.push({
              id: `block.${block.id}.collectionCalculation.${schemaKey}`,
              severity: "error",
              code: "logic_collection_calculation_schema_mismatch",
              message: `Collection calculation ${schemaKey} must match its declared output.`,
              blockId: block.id,
              details: { outputValue, definitionValue }
            });
          }
        }
      }
      const [minimumSources, maximumSources] = collectionSourceCount(
        configuration.definition.operation
      );
      if (
        !Array.isArray(configuration.sourceRefs)
        || configuration.sourceRefs.length < minimumSources
        || configuration.sourceRefs.length > maximumSources
      ) {
        problems.push({
          id: `block.${block.id}.collectionCalculation.sources`,
          severity: "error",
          code: "logic_collection_calculation_sources_invalid",
          message: `Collection calculation ${configuration.definition.operation} requires between ${minimumSources} and ${maximumSources} source references.`,
          blockId: block.id
        });
      } else {
        configuration.sourceRefs.forEach((sourceRef, sourceIndex) => {
          if (
            !safeCalculationSourceRef(sourceRef)
            || !knownLogicValueRef(definition, blockIndex, block.outputKey, sourceRef)
          ) {
            problems.push({
              id: `block.${block.id}.collectionCalculation.source.${sourceIndex}`,
              severity: "error",
              code: "logic_collection_calculation_source_unknown",
              message: `Collection source ${sourceRef} must reference a declared input or prior block output.`,
              blockId: block.id,
              details: { sourceRef }
            });
            return;
          }
          const source = logicParameterForValueRef(definition, sourceRef);
          if (source && !collectionSourceTypeAllowed(
            configuration.definition.operation,
            sourceIndex,
            source.type
          )) {
            problems.push({
              id: `block.${block.id}.collectionCalculation.sourceType.${sourceIndex}`,
              severity: "error",
              code: "logic_collection_calculation_source_type_mismatch",
              message: `Collection source ${sourceRef} has incompatible type ${source.type}.`,
              blockId: block.id,
              details: { sourceRef, sourceType: source.type }
            });
          }
          if (
            source
            && configuration.definition.operation === "range_contains"
            && sourceIndex === 0
            && source.rangeValueType
            && source.rangeValueType !== configuration.definition.rangeValueType
          ) {
            problems.push({
              id: `block.${block.id}.collectionCalculation.rangeType`,
              severity: "error",
              code: "logic_collection_calculation_schema_mismatch",
              message: `Range source ${sourceRef} must match the configured range value type.`,
              blockId: block.id
            });
          }
        });
      }
      validateCalculationCollectionDefinition(configuration.definition).forEach((entry, index) => {
        problems.push({
          id: `block.${block.id}.collectionCalculation.definition.${index}`,
          severity: "error",
          code: entry.code,
          message: `${entry.message} (${entry.expressionPath})`,
          blockId: block.id
        });
      });
    }
    if (block.kind === "create_variable" && block.joinCalculation) {
      const configuration = block.joinCalculation;
      const output = block.outputKey
        ? definition.outputs.find((item) => item.id === block.outputKey)
        : undefined;
      if (!block.outputKey) {
        problems.push({
          id: `block.${block.id}.joinCalculation.output`,
          severity: "error",
          code: "logic_calculation_output_missing",
          message: `Join calculation block ${block.id} must declare an output key.`,
          blockId: block.id
        });
      } else if (!output || output.type !== "list" || (output.elementType && output.elementType !== "object")) {
        problems.push({
          id: `block.${block.id}.joinCalculation.outputType`,
          severity: "error",
          code: "logic_join_calculation_output_must_be_object_list",
          message: `Join calculation block ${block.id} must target a list output with object elements.`,
          blockId: block.id,
          details: { outputId: output?.id, outputType: output?.type, elementType: output?.elementType }
        });
      }
      const sourceRefs = [
        ["left", configuration.leftSourceRef],
        ["right", configuration.rightSourceRef]
      ] as const;
      for (const [side, sourceRef] of sourceRefs) {
        if (
          !safeCalculationSourceRef(sourceRef)
          || !knownLogicValueRef(definition, blockIndex, block.outputKey, sourceRef)
        ) {
          problems.push({
            id: `block.${block.id}.joinCalculation.${side}Source`,
            severity: "error",
            code: "logic_join_calculation_source_unknown",
            message: `Join ${side} source ${sourceRef} must reference a declared input or prior block output.`,
            blockId: block.id,
            details: { side, sourceRef }
          });
          continue;
        }
        const source = logicParameterForValueRef(definition, sourceRef);
        if (source && !joinSourceTypeAllowed(source)) {
          problems.push({
            id: `block.${block.id}.joinCalculation.${side}SourceType`,
            severity: "error",
            code: "logic_join_calculation_source_must_be_object_collection",
            message: `Join ${side} source ${sourceRef} must be an object collection.`,
            blockId: block.id,
            details: { side, sourceRef, sourceType: source.type, elementType: source.elementType }
          });
        }
      }
      validateCalculationJoinDefinition(configuration.definition).forEach((entry, index) => {
        problems.push({
          id: `block.${block.id}.joinCalculation.definition.${index}`,
          severity: "error",
          code: entry.code,
          message: `${entry.message} (${entry.expressionPath})`,
          blockId: block.id
        });
      });
    }
    if (block.kind === "create_variable" && block.textProjection) {
      const configuration = block.textProjection;
      const output = block.outputKey
        ? definition.outputs.find((item) => item.id === block.outputKey)
        : undefined;
      if (!block.outputKey) {
        problems.push({
          id: `block.${block.id}.textProjection.output`,
          severity: "error",
          code: "logic_calculation_output_missing",
          message: `Text projection block ${block.id} must declare an output key.`,
          blockId: block.id
        });
      } else if (output && output.type !== "string") {
        problems.push({
          id: `block.${block.id}.textProjection.outputType`,
          severity: "error",
          code: "logic_text_projection_output_must_be_string",
          message: `Text projection block ${block.id} must target a string output.`,
          blockId: block.id,
          details: { outputId: output.id, outputType: output.type }
        });
      }
      if (!safeCalculationSourceRef(configuration.sourceRef)) {
        problems.push({
          id: `block.${block.id}.textProjection.source`,
          severity: "error",
          code: "logic_text_projection_source_invalid",
          message: `Text projection block ${block.id} must declare a safe source reference.`,
          blockId: block.id
        });
      } else if (!knownLogicValueRef(
        definition,
        blockIndex,
        block.outputKey,
        configuration.sourceRef
      )) {
        problems.push({
          id: `block.${block.id}.textProjection.source.unknown`,
          severity: "error",
          code: "logic_text_projection_source_unknown",
          message: `Text projection source ${configuration.sourceRef} must reference a declared input or prior block output.`,
          blockId: block.id,
          details: { sourceRef: configuration.sourceRef }
        });
      }
      validateCalculationTextProjectionDefinition(configuration.definition).forEach((entry, index) => {
        problems.push({
          id: `block.${block.id}.textProjection.definition.${index}`,
          severity: "error",
          code: entry.code,
          message: `${entry.message} (${entry.expressionPath})`,
          blockId: block.id
        });
      });
    }
    if (block.kind === "create_variable" && (block.calculation || block.calculationSource !== undefined) && !block.outputKey) {
      problems.push({
        id: `block.${block.id}.calculation.output`,
        severity: "error",
        code: "logic_calculation_output_missing",
        message: `Calculation block ${block.id} must declare an output key.`,
        blockId: block.id
      });
    }
    if (block.kind === "create_variable" && block.calculationSource !== undefined) {
      const parsed = tryParseCalculationExpression(block.calculationSource);
      if (!parsed.ok) {
        problems.push({
          id: `block.${block.id}.calculation.source`,
          severity: "error",
          code: "logic_calculation_parse_error",
          message: `Calculation expression on block ${block.id} is invalid at offset ${parsed.offset}: ${parsed.error}`,
          blockId: block.id
        });
      } else {
        appendCalculationDefinitionProblems(
          problems,
          block.id,
          parsed.expression,
          definition.outputs.find((output) => output.id === block.outputKey)?.type
        );
      }
    } else if (block.kind === "create_variable" && block.calculation) {
      appendCalculationDefinitionProblems(
        problems,
        block.id,
        block.calculation,
        definition.outputs.find((output) => output.id === block.outputKey)?.type
      );
    }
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
