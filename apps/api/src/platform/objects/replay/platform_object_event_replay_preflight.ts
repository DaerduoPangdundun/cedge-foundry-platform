import type {
  PlatformObjectEventReplaySourceCandidate,
  PlatformObjectProviderMetadata,
  PlatformObjectSetAccessRequest,
  PlatformObjectSetEventReplayPreflightReadOptions,
  PlatformObjectSetEventReplayPreflightResponse,
  PlatformObjectSetIndexRebuildPreflightResponse
} from "#shared/objects";
import type { PlatformObjectService } from "../../../core/runtime/platform_runtime_services.js";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../../projects/platform_project_contract.js";
import {
  DATA_PIPELINE_RESOURCE_TYPE,
  type PipelineDeploymentArtifact,
  type PipelineEventReplaySourceDeclaration,
  type PipelineLocalOutputRecord,
  type PipelineWorkspaceState
} from "#shared";
import { parseOntologyProjectDatasetDataSourceId } from "../../../ontology/registry/platform_ontology_dataset_sources.js";
import {
  digest,
  resolvePlatformObjectEventReplayAdapter,
  type PlatformObjectEventReplayAdapterInput
} from "./platform_object_event_replay_adapters.js";
import { evaluatePipelineEventReplaySourceContract } from "../../../pipeline/scheduling/event_replay_source_contract.js";
import { mapWithConcurrency } from "../../../core/limits/platform_concurrency.js";

export const PLATFORM_OBJECT_EVENT_REPLAY_SOURCE_READ_CONCURRENCY = 8;

export class PlatformObjectEventReplayPreflightError extends Error {
  constructor(message: string, readonly status: number = 400) {
    super(message);
  }
}

export interface PlatformObjectEventReplayPreparedSource {
  preflight: PlatformObjectSetEventReplayPreflightResponse;
  executionSource?: {
    provider: PlatformObjectProviderMetadata;
    input: PlatformObjectEventReplayAdapterInput;
  };
}

export function createPlatformObjectEventReplayPreflightService(options: {
  objects: PlatformObjectService;
  projects?: PlatformProjectService;
}) {
  const prepare = async (
      objectSetId: string,
      readOptions: PlatformObjectSetEventReplayPreflightReadOptions,
      access: PlatformObjectSetAccessRequest
    ): Promise<PlatformObjectEventReplayPreparedSource> => {
      const projectId = access.projectId?.trim();
      if (!projectId) throw new PlatformObjectEventReplayPreflightError("Event replay preflight requires project scope", 400);
      if (!options.objects.indexRebuildPreflight || !options.objects.getSavedObjectSet || !options.objects.providers) {
        throw new PlatformObjectEventReplayPreflightError("Event replay preflight dependencies are unavailable", 501);
      }
      if (!options.projects?.getResource) {
        throw new PlatformObjectEventReplayPreflightError("Project resource inspection is unavailable", 501);
      }
      const [indexPreflight, saved, registry] = await Promise.all([
        options.objects.indexRebuildPreflight(objectSetId, readOptions, access),
        options.objects.getSavedObjectSet(objectSetId, access, { objectIdsLimit: 1 }),
        options.objects.providers({ projectId, scope: "project" }, access)
      ]);
      if (!indexPreflight || !saved) throw new PlatformObjectEventReplayPreflightError("Saved ObjectSet was not found", 404);
      if (saved.access && !saved.access.ok) throw new PlatformObjectEventReplayPreflightError("Saved ObjectSet access denied", 403);
      if (saved.objectSet.membershipVersion !== indexPreflight.membership.version) {
        throw new PlatformObjectEventReplayPreflightError("Saved ObjectSet membership changed during event replay preflight", 409);
      }
      const objectTypeId = readOptions.objectTypeId ?? indexPreflight.objectTypeId;
      if (!objectTypeId) throw new PlatformObjectEventReplayPreflightError("Event replay preflight requires an object type", 400);
      const lineageDataSources = new Set(saved.objectSet.lineage?.dataSourceIds ?? []);
      const providers = registry.providers.filter((provider) =>
        provider.objectTypeId === objectTypeId &&
        (!lineageDataSources.size || lineageDataSources.has(provider.dataSourceId))
      );
      const projectAccess = projectAccessOptions(access);
      const evaluatedSources = (await mapWithConcurrency(
        providers,
        PLATFORM_OBJECT_EVENT_REPLAY_SOURCE_READ_CONCURRENCY,
        async (provider) => {
          const binding = parseOntologyProjectDatasetDataSourceId(provider.dataSourceId);
          if (!binding || binding.projectId !== projectId) {
            return [{ candidate: blockedProviderCandidate(provider, projectId, binding?.resourceId, "provider_not_bound_to_project_dataset") }];
          }
          try {
            const response = await options.projects!.getResource!(projectId, binding.resourceId, projectAccess);
            if (response.resource.resourceType !== DATA_PIPELINE_RESOURCE_TYPE) {
              return [{ candidate: blockedProviderCandidate(provider, projectId, binding.resourceId, "source_resource_is_not_a_data_pipeline") }];
            }
            const workspace = pipelineWorkspace(response.resource.metadata);
            if (!workspace) {
              return [{ candidate: blockedProviderCandidate(provider, projectId, binding.resourceId, "pipeline_workspace_unavailable") }];
            }
            const outputs = workspace.localOutputs.filter((output) => output.ontologyOutput?.objectTypeId === objectTypeId);
            if (!outputs.length) {
              return [{ candidate: blockedProviderCandidate(provider, projectId, binding.resourceId, "pipeline_output_not_bound_to_object_type") }];
            }
            return outputs.map((output) => evaluateOutputCandidate({
              provider,
              projectId,
              resourceId: binding.resourceId,
              workspace,
              output,
              requestedAt: readOptions.at,
              longitudePropertyId: readOptions.longitudePropertyId,
              latitudePropertyId: readOptions.latitudePropertyId
            }));
          } catch {
            return [{ candidate: blockedProviderCandidate(provider, projectId, binding.resourceId, "pipeline_resource_not_readable") }];
          }
        }
      )).flat();
      const sources = evaluatedSources.map((source) => source.candidate);
      const declared = sources.filter((source) => Boolean(source.declaration));
      const validated = sources.filter((source) => source.status === "validated");
      const qualificationBlockers = Array.from(new Set([
        ...(providers.length ? [] : ["no_object_provider_for_saved_object_set_source"]),
        ...sources.flatMap((source) => source.blockers)
      ])).sort();
      const authoritativeEventSourceValidated = validated.length > 0;
      const requestedAtCovered = validated.some((source) => source.evidence.requestedAtCovered);
      const qualified = evaluatedSources.filter((source) => source.candidate.status === "validated" && source.stagingInput);
      const replay = qualified.length === 1
        ? buildReplayPlanAndStaging({
            source: qualified[0]!,
            projectId,
            objectSetId,
            objectTypeId,
            membershipVersion: indexPreflight.membership.version,
            requestedAt: readOptions.at,
            longitudePropertyId: readOptions.longitudePropertyId,
            latitudePropertyId: readOptions.latitudePropertyId,
            expectedObjectIndexSnapshotId: indexPreflight.current.snapshot?.snapshotId ?? null
          })
        : undefined;
      const publicationGate = eventReplayPublicationGate(indexPreflight, objectSetId);
      const preflight: PlatformObjectSetEventReplayPreflightResponse = {
        ok: true,
        kind: "object_set_event_replay_preflight",
        generatedAt: new Date().toISOString(),
        objectSetId,
        objectTypeId,
        requestedAt: readOptions.at,
        spatial: {
          longitudePropertyId: readOptions.longitudePropertyId,
          latitudePropertyId: readOptions.latitudePropertyId
        },
        readOnly: true,
        scope: {
          projectId,
          ...(access.resourceId ? { resourceId: access.resourceId } : {}),
          ...(access.resourceType ? { resourceType: access.resourceType } : {})
        },
        membership: {
          version: indexPreflight.membership.version,
          total: indexPreflight.membership.total
        },
        historicalRecovery: indexPreflight.historicalRecovery,
        sources,
        qualification: {
          candidates: sources.length,
          declared: declared.length,
          validated: validated.length,
          authoritativeEventSourceValidated,
          requestedAtCovered,
          executable: false,
          blockers: qualificationBlockers
        },
        ...(replay ? { replayPlan: replay.plan, staging: replay.staging } : {}),
        publicationGate,
        governance: {
          executionExposed: false,
          requiredGates: [
            "project read authorization",
            "server-attested Pipeline event replay source onboarding",
            "deployed immutable pipeline artifact",
            "declared event-time and completeness watermark",
            "stable object identity and deterministic ordering",
            "validated change operation semantics",
            "valid operational replay licence grant",
            "declared retention policy and proven retention window",
            "requested timestamp coverage",
            "independent replay projection approval",
            "complete retained historical base and rollback anchor",
            "dedicated historical append CAS and Dataset Kernel ledger"
          ]
        },
        diagnostics: [
          "This preflight is read-only and does not replay events or publish historical Object Index snapshots.",
          "Replay source qualification is derived from project Object Providers, server-attested Pipeline onboarding, and deployed output governance; Gotham does not infer business fields or trust client-supplied registrations.",
          ...(publicationGate.completeHistoricalBaseValidated
            ? [`Complete historical base ${publicationGate.historicalBase!.snapshotId} is bound as a rollback anchor; publication still requires independent approval and worker-side immutable-plan revalidation.`]
            : ["No complete retained historical base covers the Saved ObjectSet at requestedAt; current state cannot be backfilled as history."]),
          ...(authoritativeEventSourceValidated && requestedAtCovered
            ? ["At least one source satisfies the source capability gate; publication remains closed unless the complete historical base and independent approval gates also pass."]
            : ["No source currently satisfies the complete event replay source gate for the requested timestamp."])
        ]
      };
      const preparedSource = replay && qualified.length === 1 ? qualified[0] : undefined;
      return {
        preflight,
        ...(preparedSource?.provider && preparedSource.stagingInput ? {
          executionSource: {
            provider: preparedSource.provider,
            input: {
              ...preparedSource.stagingInput,
              planDigest: replay!.plan.planDigest,
              requestedAt: readOptions.at
            }
          }
        } : {})
      };
    };
  return {
    preflight: async (
      objectSetId: string,
      readOptions: PlatformObjectSetEventReplayPreflightReadOptions,
      access: PlatformObjectSetAccessRequest
    ): Promise<PlatformObjectSetEventReplayPreflightResponse> =>
      (await prepare(objectSetId, readOptions, access)).preflight,
    prepare
  };
}

function eventReplayPublicationGate(
  preflight: PlatformObjectSetIndexRebuildPreflightResponse,
  objectSetId: string
): PlatformObjectSetEventReplayPreflightResponse["publicationGate"] {
  const snapshot = preflight.trigger.snapshot;
  const coverage = preflight.trigger.coverage;
  const complete = Boolean(
    snapshot &&
    coverage.state === "available" &&
    coverage.snapshotObjects === coverage.membershipMembers &&
    coverage.spatiallyEligibleObjects === coverage.membershipMembers
  );
  if (!complete || !snapshot) {
    return {
      state: "blocked",
      completeHistoricalBaseValidated: false,
      officialHistoryWriteAllowed: false,
      blockers: ["complete_historical_base_snapshot_unavailable"]
    };
  }
  return {
    state: "ready_for_publish_implementation",
    completeHistoricalBaseValidated: true,
    historicalBase: {
      snapshotId: snapshot.snapshotId,
      indexedAt: snapshot.indexedAt,
      membershipVersion: preflight.membership.version,
      membershipMembers: coverage.membershipMembers,
      snapshotObjects: coverage.snapshotObjects,
      spatiallyEligibleObjects: coverage.spatiallyEligibleObjects,
      rollbackAnchorDigest: digest({
        objectSetId,
        membershipVersion: preflight.membership.version,
        requestedAt: preflight.trigger.requestedAt,
        snapshot,
        coverage
      })
    },
    officialHistoryWriteAllowed: false,
    blockers: []
  };
}

interface EvaluatedReplaySource {
  candidate: PlatformObjectEventReplaySourceCandidate;
  provider?: PlatformObjectProviderMetadata;
  stagingInput?: Omit<PlatformObjectEventReplayAdapterInput, "planDigest" | "requestedAt">;
}

function evaluateOutputCandidate(input: {
  provider: PlatformObjectProviderMetadata;
  projectId: string;
  resourceId: string;
  workspace: PipelineWorkspaceState;
  output: PipelineLocalOutputRecord;
  requestedAt: string;
  longitudePropertyId: string;
  latitudePropertyId: string;
}): EvaluatedReplaySource {
  const artifact = input.workspace.deployment?.artifacts?.find((candidate) => candidate.targetId === input.output.id);
  const declaration = input.output.governance?.eventReplay;
  if (!declaration) {
    return { candidate: {
      ...candidateIdentity(input),
      outputId: input.output.id,
      outputName: input.output.targetName,
      evidence: emptyEvidence({ deployed: input.workspace.deployment?.status === "succeeded", immutableArtifact: Boolean(artifact), eventRows: artifact?.rowCount ?? 0 }),
      status: "not_declared",
      blockers: ["event_replay_capability_not_declared"]
    } };
  }
  return evaluatedDeclaredCandidate(input, declaration, artifact);
}

function evaluatedDeclaredCandidate(
  input: Parameters<typeof evaluateOutputCandidate>[0],
  declaration: PipelineEventReplaySourceDeclaration,
  artifact: PipelineDeploymentArtifact | undefined
): EvaluatedReplaySource {
  const blockers: string[] = [];
  const sourceContract = evaluatePipelineEventReplaySourceContract({
    scope: {
      projectId: input.projectId,
      resourceId: input.resourceId,
      outputId: input.output.id,
      outputCreatedAt: input.output.createdAt
    },
    declaration,
    registration: input.output.governance?.eventReplayRegistration,
    evaluatedAt: new Date().toISOString(),
    requestedAt: input.requestedAt
  });
  blockers.push(...sourceContract.blockers);
  const retention = declaration.sourceContract?.retention;
  const licence = declaration.sourceContract?.licence;
  const deployed = input.workspace.deployment?.status === "succeeded";
  const immutableArtifact = Boolean(artifact && artifact.materializedAt && artifact.targetId === input.output.id);
  if (!deployed) blockers.push("pipeline_not_deployed");
  if (!immutableArtifact) blockers.push("deployed_artifact_missing");
  const columns = artifact?.columns ?? input.output.preview.columns;
  const rows = artifact?.rows ?? [];
  const columnIndex = new Map(columns.map((column, index) => [column.key, index]));
  const requiredColumns = [
    declaration.eventTimeColumnKey,
    declaration.completenessWatermarkColumnKey,
    retention?.retentionStartColumnKey,
    ...declaration.objectIdentityColumnKeys,
    ...(declaration.sequenceColumnKey ? [declaration.sequenceColumnKey] : []),
    ...(declaration.operationColumnKey ? [declaration.operationColumnKey] : [])
  ];
  const schemaValidated = requiredColumns.every((column) => Boolean(column) && columnIndex.has(column));
  if (!schemaValidated) blockers.push("declared_replay_columns_missing");
  const pipelinePrimaryKey = input.output.ontologyOutput?.primaryKeyColumnKey ?? input.provider.primaryKey;
  const identityValidated = schemaValidated && declaration.objectIdentityColumnKeys.includes(pipelinePrimaryKey) && rows.every((row) =>
    declaration.objectIdentityColumnKeys.every((column) => Boolean(row[columnIndex.get(column)!]?.trim()))
  );
  if (!identityValidated) blockers.push("object_identity_not_bound_to_provider_primary_key");
  const eventTimes = schemaValidated ? validTimes(rows, columnIndex.get(declaration.eventTimeColumnKey)!) : [];
  const watermarks = schemaValidated ? validTimes(rows, columnIndex.get(declaration.completenessWatermarkColumnKey)!) : [];
  const retentionStarts = schemaValidated
    ? validTimes(rows, columnIndex.get(retention!.retentionStartColumnKey)!)
    : [];
  if (eventTimes.length !== rows.length || watermarks.length !== rows.length || !rows.length) blockers.push("event_time_or_completeness_watermark_invalid");
  const orderingValidated = schemaValidated && identityValidated && deterministicOrdering(rows, columnIndex, declaration);
  if (!orderingValidated) blockers.push("event_ordering_not_deterministic");
  const operationSemanticsValidated = declaration.payloadMode === "full_object_state" && (
    declaration.mode === "append_events" ||
    Boolean(declaration.operationColumnKey && rows.every((row) => ["upsert", "delete"].includes(row[columnIndex.get(declaration.operationColumnKey!)!]?.trim().toLowerCase() ?? "")))
  );
  if (!operationSemanticsValidated) blockers.push(declaration.payloadMode === "domain_event" ? "domain_event_projection_adapter_required" : "change_operation_semantics_invalid");
  const licenceValidated = sourceContract.licencePolicyValidated && input.output.governance?.dataClass !== "synthetic";
  if (!licenceValidated) blockers.push("operational_replay_use_not_permitted");
  const requestedAtMs = Date.parse(input.requestedAt);
  const earliestEventMs = eventTimes.length ? Math.min(...eventTimes) : Number.NaN;
  const latestEventMs = eventTimes.length ? Math.max(...eventTimes) : Number.NaN;
  const latestWatermarkMs = watermarks.length ? Math.min(...watermarks) : Number.NaN;
  const retentionStartMs = retentionStarts.length ? Math.max(...retentionStarts) : Number.NaN;
  const minimumRetentionMs = (retention?.minimumRetentionDays ?? Number.NaN) * 86_400_000;
  const retentionWindowValidated = sourceContract.retentionPolicyValidated &&
    retentionStarts.length === rows.length && rows.length > 0 &&
    Number.isFinite(retentionStartMs) && Number.isFinite(latestWatermarkMs) &&
    latestWatermarkMs - retentionStartMs >= minimumRetentionMs;
  if (!retentionWindowValidated) blockers.push("event_replay_retention_window_not_proven");
  const requestedAtCovered = Number.isFinite(requestedAtMs) && earliestEventMs <= requestedAtMs &&
    retentionStartMs <= requestedAtMs && latestWatermarkMs >= requestedAtMs;
  if (!requestedAtCovered) blockers.push("requested_timestamp_outside_proven_event_coverage");
  const candidate: PlatformObjectEventReplaySourceCandidate = {
    ...candidateIdentity(input),
    outputId: input.output.id,
    outputName: input.output.targetName,
    ...(artifact ? { deploymentArtifactId: artifact.targetId } : {}),
    declaration,
    evidence: {
      deployed,
      immutableArtifact,
      onboardingValidated: sourceContract.onboardingValidated,
      schemaValidated,
      identityValidated,
      orderingValidated,
      operationSemanticsValidated,
      licenceValidated,
      retentionPolicyValidated: sourceContract.retentionPolicyValidated,
      retentionWindowValidated,
      requestedAtCovered,
      eventRows: rows.length,
      ...(Number.isFinite(earliestEventMs) ? { earliestEventAt: new Date(earliestEventMs).toISOString() } : {}),
      ...(Number.isFinite(latestEventMs) ? { latestEventAt: new Date(latestEventMs).toISOString() } : {}),
      ...(Number.isFinite(latestWatermarkMs) ? { latestCompletenessWatermarkAt: new Date(latestWatermarkMs).toISOString() } : {}),
      ...(Number.isFinite(retentionStartMs) ? { retentionStartAt: new Date(retentionStartMs).toISOString() } : {}),
      ...(licence?.validUntil && Number.isFinite(Date.parse(licence.validUntil))
        ? { licenceValidUntil: new Date(Date.parse(licence.validUntil)).toISOString() }
        : {}),
      licenceValidityMode: licence?.validityMode ?? "fixed_term",
      sourceContractDigest: sourceContract.contractDigest
    },
    status: blockers.length ? "blocked" : "validated",
    blockers: Array.from(new Set(blockers)).sort()
  };
  return {
    candidate,
    provider: input.provider,
    ...(candidate.status === "validated" && artifact ? {
      stagingInput: { declaration, columns: artifact.columns, rows: artifact.rows }
    } : {})
  };
}

function buildReplayPlanAndStaging(input: {
  source: EvaluatedReplaySource;
  projectId: string;
  objectSetId: string;
  objectTypeId: string;
  membershipVersion: string;
  requestedAt: string;
  longitudePropertyId: string;
  latitudePropertyId: string;
  expectedObjectIndexSnapshotId: string | null;
}) {
  const source = input.source.candidate;
  const stagingInput = input.source.stagingInput!;
  const adapter = resolvePlatformObjectEventReplayAdapter(stagingInput.declaration);
  if (!adapter || !source.resourceId || !source.outputId || !source.deploymentArtifactId) return undefined;
  const evidenceDigest = digest({
    providerId: source.providerId,
    dataSourceId: source.dataSourceId,
    resourceId: source.resourceId,
    outputId: source.outputId,
    deploymentArtifactId: source.deploymentArtifactId,
    declaration: source.declaration,
    evidence: source.evidence,
    columns: stagingInput.columns,
    rows: stagingInput.rows
  });
  const planBasis = {
    planVersion: 1 as const,
    projectId: input.projectId,
    objectSetId: input.objectSetId,
    objectTypeId: input.objectTypeId,
    membershipVersion: input.membershipVersion,
    requestedAt: input.requestedAt,
    spatial: {
      longitudePropertyId: input.longitudePropertyId,
      latitudePropertyId: input.latitudePropertyId
    },
    source: {
      providerId: source.providerId,
      dataSourceId: source.dataSourceId,
      resourceId: source.resourceId,
      outputId: source.outputId,
      deploymentArtifactId: source.deploymentArtifactId,
      evidenceDigest
    },
    adapter: adapter.descriptor,
    target: {
      kind: "isolated_event_replay_staging" as const,
      officialHistoryWriteAllowed: false as const,
      expectedObjectIndexSnapshotId: input.expectedObjectIndexSnapshotId
    },
    approvalRequired: true as const,
    executable: false as const
  };
  const planDigest = digest(planBasis);
  return {
    plan: { ...planBasis, planDigest },
    staging: adapter.stage({ ...stagingInput, planDigest, requestedAt: input.requestedAt })
  };
}

function candidateIdentity(input: { provider: { id: string; dataSourceId: string; objectTypeId: string }; projectId: string; resourceId: string }) {
  return {
    providerId: input.provider.id,
    dataSourceId: input.provider.dataSourceId,
    objectTypeId: input.provider.objectTypeId,
    projectId: input.projectId,
    resourceId: input.resourceId
  };
}

function blockedProviderCandidate(
  provider: { id: string; dataSourceId: string; objectTypeId: string },
  projectId: string,
  resourceId: string | undefined,
  blocker: string
): PlatformObjectEventReplaySourceCandidate {
  return {
    providerId: provider.id,
    dataSourceId: provider.dataSourceId,
    objectTypeId: provider.objectTypeId,
    projectId,
    ...(resourceId ? { resourceId } : {}),
    evidence: emptyEvidence(),
    status: "blocked",
    blockers: [blocker]
  };
}

function emptyEvidence(overrides: Partial<PlatformObjectEventReplaySourceCandidate["evidence"]> = {}): PlatformObjectEventReplaySourceCandidate["evidence"] {
  return {
    deployed: false,
    immutableArtifact: false,
    onboardingValidated: false,
    schemaValidated: false,
    identityValidated: false,
    orderingValidated: false,
    operationSemanticsValidated: false,
    licenceValidated: false,
    retentionPolicyValidated: false,
    retentionWindowValidated: false,
    requestedAtCovered: false,
    eventRows: 0,
    ...overrides
  };
}

function pipelineWorkspace(metadata: Record<string, unknown> | undefined): PipelineWorkspaceState | null {
  const workspace = metadata?.pipelineWorkspace;
  if (!workspace || typeof workspace !== "object" || Array.isArray(workspace)) return null;
  const candidate = workspace as Partial<PipelineWorkspaceState>;
  return candidate.version === 1 && Array.isArray(candidate.localOutputs) ? candidate as PipelineWorkspaceState : null;
}

function deterministicOrdering(
  rows: string[][],
  indexes: Map<string, number>,
  declaration: PipelineEventReplaySourceDeclaration
): boolean {
  const keys = new Set<string>();
  for (const row of rows) {
    const values = [
      ...declaration.objectIdentityColumnKeys.map((column) => row[indexes.get(column)!]?.trim() ?? ""),
      row[indexes.get(declaration.eventTimeColumnKey)!]?.trim() ?? "",
      ...(declaration.sequenceColumnKey ? [row[indexes.get(declaration.sequenceColumnKey)!]?.trim() ?? ""] : [])
    ];
    if (values.some((value) => !value)) return false;
    const key = JSON.stringify(values);
    if (keys.has(key)) return false;
    keys.add(key);
  }
  return rows.length > 0;
}

function validTimes(rows: string[][], index: number): number[] {
  return rows.map((row) => Date.parse(row[index]?.trim() ?? "")).filter(Number.isFinite);
}

function projectAccessOptions(access: PlatformObjectSetAccessRequest): PlatformProjectAccessOptions {
  return {
    ...(access.principal?.id ? { actor: access.principal.id } : {}),
    ...(access.principal?.groups?.length ? { actorGroups: access.principal.groups } : {})
  };
}
