import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import { ontologyHealthPersistenceNamespace, ontologyHealthReplaceOperation } from "../../../ontology/lifecycle/ontology_lifecycle_model.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import type { FoundryConfigDraftRecord, FoundryConfigValidationContext } from "../contracts/foundry_config_types.js";
import { foundryConfigAuditEventOperation } from "../history/foundry_config_audit.js";
import { foundryConfigErrorMessage, logFoundryConfigPostCommitFailure } from "../history/foundry_config_post_commit.js";
import { configPersistenceNamespace, withFoundryConfigMutationLock } from "../persistence/foundry_config_mutation.js";

export async function recordFoundryConfigPublishedOntologyHealth(input: {
  draft: FoundryConfigDraftRecord;
  versionId: string;
  storage: PlatformStorageOptions;
  tenant: PlatformTenantScope;
  persistence: PlatformPersistenceService;
  context: FoundryConfigValidationContext;
}): Promise<string[]> {
  const { draft, versionId, storage, tenant, persistence, context } = input;
  const namespace = configPersistenceNamespace(storage);
  const audit = { draftId: draft.draftId, actor: draft.publishedBy, ontologyVersionId: versionId };
  try {
    await withFoundryConfigMutationLock(storage, persistence, tenant, async () => {
      const active = await persistence.ontologyDefinitions?.getActiveVersion?.(namespace, tenant);
      if (active?.versionId !== versionId) return;

      const projectId = draft.projectId;
      const registry = context.ontology?.({ ...tenant, ...(projectId ? { projectId, scope: "project" } : {}) });
      if (!registry) return;
      const health = ontologyHealthReplaceOperation(registry, {
        activeVersionId: versionId,
        namespace: ontologyHealthPersistenceNamespace(namespace, projectId),
        tenant
      });
      await persistence.writeBatch([
        health,
        foundryConfigAuditEventOperation({
          ...audit,
          event: "ontology.health_evaluated",
          evaluatedAt: health.evaluatedAt,
          observations: health.observations.length,
          blocking: health.observations.filter(item => item.blocksPublication).length
        }, storage, tenant)
      ]);
    });
    return [];
  } catch (error) {
    const warning = "Ontology health evaluation failed after publication";
    logFoundryConfigPostCommitFailure(warning, error);
    await persistence.writeBatch([foundryConfigAuditEventOperation({
      ...audit,
      event: "ontology.health_evaluation_failed",
      error: foundryConfigErrorMessage(error)
    }, storage, tenant)]).catch(auditError => {
      logFoundryConfigPostCommitFailure("Ontology publication health failure audit could not be recorded", auditError);
    });
    return [warning];
  }
}
