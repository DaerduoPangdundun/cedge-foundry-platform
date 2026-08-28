import type {
  MarketplaceInstallationBuildState,
  MarketplaceInstallationPreflightIssue,
  MarketplaceInstallationResourceState,
  MarketplaceProduct,
} from "#shared/marketplace";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { marketplaceProjectAccess } from "../core/marketplace_project_access.js";
import { marketplacePipelinePackageById } from "../packages/marketplace_pipeline_package.js";
import {
  marketplaceProductResourceManifest,
  marketplaceResourceKey,
} from "../packages/marketplace_resource_manifest.js";
import type { MarketplaceRuntimeContext } from "./marketplace_installation_validation.js";

export function preflightMarketplaceInstallationBuildSettings(
  product: MarketplaceProduct,
  context: MarketplaceRuntimeContext,
): MarketplaceInstallationPreflightIssue[] {
  const settings = product.devops?.buildSettings;
  if (!settings) return [];
  const resources = marketplaceProductResourceManifest(product).resources;
  const buildableDatasets = settings.buildDatasets
    ? resources.filter((resource) => resource.kind === "data_pipeline").flatMap((resource) =>
        marketplacePipelinePackageById(product, resource.resourceId)?.workspace.localOutputs ?? []
      )
    : [];
  const modelOutputs = settings.buildModels
    ? resources.filter((resource) => resource.kind === "model")
    : [];
  const issues: MarketplaceInstallationPreflightIssue[] = [];
  if (buildableDatasets.length && (!context.pipelineBuilds?.workspace || !context.pipelineBuilds.deployWorkspace)) {
    issues.push({
      code: "dataset_build_runtime_unavailable",
      message: "Dataset Build Settings require the governed Pipeline deployment runtime.",
    });
  }
  if (modelOutputs.length) {
    issues.push({
      code: "model_output_not_buildable",
      message:
        "This product contains AIP registry models, not portable Model Studio build outputs; automatic Model builds cannot be scheduled.",
    });
  }
  return issues;
}

export function marketplaceInstallationBuildState(
  product: MarketplaceProduct,
  resourceStates: readonly MarketplaceInstallationResourceState[],
  now = new Date().toISOString(),
): MarketplaceInstallationBuildState {
  const settings = product.devops?.buildSettings;
  if (!settings?.buildDatasets && !settings?.buildModels) {
    return { status: "not_required", attempt: 0, outputs: [], updatedAt: now };
  }
  const stateByKey = new Map(resourceStates.map((state) => [state.resourceKey, state]));
  const outputs = settings.buildDatasets
    ? marketplaceProductResourceManifest(product).resources.flatMap((resource) => {
        if (resource.kind !== "data_pipeline") return [];
        const sourceResourceKey = marketplaceResourceKey(resource.kind, resource.resourceId);
        const targetResourceId = stateByKey.get(sourceResourceKey)?.resolvedResourceId;
        const packaged = marketplacePipelinePackageById(product, resource.resourceId);
        if (!targetResourceId || !packaged) return [];
        return packaged.workspace.localOutputs.map((output) => ({
          outputKey: `dataset:${sourceResourceKey}:${output.id}`,
          kind: "dataset" as const,
          sourceResourceKey,
          sourceOutputId: output.id,
          targetResourceId,
          status: "pending" as const,
        }));
      })
    : [];
  return {
    status: outputs.length ? "pending" : "not_required",
    attempt: outputs.length ? 1 : 0,
    outputs,
    updatedAt: now,
  };
}

export async function executeMarketplaceInstallationBuilds(
  build: MarketplaceInstallationBuildState,
  projectId: string,
  actor: string,
  context: MarketplaceRuntimeContext,
  tenant: PlatformTenantScope,
): Promise<MarketplaceInstallationBuildState> {
  if (build.status === "not_required" || !build.outputs.length) return build;
  const startedAt = new Date().toISOString();
  if (!context.pipelineBuilds?.workspace || !context.pipelineBuilds.deployWorkspace) {
    return {
      ...build,
      status: "blocked",
      startedAt,
      completedAt: startedAt,
      updatedAt: startedAt,
      outputs: build.outputs.map((output) => ({
        ...output,
        status: "blocked",
        reason: "The governed Pipeline deployment runtime is unavailable.",
      })),
    };
  }
  const access = marketplaceProjectAccess(context);
  const running: MarketplaceInstallationBuildState["outputs"] = build.outputs.map((output) => ({
    ...output,
    status: "running" as const,
    startedAt,
  }));
  const byPipeline = new Map<string, typeof running>();
  for (const output of running) {
    byPipeline.set(output.sourceResourceKey, [
      ...(byPipeline.get(output.sourceResourceKey) ?? []),
      output,
    ]);
  }
  const completed: MarketplaceInstallationBuildState["outputs"] = [...running];
  for (const outputs of byPipeline.values()) {
    const targetResourceId = outputs[0]!.targetResourceId;
    const outputIds = outputs.map((output) => output.sourceOutputId);
    try {
      const filters = {
        ...tenant,
        ...access,
        projectId,
        resourceId: targetResourceId,
        resourceType: "data-pipeline" as const,
      };
      // Installation materialization creates or updates the project resource
      // immediately before this build. Read the committed version at the
      // execution boundary so Pipeline optimistic concurrency remains intact.
      const current = await context.pipelineBuilds.workspace(filters);
      const deployed = await context.pipelineBuilds.deployWorkspace({
        // The service elevation authorizes project I/O; the authenticated
        // installer remains the governed Ontology publication principal.
        deployedBy: actor,
        expectedResourceUpdatedAt: current.resource.updatedAt,
        scope: {
          mode: "selectedOutputs",
          outputCount: outputIds.length,
          outputIds,
          syncCount: 0,
          syncIds: [],
        },
      }, filters, context.pipelineOntologyAuthorization);
      const completedAt = new Date().toISOString();
      for (const output of outputs) {
        const index = completed.findIndex((candidate) => candidate.outputKey === output.outputKey);
        completed[index] = {
          ...output,
          status: "succeeded",
          executionId: deployed.deployment.executionId,
          completedAt,
        };
      }
    } catch (error) {
      const completedAt = new Date().toISOString();
      const reason = error instanceof Error ? error.message : String(error);
      for (const output of outputs) {
        const index = completed.findIndex((candidate) => candidate.outputKey === output.outputKey);
        completed[index] = { ...output, status: "failed", completedAt, reason };
      }
    }
  }
  const completedAt = new Date().toISOString();
  return {
    status: completed.some((output) => output.status === "failed") ? "failed" : "succeeded",
    attempt: build.attempt,
    outputs: completed,
    startedAt,
    completedAt,
    updatedAt: completedAt,
  };
}

export function marketplaceInstallationBuildFailureReason(
  build: MarketplaceInstallationBuildState,
): string | undefined {
  const failures = build.outputs.filter((output) => output.status === "failed" || output.status === "blocked");
  if (!failures.length) return undefined;
  return failures.map((output) => `${output.outputKey}: ${output.reason ?? output.status}`).join("; ");
}
