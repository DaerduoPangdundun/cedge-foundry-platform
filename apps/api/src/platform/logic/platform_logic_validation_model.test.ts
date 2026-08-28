import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicFunctionDefinition } from "#shared/logic";
import {
  logicDefinitionProblems,
  logicInputFromDrafts,
  logicRunInputProblems,
  parseLogicDraftInputValue
} from "./platform_logic_validation_model.js";

describe("platform logic validation model", () => {
  it("parses draft inputs by declared value type", () => {
    assert.deepEqual(parseLogicDraftInputValue("number", "42"), { ok: true, value: 42 });
    assert.deepEqual(parseLogicDraftInputValue("integer", "42"), { ok: true, value: 42 });
    assert.deepEqual(parseLogicDraftInputValue("short", "32768"), { ok: false });
    assert.deepEqual(parseLogicDraftInputValue("long", "9007199254740992"), { ok: false });
    assert.deepEqual(parseLogicDraftInputValue("float", "3.5e38"), { ok: false });
    assert.deepEqual(parseLogicDraftInputValue("double", "3.5e38"), {
      ok: true,
      value: 3.5e38
    });
    assert.deepEqual(parseLogicDraftInputValue("boolean", "yes"), { ok: true, value: true });
    assert.deepEqual(parseLogicDraftInputValue("boolean", "no"), { ok: true, value: false });
    assert.deepEqual(parseLogicDraftInputValue("date", "2026-07-27"), {
      ok: true,
      value: "2026-07-27"
    });
    assert.deepEqual(parseLogicDraftInputValue("timestamp", "2026-07-27T16:00:00+08:00"), {
      ok: true,
      value: "2026-07-27T08:00:00.000Z"
    });
    assert.deepEqual(parseLogicDraftInputValue("object", "{\"ok\":true}"), { ok: true, value: { ok: true } });
    assert.deepEqual(parseLogicDraftInputValue("object_set", "[{\"id\":\"a\"}]"), { ok: true, value: [{ id: "a" }] });
    assert.deepEqual(parseLogicDraftInputValue("list", "[3,2,1]", {
      elementType: "integer"
    }), { ok: true, value: [3, 2, 1] });
    assert.deepEqual(parseLogicDraftInputValue("set", "[1,1,2]", {
      elementType: "integer"
    }), { ok: true, value: [1, 2] });
    assert.deepEqual(parseLogicDraftInputValue("range", "{\"min\":\"2026-07-27\"}", {
      rangeValueType: "date"
    }), { ok: true, value: { min: "2026-07-27" } });
    assert.deepEqual(parseLogicDraftInputValue("action_proposal", "{\"proposed\":true}"), { ok: true, value: { proposed: true } });
    assert.deepEqual(parseLogicDraftInputValue("void", "ignored"), { ok: true, value: null });
    assert.deepEqual(parseLogicDraftInputValue("number", "nan"), { ok: false });
    assert.deepEqual(parseLogicDraftInputValue("date", "07/27/2026"), { ok: false });
    assert.deepEqual(parseLogicDraftInputValue("timestamp", "2026-07-27T08:00:00"), { ok: false });
    assert.deepEqual(parseLogicDraftInputValue("object", "[]"), { ok: false });
    assert.deepEqual(parseLogicDraftInputValue("object_set", "{}"), { ok: false });
    assert.deepEqual(parseLogicDraftInputValue("list", "[1,\"two\"]", {
      elementType: "integer"
    }), { ok: false });
  });

  it("builds draft input records only from parseable draft values", () => {
    const input = logicInputFromDrafts(logicFunction(), {
      query: "bearing",
      limit: "3",
      includeArchived: "false",
      filters: "{\"plant\":\"A\"}",
      targets: "not-json"
    });

    assert.deepEqual(input, {
      query: "bearing",
      limit: 3,
      includeArchived: false,
      filters: { plant: "A" }
    });

    assert.deepEqual(logicInputFromDrafts(logicFunction(), undefined), {});
  });

  it("reports required input and definition problems without service dependencies", () => {
    assert.deepEqual(logicRunInputProblems(logicFunction(), {
      query: "",
      limit: 2,
      includeArchived: false,
      filters: {}
    }).map((problem) => problem.code), ["required_input_missing"]);

    assert.deepEqual(logicDefinitionProblems({
      ...logicFunction(),
      blocks: [],
      outputs: []
    }).map((problem) => [problem.severity, problem.code]), [
      ["warning", "logic_has_no_blocks"],
      ["info", "logic_has_no_outputs"]
    ]);
  });

  it("requires an explicit project binding for project-scoped execution", () => {
    const unbound = logicFunction();
    unbound.execution.scope = "project_scoped";
    assert.equal(
      logicDefinitionProblems(unbound).some((problem) => problem.code === "logic_project_scoped_execution_binding_required"),
      true
    );

    const bound = {
      ...unbound,
      projectBinding: { projectId: "project-one", resourceId: "logic-one" }
    };
    assert.equal(
      logicDefinitionProblems(bound).some((problem) => problem.code === "logic_project_scoped_execution_binding_required"),
      false
    );
  });

  it("rejects unknown execution scopes from untyped persisted definitions", () => {
    const definition = logicFunction();
    (definition.execution as { scope?: string }).scope = "organization_scoped";
    assert.equal(
      logicDefinitionProblems(definition).some((problem) => problem.code === "logic_execution_scope_invalid"),
      true
    );
  });

  it("fails closed when Function run inputs contradict declared types", () => {
    const definition = logicFunction();
    definition.inputs.push(
      { id: "serviceDate", label: "Service date", type: "date", required: false },
      { id: "observedAt", label: "Observed at", type: "timestamp", required: false }
    );
    assert.deepEqual(logicRunInputProblems(definition, {
      query: "bearing",
      limit: "2",
      includeArchived: "false",
      filters: [],
      targets: {},
      serviceDate: "07/27/2026",
      observedAt: "2026-07-27T08:00:00"
    }).map((problem) => problem.code), [
      "logic_input_type_mismatch",
      "logic_input_type_mismatch",
      "logic_input_type_mismatch",
      "logic_input_type_mismatch",
      "logic_input_type_mismatch",
      "logic_input_type_mismatch"
    ]);
  });

  it("validates Create variable formula source without evaluating code", () => {
    const definition = logicFunction();
    definition.outputs = [{ id: "result", label: "Result", type: "number", required: true }];
    definition.blocks = [{
      id: "variable",
      kind: "create_variable",
      label: "Variable",
      outputKey: "result",
      calculationSource: "clamp(input.speed + 2, 0, 30)"
    }];
    assert.deepEqual(logicDefinitionProblems(definition), []);

    definition.blocks[0] = {
      ...definition.blocks[0]!,
      calculationSource: "clamp(input.speed,"
    };
    assert.equal(logicDefinitionProblems(definition)[0]?.code, "logic_calculation_parse_error");
  });

  it("rejects structurally invalid calculation ASTs and formula arity before execution", () => {
    const definition = logicFunction();
    definition.outputs = [{ id: "result", label: "Result", type: "number", required: true }];
    definition.blocks = [{
      id: "variable",
      kind: "create_variable",
      label: "Variable",
      outputKey: "result",
      calculation: {
        kind: "operator",
        operator: "clamp",
        args: [{ kind: "input", path: "__proto__.speed" }]
      }
    }];
    assert.deepEqual(
      logicDefinitionProblems(definition).map((problem) => problem.code),
      ["calculation_invalid_arity", "calculation_invalid_path"]
    );

    definition.blocks[0] = {
      ...definition.blocks[0]!,
      calculation: undefined,
      calculationSource: "clamp(input.speed)"
    };
    assert.equal(logicDefinitionProblems(definition)[0]?.code, "calculation_invalid_arity");
  });

  it("validates deterministic aggregation definitions before execution", () => {
    const definition = logicFunction();
    definition.outputs = [{ id: "result", label: "Result", type: "object", required: true }];
    definition.blocks = [{
      id: "aggregate",
      kind: "create_variable",
      label: "Aggregate",
      outputKey: "result",
      aggregation: {
        sourceRef: "targets",
        definition: {
          id: "count-by-category",
          dimensions: [{ id: "category", path: "category" }],
          reducer: "count"
        }
      }
    }];
    assert.deepEqual(logicDefinitionProblems(definition), []);

    definition.blocks[0] = {
      ...definition.blocks[0]!,
      aggregation: {
        sourceRef: "",
        definition: {
          id: "invalid",
          dimensions: [{ id: "category", path: "__proto__.category" }],
          reducer: "count"
        }
      }
    };
    assert.deepEqual(
      logicDefinitionProblems(definition).map((problem) => problem.code),
      ["logic_aggregation_source_missing", "calculation_invalid_definition"]
    );

    definition.outputs = [{ id: "result", label: "Result", type: "number", required: true }];
    definition.blocks[0] = {
      ...definition.blocks[0]!,
      aggregation: {
        sourceRef: "targets",
        definition: {
          id: "count-by-category",
          dimensions: [{ id: "category", path: "category" }],
          reducer: "count"
        }
      }
    };
    assert.deepEqual(
      logicDefinitionProblems(definition).map((problem) => problem.code),
      ["logic_aggregation_output_must_be_object"]
    );

    definition.blocks[0] = {
      ...definition.blocks[0]!,
      aggregation: {
        sourceRef: "targets",
        definition: {
          id: "distinct-categories",
          dimensions: [],
          reducer: "cardinality",
          valuePath: "category"
        }
      }
    };
    assert.deepEqual(logicDefinitionProblems(definition), []);

    definition.outputs = [{ id: "result", label: "Result", type: "object", required: true }];
    assert.deepEqual(
      logicDefinitionProblems(definition).map((problem) => problem.code),
      ["logic_aggregation_output_must_be_number"]
    );
  });

  it("validates deterministic table projections before execution", () => {
    const definition = logicFunction();
    definition.outputs = [{ id: "result", label: "Result", type: "object_set", required: true }];
    definition.blocks = [{
      id: "table",
      kind: "create_variable",
      label: "Table",
      outputKey: "result",
      table: {
        sourceRef: "targets",
        definition: {
          id: "projection",
          fields: [{ id: "name", expression: { kind: "input", path: "row.name" } }]
        }
      }
    }];
    assert.deepEqual(logicDefinitionProblems(definition), []);

    definition.blocks[0] = {
      ...definition.blocks[0]!,
      table: {
        sourceRef: "",
        definition: {
          id: "invalid",
          fields: [{ id: "__proto__", expression: { kind: "input", path: "row.name" } }]
        }
      }
    };
    assert.deepEqual(
      logicDefinitionProblems(definition).map((problem) => problem.code),
      ["logic_table_source_missing", "calculation_invalid_definition"]
    );

    definition.outputs = [{ id: "result", label: "Result", type: "object", required: true }];
    definition.blocks[0] = {
      ...definition.blocks[0]!,
      table: {
        sourceRef: "targets",
        definition: {
          id: "projection",
          fields: [{ id: "name", expression: { kind: "input", path: "row.name" } }]
        }
      }
    };
    assert.deepEqual(
      logicDefinitionProblems(definition).map((problem) => problem.code),
      ["logic_table_output_must_be_object_set"]
    );
  });

  it("validates same-type Ontology ObjectSet operations before execution", () => {
    const definition = logicFunction();
    definition.inputs = [
      {
        id: "left",
        label: "Left",
        type: "object_set",
        objectTypeId: "Asset",
        required: true
      },
      {
        id: "right",
        label: "Right",
        type: "object_set",
        objectTypeId: "Asset",
        required: true
      }
    ];
    definition.outputs = [{
      id: "result",
      label: "Result",
      type: "object_set",
      objectTypeId: "Asset",
      required: true
    }];
    definition.blocks = [{
      id: "intersect",
      kind: "create_variable",
      label: "Intersect",
      outputKey: "result",
      objectSetOperation: {
        sourceRefs: ["left", "right"],
        definition: {
          id: "asset-intersection",
          operation: "intersect",
          identityPath: "objectId",
          objectTypePath: "objectTypeId"
        }
      }
    }];
    assert.deepEqual(logicDefinitionProblems(definition), []);

    definition.inputs[1]!.objectTypeId = "Vehicle";
    definition.outputs[0]!.objectTypeId = "Vehicle";
    assert.deepEqual(
      logicDefinitionProblems(definition).map((problem) => problem.code),
      ["logic_object_set_operation_type_mismatch"]
    );

    definition.inputs[1]!.objectTypeId = "Asset";
    definition.outputs[0]!.type = "number";
    definition.outputs[0]!.objectTypeId = "Asset";
    assert.deepEqual(
      logicDefinitionProblems(definition).map((problem) => problem.code),
      ["logic_object_set_operation_output_must_be_object_set"]
    );
  });

  it("validates identity-keyed batch calculations for Map-compatible Functions", () => {
    const definition = logicFunction();
    definition.outputs = [{ id: "result", label: "Result", type: "object", required: true }];
    definition.blocks = [{
      id: "batch",
      kind: "create_variable",
      label: "Batch",
      outputKey: "result",
      batchCalculation: {
        sourceRef: "targets",
        identityPath: "objectId",
        calculationSource: "item.properties.speed + 1"
      }
    }];
    assert.deepEqual(logicDefinitionProblems(definition), []);

    definition.outputs = [{ id: "result", label: "Result", type: "number", required: true }];
    assert.deepEqual(
      logicDefinitionProblems(definition).map((problem) => problem.code),
      ["logic_batch_calculation_output_must_be_object"]
    );

    definition.outputs = [{ id: "result", label: "Result", type: "object", required: true }];
    definition.blocks[0] = {
      ...definition.blocks[0]!,
      batchCalculation: {
        sourceRef: "targets",
        identityPath: "__proto__.id",
        calculationSource: "item.properties.active == true"
      }
    };
    assert.deepEqual(
      logicDefinitionProblems(definition).map((problem) => problem.code),
      [
        "logic_batch_calculation_identity_path_invalid",
        "logic_batch_calculation_value_type_mismatch"
      ]
    );
  });

  it("rejects ambiguous Create variable value-producing modes", () => {
    const definition = logicFunction();
    definition.outputs = [{ id: "result", label: "Result", type: "number", required: true }];
    definition.blocks = [{
      id: "ambiguous",
      kind: "create_variable",
      label: "Ambiguous",
      outputKey: "result",
      calculationSource: "input.limit + 1",
      calculation: {
        kind: "operator",
        operator: "add",
        args: [
          { kind: "input", path: "input.limit" },
          { kind: "literal", value: 1 }
        ]
      }
    }];

    assert.deepEqual(
      logicDefinitionProblems(definition).map((problem) => problem.code),
      ["logic_create_variable_computation_conflict"]
    );

    definition.outputs = [{ id: "result", label: "Result", type: "object", required: true }];
    definition.blocks[0] = {
      id: "ambiguous",
      kind: "create_variable",
      label: "Ambiguous",
      outputKey: "result",
      aggregation: {
        sourceRef: "targets",
        definition: {
          id: "count-by-category",
          dimensions: [{ id: "category", path: "category" }],
          reducer: "count"
        }
      },
      semanticSearch: {
        queryRef: "query",
        objectSetId: "documents",
        propertyId: "content"
      }
    };
    assert.deepEqual(
      logicDefinitionProblems(definition).map((problem) => problem.code),
      ["logic_create_variable_computation_conflict"]
    );
  });

  it("rejects incomplete governed semantic citation mappings before publication", () => {
    const definition = logicFunction();
    definition.outputs = [{ id: "result", label: "Result", type: "object", required: true }];
    definition.blocks = [{
      id: "governed-search",
      kind: "create_variable",
      label: "Governed search",
      outputKey: "result",
      semanticSearch: {
        queryRef: "query",
        objectSetId: "documents",
        propertyId: "content",
        citations: {
          documentIdPropertyId: "documentId",
          chunkIdPropertyId: "",
          titlePropertyId: "title",
          versionPropertyId: "version",
          sourceUriPropertyId: "sourceUri",
          citationLabelPropertyId: "citationLabel",
          statusPropertyId: "status",
          allowedStatusValues: [],
          sensitivityPropertyId: "sensitivity",
          allowedSensitivityValues: []
        }
      }
    }];

    assert.deepEqual(
      logicDefinitionProblems(definition).map((problem) => problem.code),
      [
        "logic_semantic_citation_property_mapping_required",
        "logic_semantic_citation_status_values_required",
        "logic_semantic_citation_sensitivity_values_required"
      ]
    );
  });

  it("rejects unbound or unsafe identity resolution configuration", () => {
    const definition = logicFunction();
    definition.inputs.push({ id: "senderEmail", label: "Sender email", type: "string", required: false });
    definition.outputs = [{ id: "result", label: "Result", type: "object", required: true }];
    definition.blocks = [{
      id: "identity",
      kind: "create_variable",
      label: "Identity",
      outputKey: "result",
      identityResolution: {
        objectTypeId: "UnboundFamily",
        signals: [
          {
            id: "email",
            sourceRef: "missingInput",
            targetPropertyId: "email",
            normalizer: "email",
            weight: 2
          },
          {
            id: "email",
            sourceRef: "senderEmail",
            targetPropertyId: "otherEmail",
            normalizer: "email",
            weight: 0.5
          }
        ],
        candidateMinimumScore: 0.9,
        matchedMinimumScore: 0.8,
        uniqueMatchMargin: -1,
        minimumMatchedSignals: 0,
        maxCandidates: 0,
        scanLimit: 0
      }
    }];

    assert.deepEqual(
      logicDefinitionProblems(definition).map((problem) => problem.code),
      [
        "logic_identity_resolution_object_type_unbound",
        "logic_identity_resolution_signals_invalid",
        "logic_identity_resolution_thresholds_invalid"
      ]
    );
  });

  it("requires deterministic calculation references to resolve exactly", () => {
    const definition = logicFunction();
    definition.outputs = [{ id: "result", label: "Result", type: "number", required: true }];
    definition.blocks = [{
      id: "calculation",
      kind: "create_variable",
      label: "Calculation",
      outputKey: "result",
      inputBindings: { value: "limti" },
      calculationSource: "bindings.value + 1"
    }];
    assert.deepEqual(
      logicDefinitionProblems(definition).map((problem) => problem.code),
      ["logic_calculation_binding_source_unknown"]
    );

    definition.outputs = [{ id: "result", label: "Result", type: "object", required: true }];
    definition.blocks = [{
      id: "aggregation",
      kind: "create_variable",
      label: "Aggregation",
      outputKey: "result",
      aggregation: {
        sourceRef: "target",
        definition: {
          id: "count-by-category",
          dimensions: [{ id: "category", path: "category" }],
          reducer: "count"
        }
      }
    }];
    assert.deepEqual(
      logicDefinitionProblems(definition).map((problem) => problem.code),
      ["logic_aggregation_source_unknown"]
    );

    definition.blocks = [
      {
        id: "previous",
        kind: "create_variable",
        label: "Previous",
        outputKey: "items",
        calculationSource: "0"
      },
      {
        ...definition.blocks[0]!,
        aggregation: {
          ...definition.blocks[0]!.aggregation!,
          sourceRef: "items"
        }
      }
    ];
    assert.deepEqual(logicDefinitionProblems(definition), []);
  });

  it("requires all block inputs to use explicit exact references", () => {
    const definition = logicFunction();
    definition.outputs = [{
      id: "proposal",
      label: "Proposal",
      type: "action_proposal",
      required: true
    }];
    definition.blocks = [{
      id: "action",
      kind: "apply_action",
      label: "Action",
      actionTypeId: "action:test",
      outputKey: "proposal",
      inputRefs: ["requestText"]
    }];
    assert.deepEqual(
      logicDefinitionProblems(definition).map((problem) => problem.code),
      ["logic_input_reference_unknown"]
    );

    definition.blocks[0] = {
      ...definition.blocks[0]!,
      inputBindings: { requestText: "query" }
    };
    assert.deepEqual(logicDefinitionProblems(definition), []);

    definition.blocks = [
      {
        id: "consumer",
        kind: "use_llm",
        label: "Consumer",
        inputRefs: ["future"]
      },
      {
        id: "producer",
        kind: "create_variable",
        label: "Producer",
        outputKey: "future",
        calculationSource: "0"
      }
    ];
    assert.deepEqual(
      logicDefinitionProblems(definition).map((problem) => problem.code),
      ["logic_input_reference_unknown"]
    );
  });

  it("validates configured text projections and rejects implicit Create variable behavior", () => {
    const definition = logicFunction();
    definition.outputs = [{ id: "context", label: "Context", type: "string", required: true }];
    definition.blocks = [{
      id: "project-text",
      kind: "create_variable",
      label: "Project text",
      outputKey: "context",
      textProjection: {
        sourceRef: "query",
        definition: {
          id: "context",
          itemSourcePaths: ["$"],
          itemTextPaths: ["$"]
        }
      }
    }];
    assert.deepEqual(logicDefinitionProblems(definition), []);

    definition.blocks[0] = {
      id: "implicit",
      kind: "create_variable",
      label: "Implicit",
      outputKey: "context"
    };
    assert.deepEqual(
      logicDefinitionProblems(definition).map((problem) => problem.code),
      ["logic_create_variable_computation_missing"]
    );
  });

  it("compares statically inferred calculation type with the declared Function output", () => {
    const definition = logicFunction();
    definition.outputs = [{ id: "result", label: "Result", type: "number", required: true }];
    definition.blocks = [{
      id: "variable",
      kind: "create_variable",
      label: "Variable",
      outputKey: "result",
      calculationSource: "toString(input.limit)"
    }];
    assert.equal(
      logicDefinitionProblems(definition)[0]?.code,
      "logic_calculation_output_type_mismatch"
    );

    definition.outputs = [{
      id: "result",
      label: "Result",
      type: "integer",
      required: true
    }];
    definition.blocks[0] = {
      ...definition.blocks[0]!,
      calculationSource: "round(input.limit)"
    };
    assert.deepEqual(logicDefinitionProblems(definition), []);
  });

  it("validates Query objects against Function ontology and project bindings", () => {
    const definition = logicFunction();
    definition.projectBinding = { projectId: "project-one", resourceId: "resource-one" };
    definition.ontologyBinding.objectTypeIds = ["WeatherObservation"];
    definition.blocks = [{
      id: "weather",
      kind: "query_objects",
      label: "Weather",
      outputKey: "latestWeather",
      objectQuery: {
        objectTypeId: "WeatherObservation",
        filterExpression: {
          kind: "group",
          operator: "and",
          clauses: [
            {
              kind: "property",
              propertyId: "observedAt",
              operator: "gte",
              value: "2026-07-27T00:00:00.000Z"
            },
            {
              kind: "property",
              propertyId: "windSpeed",
              operator: "has_property"
            }
          ]
        },
        orderBy: [{
          propertyPath: "properties.observedAt",
          direction: "descending"
        }],
        limit: 1,
        scanLimit: 100,
        resultMode: "first"
      }
    }];
    assert.deepEqual(logicDefinitionProblems(definition), []);

    definition.blocks[0]!.objectQuery!.objectTypeId = "UnboundType";
    definition.blocks[0]!.objectQuery!.orderBy![0]!.propertyPath = "properties.__proto__.value";
    assert.deepEqual(
      logicDefinitionProblems(definition).map((problem) => problem.code),
      ["logic_object_query_type_not_bound", "logic_object_query_order_invalid"]
    );
  });

  it("validates bounded ObjectSet Search Around configuration and ontology link bindings", () => {
    const definition = logicFunction();
    definition.projectBinding = { projectId: "project-one", resourceId: "resource-one" };
    definition.ontologyBinding = {
      objectTypeIds: ["SourceObject", "TargetObject"],
      linkTypeIds: ["source-target"],
      readPolicy: "current_user"
    };
    definition.outputs = [{
      id: "linkedObjects",
      label: "Linked objects",
      type: "object_set",
      required: true
    }];
    definition.blocks = [{
      id: "linked",
      kind: "query_objects",
      label: "Linked objects",
      outputKey: "linkedObjects",
      objectQuery: {
        objectTypeId: "TargetObject",
        searchAround: {
          sourceRef: "targets",
          linkTypeId: "source-target",
          direction: "outgoing",
          sourceLimit: 25
        },
        filterExpression: {
          kind: "property",
          propertyId: "status",
          operator: "equals",
          value: "active"
        },
        orderBy: [{
          propertyPath: "properties.priority",
          direction: "descending",
          nulls: "last"
        }],
        limit: 100,
        scanLimit: 1_000,
        resultMode: "records"
      }
    }];
    assert.deepEqual(logicDefinitionProblems(definition), []);

    definition.blocks[0]!.objectQuery!.searchAround = {
      sourceRef: "missing",
      linkTypeId: "unbound-link",
      direction: "outgoing",
      sourceLimit: 101
    };
    assert.deepEqual(
      logicDefinitionProblems(definition).map((problem) => problem.code),
      [
        "logic_object_search_around_source_unknown",
        "logic_object_search_around_link_not_bound",
        "logic_object_search_around_source_limit_invalid"
      ]
    );
  });

  it("validates indexed object aggregation configuration and bucket bounds", () => {
    const definition = logicFunction();
    definition.projectBinding = { projectId: "project-one", resourceId: "resource-one" };
    definition.ontologyBinding.objectTypeIds = ["Event"];
    definition.blocks = [{
      id: "grouped-events",
      kind: "query_objects",
      label: "Grouped events",
      outputKey: "groupedEvents",
      objectQuery: {
        objectTypeId: "Event",
        aggregation: {
          groupBy: { kind: "values", propertyId: "category", selection: "top" },
          metric: { operation: "count" }
        },
        limit: 100,
        resultMode: "aggregation"
      }
    }];
    assert.deepEqual(logicDefinitionProblems(definition), []);

    definition.outputs = [{
      id: "eventCount",
      label: "Event count",
      type: "string",
      required: true
    }];
    definition.blocks[0]!.outputKey = "eventCount";
    definition.blocks[0]!.objectQuery!.aggregation = {
      metric: { operation: "count" }
    };
    assert.deepEqual(
      logicDefinitionProblems(definition).map((problem) => problem.code),
      ["logic_object_scalar_aggregation_output_invalid"]
    );
    definition.outputs[0]!.type = "number";
    assert.deepEqual(logicDefinitionProblems(definition), []);

    definition.blocks[0]!.objectQuery!.aggregation = {
      metric: {
        operation: "average",
        propertyId: "observedAt",
        valueType: "timestamp"
      }
    };
    assert.deepEqual(
      logicDefinitionProblems(definition).map((problem) => problem.code),
      ["logic_object_scalar_aggregation_output_invalid"]
    );
    definition.outputs[0]!.type = "timestamp";
    assert.deepEqual(logicDefinitionProblems(definition), []);

    definition.blocks[0]!.objectQuery!.aggregation = {
      metric: {
        operation: "sum",
        propertyId: "observedAt",
        valueType: "timestamp"
      }
    };
    assert.deepEqual(
      logicDefinitionProblems(definition).map((problem) => problem.code),
      ["logic_object_aggregation_configuration_invalid"]
    );

    definition.outputs = [{
      id: "groupedEvents",
      label: "Grouped events",
      type: "object",
      required: true
    }];
    definition.blocks[0]!.outputKey = "groupedEvents";
    definition.blocks[0]!.objectQuery!.aggregation = {
      groupBy: { kind: "fixed_width", propertyId: "temperature", width: 2.5 },
      segmentBy: {
        kind: "temporal",
        propertyId: "observedAt",
        valueType: "timestamp",
        unit: "minute",
        size: 15
      },
      metric: { operation: "count" }
    };
    assert.deepEqual(logicDefinitionProblems(definition), []);

    definition.blocks[0]!.objectQuery!.aggregation = {
      groupBy: {
        kind: "temporal",
        propertyId: "observedDate",
        valueType: "date",
        unit: "hour"
      },
      metric: { operation: "count" }
    };
    assert.deepEqual(
      logicDefinitionProblems(definition).map((problem) => problem.code),
      ["logic_object_aggregation_configuration_invalid"]
    );

    definition.blocks[0]!.objectQuery!.aggregation = {
      groupBy: { kind: "values", propertyId: "properties.__proto__.category", selection: "top" },
      metric: { operation: "count" }
    };
    definition.blocks[0]!.objectQuery!.limit = 10_001;
    assert.deepEqual(
      logicDefinitionProblems(definition).map((problem) => problem.code),
      [
        "logic_object_query_limit_invalid",
        "logic_object_aggregation_configuration_invalid"
      ]
    );
  });

  it("validates Use LLM block parameters and rejects them on other block kinds", () => {
    const definition = logicFunction();
    definition.blocks[0]!.llmConfiguration = {
      temperature: 0.2,
      maxTokens: 16_000,
      thinkingMode: "disabled"
    };
    assert.deepEqual(logicDefinitionProblems(definition).filter((problem) => (
      problem.code.startsWith("logic_llm_")
    )), []);

    definition.blocks[0]!.llmConfiguration = { temperature: 2.1, maxTokens: 0 };
    assert.deepEqual(logicDefinitionProblems(definition).map((problem) => problem.code).filter((code) => (
      code.startsWith("logic_llm_")
    )), ["logic_llm_temperature_invalid", "logic_llm_max_tokens_invalid"]);

    definition.blocks[0] = {
      id: "variable",
      kind: "create_variable",
      label: "Variable",
      llmConfiguration: { temperature: 0 }
    };
    assert.ok(logicDefinitionProblems(definition).some((problem) => (
      problem.code === "logic_llm_configuration_kind_invalid"
    )));
  });
});

function logicFunction(): LogicFunctionDefinition {
  return {
    id: "logic.validation",
    title: "Logic validation",
    description: "Validation fixture",
    version: "1.0.0",
    status: "stable",
    inputs: [
      { id: "query", label: "Query", type: "string", required: true },
      { id: "limit", label: "Limit", type: "number", required: true },
      { id: "includeArchived", label: "Include archived", type: "boolean", required: false },
      { id: "filters", label: "Filters", type: "object", required: false },
      { id: "targets", label: "Targets", type: "object_set", required: false }
    ],
    outputs: [{ id: "answer", label: "Answer", type: "string", required: true }],
    blocks: [{ id: "llm", kind: "use_llm", label: "Answer" }],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "summary"
    },
    evalSuiteIds: [],
    tags: ["source-neutral"],
    updatedAt: "2026-05-24T00:00:00.000Z"
  };
}
