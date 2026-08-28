import type { OntologyStorageKernelMetadata } from "#shared/ontology";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import {
  executePlatformDatasetKernelReadPlan,
  planPlatformDatasetKernelGovernedActiveViewRead
} from "../../core/persistence/platform_dataset_kernel_read_planner.js";
import type { ResolvedPlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import {
  ontologyControlPlaneNamespace,
  type OntologyRouteContext,
  type OntologyRouteKernelOptions
} from "./ontology_route_context.js";

export async function ontologyRouteKernelOptions(
  context: OntologyRouteContext,
  tenant: ResolvedPlatformTenantScope
): Promise<OntologyRouteKernelOptions> {
  const activeView = await ontologyDatasetKernelActiveView(
    context.persistence,
    tenant,
    ontologyControlPlaneNamespace(context)
  );
  return activeView ? { activeView } : {};
}

async function ontologyDatasetKernelActiveView(
  persistence: PlatformPersistenceService | undefined,
  tenant: ResolvedPlatformTenantScope,
  namespace: string
): Promise<OntologyStorageKernelMetadata["activeView"] | undefined> {
  if (!persistence) return undefined;
  const readPlan = planPlatformDatasetKernelGovernedActiveViewRead(
    { datasetId: "ontology-projection" },
    {
      namespace,
      ...tenant,
      limit: 1
    },
    { proofMode: "projection_head" }
  );
  const readResult = await executePlatformDatasetKernelReadPlan(persistence, readPlan).catch(() => null);
  if (!readResult) return undefined;
  return readResult.read.status === "ready" ? readResult.read.activeView : undefined;
}
