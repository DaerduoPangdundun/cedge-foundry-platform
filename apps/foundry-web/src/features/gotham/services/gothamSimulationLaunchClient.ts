import type { WriteProposalRecord, WriteProposalResponse } from "#shared/actions";
import type { PlatformApplicationSummary } from "#shared/applications";
import type {
  PlatformProjectResourceFileListResponse,
  PlatformProjectResourceFileMetadata
} from "#shared/projects";
import type {
  SimulationCapabilitiesResponse,
  SimulationCapabilityProfileDescriptor,
  SimulationEvent,
  SimulationEventsResponse,
  SimulationMetric,
  SimulationMetricsResponse,
  SimulationObjectState,
  SimulationProposalEvidenceResponse,
  SimulationRun,
  SimulationRunResponse,
  SimulationShadowComparisonResponse,
  SimulationStateResponse
} from "#shared/simulation";
import {
  SIMULATION_EXCHANGE_JOB_SCHEMA_VERSION,
  isSimulationWorkerJobResponse,
  simulationWorkerJobPath,
  type SimulationExchangeJobResponse,
  type SimulationWorkerJobRecord
} from "#shared/simulation";
import { ApiError, apiFetch, apiGet, apiPost } from "../../../shared/api";

export const SIMULATION_LAUNCH_SCHEMA_VERSION = "platform.simulation-launch/v1" as const;
export const SIMULATION_LAUNCH_MIME_TYPE = "application/vnd.foundry.simulation-launch+json";

export interface GothamSimulationLaunchTemplate {
  schemaVersion: typeof SIMULATION_LAUNCH_SCHEMA_VERSION;
  launchId: string;
  title: string;
  description: string;
  profileId: string;
  inputClassification: {
    facts: string[];
    assumptions: string[];
  };
  truthBoundary?: {
    baseline: string;
    assumptions: string;
    outputs: string;
    governance: string;
  };
  bootstrap: {
    path: string;
    body: Record<string, unknown> & {
      savedObjectSetId: string;
      runId: string;
    };
    /** Actual transport envelope. The logical exchange remains in body for auditing and UI identity. */
    requestBody?: Record<string, unknown>;
    polling?: {
      intervalMs: number;
      timeoutMs: number;
    };
  };
  proposal?: {
    create: boolean;
    question?: string;
  };
  resultView?: GothamSimulationResultView;
  comparison?: GothamSimulationComparisonDefinition;
  explanation?: GothamSimulationExplanationDefinition;
  provenance: {
    projectId: string;
    resourceId: string;
    resourceType?: string;
    fileId: string;
    fileName: string;
    sha256: string;
    createdAt: string;
  };
}

export interface GothamSimulationExplanationDefinition {
  agentId: string;
  resourceId: string;
  resourceType: "runtime-agent";
  contextVariable: string;
  prompt: string;
  runtimeBudget: {
    maxModelTurns: number;
    maxProviderCalls: number;
    maxToolCalls: number;
    maxWallClockMs: number;
    maxInputTokens: number;
    maxOutputTokens: number;
    maxTotalTokens: number;
    maxEstimatedCostUsd: number;
  };
}

export interface GothamSimulationComparisonMetric {
  metricKey: string;
  label: string;
  favorable: "lower" | "higher" | "neutral";
}

export interface GothamSimulationComparisonDefinition {
  mode: "scenario_delta";
  label: string;
  disclaimer: string;
  identityDimensionKeys: string[];
  baseline: {
    path: string;
    body: Record<string, unknown> & {
      savedObjectSetId: string;
      runId: string;
      snapshotId: string;
    };
  };
  metrics: GothamSimulationComparisonMetric[];
}

export interface GothamSimulationResultMetric {
  field: string;
  label: string;
  unit?: string;
  digits?: number;
}

export interface GothamSimulationResultView {
  title: string;
  stateObjectTypeId: string;
  labelField: string;
  strategyField?: string;
  feasibleField?: string;
  paretoField?: string;
  assumptionsField?: string;
  reasonsField?: string;
  metrics: GothamSimulationResultMetric[];
}

export interface GothamSimulationRunLedger {
  events: SimulationEvent[];
  metrics: SimulationMetric[];
  states: SimulationObjectState[];
  evidence: SimulationProposalEvidenceResponse["evidence"];
}

export interface GothamSimulationLaunchResult {
  run: SimulationRun;
  ledger: GothamSimulationRunLedger;
  proposal?: WriteProposalRecord;
  reusedRun: boolean;
  reusedProposal: boolean;
  comparison?: {
    baselineRun: SimulationRun;
    response: SimulationShadowComparisonResponse;
  };
  comparisonDiagnostic?: string;
}

export type GothamSimulationLaunchPersistence = "proposal" | "evidence_only";

export interface GothamSimulationLaunchProgress {
  phase: "submitted" | "queued" | "leased" | "retry_wait";
  runId: string;
  jobId?: string;
  attempt?: number;
  maxAttempts?: number;
}

export function gothamSimulationLaunchPersistence(
  template: Pick<GothamSimulationLaunchTemplate, "proposal">
): GothamSimulationLaunchPersistence {
  return template.proposal?.create === false ? "evidence_only" : "proposal";
}

/**
 * Restores a committed launch from the Proposal-to-Run binding without
 * bootstrapping a run or creating a Proposal. This is the read-only path used
 * when an operational application is opened after the original execution.
 */
export async function restoreGothamSimulationLaunch(
  template: GothamSimulationLaunchTemplate,
  existingProposals: readonly WriteProposalRecord[] = [],
  signal?: AbortSignal
): Promise<GothamSimulationLaunchResult | null> {
  const committedProposal = existingProposals.find((proposal) => (
    proposal.simulationEvidence?.candidateRunId === template.bootstrap.body.runId
  ));
  if (!committedProposal && gothamSimulationLaunchPersistence(template) === "proposal") return null;
  try {
    const existing = await loadGothamSimulationRunLedger(
      template.bootstrap.body.runId,
      template.provenance.projectId,
      signal
    );
    // A durable exchange job creates the Run before tick 1 is committed.
    // Treat that state as resumable, not as a completed result card.
    if (!committedProposal && existing.run.currentTick === 0) return null;
    return withExistingGothamSimulationComparison(template, {
      run: existing.run,
      ledger: existing.ledger,
      ...(committedProposal ? { proposal: committedProposal } : {}),
      reusedRun: true,
      reusedProposal: Boolean(committedProposal)
    }, signal);
  } catch (error) {
    if (!committedProposal && error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export async function loadGothamSimulationLaunchTemplates(
  application: PlatformApplicationSummary,
  signal?: AbortSignal
): Promise<GothamSimulationLaunchTemplate[]> {
  const projectId = application.projectBinding?.projectId ?? application.projectId;
  const resourceId = application.projectBinding?.resourceId ?? application.resourceId;
  if (!projectId || !resourceId) return [];
  const [files, capabilities] = await Promise.all([
    apiGet<PlatformProjectResourceFileListResponse>(resourceFilesPath(projectId, resourceId), { signal }),
    apiGet<SimulationCapabilitiesResponse>("/api/simulations/capabilities", { signal })
  ]);
  const readyProfiles = new Map((capabilities.profiles ?? []).map((profile) => [profile.profileId, profile]));
  const boundObjectSets = new Set(application.references.savedObjectSets);
  const launchFiles = selectLatestGothamSimulationLaunchFiles(files.items);
  const parsed = await Promise.allSettled(launchFiles.map(async (file) => {
    const response = await apiFetch(`${resourceFilesPath(projectId, resourceId)}/${encodeURIComponent(file.fileId)}`, { signal });
    if (!response.ok) throw new Error(`Simulation launch asset '${file.fileName}' returned HTTP ${response.status}.`);
    const payload = await response.json() as unknown;
    return parseGothamSimulationLaunchTemplate(payload, {
      projectId,
      resourceId,
      ...(application.projectBinding?.resourceType ?? application.resourceType
        ? { resourceType: application.projectBinding?.resourceType ?? application.resourceType }
        : {}),
      fileId: file.fileId,
      fileName: file.fileName,
      sha256: file.sha256,
      createdAt: file.createdAt
    }, readyProfiles, boundObjectSets);
  }));
  const templates = parsed.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
  if (launchFiles.length > 0 && templates.length === 0) {
    const firstFailure = parsed.find((result): result is PromiseRejectedResult => result.status === "rejected");
    throw firstFailure?.reason instanceof Error ? firstFailure.reason : new Error("No valid Simulation launch assets are available.");
  }
  return selectLatestGothamSimulationLaunchTemplates(templates);
}

export function selectLatestGothamSimulationLaunchTemplates(
  templates: readonly GothamSimulationLaunchTemplate[]
): GothamSimulationLaunchTemplate[] {
  const newestFirst = [...templates].sort((left, right) => (
    right.provenance.createdAt.localeCompare(left.provenance.createdAt)
      || right.provenance.fileId.localeCompare(left.provenance.fileId)
  ));
  const latestByLaunchId = new Map<string, GothamSimulationLaunchTemplate>();
  for (const template of newestFirst) {
    if (!latestByLaunchId.has(template.launchId)) latestByLaunchId.set(template.launchId, template);
  }
  return [...latestByLaunchId.values()].sort((left, right) => left.title.localeCompare(right.title));
}

/**
 * Resource files are append-only versions. Select the latest version of each
 * logical launch asset before parsing so an obsolete, invalid version cannot
 * make the current governed application unavailable.
 */
export function selectLatestGothamSimulationLaunchFiles(
  files: readonly PlatformProjectResourceFileMetadata[]
): PlatformProjectResourceFileMetadata[] {
  const newestFirst = files.filter((file) => (
    file.mimeType === SIMULATION_LAUNCH_MIME_TYPE || file.fileName.endsWith(".simulation-launch.json")
  )).sort((left, right) => (
    right.createdAt.localeCompare(left.createdAt) || right.fileId.localeCompare(left.fileId)
  ));
  const latestByFileName = new Map<string, PlatformProjectResourceFileMetadata>();
  for (const file of newestFirst) {
    if (!latestByFileName.has(file.fileName)) latestByFileName.set(file.fileName, file);
  }
  return [...latestByFileName.values()].sort((left, right) => (
    left.fileName.localeCompare(right.fileName) || left.fileId.localeCompare(right.fileId)
  ));
}

export async function executeGothamSimulationLaunch(
  template: GothamSimulationLaunchTemplate,
  existingProposals: readonly WriteProposalRecord[] = [],
  signal?: AbortSignal,
  onProgress?: (progress: GothamSimulationLaunchProgress) => void
): Promise<GothamSimulationLaunchResult> {
  const bootstrapQuery = launchProjectScopeQuery(template);
  const projectQuery = new URLSearchParams({ projectId: template.provenance.projectId });
  const proposalQuery = new URLSearchParams({
    projectId: template.provenance.projectId,
    resourceId: template.provenance.resourceId,
    ...(template.provenance.resourceType ? { resourceType: template.provenance.resourceType } : {})
  });
  const committedProposal = existingProposals.find((proposal) => (
    proposal.simulationEvidence?.candidateRunId === template.bootstrap.body.runId
  ));
  if (committedProposal) {
    const existing = await loadGothamSimulationRunLedger(
      template.bootstrap.body.runId,
      template.provenance.projectId,
      signal
    );
    return withGothamSimulationComparison(template, {
      run: existing.run,
      ledger: existing.ledger,
      proposal: committedProposal,
      reusedRun: true,
      reusedProposal: true
    }, signal);
  }
  let run: SimulationRun;
  let reusedRun = false;
  try {
    const launched = await apiPost<unknown>(
      `${template.bootstrap.path}?${bootstrapQuery}`,
      template.bootstrap.requestBody ?? template.bootstrap.body,
      { signal }
    );
    const outcome = extractLaunchedRunOutcome(launched);
    run = outcome.run;
    reusedRun = outcome.reusedRun;
    if (isSimulationExchangeJobLaunch(launched) && launched.status === "queued") {
      onProgress?.({ phase: "submitted", runId: run.runId, ...(launched.job ? jobProgressFields(launched.job) : {}) });
      await waitForGothamSimulationJob(
        run.runId,
        launched.job,
        template.provenance.projectId,
        template.bootstrap.polling,
        signal,
        onProgress
      );
    }
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 409) throw error;
    const existing = await apiGet<SimulationRunResponse>(
      `/api/simulation-runs/${encodeURIComponent(template.bootstrap.body.runId)}?${projectQuery}`,
      { signal }
    );
    run = existing.run;
    reusedRun = true;
  }

  const ledger = await loadGothamSimulationRunLedger(run.runId, template.provenance.projectId, signal);
  const comparedResult = await withGothamSimulationComparison(
    template,
    { run: ledger.run, ledger: ledger.ledger, reusedRun, reusedProposal: false },
    signal
  );
  if (template.proposal?.create !== true) return comparedResult;
  const evidence = ledger.ledger.evidence;
  const recommendation = evidence.proposalActions?.[0];
  if (!recommendation || !evidence.profileBinding) {
    throw new Error("Committed Simulation evidence does not contain a governed proposal recommendation.");
  }
  const existingProposal = existingProposals.find((proposal) => (
    proposal.simulationEvidence?.candidateRunId === run.runId
    && proposal.simulationEvidence.eventIds.includes(recommendation.eventId)
  ));
  if (existingProposal) {
    return withGothamSimulationComparison(
      template,
      { run: ledger.run, ledger: ledger.ledger, proposal: existingProposal, reusedRun, reusedProposal: true },
      signal
    );
  }
  const created = await apiPost<WriteProposalResponse>(`/api/proposals?${proposalQuery}`, {
    question: template.proposal.question ?? `Review committed Simulation run ${run.runId}`,
    actionTypeId: recommendation.actionTypeId,
    savedObjectSetId: template.bootstrap.body.savedObjectSetId,
    parameters: recommendation.parameters,
    simulationEvidence: {
      candidateRunId: run.runId,
      ...(comparedResult.comparison?.baselineRun.runId
        ? { baselineRunId: comparedResult.comparison.baselineRun.runId }
        : {}),
      eventIds: [recommendation.eventId],
      metricIds: evidence.metricIds,
      profileBinding: evidence.profileBinding
    }
  }, { signal });
  return {
    ...comparedResult,
    proposal: created.proposal,
    reusedProposal: false
  };
}

export async function waitForGothamSimulationJob(
  runId: string,
  initialJob: SimulationWorkerJobRecord | null,
  projectId: string,
  polling: GothamSimulationLaunchTemplate["bootstrap"]["polling"] = { intervalMs: 1_000, timeoutMs: 120_000 },
  signal?: AbortSignal,
  onProgress?: (progress: GothamSimulationLaunchProgress) => void,
  delay: (milliseconds: number, signal?: AbortSignal) => Promise<void> = abortableDelay
): Promise<SimulationWorkerJobRecord> {
  if (!initialJob) throw new Error(`Simulation Run '${runId}' did not return a worker job.`);
  const startedAt = Date.now();
  let job = initialJob;
  while (true) {
    if (job.status === "succeeded") return job;
    if (!isActiveSimulationJobStatus(job.status)) {
      throw new Error(`Simulation worker job '${job.jobId}' ended with status '${job.status}'${job.lastError ? `: ${job.lastError}` : "."}`);
    }
    onProgress?.({ phase: job.status, runId, ...jobProgressFields(job) });
    if (Date.now() - startedAt >= polling.timeoutMs) {
      throw new Error(`Simulation worker job '${job.jobId}' did not complete within ${polling.timeoutMs} ms.`);
    }
    await delay(polling.intervalMs, signal);
    const query = new URLSearchParams({ projectId });
    const path = `${simulationWorkerJobPath(runId, job.jobId)}?${query}`;
    const response = await apiGet<unknown>(path, { signal });
    if (!isSimulationWorkerJobResponse(response) || !response.job) {
      throw new Error(`Simulation worker job '${job.jobId}' returned an invalid response.`);
    }
    job = response.job;
  }
}

async function withGothamSimulationComparison(
  template: GothamSimulationLaunchTemplate,
  result: GothamSimulationLaunchResult,
  signal?: AbortSignal
): Promise<GothamSimulationLaunchResult> {
  const definition = template.comparison;
  if (!definition) return result;
  const bootstrapQuery = launchProjectScopeQuery(template);
  const projectQuery = new URLSearchParams({ projectId: template.provenance.projectId });
  let baselineRun: SimulationRun;
  try {
    baselineRun = extractLaunchedRun(await apiPost<unknown>(
      `${definition.baseline.path}?${bootstrapQuery}`,
      definition.baseline.body,
      { signal }
    ));
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 409) throw error;
    baselineRun = (await apiGet<SimulationRunResponse>(
      `/api/simulation-runs/${encodeURIComponent(definition.baseline.body.runId)}?${projectQuery}`,
      { signal }
    )).run;
  }
  const response = await apiPost<SimulationShadowComparisonResponse>(
    `/api/simulation-runs/${encodeURIComponent(result.run.runId)}/shadow-compare?${projectQuery}`,
    {
      baselineRunId: baselineRun.runId,
      comparisonMode: definition.mode,
      identityDimensionKeys: definition.identityDimensionKeys,
      metricKeys: definition.metrics.map((metric) => metric.metricKey)
    },
    { signal }
  );
  return { ...result, comparison: { baselineRun, response } };
}

async function withExistingGothamSimulationComparison(
  template: GothamSimulationLaunchTemplate,
  result: GothamSimulationLaunchResult,
  signal?: AbortSignal
): Promise<GothamSimulationLaunchResult> {
  const definition = template.comparison;
  if (!definition) return result;
  const projectQuery = new URLSearchParams({ projectId: template.provenance.projectId });
  try {
    const baselineRun = (await apiGet<SimulationRunResponse>(
      `/api/simulation-runs/${encodeURIComponent(definition.baseline.body.runId)}?${projectQuery}`,
      { signal }
    )).run;
    const response = await apiPost<SimulationShadowComparisonResponse>(
      `/api/simulation-runs/${encodeURIComponent(result.run.runId)}/shadow-compare?${projectQuery}`,
      {
        baselineRunId: baselineRun.runId,
        comparisonMode: definition.mode,
        identityDimensionKeys: definition.identityDimensionKeys,
        metricKeys: definition.metrics.map((metric) => metric.metricKey)
      },
      { signal }
    );
    return { ...result, comparison: { baselineRun, response } };
  } catch (error) {
    if (signal?.aborted) throw error;
    return {
      ...result,
      comparisonDiagnostic: `The persisted scenario comparison could not be restored: ${error instanceof Error ? error.message : String(error)}`
    };
  }
}

export async function loadGothamSimulationRunLedger(
  runId: string,
  projectId: string,
  signal?: AbortSignal
): Promise<{ run: SimulationRun; ledger: GothamSimulationRunLedger }> {
  const query = new URLSearchParams({ projectId, limit: "1000" });
  const runQuery = new URLSearchParams({ projectId });
  const root = `/api/simulation-runs/${encodeURIComponent(runId)}`;
  const [run, events, metrics, states, evidence] = await Promise.all([
    apiGet<SimulationRunResponse>(`${root}?${runQuery}`, { signal }),
    apiGet<SimulationEventsResponse>(`${root}/events?${query}`, { signal }),
    apiGet<SimulationMetricsResponse>(`${root}/metrics?${query}`, { signal }),
    apiGet<SimulationStateResponse>(`${root}/state?${query}`, { signal }),
    apiGet<SimulationProposalEvidenceResponse>(`${root}/proposal-evidence?${query}`, { signal })
  ]);
  return {
    run: run.run,
    ledger: {
      events: events.items,
      metrics: metrics.items,
      states: states.items,
      evidence: evidence.evidence
    }
  };
}

export function parseGothamSimulationLaunchTemplate(
  value: unknown,
  provenance: GothamSimulationLaunchTemplate["provenance"],
  readyProfiles: ReadonlySet<string> | ReadonlyMap<string, string | SimulationCapabilityProfileDescriptor>,
  boundObjectSets: ReadonlySet<string>
): GothamSimulationLaunchTemplate {
  const root = objectValue(value, "launch template");
  if (root.schemaVersion !== SIMULATION_LAUNCH_SCHEMA_VERSION) {
    throw new Error(`Simulation launch asset '${provenance.fileName}' uses an unsupported schema version.`);
  }
  const bootstrap = objectValue(root.bootstrap, "bootstrap");
  const transportBody = objectValue(bootstrap.body, "bootstrap.body");
  const path = requiredText(bootstrap.path, "bootstrap.path");
  const isExchangeJob = path === "/api/simulations/exchanges/jobs";
  if (isExchangeJob && transportBody.schemaVersion !== SIMULATION_EXCHANGE_JOB_SCHEMA_VERSION) {
    throw new Error("Async Simulation launches must use the versioned exchange-job transport envelope.");
  }
  const body = isExchangeJob
    ? objectValue(transportBody.exchange, "bootstrap.body.exchange")
    : transportBody;
  const profileId = requiredText(root.profileId, "profileId");
  const savedObjectSetId = requiredText(body.savedObjectSetId, "bootstrap.body.savedObjectSetId");
  if (!/^\/api\/simulations\/[a-z0-9][a-z0-9/_-]*$/.test(path) || path.includes("//") || path.includes("..")) {
    throw new Error(`Simulation launch asset '${provenance.fileName}' has an unsafe bootstrap path.`);
  }
  if (!readyProfiles.has(profileId)) {
    throw new Error(`Simulation profile '${profileId}' is not installed and ready.`);
  }
  if (readyProfiles instanceof Map) {
    assertLaunchSimulationBinding(body, profileId, readyProfiles.get(profileId));
  }
  if (!boundObjectSets.has(savedObjectSetId)) {
    throw new Error(`Saved ObjectSet '${savedObjectSetId}' is not bound to application '${provenance.resourceId}'.`);
  }
  const classification = objectValue(root.inputClassification, "inputClassification");
  const truthBoundary = root.truthBoundary === undefined ? undefined : objectValue(root.truthBoundary, "truthBoundary");
  const proposal = root.proposal === undefined ? undefined : objectValue(root.proposal, "proposal");
  const createsProposal = proposal?.create === true;
  if (proposal?.create === false) assertEvidenceOnlyShadowLaunch(body, path);
  const resultView = root.resultView === undefined ? undefined : parseResultView(root.resultView);
  if (isExchangeJob && root.comparison !== undefined) {
    throw new Error("Async exchange-job launches do not yet support a comparison bootstrap.");
  }
  const comparison = root.comparison === undefined ? undefined : parseComparison(
    root.comparison,
    path,
    savedObjectSetId,
    requiredText(body.runId, "bootstrap.body.runId"),
    typeof body.snapshotId === "string" ? body.snapshotId.trim() : ""
  );
  const explanation = root.explanation === undefined ? undefined : parseExplanation(root.explanation);
  return {
    schemaVersion: SIMULATION_LAUNCH_SCHEMA_VERSION,
    launchId: requiredText(root.launchId, "launchId"),
    title: requiredText(root.title, "title"),
    description: requiredText(root.description, "description"),
    profileId,
    inputClassification: {
      facts: stringArray(classification.facts, "inputClassification.facts"),
      assumptions: stringArray(classification.assumptions, "inputClassification.assumptions")
    },
    ...(truthBoundary ? {
      truthBoundary: {
        baseline: requiredText(truthBoundary.baseline, "truthBoundary.baseline"),
        assumptions: requiredText(truthBoundary.assumptions, "truthBoundary.assumptions"),
        outputs: requiredText(truthBoundary.outputs, "truthBoundary.outputs"),
        governance: requiredText(truthBoundary.governance, "truthBoundary.governance")
      }
    } : {}),
    bootstrap: {
      path,
      body: {
        ...body,
        savedObjectSetId,
        runId: requiredText(body.runId, "bootstrap.body.runId")
      },
      ...(isExchangeJob ? { requestBody: transportBody } : {}),
      ...(bootstrap.polling === undefined ? {} : { polling: parseLaunchPolling(bootstrap.polling, isExchangeJob) })
    },
    ...(proposal ? {
      proposal: {
        create: createsProposal,
        ...(typeof proposal.question === "string" && proposal.question.trim() ? { question: proposal.question.trim() } : {})
      }
    } : {}),
    ...(resultView ? { resultView } : {}),
    ...(comparison ? { comparison } : {}),
    ...(explanation ? { explanation } : {}),
    provenance
  };
}

function assertEvidenceOnlyShadowLaunch(body: Record<string, unknown>, path: string): void {
  if (!["/api/simulations/exchanges/runs", "/api/simulations/exchanges/jobs"].includes(path)) {
    throw new Error("Evidence-only Simulation launches must use a governed exchange endpoint.");
  }
  const governance = objectValue(body.governance, "bootstrap.body.governance");
  if (governance.mode !== "shadow" || governance.externalWrites !== false) {
    throw new Error("Evidence-only Simulation launches must be shadow-only with externalWrites=false.");
  }
}

function parseLaunchPolling(value: unknown, isExchangeJob: boolean): { intervalMs: number; timeoutMs: number } {
  if (!isExchangeJob) throw new Error("bootstrap.polling is only valid for an async exchange-job launch.");
  const polling = objectValue(value, "bootstrap.polling");
  return {
    intervalMs: boundedInteger(polling.intervalMs, "bootstrap.polling.intervalMs", 250, 5_000),
    timeoutMs: boundedInteger(polling.timeoutMs, "bootstrap.polling.timeoutMs", 5_000, 300_000)
  };
}

function assertLaunchSimulationBinding(
  body: Record<string, unknown>,
  profileId: string,
  expectedProfile: string | SimulationCapabilityProfileDescriptor | undefined
): void {
  if (!expectedProfile) throw new Error(`Simulation profile '${profileId}' does not expose a compatibility descriptor.`);
  const expectedManifestDigest = typeof expectedProfile === "string"
    ? expectedProfile
    : expectedProfile?.manifestDigest;
  if (!expectedManifestDigest || !/^sha256:[a-f0-9]{64}$/.test(expectedManifestDigest)) {
    throw new Error(`Simulation profile '${profileId}' does not expose a valid manifest digest.`);
  }
  const binding = objectValue(body.simulationBinding, "bootstrap.body.simulationBinding");
  if (requiredText(binding.profileId, "bootstrap.body.simulationBinding.profileId") !== profileId) {
    throw new Error("Simulation launch profile and bootstrap Simulation binding do not match.");
  }
  if (requiredText(binding.manifestDigest, "bootstrap.body.simulationBinding.manifestDigest") !== expectedManifestDigest) {
    throw new Error(`Simulation launch profile '${profileId}' manifest digest is stale.`);
  }
  if (typeof expectedProfile === "string") return;
  if (requiredText(binding.profileVersion, "bootstrap.body.simulationBinding.profileVersion") !== expectedProfile.profileVersion) {
    throw new Error(`Simulation launch profile '${profileId}' profileVersion is incompatible.`);
  }
  const scenario = objectValue(body.scenario, "bootstrap.body.scenario");
  const inputSchemaVersion = requiredText(binding.inputSchemaVersion, "bootstrap.body.simulationBinding.inputSchemaVersion");
  if (inputSchemaVersion !== requiredText(scenario.inputSchemaVersion, "bootstrap.body.scenario.inputSchemaVersion")
    || !expectedProfile.exchange?.inputSchemaVersions.includes(inputSchemaVersion)) {
    throw new Error(`Simulation launch profile '${profileId}' input schema is incompatible.`);
  }
  const acceptedProjectionSchemaVersions = stringArray(
    binding.acceptedProjectionSchemaVersions,
    "bootstrap.body.simulationBinding.acceptedProjectionSchemaVersions"
  );
  if (!acceptedProjectionSchemaVersions.some((version) => expectedProfile.exchange?.projectionSchemaVersions.includes(version))) {
    throw new Error(`Simulation launch profile '${profileId}' has no compatible projection schema.`);
  }
  assertSameStringSet(
    stringArray(binding.actionTypeIds, "bootstrap.body.simulationBinding.actionTypeIds"),
    expectedProfile.allowedActionTypeIds,
    `Simulation launch profile '${profileId}' ActionTypes are incompatible.`
  );
}

function assertSameStringSet(left: readonly string[], right: readonly string[], message: string): void {
  const normalized = (items: readonly string[]) => [...new Set(items)].sort().join("\u0000");
  if (normalized(left) !== normalized(right)) throw new Error(message);
}

function parseExplanation(value: unknown): GothamSimulationExplanationDefinition {
  const explanation = objectValue(value, "explanation");
  const resourceType = requiredText(explanation.resourceType, "explanation.resourceType");
  if (resourceType !== "runtime-agent") throw new Error("explanation.resourceType must be runtime-agent.");
  const contextVariable = requiredText(explanation.contextVariable, "explanation.contextVariable");
  if (!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(contextVariable)) {
    throw new Error("explanation.contextVariable must be a safe Agent variable name.");
  }
  const budget = objectValue(explanation.runtimeBudget, "explanation.runtimeBudget");
  const maxEstimatedCostUsd = budget.maxEstimatedCostUsd;
  if (typeof maxEstimatedCostUsd !== "number" || !Number.isFinite(maxEstimatedCostUsd) || maxEstimatedCostUsd <= 0 || maxEstimatedCostUsd > 0.25) {
    throw new Error("explanation.runtimeBudget.maxEstimatedCostUsd must be greater than 0 and at most 0.25.");
  }
  return {
    agentId: safeResourceIdentity(explanation.agentId, "explanation.agentId"),
    resourceId: safeResourceIdentity(explanation.resourceId, "explanation.resourceId"),
    resourceType,
    contextVariable,
    prompt: boundedText(explanation.prompt, "explanation.prompt", 1_000),
    runtimeBudget: {
      maxModelTurns: boundedInteger(budget.maxModelTurns, "explanation.runtimeBudget.maxModelTurns", 1, 3),
      maxProviderCalls: boundedInteger(budget.maxProviderCalls, "explanation.runtimeBudget.maxProviderCalls", 1, 3),
      maxToolCalls: boundedInteger(budget.maxToolCalls, "explanation.runtimeBudget.maxToolCalls", 0, 2),
      maxWallClockMs: boundedInteger(budget.maxWallClockMs, "explanation.runtimeBudget.maxWallClockMs", 1_000, 60_000),
      maxInputTokens: boundedInteger(budget.maxInputTokens, "explanation.runtimeBudget.maxInputTokens", 1_000, 32_000),
      maxOutputTokens: boundedInteger(budget.maxOutputTokens, "explanation.runtimeBudget.maxOutputTokens", 256, 4_000),
      maxTotalTokens: boundedInteger(budget.maxTotalTokens, "explanation.runtimeBudget.maxTotalTokens", 1_256, 36_000),
      maxEstimatedCostUsd
    }
  };
}

function parseComparison(
  value: unknown,
  candidatePath: string,
  candidateSavedObjectSetId: string,
  candidateRunId: string,
  candidateSnapshotId: string
): GothamSimulationComparisonDefinition {
  const comparison = objectValue(value, "comparison");
  if (comparison.mode !== "scenario_delta") throw new Error("comparison.mode must be scenario_delta.");
  const baseline = objectValue(comparison.baseline, "comparison.baseline");
  const baselineBody = objectValue(baseline.body, "comparison.baseline.body");
  const baselinePath = requiredText(baseline.path, "comparison.baseline.path");
  const baselineRunId = requiredText(baselineBody.runId, "comparison.baseline.body.runId");
  const baselineSnapshotId = requiredText(baselineBody.snapshotId, "comparison.baseline.body.snapshotId");
  if (baselinePath !== candidatePath) throw new Error("scenario-delta baseline must use the same governed bootstrap path.");
  if (requiredText(baselineBody.savedObjectSetId, "comparison.baseline.body.savedObjectSetId") !== candidateSavedObjectSetId) {
    throw new Error("scenario-delta baseline must use the same Saved ObjectSet.");
  }
  if (!candidateSnapshotId || baselineSnapshotId !== candidateSnapshotId) {
    throw new Error("scenario-delta baseline must use the same frozen snapshot identity.");
  }
  if (baselineRunId === candidateRunId) throw new Error("scenario-delta baseline must use a distinct runId.");
  const metrics = Array.isArray(comparison.metrics) ? comparison.metrics.map((item, index) => {
    const metric = objectValue(item, `comparison.metrics[${index}]`);
    const favorable = metric.favorable;
    if (favorable !== "lower" && favorable !== "higher" && favorable !== "neutral") {
      throw new Error(`comparison.metrics[${index}].favorable is invalid.`);
    }
    return {
      metricKey: requiredText(metric.metricKey, `comparison.metrics[${index}].metricKey`),
      label: requiredText(metric.label, `comparison.metrics[${index}].label`),
      favorable: favorable as GothamSimulationComparisonMetric["favorable"]
    };
  }) : [];
  if (!metrics.length || metrics.length > 8) throw new Error("comparison.metrics must contain between 1 and 8 metrics.");
  return {
    mode: "scenario_delta",
    label: requiredText(comparison.label, "comparison.label"),
    disclaimer: requiredText(comparison.disclaimer, "comparison.disclaimer"),
    identityDimensionKeys: comparison.identityDimensionKeys === undefined
      ? []
      : stringArray(comparison.identityDimensionKeys, "comparison.identityDimensionKeys"),
    baseline: {
      path: baselinePath,
      body: { ...baselineBody, savedObjectSetId: candidateSavedObjectSetId, runId: baselineRunId, snapshotId: baselineSnapshotId }
    },
    metrics
  };
}

function parseResultView(value: unknown): GothamSimulationResultView {
  const view = objectValue(value, "resultView");
  const metrics = Array.isArray(view.metrics) ? view.metrics.map((item, index) => {
    const metric = objectValue(item, `resultView.metrics[${index}]`);
    const field = fieldPath(metric.field, `resultView.metrics[${index}].field`);
    const digits = metric.digits === undefined ? undefined : boundedInteger(metric.digits, `resultView.metrics[${index}].digits`, 0, 4);
    return {
      field,
      label: requiredText(metric.label, `resultView.metrics[${index}].label`),
      ...(typeof metric.unit === "string" && metric.unit.trim() ? { unit: metric.unit.trim() } : {}),
      ...(digits !== undefined ? { digits } : {})
    };
  }) : [];
  if (!metrics.length || metrics.length > 12) throw new Error("resultView.metrics must contain between 1 and 12 metrics.");
  return {
    title: requiredText(view.title, "resultView.title"),
    stateObjectTypeId: requiredText(view.stateObjectTypeId, "resultView.stateObjectTypeId"),
    labelField: fieldPath(view.labelField, "resultView.labelField"),
    ...(view.strategyField !== undefined ? { strategyField: fieldPath(view.strategyField, "resultView.strategyField") } : {}),
    ...(view.feasibleField !== undefined ? { feasibleField: fieldPath(view.feasibleField, "resultView.feasibleField") } : {}),
    ...(view.paretoField !== undefined ? { paretoField: fieldPath(view.paretoField, "resultView.paretoField") } : {}),
    ...(view.assumptionsField !== undefined ? { assumptionsField: fieldPath(view.assumptionsField, "resultView.assumptionsField") } : {}),
    ...(view.reasonsField !== undefined ? { reasonsField: fieldPath(view.reasonsField, "resultView.reasonsField") } : {}),
    metrics
  };
}

export function extractLaunchedRun(value: unknown): SimulationRun {
  return extractLaunchedRunOutcome(value).run;
}

export function extractLaunchedRunOutcome(value: unknown): { run: SimulationRun; reusedRun: boolean } {
  const root = objectValue(value, "Simulation bootstrap response");
  const runResponse = objectValue(root.run, "Simulation bootstrap run response");
  // Legacy bootstrap responses wrap the Run in SimulationRunResponse; the
  // exchange boundary returns the same standard Run directly alongside its
  // exchange receipt. Gotham consumes either shape without knowing a profile.
  const run = (typeof runResponse.runId === "string"
    ? runResponse
    : objectValue(runResponse.run, "Simulation run")) as unknown as SimulationRun;
  const reused = root.reused && typeof root.reused === "object" && !Array.isArray(root.reused)
    ? root.reused as Record<string, unknown>
    : undefined;
  return { run, reusedRun: reused?.run === true };
}

function isSimulationExchangeJobLaunch(value: unknown): value is SimulationExchangeJobResponse {
  return Boolean(value && typeof value === "object" && !Array.isArray(value)
    && (value as Record<string, unknown>).kind === "simulation_exchange_job"
    && (value as Record<string, unknown>).schemaVersion === SIMULATION_EXCHANGE_JOB_SCHEMA_VERSION);
}

function isActiveSimulationJobStatus(
  status: SimulationWorkerJobRecord["status"]
): status is Exclude<GothamSimulationLaunchProgress["phase"], "submitted"> {
  return status === "queued" || status === "leased" || status === "retry_wait";
}

function jobProgressFields(job: SimulationWorkerJobRecord): Pick<GothamSimulationLaunchProgress, "jobId" | "attempt" | "maxAttempts"> {
  return { jobId: job.jobId, attempt: job.attempt, maxAttempts: job.maxAttempts };
}

function abortableDelay(milliseconds: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal?.reason ?? new DOMException("The operation was aborted.", "AbortError"));
      return;
    }
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      reject(signal?.reason ?? new DOMException("The operation was aborted.", "AbortError"));
    };
    const timer = globalThis.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, milliseconds);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function resourceFilesPath(projectId: string, resourceId: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}/resources/${encodeURIComponent(resourceId)}/files`;
}

function launchProjectScopeQuery(template: GothamSimulationLaunchTemplate): URLSearchParams {
  return new URLSearchParams({
    projectId: template.provenance.projectId,
    resourceId: template.provenance.resourceId,
    ...(template.provenance.resourceType ? { resourceType: template.provenance.resourceType } : {})
  });
}

function objectValue(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${field} must be an object.`);
  return value as Record<string, unknown>;
}

function requiredText(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${field} is required.`);
  return value.trim();
}

function boundedText(value: unknown, field: string, maximum: number): string {
  const text = requiredText(value, field);
  if (text.length > maximum) throw new Error(`${field} must not exceed ${maximum} characters.`);
  return text;
}

function safeResourceIdentity(value: unknown, field: string): string {
  const identity = boundedText(value, field, 200);
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(identity)) throw new Error(`${field} is not a safe resource identity.`);
  return identity;
}

function stringArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string" || !item.trim())) {
    throw new Error(`${field} must contain non-empty strings.`);
  }
  return value.map((item) => (item as string).trim());
}

function fieldPath(value: unknown, field: string): string {
  const path = requiredText(value, field);
  const segments = path.split(".");
  if (
    !/^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)*$/.test(path)
    || segments.some((segment) => ["__proto__", "prototype", "constructor"].includes(segment))
  ) {
    throw new Error(`${field} must be a safe dotted field path.`);
  }
  return path;
}

function boundedInteger(value: unknown, field: string, minimum: number, maximum: number): number {
  if (!Number.isSafeInteger(value) || (value as number) < minimum || (value as number) > maximum) {
    throw new Error(`${field} must be an integer between ${minimum} and ${maximum}.`);
  }
  return value as number;
}
