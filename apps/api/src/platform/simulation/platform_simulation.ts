import {transferSimulationSnapshotAdmission} from "./snapshots/simulation_snapshot_admission.js";
import {readPlatformModelAccessContext} from "../model-resources/platform_model_access_context.js";
import {intersectPlatformPrincipal} from "../identity/access/platform_principal_authority.js";
import {SimulationReadAuthorityError} from "./access/simulation_read_authority.js";
import {simulationProfileDispatcherRegistry} from "./profile-registry/simulation_profile_dispatcher.js";
import type {SimulationReadAuthorityOptions} from "./queries/simulation_read_contract.js";
import {readSimulationProjectProjection} from "./queries/simulation_project_read_projection.js";
import {sealSimulationSnapshotReadProof, hasSimulationSnapshotReadProof, renewSimulationLedgerReadProof} from "./snapshots/simulation_snapshot_read_proof.js";
import type {
  SimulationCapabilitiesResponse,
  SimulationEventsQuery,
  SimulationEventsResponse,
  SimulationLimits,
  SimulationMetricRollupQueryRequest,
  SimulationMetricRollupQueryResult,
  SimulationMetricSeriesQueryRequest,
  SimulationMetricSeriesQueryResult,
  SimulationMetricsQuery,
  SimulationMetricsResponse,
  SimulationProposalEvidenceQuery,
  SimulationProposalEvidenceResponse,
  SimulationShadowComparisonRequest,
  SimulationShadowComparisonResponse,
  SimulationSpatialRegionMembershipQuery,
  SimulationSpatialRegionMembershipResponse,
  SimulationSpatialRegionsQuery,
  SimulationSpatialRegionsResponse,
  SimulationProjectScope,
  SimulationReadinessDescriptor,
  SimulationReadinessDescriptorPatch,
  SimulationReadinessSignal,
  SimulationRun,
  SimulationRunCreateRequest,
  SimulationRunResponse,
  SimulationRunsResponse,
  SimulationScenario,
  SimulationScenarioCreateRequest,
  SimulationScenarioResponse,
  SimulationScenariosResponse,
  SimulationSnapshotReference,
  SimulationStateQuery,
  SimulationStateResponse,
  SimulationTick,
  SimulationTickAdvanceRequest,
  SimulationTickPreviewResponse,
  SimulationTickResponse
} from "#shared/simulation";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import type {
  PlatformSimulationService,
  SimulationProjectContext
} from "./simulation_service_contract.js";
import {
  createDetachedSimulationAdapters,
  simulationAdapterManifest,
  type SimulationAdapters,
  type SimulationSnapshotMaterializer
} from "./runtime/simulation_adapters.js";
import {
  createMemorySimulationStore,
  type SimulationStore
} from "./stores/simulation_store.js";
import {
  createSimulationMetricRollupQueryService
} from "./queries/simulation_metric_rollup_query_service.js";
import {
  createSimulationSemanticSpatialQueryService
} from "./queries/simulation_semantic_spatial_query_service.js";
import {
  createSimulationProposalEvidenceService
} from "./services/simulation_proposal_evidence_service.js";
import { createSimulationShadowComparisonService } from "./services/simulation_shadow_comparison_service.js";
import {
  initialSimulationRunLedgerSummary,
  nextSimulationRunLedgerSummary
} from "./services/simulation_run_ledger.js";
import { SimulationServiceError } from "./contracts/simulation_errors.js";
import { DEFAULT_SIMULATION_LIMITS, clampLimit } from "./contracts/simulation_limits.js";
import {
  SIMULATION_ISOLATION_POLICY,
  generatedId,
  nowIso,
  responseClone,
  scopePatch,
  simulationObjectStateKey
} from "./runtime/simulation_runtime_helpers.js";
import {
  buildSimulationObjectStates,
  normalizeSimulationEvents,
  normalizeSimulationIntents,
  normalizeSimulationMetrics
} from "./runtime/simulation_tick_builder.js";
import { runSimulationTickRunner } from "./runtime/simulation_tick_runner.js";
import type { SimulationProfileRegistry } from "./profile-registry/simulation_profile.js";
import { simulationCapabilityProfileDigest } from "./profile-registry/simulation_profile_contract.js";
import { simulationProfileParametersHash } from "./profile-registry/simulation_profile_parameters_hash.js";
import {
  cleanId,
  optionalPositiveInteger,
  optionalRecord,
  optionalString,
  optionalStringList,
  parseTickTime,
  requiredString
} from "./contracts/simulation_validation.js";

export { SimulationServiceError } from "./contracts/simulation_errors.js";

export interface PlatformSimulationServiceOptions {
  readAuthority?: SimulationReadAuthorityOptions;
  adapters?: Partial<SimulationAdapters>;
  limits?: Partial<SimulationLimits>;
  profileRegistry?: SimulationProfileRegistry;
  readiness?: SimulationReadinessDescriptorPatch;
  store?: SimulationStore;
  storePersistence?: "memory" | "external";
}

type SimulationSnapshotScope = SimulationProjectContext & {
  objectSetAccess?: PlatformObjectSetAccessRequest;
};

function mergeReadinessSignal(
  base: SimulationReadinessSignal,
  override?: Partial<SimulationReadinessSignal>
): SimulationReadinessSignal {
  return {
    ...base,
    ...(override ?? {})
  };
}

function buildSimulationReadiness(
  persistence: "memory" | "external",
  overrides?: SimulationReadinessDescriptorPatch
): SimulationReadinessDescriptor {
  const externalStore = persistence === "external";
  return {
    runtime: mergeReadinessSignal({
      status: "ready",
      mode: "detached",
      details: "Simulation service is registered with proposal-only isolation and route-level project guards."
    }, overrides?.runtime),
    store: mergeReadinessSignal({
      status: externalStore ? "unknown" : "ready",
      mode: persistence,
      details: externalStore
        ? "A SimulationStore was supplied; capabilities do not perform an async readiness probe."
        : "In-process detached memory store is active for this runtime."
    }, overrides?.store),
    schema: mergeReadinessSignal({
      status: externalStore ? "unknown" : "not_configured",
      mode: externalStore ? "not_checked" : "none",
      details: externalStore
        ? "External store schema readiness must be supplied by the configured integration gate."
        : "PostgreSQL simulation schema is not attached to the default memory runtime."
    }, overrides?.schema),
    migrations: mergeReadinessSignal({
      status: externalStore ? "unknown" : "not_configured",
      mode: externalStore ? "not_checked" : "none",
      details: externalStore
        ? "Migration readiness is intentionally not inferred from the supplied store."
        : "Migration proof is gated by FOUNDRY_SIMULATION_POSTGRES_TEST=1 npm run db:simulation:persistence:test."
    }, overrides?.migrations)
  };
}

function buildSimulationSurfacesReadiness(): SimulationCapabilitiesResponse["surfaces"] {
  return {
    workers: {
      status: "ready",
      mode: "minimal_closed_loop",
      details: "Worker enqueue, claim, callback, job query, and result query routes are available behind project-scoped simulation access.",
      evidence: [
        "The worker minimal closed-loop test covers enqueue, claim, callback, result readback, and replay evidence readback.",
        "Runtime capability metadata advertises core.simulation.worker-closed-loop-surface separately from scheduler ownership."
      ]
    },
    replayEvidence: {
      status: "ready",
      mode: "read_only_source_chain",
      details: "Worker output replay evidence can be resolved through a read-only route and injected source chain.",
      evidence: [
        "GET /api/simulation-runs/:runId/worker-results/:resultId/output-replay is route-tested.",
        "Memory and PostgreSQL replay sources implement the same loadWorkerOutput contract."
      ]
    },
    rollups: {
      status: "ready",
      mode: "read_only_raw_metric_query",
      details: "Bounded metric rollup queries are available over raw run metrics; persisted rollup storage and time-series adapters are not attached.",
      evidence: [
        "The platform service can roll up metrics committed through the detached run/tick ledger path.",
        "Rollup queries use the same bounded raw metric store reads as foundation metrics."
      ]
    },
    spatial: {
      status: "ready",
      mode: "semantic_state_query",
      details: "Semantic region membership queries are available over current simulation state; PostGIS, geometry indexes, and path finding are not attached.",
      evidence: [
        "The platform service can derive region membership from state.regionId or state.locationRef.regionId.",
        "Spatial reads use the same scoped simulation state ledger without object service or ontology writes."
      ]
    },
    proposals: {
      status: "ready",
      mode: "read_only_evidence_bundle",
      details: "Proposal evidence bundles can be read from committed simulation ledger rows; governed proposal drafting, dry-run, execution, and real-world writes remain unattached.",
      evidence: [
        "The platform service can build bounded proposal evidence from simulation events, metrics, and state rows.",
        "The proposal bridge adapter remains none, so this surface does not draft or execute governed write proposals."
      ]
    }
  };
}

async function materializeRunSnapshot(
  materializer: SimulationSnapshotMaterializer,
  scenario: SimulationScenario,
  runId: string,
  request: SimulationRunCreateRequest,
  scope: SimulationSnapshotScope,
  fallbackFrozenAt: string
): Promise<SimulationSnapshotReference> {
  const snapshot = await materializer.materialize({
    scenario,
    runId,
    snapshot: request.snapshot,
    scope,
    objectSetAccess: scope.objectSetAccess,
    actor: request.createdBy
  });
  return transferSimulationSnapshotAdmission(snapshot, {
    ...snapshot,
    sourceSavedObjectSetId: snapshot.sourceSavedObjectSetId ?? request.snapshot?.sourceSavedObjectSetId ?? scenario.savedObjectSetId,
    ontologyVersion: snapshot.ontologyVersion ?? request.snapshot?.ontologyVersion ?? scenario.ontologyVersion,
    frozenAt: snapshot.frozenAt ?? request.snapshot?.frozenAt ?? fallbackFrozenAt
  });
}

export function createPlatformSimulationService(
  options: PlatformSimulationServiceOptions = {}
): PlatformSimulationService {
  const limits: SimulationLimits = {
    ...DEFAULT_SIMULATION_LIMITS,
    ...(options.limits ?? {})
  };
  const store = options.store ?? createMemorySimulationStore();
  const nativeReadAuthority = options.readAuthority, nativeProfiles = options.profileRegistry;
  async function authorizeManagedRun(run: SimulationRun, scope: SimulationProjectScope) {
    if (!hasSimulationSnapshotReadProof(run)) return;
    const access = (scope as SimulationSnapshotScope).objectSetAccess, consumer = access && readPlatformModelAccessContext(access);
    if (!nativeReadAuthority || !access?.principal || !consumer || consumer.actorId !== run.createdBy || !run.organizationId || !run.spaceId || !run.projectId) throw new SimulationReadAuthorityError();
    await readSimulationProjectProjection(store,nativeReadAuthority,{organizationId:run.organizationId,spaceId:run.spaceId,projectId:run.projectId,action:"run",runId:run.runId,
      consumer:{...consumer,principal:intersectPlatformPrincipal(consumer.principal,access.principal)}},nativeProfiles);
  }

  const metricRollups = createSimulationMetricRollupQueryService({ metrics: store });
  const semanticSpatial = createSimulationSemanticSpatialQueryService({ states: store });
  const proposalEvidence = createSimulationProposalEvidenceService({
    ledger: store,
    now: nowIso
  });
  const shadowComparison = createSimulationShadowComparisonService({ ledger: store, now: nowIso });
  const detachedAdapters = createDetachedSimulationAdapters();
  const adapters: SimulationAdapters = {
    snapshotMaterializer: options.adapters?.snapshotMaterializer ?? detachedAdapters.snapshotMaterializer,
    tickRunner: options.adapters?.tickRunner ?? detachedAdapters.tickRunner,
    proposalBridge: options.adapters?.proposalBridge ?? detachedAdapters.proposalBridge,
    metricStore: options.adapters?.metricStore ?? detachedAdapters.metricStore,
    spatial: options.adapters?.spatial ?? detachedAdapters.spatial
  };

  async function scenarioInScope(scenarioId: string, scope?: SimulationProjectScope): Promise<SimulationScenario> {
    const scenario = await store.getScenario(scenarioId, scope);
    if (!scenario) {
      throw new SimulationServiceError("simulation scenario not found", 404);
    }
    return scenario;
  }

  async function runInScope(runId: string, scope?: SimulationProjectScope): Promise<SimulationRun> {
    const run = await store.getRun(runId, scope);
    if (!run) {
      throw new SimulationServiceError("simulation run not found", 404);
    }
    return run;
  }

  async function buildTickResult(
    run: SimulationRun,
    request: SimulationTickAdvanceRequest,
    scope: SimulationProjectScope,
    options: { commit: true }
  ): Promise<SimulationTickResponse>;
  async function buildTickResult(
    run: SimulationRun,
    request: SimulationTickAdvanceRequest,
    scope: SimulationProjectScope,
    options: { commit: false }
  ): Promise<SimulationTickPreviewResponse>;
  async function buildTickResult(
    run: SimulationRun,
    request: SimulationTickAdvanceRequest,
    scope: SimulationProjectScope,
    options: { commit: boolean }
  ): Promise<SimulationTickResponse | SimulationTickPreviewResponse> {
    await authorizeManagedRun(run,scope);
    const ledgerCounts = options.commit ? await store.ledgerCounts(run.runId, run) : { events: 0, metrics: 0, states: 0, ticks: 0 };
    const tickIndex = request.tickIndex ?? run.currentTick + 1;
    if (!Number.isInteger(tickIndex) || tickIndex <= run.currentTick) {
      throw new SimulationServiceError("tickIndex must advance beyond the current run tick", 409);
    }
    const manualEvents = request.events ?? [];
    const manualMetrics = request.metrics ?? [];
    const manualStates = request.statePatches ?? [];
    if (manualEvents.length > limits.maxEventsPerTick) {
      throw new SimulationServiceError("simulation tick event limit exceeded", 409);
    }
    if (manualMetrics.length > limits.maxMetricsPerTick) {
      throw new SimulationServiceError("simulation tick metric limit exceeded", 409);
    }
    if (manualStates.length > limits.maxStatePatchesPerTick) {
      throw new SimulationServiceError("simulation tick state patch limit exceeded", 409);
    }

    const startedAt = nowIso();
    const tickId = generatedId(options.commit ? "simulation-tick" : "simulation-preview-tick");
    const simTime = parseTickTime(request.simTime);
    const intents = normalizeSimulationIntents(run, tickIndex, request.intents ?? [], startedAt);
    const currentState = await store.listState(run.runId, {}, limits.maxListLimit, run);
    const runnerOutput = await runSimulationTickRunner(adapters.tickRunner, {
      currentState,
      run,
      request,
      intents,
      limits,
      scope
    });
    const inputEvents = runnerOutput.events;
    const inputMetrics = runnerOutput.metrics;
    const inputStates = runnerOutput.statePatches;
    if (inputEvents.length > limits.maxEventsPerTick) {
      throw new SimulationServiceError("simulation tick event limit exceeded", 409);
    }
    if (inputMetrics.length > limits.maxMetricsPerTick) {
      throw new SimulationServiceError("simulation tick metric limit exceeded", 409);
    }
    if (inputStates.length > limits.maxStatePatchesPerTick) {
      throw new SimulationServiceError("simulation tick state patch limit exceeded", 409);
    }
    if (options.commit && ledgerCounts.events + Math.max(1, inputEvents.length) > limits.maxEventsPerRun) {
      throw new SimulationServiceError("simulation run event limit exceeded", 409);
    }
    if (options.commit && ledgerCounts.metrics + Math.max(1, inputMetrics.length) > limits.maxMetricsPerRun) {
      throw new SimulationServiceError("simulation run metric limit exceeded", 409);
    }
    const events = normalizeSimulationEvents(run, tickId, tickIndex, inputEvents, startedAt);
    const metrics = normalizeSimulationMetrics(run, tickId, tickIndex, simTime, inputMetrics, events, startedAt);
    const states = await buildSimulationObjectStates({
      limits,
      patches: inputStates,
      run,
      store,
      storedStateCount: options.commit ? ledgerCounts.states : undefined,
      tickIndex,
      updatedAt: startedAt
    });
    const completedAt = nowIso();
    const tick: SimulationTick = {
      tickId,
      runId: run.runId,
      tickIndex,
      simTime,
      status: "completed",
      inputCount: intents.length,
      eventCount: events.length,
      metricCount: metrics.length,
      statePatchCount: states.length,
      startedAt,
      completedAt,
      durationMs: Math.max(0, new Date(completedAt).valueOf() - new Date(startedAt).valueOf()),
      diagnostics: runnerOutput.diagnostics
    };

    await authorizeManagedRun(run,scope);
    const responseRun = responseClone(run);
    responseRun.currentTick = tickIndex;
    responseRun.status = "running";
    responseRun.startedAt = responseRun.startedAt ?? startedAt;
    responseRun.updatedAt = completedAt;

    if (options.commit) {
      await authorizeManagedRun(run,scope);
      const expectedCurrentTick = run.currentTick;
      run.currentTick = tickIndex;
      run.status = "running";
      run.startedAt = run.startedAt ?? startedAt;
      run.updatedAt = completedAt;
      run.ledger = nextSimulationRunLedgerSummary(ledgerCounts, tickIndex, completedAt);
      if (hasSimulationSnapshotReadProof(run)) {
        const [oldEvents,oldMetrics] = await Promise.all([store.listEvents(run.runId,{},500,run),store.listMetrics(run.runId,{},500,run)]);
        const nextStates = new Map(currentState.map(row=>[simulationObjectStateKey(row.objectTypeId,row.objectId),row]));
        for (const row of states) nextStates.set(simulationObjectStateKey(row.objectTypeId,row.objectId),row);
        await authorizeManagedRun(run,scope);
        renewSimulationLedgerReadProof(nativeReadAuthority!,run,[...oldEvents,...events],[...oldMetrics,...metrics],[...nextStates.values()]);
      }
      await store.commitTick({
        expectedCurrentTick,
        run,
        tick,
        intents,
        events,
        metrics,
        states
      });
      await authorizeManagedRun(run,scope);
      return {
        ok: true,
        kind: "simulation_tick",
        authority: "backend_ledger",
        committed: true,
        generatedAt: nowIso(),
        run: responseClone(run),
        tick: responseClone(tick),
        intents: responseClone(intents),
        events: responseClone(events),
        metrics: responseClone(metrics),
        states: responseClone(states)
      };
    }

    return {
      ok: true,
      kind: "simulation_tick_preview",
      authority: "backend_preview",
      committed: false,
      generatedAt: nowIso(),
      run: responseRun,
      tick: responseClone(tick),
      intents: responseClone(intents),
      events: responseClone(events),
      metrics: responseClone(metrics),
      states: responseClone(states)
    };
  }

  return {
    readProjection: options.readAuthority ? request => readSimulationProjectProjection(store, options.readAuthority!, request, options.profileRegistry) : undefined,
    capabilities(): SimulationCapabilitiesResponse {
      const persistence = options.storePersistence ?? (options.store ? "external" : "memory");
      return {
        ok: true,
        kind: "simulation_capabilities",
        generatedAt: nowIso(),
        capabilityId: "core.simulation",
        isolation: SIMULATION_ISOLATION_POLICY,
        limits,
        readiness: buildSimulationReadiness(persistence, options.readiness),
        profiles: options.profileRegistry?.list().map((manifest) => ({
          profileId: manifest.profileId,
          profileVersion: manifest.profileVersion,
          manifestDigest: simulationCapabilityProfileDigest(manifest),
          aliases: [...(manifest.aliases ?? [])],
          inputSchemaVersion: manifest.inputSchemaVersion,
          executionMode: manifest.executionMode,
          rulePack: { ...manifest.rulePack },
          ...(manifest.predictionModel ? { predictionModel: { ...manifest.predictionModel } } : {}),
          ...(manifest.solver ? { solver: { ...manifest.solver } } : {}),
          supportedObjectTypeIds: [...manifest.supportedObjectTypeIds],
          allowedActionTypeIds: [...manifest.allowedActionTypeIds],
          ...(manifest.exchange ? {
            exchange: {
              requestSchemaVersions: [...manifest.exchange.requestSchemaVersions],
              jobSchemaVersions: [...manifest.exchange.jobSchemaVersions],
              inputSchemaVersions: [...manifest.exchange.inputSchemaVersions],
              projectionSchemaVersions: [...manifest.exchange.projectionSchemaVersions]
            }
          } : {}),
          status: "ready" as const
        })) ?? [],
        surfaces: buildSimulationSurfacesReadiness(),
        adapters: {
          persistence,
          ...simulationAdapterManifest(adapters)
        },
        warnings: [
          "Simulation runs are detached from real object ledgers in this foundation build.",
          ...(
            adapters.snapshotMaterializer.mode === "object_set"
              ? []
              : ["ObjectSet snapshot materialization is intentionally not attached yet."]
          ),
          "Governed proposal bridging and heavy compute adapters are intentionally not attached yet."
        ]
      };
    },

    async listScenarios(limit, scope): Promise<SimulationScenariosResponse> {
      const effectiveLimit = clampLimit(limit, limits);
      const matched = (await store.listScenarios(scope, effectiveLimit))
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
        .slice(0, effectiveLimit);
      return {
        ok: true,
        kind: "simulation_scenarios",
        generatedAt: nowIso(),
        scenarios: responseClone(matched)
      };
    },

    async createScenario(request: SimulationScenarioCreateRequest, scope = {}): Promise<SimulationScenarioResponse> {
      const timestamp = nowIso();
      const scenarioId = cleanId(request.scenarioId, "scenarioId") ?? generatedId("simulation-scenario");
      const recordScope = scopePatch({ ...request, ...scope });
      const { organizationId, spaceId } = recordScope;
      if (await store.getScenario(scenarioId, { organizationId, spaceId })) {
        throw new SimulationServiceError("simulation scenario already exists", 409);
      }
      const scenario: SimulationScenario = {
        scenarioId,
        name: requiredString(request.name, "name"),
        ...(optionalString(request.description, "description") ? { description: optionalString(request.description, "description") } : {}),
        profile: request.profile ?? "custom",
        status: "draft",
        ...(cleanId(request.savedObjectSetId, "savedObjectSetId") ? { savedObjectSetId: cleanId(request.savedObjectSetId, "savedObjectSetId") } : {}),
        ...(optionalString(request.ontologyVersion, "ontologyVersion") ? { ontologyVersion: optionalString(request.ontologyVersion, "ontologyVersion") } : {}),
        ...(cleanId(request.rulePackId, "rulePackId") ? { rulePackId: cleanId(request.rulePackId, "rulePackId") } : {}),
        allowedActionTypeIds: optionalStringList(request.allowedActionTypeIds, "allowedActionTypeIds"),
        parameters: optionalRecord(request.parameters, "parameters"),
        isolation: SIMULATION_ISOLATION_POLICY,
        ...recordScope,
        ...(optionalString(request.createdBy, "createdBy") ? { createdBy: optionalString(request.createdBy, "createdBy") } : {}),
        createdAt: timestamp,
        updatedAt: timestamp
      };
      options.profileRegistry?.validateScenario(scenario);
      await store.createScenario(scenario);
      return {
        ok: true,
        kind: "simulation_scenario",
        generatedAt: nowIso(),
        scenario: responseClone(scenario)
      };
    },

    async getScenario(scenarioId: string, scope?: SimulationProjectScope): Promise<SimulationScenarioResponse | null> {
      const scenario = await store.getScenario(scenarioId, scope);
      if (!scenario) return null;
      return {
        ok: true,
        kind: "simulation_scenario",
        generatedAt: nowIso(),
        scenario: responseClone(scenario)
      };
    },

    async createRun(
      scenarioId: string,
      request: SimulationRunCreateRequest,
      scope = {}
    ): Promise<SimulationRunResponse> {
      const scenario = await scenarioInScope(scenarioId, scope);
      const scenarioTenant = { organizationId: scenario.organizationId, spaceId: scenario.spaceId };
      if (await store.countRunsForScenario(scenario.scenarioId, scenarioTenant) >= limits.maxRunsPerScenario) {
        throw new SimulationServiceError("simulation scenario run limit exceeded", 409);
      }
      const timestamp = nowIso();
      const runId = cleanId(request.runId, "runId") ?? generatedId("simulation-run");
      const recordScope = scopePatch({ ...scenario, ...request, ...scope });
      const { organizationId, spaceId } = recordScope;
      if (await store.getRun(runId, { organizationId, spaceId })) {
        throw new SimulationServiceError("simulation run already exists", 409);
      }
      const run: SimulationRun = {
        runId,
        scenarioId: scenario.scenarioId,
        profile: scenario.profile,
        status: "created",
        clockMode: request.clockMode ?? "manual",
        ...(optionalPositiveInteger(request.tickIntervalMs, "tickIntervalMs") ? { tickIntervalMs: optionalPositiveInteger(request.tickIntervalMs, "tickIntervalMs") } : {}),
        currentTick: 0,
        ledger: initialSimulationRunLedgerSummary(timestamp),
        snapshot: await materializeRunSnapshot(adapters.snapshotMaterializer, scenario, runId, request, scope as SimulationSnapshotScope, timestamp),
        parameters: {
          ...scenario.parameters,
          ...optionalRecord(request.parameters, "parameters")
        },
        ...recordScope,
        ...(optionalString(request.createdBy, "createdBy") ? { createdBy: optionalString(request.createdBy, "createdBy") } : scenario.createdBy ? { createdBy: scenario.createdBy } : {}),
        createdAt: timestamp,
        updatedAt: timestamp
      };
      if (options.profileRegistry) {
        run.profileBinding = options.profileRegistry.bindingFor(
          scenario,
          simulationProfileParametersHash(run.parameters)
        );
        run.rulePackId = run.profileBinding.rulePack.id;
        options.profileRegistry.validateRun(run);
      } else if (scenario.rulePackId) {
        run.rulePackId = scenario.rulePackId;
      }
      if (options.readAuthority) await sealSimulationSnapshotReadProof(options.readAuthority, scenario, run, (scope as SimulationSnapshotScope).objectSetAccess, adapters.snapshotMaterializer.mode, simulationProfileDispatcherRegistry(adapters.tickRunner) === options.profileRegistry ? options.profileRegistry : undefined);
      await store.createRun(run, limits.maxRunsPerScenario);
      return {
        ok: true,
        kind: "simulation_run",
        generatedAt: nowIso(),
        run: responseClone(run)
      };
    },

    async listRuns(scenarioId, limit, scope): Promise<SimulationRunsResponse> {
      await scenarioInScope(scenarioId, scope);
      const effectiveLimit = clampLimit(limit, limits);
      const matched = (await store.listRuns(scenarioId, scope, effectiveLimit))
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
        .slice(0, effectiveLimit);
      return {
        ok: true,
        kind: "simulation_runs",
        generatedAt: nowIso(),
        runs: responseClone(matched)
      };
    },

    async getRun(runId: string, scope?: SimulationProjectScope): Promise<SimulationRunResponse | null> {
      const run = await store.getRun(runId, scope);
      if (!run) return null;
      return {
        ok: true,
        kind: "simulation_run",
        generatedAt: nowIso(),
        run: responseClone(run)
      };
    },

    async advanceRunTick(
      runId: string,
      request: SimulationTickAdvanceRequest,
      scope = {}
    ): Promise<SimulationTickResponse> {
      const run = await runInScope(runId, scope);
      return await buildTickResult(run, request, scope, { commit: true });
    },

    async previewRunTick(
      runId: string,
      request: SimulationTickAdvanceRequest,
      scope = {}
    ): Promise<SimulationTickPreviewResponse> {
      const run = await runInScope(runId, scope);
      return await buildTickResult(run, request, scope, { commit: false });
    },

    async listEvents(runId: string, query: SimulationEventsQuery = {}, scope = {}): Promise<SimulationEventsResponse> {
      const run = await runInScope(runId, scope);
      const limit = clampLimit(query.limit, limits);
      const events = await store.listEvents(run.runId, query, limit, run);
      return {
        ok: true,
        kind: "simulation_events",
        generatedAt: nowIso(),
        runId: run.runId,
        items: responseClone(events),
        page: { limit, nextCursor: null }
      };
    },

    async listMetrics(runId: string, query: SimulationMetricsQuery = {}, scope = {}): Promise<SimulationMetricsResponse> {
      const run = await runInScope(runId, scope);
      const normalizedQuery = normalizeRawMetricsQuery(query);
      const limit = clampLimit(normalizedQuery.limit, limits);
      const metrics = await store.listMetrics(run.runId, normalizedQuery, limit, run);
      return {
        ok: true,
        kind: "simulation_metrics",
        generatedAt: nowIso(),
        runId: run.runId,
        items: responseClone(metrics),
        page: { limit, nextCursor: null }
      };
    },

    async rollupMetrics(
      request: SimulationMetricRollupQueryRequest,
      scope = {}
    ): Promise<SimulationMetricRollupQueryResult> {
      const run = await runInScope(request.runId, scope);
      return responseClone(await metricRollups.rollup({
        ...request,
        runId: run.runId,
        scope: run
      }));
    },

    async metricSeries(
      request: SimulationMetricSeriesQueryRequest,
      scope = {}
    ): Promise<SimulationMetricSeriesQueryResult> {
      const run = await runInScope(request.runId, scope);
      return responseClone(await metricRollups.series({
        ...request,
        runId: run.runId,
        scope: run
      }));
    },

    async proposalEvidence(
      request: SimulationProposalEvidenceQuery,
      scope = {}
    ): Promise<SimulationProposalEvidenceResponse> {
      const run = await runInScope(request.runId, scope);
      return responseClone(await proposalEvidence.buildEvidence({
        ...request,
        run,
        runId: run.runId,
        scope: run
      }));
    },

    async compareShadow(
      request: SimulationShadowComparisonRequest,
      scope = {}
    ): Promise<SimulationShadowComparisonResponse> {
      const [run, baselineRun] = await Promise.all([
        runInScope(request.runId, scope),
        runInScope(request.baselineRunId, scope)
      ]);
      return responseClone(await shadowComparison.compare({ ...request, run, baselineRun }));
    },

    async spatialRegionMembership(
      request: SimulationSpatialRegionMembershipQuery,
      scope = {}
    ): Promise<SimulationSpatialRegionMembershipResponse> {
      const run = await runInScope(request.runId, scope);
      return responseClone(await semanticSpatial.regionMembership({
        ...request,
        runId: run.runId,
        scope: run
      }));
    },

    async spatialRegions(
      request: SimulationSpatialRegionsQuery,
      scope = {}
    ): Promise<SimulationSpatialRegionsResponse> {
      const run = await runInScope(request.runId, scope);
      return responseClone(await semanticSpatial.regions({
        ...request,
        runId: run.runId,
        scope: run
      }));
    },

    async listState(runId: string, query: SimulationStateQuery = {}, scope = {}): Promise<SimulationStateResponse> {
      const run = await runInScope(runId, scope);
      const limit = clampLimit(query.limit, limits);
      const states = await store.listState(run.runId, query, limit, run);
      return {
        ok: true,
        kind: "simulation_state",
        generatedAt: nowIso(),
        runId: run.runId,
        items: responseClone(states),
        page: { limit, nextCursor: null }
      };
    }
  };
}

function normalizeRawMetricsQuery(query: SimulationMetricsQuery): SimulationMetricsQuery {
  const fromTick = optionalRawMetricTick(query.fromTick, "fromTick");
  const toTick = optionalRawMetricTick(query.toTick, "toTick");
  if (fromTick !== undefined && toTick !== undefined && fromTick > toTick) {
    throw new SimulationServiceError("simulation metrics fromTick cannot be greater than toTick", 400);
  }
  const scopeType = optionalTrimmed(query.scopeType);
  const scopeId = optionalTrimmed(query.scopeId);
  const metricKey = optionalTrimmed(query.metricKey);
  if (scopeId !== undefined && scopeType === undefined) {
    throw new SimulationServiceError("simulation metrics scopeType is required when scopeId is provided", 400);
  }
  return {
    ...(fromTick === undefined ? {} : { fromTick }),
    ...(toTick === undefined ? {} : { toTick }),
    ...(query.limit === undefined ? {} : { limit: query.limit }),
    ...(metricKey === undefined ? {} : { metricKey }),
    ...(scopeType === undefined ? {} : { scopeType }),
    ...(scopeId === undefined ? {} : { scopeId })
  };
}

function optionalRawMetricTick(value: number | undefined, field: string): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new SimulationServiceError(`simulation metrics ${field} must be a non-negative integer`, 400);
  }
  return value;
}

function optionalTrimmed(value: string | undefined): string | undefined {
  return value?.trim() || undefined;
}
