import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ActionTypeDefinition } from "#shared/actions";
import { createPlatformCoreActionService } from "./platform_core_runtime_actions.js";
import { DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS } from "./platform_core_runtime_model.js";

describe("platform core runtime actions", () => {
  it("exposes installed Windchill executor-backed action types and validates required parameters", async () => {
    const actions = createPlatformCoreActionService({
      ...DEFAULT_PLATFORM_CORE_SERVICE_OPTIONS,
      runtimeId: "foundry-platform-test",
      actionTypes: windchillActionTypes()
    });

    const registry = actions.registry();
    assert.deepEqual(registry.actionTypes.map((action) => action.id).sort(), [
      "create_part",
      "update_bom",
      "update_document"
    ]);
    assert.equal(registry.summary.actionTypes, 3);
    assert.equal(registry.summary.executorV0Supported, 3);
    assert.equal(registry.summary.approvalRequired, 3);
    assert.equal(registry.actionTypes.every((action) => action.executionMode === "executor_v0"), true);

    const missing = await actions.validate("create_part", {
      operation: "create_part",
      parameters: {
        partNumber: "WCAI-NEW-PART"
      },
      phase: "proposal"
    });
    assert.equal(missing.ok, false);
    assert.deepEqual(missing.missingParameters, ["name", "contextId"]);
    assert.match(missing.blockedReasons.join("\n"), /Missing required parameter: name/);

    const ready = await actions.validate("create_part", {
      operation: "create_part",
      parameters: {
        partNumber: "WCAI-NEW-PART",
        name: "New actuator bracket",
        contextId: "OR:wt.pdmlink.PDMLinkProduct:123"
      },
      phase: "proposal"
    });
    assert.equal(ready.ok, true);
    assert.deepEqual(ready.missingParameters, []);
    assert.equal(
      ready.warnings.includes("Executor windchill-governed-write-executor-v0 is attached; real writes still require approval and WINDCHILL_REAL_WRITE_ENABLED=true."),
      true
    );
  });
});

function windchillActionTypes(): ActionTypeDefinition[] {
  return [
    actionType("create_part", "create_part", ["WindchillPart"], [
      parameter("partNumber", false),
      parameter("name", true),
      parameter("contextId", true)
    ], "/Windchill/servlet/odata/ProdMgmt/Parts"),
    actionType("update_bom", "update_bom", ["WindchillPart", "WindchillBomUsage"], [
      parameter("parentNumber", true),
      parameter("childNumber", true)
    ], "/Windchill/servlet/odata/ProdMgmt/PartUses"),
    actionType("update_document", "update_document", ["WindchillDocument"], [
      parameter("documentNumber", true),
      parameter("propertyName", true),
      parameter("value", true)
    ], "/Windchill/servlet/odata/DocMgmt/Documents")
  ];
}

function actionType(
  id: ActionTypeDefinition["id"],
  operation: ActionTypeDefinition["operation"],
  objectTypes: string[],
  parameters: ActionTypeDefinition["parameters"],
  endpoint: string
): ActionTypeDefinition {
  return {
    id,
    version: "1.0.0",
    title: id,
    description: id,
    operation,
    objectTypes,
    ontology: {
      primaryObjectType: objectTypes[0] ?? "WindchillPart",
      affectedObjectTypes: objectTypes,
      effectObjectTypes: objectTypes
    },
    riskLevel: "high",
    executionMode: "executor_v0",
    approvalRequired: true,
    realWriteEnvironmentFlag: "WINDCHILL_REAL_WRITE_ENABLED",
    parameters,
    validationRules: [],
    effects: [{
      id: `${id}-effect`,
      kind: id === "update_bom" ? "link" : id === "create_part" ? "create" : "update",
      target: objectTypes[0] ?? "WindchillPart",
      description: id,
      endpoint
    }],
    requiredToolboxes: [],
    authorization: {},
    executor: {
      name: "windchill-governed-write-executor-v0",
      supported: true,
      notes: []
    },
    guardrails: []
  };
}

function parameter(id: string, required: boolean): ActionTypeDefinition["parameters"][number] {
  return {
    id,
    label: id,
    type: "string",
    required,
    description: id
  };
}
