import type {
  SimulationRunResponse,
  SimulationScenarioResponse,
  SimulationTickResponse
} from "#shared/simulation";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import type {
  PlatformSimulationService,
  SimulationProjectContext
} from "../../../../core/runtime/services/platform_runtime_object_services.js";
import {
  normalizeSimulationCapabilityProfile
} from "../../profile-registry/simulation_profile_contract.js";
import { SimulationServiceError } from "../../contracts/simulation_errors.js";
import { MARITIME_PORT_CALL_SCENARIO_PARAMETER } from "./maritime_port_call_input.js";
import {
  materializeMaritimePortCallScenario,
  type MaritimePortCallObjectReader,
  type MaritimePortCallScenarioPerturbations
} from "./maritime_port_call_ontology_materializer.js";

export interface MaritimePortCallBootstrapRequest {
  readonly actor?: string;
  readonly objects: MaritimePortCallObjectReader;
  readonly objectSetAccess: PlatformObjectSetAccessRequest;
  readonly portCallId: string;
  readonly savedObjectSetId: string;
  readonly perturbations: MaritimePortCallScenarioPerturbations;
  readonly ontologyBindings: unknown;
  readonly simulationBinding: unknown;
  readonly evidenceBindings?: unknown;
  readonly scenarioName?: string;
  readonly scenarioDescription?: string;
  readonly scenarioId?: string;
  readonly runId?: string;
  readonly snapshotId?: string;
  readonly scope?: SimulationProjectContext & { readonly objectSetAccess?: PlatformObjectSetAccessRequest };
}

export interface MaritimePortCallBootstrapResponse {
  readonly ok: true;
  readonly kind: "simulation_maritime_port_call_bootstrap";
  readonly generatedAt: string;
  readonly scenario: SimulationScenarioResponse;
  readonly run: SimulationRunResponse;
  readonly tick: SimulationTickResponse;
  readonly lineage: MaritimePortCallBootstrapLineage;
}

export interface MaritimePortCallBootstrapPreviewResponse {
  readonly ok: true;
  readonly kind: "simulation_maritime_port_call_bootstrap_preview";
  readonly generatedAt: string;
  readonly subject: Awaited<ReturnType<typeof materializeMaritimePortCallScenario>>["subject"];
  readonly scenario: {
    readonly scenarioId: string;
    readonly name: string;
    readonly description?: string;
    readonly profile: string;
    readonly allowedActionTypeIds: readonly string[];
  };
  readonly run: { readonly runId: string };
  readonly snapshot: {
    readonly snapshotId: string;
    readonly sourceSavedObjectSetId: string;
    readonly objectCount: number;
    readonly linkCount: number;
    readonly frozenAt: string;
  };
  readonly lineage: MaritimePortCallBootstrapLineage;
}

export async function previewMaritimePortCallSimulationRun(
  simulation: PlatformSimulationService,
  request: MaritimePortCallBootstrapRequest
): Promise<MaritimePortCallBootstrapPreviewResponse> {
  const materialized = await materializeBootstrapRequest(request);
  const simulationBinding = resolveMaritimeSimulationBinding(simulation, request.simulationBinding);
  const lineage = bootstrapLineage(materialized, simulationBinding);
  const prepared = preparedBootstrapIdentity(request, materialized);
  return {
    ok: true,
    kind: "simulation_maritime_port_call_bootstrap_preview",
    generatedAt: new Date().toISOString(),
    subject: materialized.subject,
    scenario: {
      scenarioId: prepared.scenarioId,
      name: prepared.scenarioName,
      ...(prepared.scenarioDescription ? { description: prepared.scenarioDescription } : {}),
      profile: simulationBinding.profileId,
      allowedActionTypeIds: simulationBinding.actionTypeIds
    },
    run: { runId: prepared.runId },
    snapshot: {
      snapshotId: prepared.snapshotId,
      sourceSavedObjectSetId: request.savedObjectSetId,
      objectCount: materialized.records.length,
      linkCount: materialized.lineage.relationshipEvidence.length,
      frozenAt: materialized.lineage.frozenAt
    },
    lineage
  };
}

export async function bootstrapMaritimePortCallSimulationRun(
  simulation: PlatformSimulationService,
  request: MaritimePortCallBootstrapRequest
): Promise<MaritimePortCallBootstrapResponse> {
  const simulationScope = {
    ...(request.scope ?? {}),
    objectSetAccess: request.objectSetAccess
  };
  const materialized = await materializeBootstrapRequest(request);
  const simulationBinding = resolveMaritimeSimulationBinding(simulation, request.simulationBinding);
  const lineage = bootstrapLineage(materialized, simulationBinding);
  const generatedAt = new Date().toISOString();
  const prepared = preparedBootstrapIdentity(request, materialized);
  const scenario = await simulation.createScenario({
    scenarioId: prepared.scenarioId,
    name: prepared.scenarioName,
    ...(prepared.scenarioDescription ? { description: prepared.scenarioDescription } : {}),
    profile: simulationBinding.profileId,
    savedObjectSetId: request.savedObjectSetId,
    allowedActionTypeIds: [...simulationBinding.actionTypeIds],
    parameters: {
      [MARITIME_PORT_CALL_SCENARIO_PARAMETER]: materialized.scenario
    },
    createdBy: request.actor
  }, simulationScope);
  const run = await simulation.createRun(scenario.scenario.scenarioId, {
    runId: prepared.runId,
    clockMode: "manual",
    snapshot: {
      snapshotId: prepared.snapshotId,
      sourceSavedObjectSetId: request.savedObjectSetId,
      objectCount: materialized.records.length,
      linkCount: materialized.lineage.relationshipEvidence.length,
      frozenAt: materialized.lineage.frozenAt,
      lineage
    },
    parameters: {
      [MARITIME_PORT_CALL_SCENARIO_PARAMETER]: materialized.scenario
    },
    createdBy: request.actor
  }, simulationScope);
  const tick = await simulation.advanceRunTick(run.run.runId, {
    simTime: generatedAt,
    actor: request.actor
  }, simulationScope);
  return {
    ok: true,
    kind: "simulation_maritime_port_call_bootstrap",
    generatedAt,
    scenario,
    run: { ...run, run: tick.run },
    tick,
    lineage
  };
}

type MaritimePortCallMaterialization = Awaited<ReturnType<typeof materializeMaritimePortCallScenario>>;
type MaritimePortCallBootstrapLineage = MaritimePortCallMaterialization["lineage"] & {
  readonly simulationProfileContract: {
    readonly schemaVersion: "platform.simulation-profile-binding/v1";
    readonly source: "request_v1";
    readonly profileId: string;
    readonly profileVersion: string;
    readonly actionTypeIds: readonly string[];
    readonly manifestDigest: string;
  };
};

interface ResolvedMaritimeSimulationBinding {
  readonly profileId: string;
  readonly actionTypeIds: readonly string[];
  readonly lineage: MaritimePortCallBootstrapLineage["simulationProfileContract"];
}

function materializeBootstrapRequest(request: MaritimePortCallBootstrapRequest): Promise<MaritimePortCallMaterialization> {
  return materializeMaritimePortCallScenario({
    savedObjectSetId: request.savedObjectSetId,
    portCallId: request.portCallId,
    perturbations: request.perturbations,
    ontologyBindings: request.ontologyBindings,
    evidenceBindings: request.evidenceBindings,
    objects: request.objects,
    objectSetAccess: request.objectSetAccess
  });
}

function resolveMaritimeSimulationBinding(
  simulation: PlatformSimulationService,
  value: unknown
): ResolvedMaritimeSimulationBinding {
  const schemaVersion = "platform.simulation-profile-binding/v1" as const;
  const configured = requiredRecord(value, "simulationBinding");
  if (configured.schemaVersion !== schemaVersion) {
    throw new SimulationServiceError(`simulationBinding.schemaVersion must be ${schemaVersion}`, 400);
  }
  const profileId = requiredText(configured.profileId, "simulationBinding.profileId");
  const actionTypeIds = uniqueSortedText(configured.actionTypeIds, "simulationBinding.actionTypeIds");
  const profiles = (simulation.capabilities().profiles ?? []).filter((profile) => profile.profileId === profileId);
  if (profiles.length !== 1) throw new SimulationServiceError(`Simulation registry must contain exactly one profile ${profileId}`, 409);
  const liveProfile = normalizeSimulationCapabilityProfile(profiles[0]!);
  if (profiles[0]!.status !== "ready") throw new SimulationServiceError(`Simulation profile ${profileId} is not ready`, 503);
  if (JSON.stringify(actionTypeIds) !== JSON.stringify(liveProfile.allowedActionTypeIds)) {
    throw new SimulationServiceError(`simulationBinding ActionTypes diverge from live profile ${profileId}`, 409);
  }
  const manifestDigest = requiredDigest(profiles[0]!.manifestDigest, "Simulation capability manifestDigest");
  if (requiredText(configured.manifestDigest, "simulationBinding.manifestDigest") !== manifestDigest) {
    throw new SimulationServiceError(`simulationBinding manifest digest diverges from live profile ${profileId}`, 409);
  }
  return {
    profileId,
    actionTypeIds,
    lineage: {
      schemaVersion,
      source: "request_v1",
      profileId,
      profileVersion: liveProfile.profileVersion,
      actionTypeIds,
      manifestDigest
    }
  };
}

function bootstrapLineage(
  materialized: MaritimePortCallMaterialization,
  simulationBinding: ResolvedMaritimeSimulationBinding
): MaritimePortCallBootstrapLineage {
  return {
    ...materialized.lineage,
    simulationProfileContract: simulationBinding.lineage
  };
}

function uniqueSortedText(value: unknown, field: string): readonly string[] {
  if (!Array.isArray(value) || value.length === 0) throw new SimulationServiceError(`${field} must be a non-empty array`, 400);
  const values = value.map((item, index) => requiredText(item, `${field}[${index}]`));
  if (new Set(values).size !== values.length) throw new SimulationServiceError(`${field} must not contain duplicates`, 400);
  return values.sort((left, right) => left.localeCompare(right));
}

function requiredRecord(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new SimulationServiceError(`${field} must be an object`, 400);
  return value as Record<string, unknown>;
}

function requiredText(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) throw new SimulationServiceError(`${field} must be a non-empty string`, 400);
  return value.trim();
}

function requiredDigest(value: unknown, field: string): string {
  const digest = requiredText(value, field);
  if (!/^sha256:[a-f0-9]{64}$/.test(digest)) throw new SimulationServiceError(`${field} must be a SHA-256 digest`, 400);
  return digest;
}

function preparedBootstrapIdentity(request: MaritimePortCallBootstrapRequest, materialized: MaritimePortCallMaterialization) {
  const materializationIdentity = digestIdentity(materialized.lineage.materializationDigest);
  const evidenceIdentity = digestIdentity(materialized.lineage.evidenceDigest);
  return {
    scenarioId: request.scenarioId ?? `maritime-port-call-scenario-${materializationIdentity}`,
    runId: request.runId ?? `maritime-port-call-run-${materializationIdentity}`,
    snapshotId: request.snapshotId ?? `maritime-port-call-snapshot-${evidenceIdentity}`,
    scenarioName: request.scenarioName?.trim() || materialized.subject.displayName,
    scenarioDescription: request.scenarioDescription?.trim()
  };
}

function digestIdentity(digest: string): string {
  const value = digest.startsWith("sha256:") ? digest.slice("sha256:".length) : digest;
  return value.slice(0, 20);
}
