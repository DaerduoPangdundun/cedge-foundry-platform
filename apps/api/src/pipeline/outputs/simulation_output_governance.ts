import type { PipelineDeploymentArtifact, PipelineWorkspaceState } from "#shared/pipeline";
import type { PlatformProjectResourceRecord } from "#shared/projects";

export interface PipelineSimulationContext {
  schemaVersion: 1;
  simulationId: string;
  projectId: string;
  resourceId: string;
}
function reject(message: string): never { throw Object.assign(new Error(message), { status: 422 }); }
const object = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** Read only the persisted Pipeline resource, never request.workspace or caller parameters. */
export function pipelineSimulationContext(resource: Pick<PlatformProjectResourceRecord, "projectId" | "resourceId" | "resourceType" | "metadata" | "tags">): PipelineSimulationContext | undefined {
  const marker = resource.metadata?.pipelineSimulation;
  if (marker === undefined) return undefined;
  if (resource.resourceType !== "data-pipeline" || !object(marker) || marker.schemaVersion !== 1 || marker.datasetOnly !== true
    || Object.keys(marker).some(key => !["schemaVersion", "simulationId", "datasetOnly"].includes(key))
    || typeof marker.simulationId !== "string" || !/^[a-zA-Z][a-zA-Z0-9._:-]{0,99}$/u.test(marker.simulationId)
    || !resource.tags.includes("synthetic") || !resource.tags.includes("simulation")) reject("Pipeline simulation requires an explicit persisted dataset-only contract and synthetic/simulation tags");
  return { schemaVersion: 1, simulationId: marker.simulationId, projectId: resource.projectId, resourceId: resource.resourceId };
}

export function validateSimulationWorkspace(workspace: PipelineWorkspaceState, context: PipelineSimulationContext): void {
  if (workspace.projectBinding?.projectId !== context.projectId || workspace.projectBinding.resourceId !== context.resourceId) reject("Simulation scope does not match the persisted Pipeline");
  if (!workspace.localOutputs.length || workspace.localOutputs.some(output => output.governance?.dataClass !== "synthetic"
    || output.ontologyOutput || output.processLogOutput || output.mediaSetOutput || output.virtualTableOutput || output.governance?.eventReplay)
    || workspace.ontologyLinkOutputs?.length || workspace.timeSeriesSyncOutputs?.length || workspace.geotemporalSeriesSyncOutputs?.length) reject("Simulation Pipelines only support explicitly synthetic Dataset outputs; operational and Ontology publication is prohibited");
}

export function assertSimulationRows(artifact: PipelineDeploymentArtifact, expectedSimulationId: string): void {
  const keys = artifact.columns.map(c => c.key);
  if (new Set(keys).size !== keys.length) reject("Simulation artifact has ambiguous columns");
  const normalized = keys.map(key => key.toLowerCase().replace(/[^a-z0-9]/gu, ""));
  if (normalized.filter(key => key === "dataclass").length !== 1 || normalized.filter(key => key === "simulationid").length !== 1) reject("Simulation provenance columns are missing or ambiguous");
  const dataClass = normalized.indexOf("dataclass"), simulationId = normalized.indexOf("simulationid");
  if (!Number.isSafeInteger(artifact.rowCount) || artifact.rowCount < 1 || artifact.rows.length !== artifact.rowCount) reject("Simulation requires complete rows and provenance columns");
  if (artifact.rows.some(row => row.length !== keys.length || row[dataClass] !== "synthetic" || row[simulationId] !== expectedSimulationId)) reject("Simulation contains unlabelled, foreign or non-synthetic rows");
}

/** Validate complete materialized rows, not authoring previews, before any resource is written. */
export function validateSimulationArtifacts(workspace: PipelineWorkspaceState, artifacts: PipelineDeploymentArtifact[], context?: PipelineSimulationContext): PipelineDeploymentArtifact[] {
  if (!context) {
    if (artifacts.some(a => a.simulation)) reject("Simulation artifacts cannot be published by a production Pipeline");
    return artifacts;
  }
  validateSimulationWorkspace(workspace, context);
  const ids = new Set<string>();
  return artifacts.map(artifact => {
    if (ids.has(artifact.targetId)) reject("Duplicate simulation output identity");
    ids.add(artifact.targetId);
    const output = workspace.localOutputs.find(o => o.id === artifact.targetId);
    if (!output || !["output", "localOutput"].includes(artifact.nodeKind) || artifact.datasetTarget || artifact.checkpoint
      || artifact.ontologyOutput || artifact.ontologyPublication || artifact.mediaSetOutput || artifact.virtualTableOutput || artifact.virtualTablePublication) reject("Simulation artifact cannot target existing datasets or publish operational resources");
    assertSimulationRows(artifact, context.simulationId);
    return { ...artifact, simulation: { schemaVersion: 1, simulationId: context.simulationId, dataClass: "synthetic" } };
  });
}

/** A simulation may only refresh its own marked Dataset; neither direction may relabel the other. */
export function assertSimulationDatasetBoundary(existing: Pick<PlatformProjectResourceRecord, "metadata"> | null | undefined, artifact: PipelineDeploymentArtifact): void {
  if (!existing) return;
  const prior = object(existing.metadata?.pipelineOutput) ? existing.metadata.pipelineOutput.simulation : undefined;
  if (!prior && !artifact.simulation) return;
  if (!object(prior) || !artifact.simulation || prior.schemaVersion !== 1 || prior.dataClass !== "synthetic" || prior.simulationId !== artifact.simulation.simulationId) reject("Simulation and production Dataset ownership cannot be crossed or reclassified");
}
