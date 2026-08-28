import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicFunctionDefinition } from "#shared/logic";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createStaticLogicService } from "./platform_logic.js";

const TENANT = {
  organizationId: "published-version-recovery-org",
  spaceId: "published-version-recovery-space"
};
const PROJECT_ID = "published-version-recovery-project";
const RESOURCE_ID = "published-version-recovery-resource";
const STORAGE = { namespace: "logic-published-version-recovery-test" };

describe("platform Logic published version recovery", () => {
  it("keeps the last immutable version registered while its working draft is edited", async () => {
    const persistence = createMemoryPlatformPersistence();
    const logic = service(persistence);
    const published = await logic.upsertDraft({
      draftId: "map-style-function",
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      status: "publish_ready",
      definition: mapStyleDefinition("1.0.0"),
      validationProblems: [],
      actor: "publisher",
      ...TENANT
    });
    const functionId = published.draft.publishedFunctionId!;

    assert.equal(
      functionVersion(await logic.registry(scope()), functionId),
      "1.0.0"
    );

    await logic.upsertDraft({
      draftId: published.draft.draftId,
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      status: "validated",
      definition: mapStyleDefinition("1.1.0"),
      validationProblems: [],
      actor: "editor",
      ...TENANT
    });

    assert.equal(
      functionVersion(await logic.registry(scope()), functionId),
      "1.0.0"
    );
    assert.equal(
      functionVersion(await service(persistence).registry(scope()), functionId),
      "1.0.0"
    );

    await logic.deleteDraft(published.draft.draftId, "editor", scope());

    assert.equal(functionVersion(await logic.registry(scope()), functionId), undefined);
    assert.equal(
      functionVersion(await service(persistence).registry(scope()), functionId),
      undefined
    );
  });
});

function service(persistence: PlatformPersistenceService) {
  return createStaticLogicService({
    appRoot: process.cwd(),
    storage: STORAGE,
    version: "logic-published-version-recovery-test",
    functions: [],
    evalSuites: [],
    gaps: [],
    nextActions: [],
    persistence
  });
}

function scope() {
  return { ...TENANT, projectId: PROJECT_ID };
}

function functionVersion(
  registry: Awaited<ReturnType<ReturnType<typeof service>["registry"]>>,
  functionId: string
): string | undefined {
  return registry.functions.find((definition) => definition.id === functionId)?.version;
}

function mapStyleDefinition(version: string): LogicFunctionDefinition {
  return {
    id: "logic.map-style.source",
    title: { default: "Map style function" },
    description: { default: "Returns object-keyed numeric values for Map styling." },
    version,
    status: "beta",
    inputs: [{
      id: "objects",
      label: "Objects",
      type: "object_set",
      required: true,
      objectTypeId: "VesselPositionObservation"
    }],
    outputs: [{
      id: "valueByObject",
      label: "Value by object",
      type: "object",
      required: true
    }],
    blocks: [{
      id: "calculate-values",
      kind: "create_variable",
      label: "Calculate values",
      outputKey: "valueByObject",
      batchCalculation: {
        sourceRef: "objects",
        identityPath: "objectId",
        calculationSource: "item.properties.speed"
      }
    }],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: {
      objectTypeIds: ["VesselPositionObservation"],
      readPolicy: "current_user"
    },
    projectBinding: {
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: "runtime-logic"
    },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "full"
    },
    evalSuiteIds: [],
    tags: ["map-style"],
    updatedAt: version === "1.0.0"
      ? "2026-07-30T00:00:00.000Z"
      : "2026-07-30T01:00:00.000Z"
  };
}
