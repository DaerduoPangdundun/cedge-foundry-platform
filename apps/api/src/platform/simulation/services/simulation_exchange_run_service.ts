import type {
  SimulationExchangeJobRequest,
  SimulationExchangeJobResponse,
  SimulationPreviewExchangeRequest,
  SimulationRunExchangeResponse,
  SimulationScenario,
  SimulationRun,
  SimulationWorkerJobEnqueueResponse
} from "#shared/simulation";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import type {
  PlatformObjectService,
  PlatformSimulationService,
  SimulationProjectContext
} from "../../../core/runtime/platform_runtime_services.js";
import { simulationProfileParametersHash } from "../profile-registry/simulation_profile_parameters_hash.js";
import type { SimulationPreviewExchangeDispatcher } from "./simulation_preview_exchange_dispatcher.js";

export async function createOrRestoreSimulationExchangeRun(options: {
  readonly request: SimulationPreviewExchangeRequest;
  readonly dispatcher: SimulationPreviewExchangeDispatcher;
  readonly simulation: PlatformSimulationService;
  readonly objects: Pick<PlatformObjectService, "getSavedObjectSet">;
  readonly objectSetAccess: PlatformObjectSetAccessRequest;
  readonly scope: SimulationProjectContext;
  readonly actor?: string;
}): Promise<SimulationRunExchangeResponse<any>> {
  const restored = await restoreSimulationExchangeRun(options);
  const { plan, scenarioResponse, scenarioReused, runReused, ledgerScope } = restored;

  let run = restored.runResponse.run;
  let tick;
  let committedTickReused = run.currentTick > 0;
  if (run.currentTick === 0) {
    try {
      const committed = await options.simulation.advanceRunTick(run.runId, {
        simTime: plan.scenario.frozenAt,
        actor: options.actor
      }, ledgerScope);
      run = committed.run;
      tick = committed.tick;
    } catch (error) {
      if (!isConflict(error)) throw error;
      const committed = await options.simulation.getRun(run.runId, ledgerScope);
      if (!committed || committed.run.currentTick === 0) throw error;
      run = committed.run;
      committedTickReused = true;
    }
  }
  const evidenceResponse = await options.simulation.proposalEvidence({ runId: run.runId, limit: 500 }, ledgerScope);
  const exchange = {
    ...plan.preview,
    evidence: {
      status: "committed_run" as const,
      runId: run.runId,
      eventIds: evidenceResponse.evidence.eventIds,
      metricIds: evidenceResponse.evidence.metricIds
    }
  };
  return {
    ok: true,
    kind: "simulation_run_exchange",
    schemaVersion: plan.preview.schemaVersion,
    generatedAt: new Date().toISOString(),
    exchange,
    scenario: scenarioResponse.scenario,
    run,
    ...(tick ? { tick } : {}),
    evidence: evidenceResponse.evidence,
    reused: {
      scenario: scenarioReused,
      run: runReused,
      committedTick: committedTickReused
    }
  };
}

export async function createOrRestoreSimulationExchangeJob(options: {
  readonly request: SimulationExchangeJobRequest;
  readonly dispatcher: SimulationPreviewExchangeDispatcher;
  readonly simulation: PlatformSimulationService;
  readonly objects: Pick<PlatformObjectService, "getSavedObjectSet">;
  readonly objectSetAccess: PlatformObjectSetAccessRequest;
  readonly scope: SimulationProjectContext;
  readonly actor?: string;
  readonly enqueue: {
    enqueueNextTickJob(input: {
      actor?: string;
      runId: string;
      scope: SimulationProjectContext;
      body: {
        inputHash?: string;
        jobId?: string;
        maxAttempts?: number;
        tickIndex?: number;
      };
    }): Promise<SimulationWorkerJobEnqueueResponse>;
  };
}): Promise<SimulationExchangeJobResponse<any>> {
  if (options.request.schemaVersion !== "platform.simulation-exchange-job/v1") {
    throw new Error("unsupported Simulation exchange job schemaVersion");
  }
  options.dispatcher.assertJobSchema(options.request.exchange.scenario.profileId, options.request.schemaVersion);
  const restored = await restoreSimulationExchangeRun({
    ...options,
    request: options.request.exchange
  });
  const { plan, scenarioResponse, scenarioReused, runResponse, runReused, ledgerScope } = restored;
  const run = runResponse.run;
  const base = {
    ok: true as const,
    kind: "simulation_exchange_job" as const,
    schemaVersion: options.request.schemaVersion,
    generatedAt: new Date().toISOString(),
    scenario: scenarioResponse.scenario,
    run,
    links: exchangeJobLinks(run.runId)
  };
  if (run.currentTick > 0) {
    const evidence = await options.simulation.proposalEvidence({ runId: run.runId, limit: 500 }, ledgerScope);
    return {
      ...base,
      status: "completed",
      exchange: {
        ...plan.preview,
        evidence: {
          status: "committed_run",
          runId: run.runId,
          eventIds: evidence.evidence.eventIds,
          metricIds: evidence.evidence.metricIds
        }
      },
      job: null,
      reused: { scenario: scenarioReused, run: runReused, job: true }
    };
  }
  const enqueued = await options.enqueue.enqueueNextTickJob({
    actor: options.actor,
    runId: run.runId,
    scope: ledgerScope,
    body: {
      inputHash: run.profileBinding?.parametersHash,
      jobId: optionalExchangeIdentity(options.request.execution?.jobId, "execution.jobId")
        ?? exchangeIdentity("simulation-exchange-job", plan.preview.scenario.scenarioSetDigest),
      maxAttempts: options.request.execution?.maxAttempts,
      tickIndex: 1
    }
  });
  return {
    ...base,
    status: "queued",
    exchange: plan.preview,
    job: enqueued.job,
    reused: { scenario: scenarioReused, run: runReused, job: !enqueued.created },
    links: exchangeJobLinks(run.runId, enqueued.job.jobId)
  };
}

async function restoreSimulationExchangeRun(options: {
  readonly request: SimulationPreviewExchangeRequest;
  readonly dispatcher: SimulationPreviewExchangeDispatcher;
  readonly simulation: PlatformSimulationService;
  readonly objects: Pick<PlatformObjectService, "getSavedObjectSet">;
  readonly objectSetAccess: PlatformObjectSetAccessRequest;
  readonly scope: SimulationProjectContext;
  readonly actor?: string;
}) {
  if (options.request.governance?.mode !== "shadow") {
    throw new Error("a committed Simulation exchange requires governance.mode=shadow");
  }
  const plan = await options.dispatcher.prepareRun({
    request: options.request,
    objects: options.objects,
    access: options.objectSetAccess
  });
  if (!options.scope.projectId || plan.scenario.projectId !== options.scope.projectId) {
    throw new Error("Simulation exchange source project does not match the authorized project scope");
  }
  const scenarioId = optionalExchangeIdentity(options.request.scenarioId, "scenarioId")
    ?? exchangeIdentity("simulation-exchange-scenario", plan.preview.scenario.scenarioSetDigest);
  const runId = optionalExchangeIdentity(options.request.runId, "runId")
    ?? exchangeIdentity("simulation-exchange-run", plan.preview.scenario.scenarioSetDigest);
  const snapshotId = optionalExchangeIdentity(options.request.snapshotId, "snapshotId")
    ?? exchangeIdentity("simulation-exchange-snapshot", plan.preview.sourceSnapshot.snapshotDigest);
  const ledgerScope = exchangeLedgerScope(options.scope);

  let scenarioResponse = await options.simulation.getScenario(scenarioId, ledgerScope);
  let scenarioReused = Boolean(scenarioResponse);
  if (!scenarioResponse) {
    try {
      scenarioResponse = await options.simulation.createScenario({
        scenarioId,
        name: plan.scenario.name,
        description: plan.scenario.description,
        profile: plan.scenario.profileId,
        savedObjectSetId: plan.scenario.savedObjectSetId,
        allowedActionTypeIds: [],
        parameters: plan.scenario.parameters,
        createdBy: options.actor
      }, ledgerScope);
    } catch (error) {
      if (!isConflict(error)) throw error;
      scenarioResponse = await options.simulation.getScenario(scenarioId, ledgerScope);
      if (!scenarioResponse) throw error;
      scenarioReused = true;
    }
  }
  assertScenarioMatchesPlan(scenarioResponse.scenario, plan.scenario.profileId, plan.scenario.parameters);

  let runResponse = await options.simulation.getRun(runId, ledgerScope);
  let runReused = Boolean(runResponse);
  if (!runResponse) {
    try {
      runResponse = await options.simulation.createRun(scenarioId, {
        runId,
        clockMode: "manual",
        snapshot: {
          snapshotId,
          sourceSavedObjectSetId: plan.preview.sourceSnapshot.savedObjectSetId,
          objectCount: plan.preview.sourceSnapshot.selectedObjectCount,
          frozenAt: plan.scenario.frozenAt,
          lineage: {
            schemaVersion: plan.preview.schemaVersion,
            exchangeId: plan.preview.exchangeId,
            membershipVersion: plan.preview.sourceSnapshot.membershipVersion,
            snapshotDigest: plan.preview.sourceSnapshot.snapshotDigest,
            scenarioSetId: plan.preview.scenario.scenarioSetId,
            scenarioSetDigest: plan.preview.scenario.scenarioSetDigest,
            assumptionsDataClass: plan.preview.scenario.assumptionsDataClass,
            projectionSchemaVersion: plan.preview.projection.schemaVersion,
            profileManifestDigest: options.request.simulationBinding.manifestDigest,
            exchangeInputSchemaVersion: options.request.simulationBinding.inputSchemaVersion,
            acceptedProjectionSchemaVersions: [...options.request.simulationBinding.acceptedProjectionSchemaVersions],
            externalWrites: false
          }
        },
        parameters: plan.scenario.parameters,
        createdBy: options.actor
      }, {
        ...ledgerScope,
        objectSetAccess: options.objectSetAccess
      } as SimulationProjectContext);
    } catch (error) {
      if (!isConflict(error)) throw error;
      runResponse = await options.simulation.getRun(runId, ledgerScope);
      if (!runResponse) throw error;
      runReused = true;
    }
  }
  assertRunMatchesPlan(
    runResponse.run,
    plan.scenario.profileId,
    snapshotId,
    plan.preview.scenario.scenarioSetDigest,
    options.request.simulationBinding
  );
  return { plan, scenarioResponse, scenarioReused, runResponse, runReused, ledgerScope };
}

function exchangeLedgerScope(scope: SimulationProjectContext): SimulationProjectContext {
  const { resourceId: _resourceId, resourceType: _resourceType, ...ledgerScope } = scope;
  return ledgerScope;
}

function exchangeJobLinks(runId: string, jobId?: string) {
  const encodedRunId = encodeURIComponent(runId);
  const jobs = `/api/simulation-runs/${encodedRunId}/worker-jobs`;
  return {
    run: `/api/simulation-runs/${encodedRunId}`,
    jobs,
    ...(jobId ? {
      job: `${jobs}/${encodeURIComponent(jobId)}`,
      results: `${jobs}/${encodeURIComponent(jobId)}/results`
    } : {})
  };
}

function assertScenarioMatchesPlan(
  scenario: SimulationScenario,
  profileId: string,
  parameters: Record<string, unknown>
): void {
  if (scenario.profile !== profileId) throw new Error("existing exchange Scenario profile does not match the prepared plan");
  if (simulationProfileParametersHash(scenario.parameters) !== simulationProfileParametersHash(parameters)) {
    throw new Error("existing exchange Scenario parameters do not match the prepared plan");
  }
}

function assertRunMatchesPlan(
  run: SimulationRun,
  profileId: string,
  snapshotId: string,
  scenarioSetDigest: string,
  binding: SimulationPreviewExchangeRequest["simulationBinding"]
): void {
  if (run.profile !== profileId) throw new Error("existing exchange Run profile does not match the prepared plan");
  if (run.snapshot.snapshotId !== snapshotId) throw new Error("existing exchange Run snapshot does not match the prepared plan");
  if (run.snapshot.lineage?.scenarioSetDigest !== scenarioSetDigest) throw new Error("existing exchange Run ScenarioSet digest does not match the prepared plan");
  if (run.snapshot.lineage?.profileManifestDigest !== binding.manifestDigest) throw new Error("existing exchange Run Profile manifest digest does not match the prepared plan");
  if (run.snapshot.lineage?.exchangeInputSchemaVersion !== binding.inputSchemaVersion) throw new Error("existing exchange Run input schema does not match the prepared plan");
  const accepted = run.snapshot.lineage?.acceptedProjectionSchemaVersions;
  if (!Array.isArray(accepted) || [...accepted].sort().join("\u0000") !== [...binding.acceptedProjectionSchemaVersions].sort().join("\u0000")) {
    throw new Error("existing exchange Run accepted projection schemas do not match the prepared plan");
  }
}

function exchangeIdentity(prefix: string, digest: string): string {
  if (!/^sha256:[a-f0-9]{64}$/.test(digest)) throw new Error(`${prefix} requires a SHA-256 digest`);
  return `${prefix}-${digest.slice("sha256:".length, "sha256:".length + 24)}`;
}

function optionalExchangeIdentity(value: string | undefined, field: string): string | undefined {
  if (value === undefined) return undefined;
  const identity = value.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/.test(identity)) throw new Error(`Simulation exchange ${field} is invalid`);
  return identity;
}

function isConflict(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "status" in error && (error as { status?: unknown }).status === 409);
}
