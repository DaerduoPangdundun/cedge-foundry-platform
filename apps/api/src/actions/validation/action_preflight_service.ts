import { createHash } from "node:crypto";
import type {
  ActionTypeDefinition,
  ActionPreflightDefinition,
  ActionPreflightTrainingContractDefinition,
  ActionTypePreflightAuthorization,
  ActionTypePreflightGate,
  ActionTypePreflightModelBinding,
  ActionTypePreflightModelTrainingReadiness,
  ActionTypePreflightResponse,
  ActionTypePreflightTargetSnapshot
} from "#shared/actions";
import type {
  ModelStudioModelRecord,
  ModelStudioRuntimeDescriptor,
  ModelStudioTrainingJobRecord,
  ModelStudioWorkspaceResponse
} from "#shared/models";
import type { PlatformObjectRecord, PlatformObjectSetPrincipal } from "#shared/objects";
import { modelStudioVersionContractDigest } from "../../platform/models/platform_model_studio_contract.js";

export interface BuildActionTypePreflightInput {
  actionType: ActionTypeDefinition;
  draftId?: string;
  target: PlatformObjectRecord;
  principal: PlatformObjectSetPrincipal;
  modelRegistryAvailable?: boolean;
  registeredModel?: ModelStudioModelRecord;
  modelRuntime?: ModelStudioRuntimeDescriptor;
  modelSummary?: ModelStudioWorkspaceResponse["summary"];
  modelTrainingJobs?: ModelStudioTrainingJobRecord[];
  trainingCohort?: PlatformObjectRecord[];
  trainingLabels?: PlatformObjectRecord[];
  verifiedActorMarkings?: string[];
  generatedAt?: string;
}

export class ActionTypePreflightError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export function actionTypePreflightPolicyRegistered(actionType: ActionTypeDefinition): boolean {
  return Boolean(actionType.preflight);
}

export function actionTypePreflightTrainingLabelObjectTypeId(actionType: ActionTypeDefinition): string | undefined {
  return actionType.preflight?.model?.training?.labelObjectTypeId;
}

export function verifiedActorMarkingsForPrincipal(
  _actionType: ActionTypeDefinition,
  principal: PlatformObjectSetPrincipal
): string[] {
  return uniqueStrings(principal.markingIds ?? []);
}

export function buildActionTypePreflight(input: BuildActionTypePreflightInput): ActionTypePreflightResponse {
  const policy = input.actionType.preflight;
  if (!policy) {
    throw new ActionTypePreflightError(`action type preflight policy is not registered: ${input.actionType.id}`, 501);
  }
  const objectTypeId = input.actionType.ontology.primaryObjectType;
  if (input.target.objectTypeId !== objectTypeId) {
    throw new ActionTypePreflightError(`preflight target must be ${objectTypeId}`, 422);
  }

  const generatedAt = input.generatedAt ?? new Date().toISOString();
  const evidenceProperties = Object.fromEntries(
    policy.evidencePropertyIds.map((propertyId) => [propertyId, input.target.properties[propertyId]])
  );
  const missingEvidencePropertyIds = policy.evidencePropertyIds.filter(
    (propertyId) => !evidenceValuePresent(input.target.properties[propertyId])
  );
  const targetSource = boundedSource(input.target.source);
  const targetSnapshotBasis = {
    objectTypeId: input.target.objectTypeId,
    objectId: input.target.objectId,
    updatedAt: input.target.updatedAt ?? null,
    source: targetSource,
    properties: evidenceProperties
  };
  const snapshotDigest = actionTypePreflightTargetSnapshotDigest(targetSnapshotBasis);
  const trainingReadiness = policy.model?.training
    ? modelTrainingReadiness(input, policy.model.training)
    : undefined;
  const model: ActionTypePreflightModelBinding = {
    ...resolveModelBinding(input, policy),
    ...(trainingReadiness ? { trainingReadiness } : {})
  };
  const authorization = actionAuthorization(input);
  const sourceEvidenceRefs = sourceIdentityRefs(targetSource);
  const gates: ActionTypePreflightGate[] = [
    readyGate(
      `${policy.id}.definition`,
      "definition",
      `${input.draftId ? "Saved draft" : "Published ActionType"} ${input.actionType.id}@${input.actionType.version} is bound to preflight policy ${policy.id}@${policy.version}.`,
      [`action-type:${input.actionType.id}@${input.actionType.version}`, `preflight-policy:${policy.id}@${policy.version}`]
    ),
    readyGate(
      `${policy.id}.target`,
      "target",
      `Target ${input.target.objectTypeId}/${input.target.objectId} exists in the project Object Index.`,
      [`object:${input.target.objectTypeId}/${input.target.objectId}`]
    ),
    sourceEvidenceRefs.length
      ? readyGate(`${policy.id}.source_identity`, "evidence", "The target has bounded source identity evidence.", sourceEvidenceRefs)
      : blockedGate(`${policy.id}.source_identity`, "evidence", "The target has no bounded source identity evidence.", ["source identity"]),
    missingEvidencePropertyIds.length
      ? blockedGate(
          `${policy.id}.evidence_snapshot`,
          "evidence",
          `The target evidence snapshot is missing ${missingEvidencePropertyIds.length} required properties.`,
          missingEvidencePropertyIds
        )
      : readyGate(
          `${policy.id}.evidence_snapshot`,
          "evidence",
          `The target evidence snapshot contains all ${policy.evidencePropertyIds.length} required properties.`,
          [`sha256:${snapshotDigest}`]
        ),
    ...evaluateEvidenceRules(policy, input.target),
    !model.required
      ? readyGate(
          `${policy.id}.model`,
          "model",
          "This ActionType does not require a model binding.",
          ["model:not_required"]
        )
      : model.bound
      ? readyGate(`${policy.id}.model`, "model", "The configured assessment model version and immutable contract are verified against Model Studio.", modelEvidenceRefs(model))
      : blockedGate(
          `${policy.id}.model`,
          "model",
          modelBlockerMessage(model.registryStatus),
          modelMissingEvidence(model)
        ),
    ...(!model.bound && model.trainingReadiness
      ? modelTrainingGates(policy, model.trainingReadiness)
      : []),
    authorization.roleMatched && authorization.groupMatched && !authorization.missingActorMarkings.length
      ? readyGate(`${policy.id}.domain_authorization`, "authorization", "The principal satisfies the Action group and verified actor-marking contract.", authorizationEvidenceRefs(authorization))
      : blockedGate(
          `${policy.id}.domain_authorization`,
          "authorization",
          authorization.allowedRoles.length
            ? "The Action uses retired role-based authorization and must be republished with group-based submission criteria."
            : authorization.requiredActorMarkings.length
              ? "The Action uses retired actor-marking authorization and must be republished with read/write access constraints."
              : "The principal does not yet satisfy the Action group contract.",
          [
            ...(authorization.roleMatched || !authorization.allowedRoles.length
              ? []
              : [`retired_roles:${authorization.allowedRoles.join("|")}`]),
            ...(authorization.groupMatched || !authorization.allowedGroups.length
              ? []
              : [`one_of_groups:${authorization.allowedGroups.join("|")}`]),
            ...authorization.missingActorMarkings.map((marking) => `marking:${marking}`)
          ]
        ),
    input.actionType.executionMode === "proposal_only" && input.actionType.executor?.supported === false
      ? readyGate(
          `${policy.id}.execution_boundary`,
          "execution",
          "The action remains proposal-only and no write executor is attached.",
          ["execution-mode:proposal_only", "executor:supported=false"]
        )
      : blockedGate(
          `${policy.id}.execution_boundary`,
          "execution",
          "The action no longer matches the required proposal-only, executor-disabled boundary.",
          ["execution-mode:proposal_only", "executor:supported=false"]
        )
  ];

  const prefilledParameters = {
    [policy.objectParameterId]: {
      objectTypeId: input.target.objectTypeId,
      objectId: input.target.objectId
    }
  };
  const requiredParameterIds = input.actionType.parameters.filter((parameter) => parameter.required).map((parameter) => parameter.id);
  const missingParameterIds = requiredParameterIds.filter((parameterId) => parameterId !== policy.objectParameterId);
  if (missingParameterIds.length) {
    gates.push(warningGate(
      `${policy.id}.required_inputs`,
      "definition",
      `The read-only preflight does not collect ${missingParameterIds.length} operator-supplied required inputs.`,
      missingParameterIds
    ));
  }

  const authorizationDigest = digest(authorization);
  const basis = {
    policy: `${policy.id}@${policy.version}`,
    actionType: `${input.actionType.id}@${input.actionType.version}`,
    ...(input.draftId ? { draftId: input.draftId } : {}),
    projectId: input.actionType.projectId ?? input.actionType.projectBinding?.projectId ?? null,
    targetSnapshotDigest: snapshotDigest,
    model,
    authorizationDigest,
    requiredParameterIds
  };
  const basisDigest = digest(basis);
  const blockers = gates.filter((gate) => gate.status === "blocked").map((gate) => gate.message);
  const warnings = gates.filter((gate) => gate.status === "warning").map((gate) => gate.message);
  const status = blockers.length ? "blocked" : missingParameterIds.length ? "ready_for_input" : "ready_for_review";

  return {
    ok: true,
    kind: "action_type_preflight",
    generatedAt,
    status,
    policy: { id: policy.id, version: policy.version, registered: !input.draftId },
    actionType: {
      id: input.actionType.id,
      version: input.actionType.version,
      title: input.actionType.title,
      executionMode: input.actionType.executionMode,
      approvalRequired: input.actionType.approvalRequired,
      riskLevel: input.actionType.riskLevel
    },
    target: {
      objectTypeId: input.target.objectTypeId,
      objectId: input.target.objectId,
      ...(input.target.displayName ? { displayName: input.target.displayName } : {}),
      ...(input.target.updatedAt ? { updatedAt: input.target.updatedAt } : {}),
      ...(Object.keys(targetSource).length ? { source: targetSource } : {}),
      properties: evidenceProperties,
      evidencePropertyIds: policy.evidencePropertyIds,
      missingEvidencePropertyIds,
      snapshotDigest
    },
    model,
    authorization,
    requestContract: {
      readOnly: true,
      executable: false,
      approvalRequired: input.actionType.approvalRequired,
      proposalOnly: input.actionType.executionMode === "proposal_only",
      objectParameterId: policy.objectParameterId,
      requiredParameterIds,
      prefilledParameters,
      missingParameterIds,
      basisDigest,
      idempotencyKey: `action-preflight:${basisDigest}`,
      proposalKeyDerivation: "sha256(preflight_basis_digest + canonical_submitted_parameters)"
    },
    gates,
    blockers,
    warnings,
    nextActions: nextActions(model, authorization, missingParameterIds)
  };
}

export function actionTypePreflightTargetSnapshotDigest(snapshot: {
  objectTypeId: string;
  objectId: string;
  updatedAt?: string | null;
  source?: ActionTypePreflightResponse["target"]["source"];
  properties: Record<string, unknown>;
}): string {
  return digest({
    objectTypeId: snapshot.objectTypeId,
    objectId: snapshot.objectId,
    updatedAt: snapshot.updatedAt ?? null,
    source: snapshot.source ?? {},
    properties: snapshot.properties
  });
}

function modelTrainingReadiness(
  input: BuildActionTypePreflightInput,
  contract: ActionPreflightTrainingContractDefinition
): ActionTypePreflightModelTrainingReadiness {
  const { labelObjectTypeId, labelPropertyId, labelContractVersion } = contract;
  const cohort = input.trainingCohort ?? [];
  const cohortById = new Map(cohort.map((record) => [record.objectId, record]));
  const labelRecords = input.trainingLabels ?? [];
  const labelsBySourceObject = new Map<string, {
    conflict: boolean;
    labelValue: string;
    latest: PlatformObjectRecord;
    recordCount: number;
  }>();
  let invalidLabelRecords = 0;
  for (const record of labelRecords) {
    if (!governedTrainingLabelValid(record, cohortById, contract)) {
      invalidLabelRecords += 1;
      continue;
    }
    const sourceObjectId = stringValue(record.properties[contract.sourceObjectIdPropertyId]);
    const labelValue = stringValue(record.properties[labelPropertyId]);
    const group = labelsBySourceObject.get(sourceObjectId);
    if (!group) {
      labelsBySourceObject.set(sourceObjectId, {
        conflict: false,
        labelValue,
        latest: record,
        recordCount: 1
      });
      continue;
    }
    group.recordCount += 1;
    if (group.labelValue !== labelValue) group.conflict = true;
    if ((record.updatedAt ?? "").localeCompare(group.latest.updatedAt ?? "") > 0) group.latest = record;
  }

  const labelValues: Record<string, number> = {};
  let labeledRecords = 0;
  let conflictingLabelRecords = 0;
  for (const group of labelsBySourceObject.values()) {
    if (group.conflict) {
      conflictingLabelRecords += group.recordCount;
      continue;
    }
    const value = stringValue(group.latest.properties[labelPropertyId]);
    labelValues[value] = (labelValues[value] ?? 0) + 1;
    labeledRecords += 1;
  }
  const unlabeledRecords = Math.max(0, cohort.length - labeledRecords);
  const distinctLabelValues = Object.keys(labelValues).length;
  const eligibleJobs = (input.modelTrainingJobs ?? []).filter((job) => job.targetColumn === labelPropertyId);
  const derivedDatasets = contract.approvedLabelDataset?.derivedDatasets;
  const requiredSchemaFields = [labelPropertyId, ...(derivedDatasets?.featurePropertyIds ?? [])];
  const inputDatasetBound = eligibleJobs.some((job) => (
    requiredSchemaFields.every((propertyId) => job.inputDataset.schema.some((field) => field.id === propertyId))
    && (!derivedDatasets || job.inputDataset.resourceId === derivedDatasets.training.resourceId)
  ));
  const evaluationDatasetBound = eligibleJobs.some((job) => Boolean(
    job.evaluationDataset
    && requiredSchemaFields.every((propertyId) => job.evaluationDataset!.schema.some((field) => field.id === propertyId))
    && (!derivedDatasets || job.evaluationDataset.resourceId === derivedDatasets.evaluation.resourceId)
    && job.evaluationDataset.datasetId !== job.inputDataset.datasetId
  ));
  const runtimeStatus = input.modelRuntime?.status ?? "unavailable";
  const executionMode = input.modelRuntime?.executionMode ?? "unavailable";
  const trainingExecutionSupported = input.modelRuntime?.trainingExecutionSupported === true;
  const blockers = [
    ...(!trainingExecutionSupported ? ["training_worker_capability"] : []),
    ...(invalidLabelRecords || conflictingLabelRecords ? ["governed_label_contract"] : []),
    ...(labeledRecords < contract.minimumLabeledRecords || distinctLabelValues < contract.minimumDistinctLabelValues
      ? ["authoritative_labels_with_required_class_coverage"]
      : []),
    ...(!inputDatasetBound ? ["governed_training_dataset"] : []),
    ...(!evaluationDatasetBound ? ["independent_evaluation_dataset"] : [])
  ];
  return {
    runtimeStatus,
    executionMode,
    trainingExecutionSupported,
    projectModels: input.modelSummary?.models ?? 0,
    publishedModels: input.modelSummary?.publishedModels ?? 0,
    trainingJobs: input.modelSummary?.trainingJobs ?? 0,
    labelObjectTypeId,
    labelPropertyId,
    labelContractVersion,
    cohortRecords: cohort.length,
    labelRecords: labelRecords.length,
    validLabelRecords: labeledRecords,
    invalidLabelRecords,
    conflictingLabelRecords,
    labeledRecords,
    unlabeledRecords,
    distinctLabelValues,
    labelValues,
    inputDatasetBound,
    evaluationDatasetBound,
    eligible: blockers.length === 0,
    blockers
  };
}

function governedTrainingLabelValid(
  record: PlatformObjectRecord,
  cohortById: Map<string, PlatformObjectRecord>,
  contract: ActionPreflightTrainingContractDefinition
): boolean {
  const properties = record.properties;
  const sourceObjectId = stringValue(properties[contract.sourceObjectIdPropertyId]);
  const proposedBy = stringValue(properties[contract.proposerPropertyId]).toLocaleLowerCase();
  const reviewedBy = stringValue(properties[contract.reviewerPropertyId]).toLocaleLowerCase();
  const evidenceDigest = stringValue(properties[contract.evidenceDigestPropertyId]);
  const evidenceSnapshot = governedEvidenceSnapshot(properties[contract.evidenceSnapshotPropertyId]);
  const labelValue = stringValue(properties[contract.labelPropertyId]);
  if (!evidenceSnapshot) return false;
  return record.objectTypeId === contract.labelObjectTypeId
    && cohortById.has(sourceObjectId)
    && stringValue(properties[contract.contractVersionPropertyId]) === contract.labelContractVersion
    && stringValue(properties[contract.workflowStatusPropertyId]) === contract.approvedWorkflowStatus
    && contract.allowedLabelValues.includes(labelValue)
    && Boolean(proposedBy && reviewedBy && proposedBy !== reviewedBy)
    && /^[a-f0-9]{64}$/i.test(evidenceDigest)
    && validTimestamp(properties[contract.sourceObjectUpdatedAtPropertyId])
    && validTimestamp(properties[contract.reviewedAtPropertyId])
    && evidenceSnapshot.objectId === sourceObjectId
    && evidenceSnapshot.objectTypeId === cohortById.get(sourceObjectId)?.objectTypeId
    && evidenceSnapshot.updatedAt === stringValue(properties[contract.sourceObjectUpdatedAtPropertyId])
    && actionTypePreflightTargetSnapshotDigest(evidenceSnapshot) === evidenceDigest;
}

function governedEvidenceSnapshot(value: unknown): ActionTypePreflightTargetSnapshot | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const snapshot = value as Partial<ActionTypePreflightTargetSnapshot>;
  if (
    !stringValue(snapshot.objectTypeId)
    || !stringValue(snapshot.objectId)
    || !stringValue(snapshot.updatedAt)
    || !snapshot.properties
    || typeof snapshot.properties !== "object"
    || Array.isArray(snapshot.properties)
    || !Array.isArray(snapshot.evidencePropertyIds)
    || !Array.isArray(snapshot.missingEvidencePropertyIds)
    || snapshot.missingEvidencePropertyIds.length > 0
    || !/^[a-f0-9]{64}$/i.test(stringValue(snapshot.snapshotDigest))
  ) return null;
  return snapshot as ActionTypePreflightTargetSnapshot;
}

function validTimestamp(value: unknown): boolean {
  const timestamp = stringValue(value);
  return Boolean(timestamp && Number.isFinite(Date.parse(timestamp)));
}

function modelTrainingGates(
  policy: ActionPreflightDefinition,
  readiness: ActionTypePreflightModelTrainingReadiness
): ActionTypePreflightGate[] {
  return [
    readiness.trainingExecutionSupported && readiness.executionMode === "training_worker"
      ? readyGate(
          `${policy.id}.model_runtime_execution`,
          "model",
          "Model Studio advertises an explicitly enabled external training worker.",
          [`model-runtime:${readiness.runtimeStatus}`, "model-runtime:training_worker"]
        )
      : blockedGate(
          `${policy.id}.model_runtime_execution`,
          "model",
          "Model Studio has no explicitly enabled training worker; an endpoint or acceptance scaffold is not training capability.",
          ["model-runtime:training_worker"]
        ),
    readiness.eligible || (
      !readiness.blockers.includes("authoritative_labels_with_required_class_coverage")
      && !readiness.blockers.includes("governed_label_contract")
    )
      ? readyGate(
          `${policy.id}.training_labels`,
          "model",
          `The ${readiness.labelObjectTypeId} contract covers ${readiness.labeledRecords} labeled records across ${readiness.distinctLabelValues} label values.`,
          Object.entries(readiness.labelValues).map(([value, count]) => `label:${value}=${count}`)
        )
      : blockedGate(
          `${policy.id}.training_labels`,
          "model",
          `The training cohort is not eligible for supervised training: ${readiness.labeledRecords} labeled and ${readiness.unlabeledRecords} unlabeled records.`,
          ["authoritative_labels_with_required_class_coverage"]
        ),
    readiness.inputDatasetBound && readiness.evaluationDatasetBound
      ? readyGate(
          `${policy.id}.training_datasets`,
          "model",
          `A governed training dataset and separate evaluation dataset are bound to ${readiness.labelContractVersion}.`,
          ["training-dataset:bound", "evaluation-dataset:bound"]
        )
      : blockedGate(
          `${policy.id}.training_datasets`,
          "model",
          `No governed training and independent evaluation dataset pair is bound to ${readiness.labelContractVersion}.`,
          [
            ...(!readiness.inputDatasetBound ? ["governed_training_dataset"] : []),
            ...(!readiness.evaluationDatasetBound ? ["independent_evaluation_dataset"] : [])
          ]
        )
  ];
}

function evaluateEvidenceRules(
  policy: ActionPreflightDefinition,
  record: PlatformObjectRecord
): ActionTypePreflightGate[] {
  return (policy.evidenceRules ?? []).map((rule) => {
    const value = stringValue(record.properties[rule.propertyId]);
    const populatedEmptyFields = (rule.emptyPropertyIds ?? []).filter(
      (propertyId) => evidenceValuePresent(record.properties[propertyId])
    );
    const ready = rule.allowedValues.includes(value) && !populatedEmptyFields.length;
    return ready
      ? readyGate(
          `${policy.id}.${rule.id}`,
          "evidence",
          rule.readyMessage,
          [`property:${rule.propertyId}=${value}`, ...(rule.emptyPropertyIds ?? []).map((id) => `property:${id}=empty`)]
        )
      : blockedGate(
          `${policy.id}.${rule.id}`,
          "evidence",
          rule.blockedMessage,
          [
            ...(rule.allowedValues.includes(value) ? [] : [`${rule.propertyId}=one_of(${rule.allowedValues.join("|")})`]),
            ...populatedEmptyFields.map((propertyId) => `${propertyId}=empty`)
          ]
        );
  });
}

function actionAuthorization(input: BuildActionTypePreflightInput): ActionTypePreflightAuthorization {
  const allowedRoles = uniqueStrings(input.actionType.authorization?.allowedRoles ?? []);
  const principalRoles = uniqueStrings(input.principal.roles ?? []);
  const allowedGroups = uniqueStrings(input.actionType.authorization?.allowedGroups ?? []);
  const principalGroups = uniqueStrings(input.principal.groups ?? []);
  const requiredActorMarkings = uniqueStrings(input.actionType.authorization?.requiredActorMarkings ?? []);
  const verifiedActorMarkings = uniqueStrings(input.verifiedActorMarkings ?? []);
  return {
    ...(input.principal.id ? { principalId: input.principal.id } : {}),
    allowedRoles,
    principalRoles,
    roleMatched: allowedRoles.length === 0,
    allowedGroups,
    principalGroups,
    groupMatched: !allowedGroups.length || allowedGroups.some((group) => principalGroups.includes(group)),
    requiredActorMarkings,
    verifiedActorMarkings,
    // Retired actor-marking fields are never accepted as a runtime grant. Keep
    // them visible as blockers until the Action is republished on the v1
    // read/write access-constraint contract.
    missingActorMarkings: requiredActorMarkings
  };
}

function resolveModelBinding(
  input: BuildActionTypePreflightInput,
  policy: ActionPreflightDefinition
): ActionTypePreflightModelBinding {
  const actionModel = input.actionType.modelBinding;
  const configured = Boolean(actionModel?.modelId && actionModel.modelVersion && actionModel.contractDigest);
  const base = {
    required: policy.model?.required ?? false,
    configured,
    bound: false,
    ...(actionModel?.modelId ? { modelId: actionModel.modelId } : {}),
    ...(actionModel?.modelVersion ? { modelVersion: actionModel.modelVersion } : {}),
    ...(actionModel?.contractDigest ? { contractDigest: actionModel.contractDigest } : {}),
    ...(actionModel?.resultObjectTypeId || policy.model?.resultObjectTypeId
      ? { resultObjectTypeId: actionModel?.resultObjectTypeId ?? policy.model?.resultObjectTypeId }
      : {})
  };
  if (!configured) return { ...base, registryStatus: "unconfigured" };
  if (input.modelRegistryAvailable === false) return { ...base, registryStatus: "registry_unavailable" };
  const model = input.registeredModel;
  if (!model || model.modelId !== actionModel!.modelId) return { ...base, registryStatus: "model_not_found" };
  const version = model.versions.find((item) => item.versionId === actionModel!.modelVersion);
  if (!version) return { ...base, registryStatus: "version_not_found" };
  const registryContractDigest = modelStudioVersionContractDigest(model, version);
  const withRegistryDigest = { ...base, registryContractDigest };
  if (model.status !== "published" || version.status !== "published") {
    return { ...withRegistryDigest, registryStatus: "version_not_published" };
  }
  if (version.contractDigest !== registryContractDigest || actionModel!.contractDigest !== registryContractDigest) {
    return { ...withRegistryDigest, registryStatus: "contract_mismatch" };
  }
  return { ...withRegistryDigest, bound: true, registryStatus: "verified" };
}

function modelBlockerMessage(status: ActionTypePreflightModelBinding["registryStatus"]): string {
  if (status === "registry_unavailable") return "Model Studio is unavailable, so the configured model binding cannot be verified.";
  if (status === "model_not_found") return "The configured assessment model does not exist in the project Model Studio registry.";
  if (status === "version_not_found") return "The configured assessment model version does not exist in the project Model Studio registry.";
  if (status === "version_not_published") return "The configured assessment model version has not been published in Model Studio.";
  if (status === "contract_mismatch") return "The configured model contract digest does not match the immutable Model Studio version contract.";
  return "No governed assessment model ID, immutable model version, or input contract digest is configured.";
}

function modelMissingEvidence(model: ActionTypePreflightModelBinding): string[] {
  if (model.registryStatus === "unconfigured") return ["modelId", "modelVersion", "contractDigest"];
  if (model.registryStatus === "registry_unavailable") return ["model-studio:available"];
  if (model.registryStatus === "model_not_found") return [`model:${model.modelId ?? "unknown"}`];
  if (model.registryStatus === "version_not_found") return [`model-version:${model.modelVersion ?? "unknown"}`];
  if (model.registryStatus === "version_not_published") return [`model-version:${model.modelVersion ?? "unknown"}:published`];
  if (model.registryStatus === "contract_mismatch") return [`contract:${model.contractDigest ?? "unknown"}`, `registry-contract:${model.registryContractDigest ?? "unknown"}`];
  return [];
}

function boundedSource(source: PlatformObjectRecord["source"]): NonNullable<ActionTypePreflightResponse["target"]["source"]> {
  if (!source) return {};
  return Object.fromEntries(Object.entries({
    sourceSystem: source.sourceSystem,
    dataSourceId: source.dataSourceId,
    recordId: source.recordId,
    providerId: source.providerId,
    sourceInstanceId: source.sourceInstanceId,
    latestSyncSnapshotId: source.latestSyncSnapshotId,
    providerVersion: source.providerVersion
  }).filter((entry): entry is [string, string] => typeof entry[1] === "string" && Boolean(entry[1].trim())));
}

function sourceIdentityRefs(source: NonNullable<ActionTypePreflightResponse["target"]["source"]>): string[] {
  return Object.entries(source).map(([key, value]) => `source:${key}=${value}`);
}

function modelEvidenceRefs(model: ActionTypePreflightModelBinding): string[] {
  return [
    model.modelId ? `model:${model.modelId}` : undefined,
    model.modelVersion ? `model-version:${model.modelVersion}` : undefined,
    model.contractDigest ? `contract:${model.contractDigest}` : undefined,
    "model-studio:verified"
  ].filter((value): value is string => Boolean(value));
}

function authorizationEvidenceRefs(authorization: ActionTypePreflightAuthorization): string[] {
  return [
    ...authorization.principalRoles.map((role) => `role:${role}`),
    ...authorization.principalGroups.map((group) => `group:${group}`),
    ...authorization.verifiedActorMarkings.map((marking) => `marking:${marking}`)
  ];
}

function nextActions(
  model: ActionTypePreflightModelBinding,
  authorization: ActionTypePreflightAuthorization,
  missingParameterIds: string[]
): string[] {
  return [
    ...(!model.bound ? [modelNextAction(model)] : []),
    ...(!model.bound && model.trainingReadiness && !model.trainingReadiness.trainingExecutionSupported
      ? ["Attach a real isolated training worker and explicitly attest its training execution capability; do not promote the acceptance scaffold."]
      : []),
    ...(!model.bound && model.trainingReadiness && model.trainingReadiness.blockers.includes("authoritative_labels_with_required_class_coverage")
      ? [`Create an authoritative ${model.trainingReadiness.labelObjectTypeId} workflow with the required governed class coverage; keep unreviewed records unlabeled.`]
      : []),
    ...(!model.bound && model.trainingReadiness && (!model.trainingReadiness.inputDatasetBound || !model.trainingReadiness.evaluationDatasetBound)
      ? [`Bind separate, lineage-backed training and evaluation datasets to the explicit ${model.trainingReadiness.labelPropertyId} target contract.`]
      : []),
    ...(!authorization.roleMatched ? ["Republish the ActionType without retired role authorization; use group-based Current User submission criteria."] : []),
    ...(!authorization.groupMatched ? ["Assign the principal to one of the ActionType's allowed groups."] : []),
    ...(authorization.missingActorMarkings.length ? ["Republish the ActionType with read/write access constraints; retired actor-marking authorization is blocked."] : []),
    ...(missingParameterIds.length ? [`Collect operator inputs only after structural gates pass: ${missingParameterIds.join(", ")}.`] : []),
    "Keep proposal creation and all result writes disabled while any preflight blocker remains."
  ];
}

function modelNextAction(model: ActionTypePreflightModelBinding): string {
  if (model.registryStatus === "registry_unavailable") return "Restore Model Studio availability before trusting the configured model binding.";
  if (model.registryStatus === "model_not_found") return "Register the configured assessment model in this project Model Studio registry.";
  if (model.registryStatus === "version_not_found") return "Register the configured immutable model version in this project Model Studio registry.";
  if (model.registryStatus === "version_not_published") return "Complete governed Model Studio promotion for the configured model version.";
  if (model.registryStatus === "contract_mismatch") return "Replace the Action binding digest with the verified immutable Model Studio version contract digest.";
  return "Bind an approved assessment model ID, immutable version, and input contract digest.";
}

function readyGate(
  id: string,
  category: ActionTypePreflightGate["category"],
  message: string,
  evidenceRefs: string[]
): ActionTypePreflightGate {
  return { id, category, status: "ready", message, evidenceRefs, missing: [] };
}

function warningGate(
  id: string,
  category: ActionTypePreflightGate["category"],
  message: string,
  missing: string[]
): ActionTypePreflightGate {
  return { id, category, status: "warning", message, evidenceRefs: [], missing };
}

function blockedGate(
  id: string,
  category: ActionTypePreflightGate["category"],
  message: string,
  missing: string[]
): ActionTypePreflightGate {
  return { id, category, status: "blocked", message, evidenceRefs: [], missing };
}

function evidenceValuePresent(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim() !== "";
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean))).sort();
}

function digest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
