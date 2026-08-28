import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ActionTypeDefinition } from "#shared/actions";
import type { ModelStudioModelRecord, ModelStudioModelVersionRecord } from "#shared/models";
import type { PlatformObjectRecord } from "#shared/objects";
import { modelStudioVersionContractDigest } from "../../platform/models/platform_model_studio_contract.js";
import { buildActionTypePreflight, verifiedActorMarkingsForPrincipal } from "./action_preflight_service.js";

describe("action type preflight service", () => {
  it("treats an explicitly model-free proposal action as not requiring a model binding", () => {
    const action = portCallAction({
      preflight: {
        id: "reporting_point_watch_v1",
        version: "1.0.0",
        objectParameterId: "portCall",
        evidencePropertyIds: ["portCallId"]
      },
      authorization: {
        allowedGroups: [],
        requiredActorMarkings: []
      }
    });
    const response = buildActionTypePreflight({
      actionType: action,
      target: portCall(),
      principal: { id: "operator-one", source: "verified_session" },
      generatedAt: "2026-07-24T00:00:00.000Z"
    });

    assert.equal(response.model.required, false);
    assert.equal(response.model.bound, false);
    assert.ok(response.gates.some((gate) => (
      gate.id.endsWith(".model")
      && gate.status === "ready"
      && gate.evidenceRefs.includes("model:not_required")
    )));
    assert.equal(response.status, "ready_for_input");
  });

  it("derives actor markings only from the verified principal", () => {
    const action = portCallAction({
      authorization: {
        allowedGroups: ["sg-maritime-operators"],
        requiredActorMarkings: ["project:singapore-maritime"],
        actorMarkingGrants: [
          {
            marking: "project:singapore-maritime",
            roles: ["maritime_operator"],
            groups: ["sg-maritime-operators"]
          }
        ]
      }
    });
    assert.deepEqual(verifiedActorMarkingsForPrincipal(action, {
      id: "operator-one",
      roles: ["maritime_operator"],
      groups: ["sg-maritime-operators"],
      markingIds: ["project:singapore-maritime"]
    }), ["project:singapore-maritime"]);
    assert.deepEqual(verifiedActorMarkingsForPrincipal(action, {
      id: "operator-two",
      roles: ["maritime_operator"],
      groups: ["unrelated-group"]
    }), []);
  });

  it("keeps the Singapore PortCall assessment request blocked without a governed model and verified actor marking", () => {
    const response = buildActionTypePreflight({
      actionType: portCallAction(),
      target: portCall(),
      principal: {
        id: "operator-one",
        roles: ["maritime_operator"],
        groups: ["sg-maritime-operators"],
        source: "verified_session"
      },
      generatedAt: "2026-07-22T08:00:00.000Z"
    });

    assert.equal(response.status, "blocked");
    assert.equal(response.policy.id, "singapore_port_call_readiness_assessment_v1");
    assert.equal(response.target.missingEvidencePropertyIds.length, 0);
    assert.equal(response.target.properties.readinessStatus, "unknown");
    assert.equal(response.model.required, true);
    assert.equal(response.model.bound, false);
    assert.equal(response.authorization.groupMatched, true);
    assert.deepEqual(response.authorization.missingActorMarkings, ["project:singapore-maritime"]);
    assert.equal(response.requestContract.readOnly, true);
    assert.equal(response.requestContract.executable, false);
    assert.deepEqual(response.requestContract.missingParameterIds, ["assessmentReason", "rationale"]);
    assert.ok(response.gates.some((gate) => gate.id.endsWith(".unknown_baseline") && gate.status === "ready"));
    assert.ok(response.gates.some((gate) => gate.id.endsWith(".model") && gate.status === "blocked"));
    assert.ok(response.gates.some((gate) => gate.id.endsWith(".domain_authorization") && gate.status === "blocked"));
  });

  it("treats the current unknown PortCall cohort as unlabeled and exposes model formation blockers", () => {
    const trainingCohort = Array.from({ length: 54 }, (_, index) => ({
      ...portCall(),
      objectId: `port-call-${index + 1}`,
      properties: { ...portCall().properties, portCallId: `port-call-${index + 1}` }
    }));
    const response = buildActionTypePreflight({
      actionType: portCallAction(),
      target: trainingCohort[0]!,
      trainingCohort,
      modelRuntime: {
        status: "not_configured",
        isolation: "external_worker",
        executionMode: "acceptance_scaffold",
        trainingExecutionSupported: false,
        defaultFrameworks: ["sklearn", "onnx"],
        artifactRoot: "/model-artifacts",
        diagnostics: []
      },
      modelSummary: { models: 0, publishedModels: 0, trainingJobs: 0, runningJobs: 0, failedJobs: 0 },
      modelTrainingJobs: [],
      principal: { id: "operator-one", roles: ["maritime_operator"], groups: ["sg-maritime-operators"] },
    });

    assert.equal(response.model.trainingReadiness?.cohortRecords, 54);
    assert.equal(response.model.trainingReadiness?.labeledRecords, 0);
    assert.equal(response.model.trainingReadiness?.unlabeledRecords, 54);
    assert.deepEqual(response.model.trainingReadiness?.labelValues, {});
    assert.equal(response.model.trainingReadiness?.labelObjectTypeId, "PortCallReadinessLabel");
    assert.equal(response.model.trainingReadiness?.labelContractVersion, "port_call_readiness_label@1.0.0");
    assert.equal(response.model.trainingReadiness?.eligible, false);
    assert.equal(response.gates.length, 13);
    assert.equal(response.gates.filter((gate) => gate.status === "ready").length, 7);
    assert.ok(response.gates.some((gate) => gate.id.endsWith(".model_runtime_execution") && gate.status === "blocked"));
    assert.ok(response.gates.some((gate) => gate.id.endsWith(".training_labels") && gate.status === "blocked"));
    assert.ok(response.gates.some((gate) => gate.id.endsWith(".training_datasets") && gate.status === "blocked"));
  });

  it("counts only independently reviewed, evidence-bound labels and rejects conflicts", () => {
    const trainingCohort = [
      portCall({}, "port-call-one"),
      portCall({}, "port-call-two"),
      portCall({}, "port-call-three")
    ];
    const response = buildActionTypePreflight({
      actionType: portCallAction(),
      target: trainingCohort[0]!,
      trainingCohort,
      trainingLabels: [
        readinessLabel("label-one", "port-call-one", "ready", "proposer-a", "reviewer-a"),
        readinessLabel("label-two", "port-call-two", "at_risk", "proposer-b", "reviewer-b"),
        readinessLabel("label-conflict-a", "port-call-three", "ready", "proposer-c", "reviewer-c"),
        readinessLabel("label-conflict-b", "port-call-three", "not_ready", "proposer-d", "reviewer-d"),
        readinessLabel("label-self-reviewed", "port-call-two", "ready", "same-actor", "same-actor")
      ],
      principal: { id: "operator-one", roles: ["maritime_operator"], groups: ["sg-maritime-operators"] },
    });

    assert.equal(response.model.trainingReadiness?.labelRecords, 5);
    assert.equal(response.model.trainingReadiness?.validLabelRecords, 2);
    assert.equal(response.model.trainingReadiness?.invalidLabelRecords, 1);
    assert.equal(response.model.trainingReadiness?.conflictingLabelRecords, 2);
    assert.deepEqual(response.model.trainingReadiness?.labelValues, { ready: 1, at_risk: 1 });
    assert.ok(response.model.trainingReadiness?.blockers.includes("governed_label_contract"));
  });

  it("fails closed when a retired role authorization remains published", () => {
    const response = buildActionTypePreflight({
      actionType: portCallAction({
        authorization: {
          allowedRoles: ["maritime_operator", "maritime_approver"],
          requiredActorMarkings: ["project:singapore-maritime"]
        }
      }),
      target: portCall(),
      principal: {
        id: "platform-admin",
        roles: ["admin"],
        source: "verified_session"
      },
      generatedAt: "2026-07-22T08:00:00.000Z"
    });

    const authorizationGate = response.gates.find((gate) => gate.id.endsWith(".domain_authorization"));
    assert.equal(authorizationGate?.status, "blocked");
    assert.deepEqual(authorizationGate?.missing, [
      "retired_roles:maritime_approver|maritime_operator",
      "marking:project:singapore-maritime"
    ]);
  });

  it("does not accept lookalike training datasets outside the published immutable release", () => {
    const action = portCallAction();
    action.preflight!.model!.training!.approvedLabelDataset = {
      resourceId: "raw-labels",
      fileName: "raw.csv",
      format: "csv",
      derivedDatasets: {
        version: "release@1",
        partitionStrategy: "stratified_source_object_hash",
        partitionSalt: "release-one",
        featurePropertyIds: ["portId"],
        evaluationPercent: 20,
        minimumRecordsPerLabelPerPartition: 1,
        training: { resourceId: "governed-training", fileName: "train.csv", format: "csv" },
        evaluation: { resourceId: "governed-evaluation", fileName: "eval.csv", format: "csv" }
      }
    };
    const cohort = [portCall({}, "port-call-one"), portCall({}, "port-call-two")];
    const baseJob = {
      targetColumn: "readinessStatus",
      inputDataset: {
        datasetId: "lookalike-training",
        resourceId: "lookalike-training",
        schema: [{ id: "readinessStatus" }, { id: "portId" }]
      },
      evaluationDataset: {
        datasetId: "lookalike-evaluation",
        resourceId: "lookalike-evaluation",
        schema: [{ id: "readinessStatus" }, { id: "portId" }]
      }
    };
    const wrong = buildActionTypePreflight({
      actionType: action,
      target: cohort[0]!,
      trainingCohort: cohort,
      trainingLabels: [
        readinessLabel("label-one", "port-call-one", "ready", "p1", "r1"),
        readinessLabel("label-two", "port-call-two", "at_risk", "p2", "r2")
      ],
      modelTrainingJobs: [baseJob as never],
      principal: { id: "operator" },
    });
    assert.equal(wrong.model.trainingReadiness?.inputDatasetBound, false);
    assert.equal(wrong.model.trainingReadiness?.evaluationDatasetBound, false);

    const governed = buildActionTypePreflight({
      actionType: action,
      target: cohort[0]!,
      trainingCohort: cohort,
      trainingLabels: [
        readinessLabel("label-one", "port-call-one", "ready", "p1", "r1"),
        readinessLabel("label-two", "port-call-two", "at_risk", "p2", "r2")
      ],
      modelTrainingJobs: [{
        ...baseJob,
        inputDataset: { ...baseJob.inputDataset, datasetId: "governed-training", resourceId: "governed-training" },
        evaluationDataset: { ...baseJob.evaluationDataset, datasetId: "governed-evaluation", resourceId: "governed-evaluation" }
      } as never],
      principal: { id: "operator" },
    });
    assert.equal(governed.model.trainingReadiness?.inputDatasetBound, true);
    assert.equal(governed.model.trainingReadiness?.evaluationDatasetBound, true);
  });

  it("derives a deterministic preflight key from immutable evidence rather than generatedAt", () => {
    const input = {
      actionType: portCallAction(),
      target: portCall(),
      principal: {
        id: "operator-one",
        roles: ["maritime_operator"],
        groups: ["sg-maritime-operators"],
        source: "verified_session" as const
      },
      verifiedActorMarkings: ["project:singapore-maritime"]
    };
    const first = buildActionTypePreflight({ ...input, generatedAt: "2026-07-22T08:00:00.000Z" });
    const retry = buildActionTypePreflight({ ...input, generatedAt: "2026-07-22T09:00:00.000Z" });
    const changed = buildActionTypePreflight({
      ...input,
      target: portCall({ ata: "2026-07-22T01:30:00.000Z" }),
      generatedAt: "2026-07-22T09:00:00.000Z"
    });

    assert.equal(first.requestContract.idempotencyKey, retry.requestContract.idempotencyKey);
    assert.equal(first.requestContract.basisDigest, retry.requestContract.basisDigest);
    assert.notEqual(first.requestContract.idempotencyKey, changed.requestContract.idempotencyKey);
    assert.notEqual(first.target.snapshotDigest, changed.target.snapshotDigest);
  });

  it("can advance to operator input only after model and authorization gates are verifiable", () => {
    const registeredModel = governedReadinessModel();
    const registeredVersion = registeredModel.versions[0]!;
    const response = buildActionTypePreflight({
      actionType: portCallAction({
        authorization: {
          allowedGroups: ["sg-maritime-operators", "sg-maritime-approvers"]
        },
        modelBinding: {
          modelId: registeredModel.modelId,
          modelVersion: registeredVersion.versionId,
          contractDigest: registeredVersion.contractDigest!,
          resultObjectTypeId: "PortCallReadinessAssessment"
        }
      }),
      target: portCall(),
      principal: {
        id: "operator-one",
        roles: ["maritime_operator"],
        groups: ["sg-maritime-operators"],
        source: "verified_session"
      },
      modelRegistryAvailable: true,
      registeredModel,
      verifiedActorMarkings: ["project:singapore-maritime"]
    });

    assert.equal(response.status, "ready_for_input");
    assert.equal(response.blockers.length, 0);
    assert.equal(response.model.bound, true);
    assert.equal(response.model.modelVersion, "2026.07.22-rc1");
    assert.ok(response.gates.some((gate) => gate.id.endsWith(".model") && gate.status === "ready"));
    assert.ok(response.gates.some((gate) => gate.id.endsWith(".required_inputs") && gate.status === "warning"));
  });

  it("blocks a configured binding that cannot be verified against Model Studio", () => {
    const registeredModel = governedReadinessModel();
    const response = buildActionTypePreflight({
      actionType: portCallAction({
        modelBinding: {
          modelId: registeredModel.modelId,
          modelVersion: registeredModel.versions[0]!.versionId,
          contractDigest: "forged-contract-digest"
        }
      }),
      target: portCall(),
      principal: { id: "operator-one", roles: ["maritime_operator"], groups: ["sg-maritime-operators"] },
      modelRegistryAvailable: true,
      registeredModel,
      verifiedActorMarkings: ["project:singapore-maritime"]
    });

    assert.equal(response.status, "blocked");
    assert.equal(response.model.configured, true);
    assert.equal(response.model.bound, false);
    assert.equal(response.model.registryStatus, "contract_mismatch");
    assert.ok(response.gates.some((gate) => gate.id.endsWith(".model") && gate.status === "blocked"));
  });

  it("blocks non-licensed or already-populated readiness evidence", () => {
    const response = buildActionTypePreflight({
      actionType: portCallAction(),
      target: portCall({ dataClass: "synthetic", readinessStatus: "ready", readinessScore: 0 }),
      principal: { id: "operator-one", roles: ["maritime_operator"], groups: ["sg-maritime-operators"] },
      verifiedActorMarkings: ["project:singapore-maritime"]
    });

    assert.equal(response.status, "blocked");
    assert.ok(response.gates.some((gate) => gate.id.endsWith(".licensed_source") && gate.status === "blocked"));
    assert.ok(response.gates.some((gate) => gate.id.endsWith(".unknown_baseline") && gate.status === "blocked"));
  });
});

function portCallAction(overrides: Partial<ActionTypeDefinition> = {}): ActionTypeDefinition {
  return {
    id: "sg.maritime.request_port_call_readiness_assessment",
    version: "1.0.0",
    title: "申请到港就绪度评估",
    description: "Create a governed assessment request.",
    projectId: "project-singapore",
    resourceId: "sg-maritime-actions",
    resourceType: "action-type",
    operation: "sg.maritime.request_port_call_readiness_assessment",
    objectTypes: ["PortCall", "ActionProposal", "AuditEvent"],
    ontology: {
      primaryObjectType: "PortCall",
      affectedObjectTypes: ["PortCall", "ActionProposal", "AuditEvent"],
      effectObjectTypes: ["ActionProposal", "AuditEvent"]
    },
    riskLevel: "medium",
    executionMode: "proposal_only",
    approvalRequired: true,
    realWriteEnvironmentFlag: "PLATFORM_REAL_WRITE_ENABLED",
    parameters: [
      { id: "portCall", label: "Port call", type: "object_ref", required: true, objectType: "PortCall" },
      { id: "assessmentReason", label: "Reason", type: "enum", required: true },
      { id: "rationale", label: "Rationale", type: "string", required: true }
    ],
    validationRules: [],
    effects: [
      { id: "proposal", kind: "create", target: "ActionProposal", description: "Create proposal" },
      { id: "audit", kind: "audit", target: "AuditEvent", description: "Append audit" }
    ],
    requiredToolboxes: [],
    preflight: portCallPreflightDefinition(),
    authorization: {
      allowedGroups: ["sg-maritime-operators", "sg-maritime-approvers"],
      requiredActorMarkings: ["project:singapore-maritime"]
    },
    executor: { name: "foundry_config", supported: false, notes: [] },
    guardrails: [],
    ...overrides
  };
}

function portCallPreflightDefinition(): NonNullable<ActionTypeDefinition["preflight"]> {
  return {
    id: "singapore_port_call_readiness_assessment_v1",
    version: "1.0.0",
    objectParameterId: "portCall",
    evidencePropertyIds: [
      "portCallId", "vesselId", "vesselName", "portId", "ata", "status",
      "originLocationId", "destinationLocationId", "readinessStatus", "lastUpdatedAt", "dataClass", "sourceId"
    ],
    evidenceRules: [
      {
        id: "licensed_source",
        propertyId: "dataClass",
        allowedValues: ["licensed"],
        readyMessage: "Licensed source data.",
        blockedMessage: "Source data is not licensed."
      },
      {
        id: "unknown_baseline",
        propertyId: "readinessStatus",
        allowedValues: ["unknown"],
        emptyPropertyIds: ["readinessScore", "predictedWaitMinutes", "openConflictCount", "riskLevel", "evaluatedAt"],
        readyMessage: "Unknown baseline is preserved.",
        blockedMessage: "Unknown baseline is not preserved."
      }
    ],
    model: {
      required: true,
      resultObjectTypeId: "PortCallReadinessAssessment",
      training: {
        labelObjectTypeId: "PortCallReadinessLabel",
        labelPropertyId: "readinessStatus",
        labelContractVersion: "port_call_readiness_label@1.0.0",
        allowedLabelValues: ["ready", "at_risk", "not_ready"],
        labelIdPropertyId: "labelId",
        sourceObjectIdPropertyId: "sourceObjectId",
        contractVersionPropertyId: "contractVersion",
        workflowStatusPropertyId: "workflowStatus",
        approvedWorkflowStatus: "approved",
        proposerPropertyId: "proposedByPrincipalId",
        reviewerPropertyId: "reviewedByPrincipalId",
        evidenceDigestPropertyId: "evidenceSnapshotDigest",
        evidenceSnapshotPropertyId: "evidenceSnapshot",
        sourceObjectUpdatedAtPropertyId: "sourceObjectUpdatedAt",
        reviewedAtPropertyId: "reviewedAt",
        minimumLabeledRecords: 2,
        minimumDistinctLabelValues: 2
      }
    }
  };
}

function portCall(propertyOverrides: Record<string, unknown> = {}, objectId = "name:tenaga-baru-i:id:2026-07-21T23:59:00+08:00:SGSIN:WJFP"): PlatformObjectRecord {
  return {
    objectTypeId: "PortCall",
    objectId,
    displayName: "TENAGA BARU I",
    updatedAt: "2026-07-22T00:10:00.000Z",
    source: {
      sourceSystem: "oceans-x",
      dataSourceId: "oceans-x-vessel-arrivals",
      recordId: "arrival-001",
      providerId: "provider-oceans-x-arrivals",
      latestSyncSnapshotId: "sync-20260722"
    },
    properties: {
      portCallId: "name:tenaga-baru-i:id:2026-07-21T23:59:00+08:00:SGSIN:WJFP",
      vesselId: "name:tenaga-baru-i",
      vesselName: "TENAGA BARU I",
      portId: "SGSIN",
      ata: "2026-07-21T23:59:00+08:00",
      status: "arrived",
      originLocationId: "SEAE",
      destinationLocationId: "WJFP",
      readinessStatus: "unknown",
      lastUpdatedAt: "2026-07-22T00:10:00.000Z",
      dataClass: "licensed",
      sourceId: "oceans-x-vessel-arrivals",
      ...propertyOverrides
    }
  };
}

function readinessLabel(
  objectId: string,
  sourceObjectId: string,
  readinessStatus: "ready" | "at_risk" | "not_ready",
  proposedByPrincipalId: string,
  reviewedByPrincipalId: string
): PlatformObjectRecord {
  const evidenceSnapshot = buildActionTypePreflight({
    actionType: portCallAction(),
    target: portCall({}, sourceObjectId),
    principal: { id: proposedByPrincipalId },
  }).target;
  return {
    objectTypeId: "PortCallReadinessLabel",
    objectId,
    displayName: objectId,
    updatedAt: "2026-07-22T01:00:00.000Z",
    properties: {
      contractVersion: "port_call_readiness_label@1.0.0",
      sourceObjectId,
      sourceObjectUpdatedAt: "2026-07-22T00:10:00.000Z",
      readinessStatus,
      workflowStatus: "approved",
      proposedByPrincipalId,
      reviewedByPrincipalId,
      reviewedAt: "2026-07-22T01:00:00.000Z",
      evidenceSnapshotDigest: evidenceSnapshot.snapshotDigest,
      evidenceSnapshot
    }
  };
}

function governedReadinessModel(): ModelStudioModelRecord {
  const version: ModelStudioModelVersionRecord = {
    versionId: "2026.07.22-rc1",
    modelId: "sg-port-call-readiness-model",
    status: "published",
    framework: "custom",
    createdAt: "2026-07-22T00:00:00.000Z",
    createdBy: "model-governance",
    artifactUri: "model-artifacts://sg-port-call-readiness-model/2026.07.22-rc1",
    adapter: { kind: "python", entrypoint: "model/predict.py" },
    inputSchema: [
      { id: "portCallId", label: "Port call ID", type: "string", required: true },
      { id: "ata", label: "Actual arrival", type: "timestamp", required: true }
    ],
    outputSchema: [
      { id: "readinessScore", label: "Readiness score", type: "double", required: true }
    ],
    metrics: [],
    trainingJobId: "train-sg-port-call-readiness-rc1"
  };
  const model: ModelStudioModelRecord = {
    modelId: version.modelId,
    name: "Singapore PortCall Readiness",
    status: "published",
    taskType: "classification",
    createdAt: version.createdAt,
    updatedAt: version.createdAt,
    createdBy: version.createdBy,
    projectBinding: {
      projectId: "project-singapore",
      resourceId: version.modelId,
      resourceType: "model",
      resourceName: "Singapore PortCall Readiness"
    },
    latestVersionId: version.versionId,
    versions: [],
    consumers: []
  };
  return {
    ...model,
    versions: [{ ...version, contractDigest: modelStudioVersionContractDigest(model, version) }]
  };
}
