import type { PipelineWorkspaceDeployRequest, PipelineWorkspaceState } from "#shared/pipeline";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { platformTenantScope, type PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { pipelineError, pipelineHash, pipelineWorkspaceDefinition } from "../core/pipeline_execution_authority.js";
import { pipelineOutputDatasetResourceId, pipelineOutputDatasetTransactionId } from "../outputs/output_dataset_persistence.js";
import { datasetOutputRowsDigest, readDatasetFileHead } from "../outputs/output_dataset_persistence_commit.js";
import type { PipelineDeploymentExecution } from "./deployment.js";

const kindId = "pipeline.workspace-deployment";

interface WorkspaceDeploymentPlan {
  requestDigest: string;
  planDigest: string;
  receiptBacked: boolean;
  outputHeads: Record<string, string | null>;
}

export interface WorkspaceDeploymentAttempt {
  executionId: string;
  assertOpen(): void;
  prepare(input: {
    execution: PipelineDeploymentExecution;
    workspace: PipelineWorkspaceState;
    branch: string;
    projects: PlatformProjectService;
    resourceUpdatedAt: string;
    headRevisionId: string;
  }): Promise<void>;
}

interface WorkspaceDeploymentScope extends PlatformTenantScope, PlatformProjectAccessOptions {
  projectId?: string;
  resourceId?: string;
  actor?: string;
}

/** Uses the workspace mutation lock held by the deployment service. */
export async function withWorkspaceDeploymentAttempt<T>(
  persistence: PlatformPersistenceService | undefined,
  namespace: string,
  scope: WorkspaceDeploymentScope,
  request: PipelineWorkspaceDeployRequest,
  run: (attempt?: WorkspaceDeploymentAttempt) => Promise<T>
): Promise<T> {
  if (!request.deploymentRequestId) return run();

  const { projectId, resourceId, actor } = scope;
  if (!projectId || !resourceId || !request.deployedBy || request.deployedBy !== actor) {
    throw pipelineError("A deployment request requires a verified actor and Pipeline resource.", 400);
  }
  const kernel = persistence?.executions;
  const compareAndSet = kernel?.compareAndSetExecution?.bind(kernel);
  if (!persistence?.withAdvisoryLock || !kernel || !compareAndSet) {
    throw pipelineError("Pipeline deployment receipt storage is unavailable.", 503);
  }
  const tenant = platformTenantScope(scope);
  const executionId = `pipeline-deploy-${pipelineHash({ namespace, ...tenant, projectId, resourceId, actor, key: request.deploymentRequestId })}`;
  const { expectedResourceUpdatedAt: _resourceVersion, expectedBranchHeadRevisionId: _branchVersion, ...intent } = request;
  const requestDigest = pipelineHash({
    ...intent,
    branchName: request.branchName?.trim() || "main",
    workspace: request.workspace ? pipelineWorkspaceDefinition(request.workspace) : undefined
  });
  const identity = { ...tenant, namespace, executionId, kindId, projectId, resourceId };

  let head = await kernel.getExecution<WorkspaceDeploymentPlan>(namespace, executionId, tenant);
  if (head && (head.kindId !== kindId || head.projectId !== projectId || head.resourceId !== resourceId
      || head.body?.requestDigest !== requestDigest)) {
    throw pipelineError("Pipeline deployment request changed. Review the unfinished Build before starting another.", 409);
  }
  const save = async (status: "prepared" | "completed", plan: WorkspaceDeploymentPlan) => {
    const now = new Date().toISOString();
    const saved = await compareAndSet<WorkspaceDeploymentPlan>({
      ...identity, status, attempt: 1, maxAttempts: 1,
      queuedAt: head?.queuedAt ?? now, startedAt: head?.startedAt ?? now,
      ...(status === "completed" ? { finishedAt: now } : {}),
      changedAt: now, changedBy: actor, body: plan
    }, head?.revision ?? null);
    if (!saved) throw pipelineError("Pipeline deployment receipt changed; refresh before continuing.", 409);
    head = saved;
  };

  const result = await run({
    executionId,
    assertOpen() {
      if (head?.status === "completed") {
        throw pipelineError("This Build already completed. Its publication is no longer the current workspace deployment.", 409);
      }
      if (head && !head.body.receiptBacked) {
        throw pipelineError("This interrupted Build has outputs that cannot be safely replayed. Review its publication before starting another.", 409);
      }
    },
    async prepare({ execution, workspace, branch, projects, resourceUpdatedAt, headRevisionId }) {
      const previous = head?.body;
      const plan = {
        requestDigest,
        planDigest: deploymentPlanDigest(execution, workspace, branch, resourceUpdatedAt, headRevisionId),
        receiptBacked: canReplayDatasetOutputs(execution, workspace, projects),
        outputHeads: {}
      };
      if (previous && (!plan.receiptBacked || previous.planDigest !== plan.planDigest)) {
        throw pipelineError("Pipeline inputs changed since this Build began. No additional outputs were published.", 409);
      }
      if (plan.receiptBacked) {
        plan.outputHeads = await verifyDatasetOutputHeads({ execution, workspace, branch,
          projects, accessOptions: scope, actor, previous: previous?.outputHeads });
      }
      if (previous) return;
      if (!await kernel.getKind(namespace, kindId, tenant)) {
        await kernel.registerKind({
          ...tenant, namespace, kindId, displayName: "Pipeline workspace deployment",
          scope: "project", lifecycle: "task", allowedStatuses: ["prepared", "completed"],
          terminalStatuses: ["completed"], defaultMaxAttempts: 1
        });
      }
      await save("prepared", plan);
    }
  });
  if (head?.status === "prepared") await save("completed", head.body);
  return result;
}

function deploymentPlanDigest(execution: PipelineDeploymentExecution, workspace: PipelineWorkspaceState,
  branch: string, resourceUpdatedAt: string, headRevisionId: string): string {
  const artifacts = execution.artifacts.map(({ materializedAt: _at, rows, ...artifact }) =>
    ({ ...artifact, rowDigest: datasetOutputRowsDigest(rows) }));
  return pipelineHash({ branch, resourceUpdatedAt, headRevisionId, scope: execution.scope,
    workspace: pipelineWorkspaceDefinition(workspace), artifacts });
}

function canReplayDatasetOutputs(execution: PipelineDeploymentExecution, workspace: PipelineWorkspaceState, projects: PlatformProjectService): boolean {
  if (!projects.commitPipelineDatasetOutputFiles || !projects.readPipelineDatasetOutputCommit || !projects.listResourceFileBranches
      || workspace.ontologyLinkOutputs?.length || workspace.timeSeriesSyncOutputs?.length
      || workspace.geotemporalSeriesSyncOutputs?.length) return false;

  return execution.artifacts.length > 0 && execution.artifacts.every(artifact => {
    if (artifact.nodeKind !== "localOutput" || artifact.ontologyOutput || artifact.mediaSetOutput
        || artifact.virtualTableOutput || artifact.simulation || artifact.datasetTarget) return false;
    const output = workspace.localOutputs.find(candidate => candidate.id === artifact.targetId);
    return Boolean(output?.preview.kind === "tabular" && !output.processLogOutput);
  });
}

async function verifyDatasetOutputHeads(input: {
  execution: PipelineDeploymentExecution;
  workspace: PipelineWorkspaceState;
  branch: string;
  projects: PlatformProjectService;
  accessOptions: PlatformProjectAccessOptions;
  actor: string;
  previous?: Record<string, string | null>;
}): Promise<Record<string, string | null>> {
  const { execution, workspace, branch, projects, accessOptions, actor, previous } = input;
  const binding = workspace.projectBinding;
  const states = await mapWithConcurrency(execution.artifacts, 4, async artifact => {
    const resourceId = pipelineOutputDatasetResourceId(binding, artifact, branch);
    const current = await readDatasetFileHead({ projects, binding, resourceId, actor, accessOptions }).catch((error: unknown) => {
      if ((error as { status?: number })?.status === 404) return null;
      throw error;
    });
    const transactionId = current?.transactionId ?? null;
    if (previous) {
      const expectedCommit = pipelineOutputDatasetTransactionId(binding, resourceId, artifact.targetId, branch, execution.executionId);
      const receipt = await projects.readPipelineDatasetOutputCommit!(binding.projectId, resourceId, expectedCommit, accessOptions);
      const valid = receipt
        ? receipt.result.targetId === artifact.targetId && transactionId === expectedCommit
        : Object.hasOwn(previous, resourceId) && previous[resourceId] === transactionId;
      if (!valid) throw pipelineError("A Dataset output changed after the interrupted Build. Review the publication before retrying.", 409);
    }
    return [resourceId, transactionId] as const;
  });
  return Object.fromEntries(states);
}
