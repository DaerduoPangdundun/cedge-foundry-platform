import type { OntologyStorageKernelMetadata } from "#shared/ontology";
import { ONTOLOGY_PROJECTION_REPLAY_DATASET_ID } from "#shared/platform-dataset-kernel";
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
  context: Pick<OntologyRouteContext, "persistence" | "namespace">,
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
  const read = (datasetId: string) => {
    const readPlan = planPlatformDatasetKernelGovernedActiveViewRead(
      { datasetId }, { namespace, ...tenant, limit: 1 }, { proofMode: "projection_head" }
    );
    return executePlatformDatasetKernelReadPlan(persistence, readPlan).catch(() => null);
  };
  const publication = await read("ontology-projection");
  if (!publication) return undefined;
  const view = publication.read.status === "ready" ? publication.read.activeView : undefined;
  // Older workers wrote their receipts into the publication dataset.
  if (view && !view.transactionId?.startsWith("foundry-config.ontology-definitions:")) return view;
  if (!view && publication.read.status !== "missing_active_view") return undefined;
  const replay = await read(ONTOLOGY_PROJECTION_REPLAY_DATASET_ID);
  return replay?.read.status === "ready" ? replay.read.activeView : view;
}
