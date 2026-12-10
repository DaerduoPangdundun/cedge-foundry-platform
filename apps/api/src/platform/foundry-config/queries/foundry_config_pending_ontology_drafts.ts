import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import { ontologyBranchDraftReferences } from "../../../ontology/branching/ontology_branch_model.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { FoundryConfigError } from "../contracts/foundry_config_types.js";
import { configPersistenceNamespace } from "../persistence/foundry_config_mutation.js";

export async function readFoundryConfigPendingOntologyDrafts(
  scope: PlatformTenantScope & { projectId: string; branchId?: string },
  storage: PlatformStorageOptions,
  persistence?: PlatformPersistenceService
) {
  if (!persistence?.foundryConfig) throw new FoundryConfigError("Ontology draft persistence is unavailable", 503);
  const namespace = configPersistenceNamespace(storage);
  const branchIds = scope.branchId
    ? await ontologyBranchDraftReferences({
        persistence, namespace, tenant: scope, projectId: scope.projectId, branchId: scope.branchId
      })
    : undefined;
  const drafts = await persistence.foundryConfig.listPendingOntologyDrafts(namespace, { ...scope, branchIds });
  return { drafts, branchIds };
}
