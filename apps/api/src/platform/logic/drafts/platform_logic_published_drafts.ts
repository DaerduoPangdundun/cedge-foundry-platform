import type { LogicDraftRecord } from "#shared/logic";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type { PlatformProjectContextFilters } from "../../projects/access/project_context_filtering.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { listAllPersistedLogicDrafts } from "./platform_logic_drafts.js";
import { publishedFunctionIdForDraft } from "../functions/platform_logic_function_model.js";
import { logicRecordVisibleInScope } from "../access/platform_logic_project_binding_model.js";

export async function findPersistedPublishedLogicDraft(
  appRoot: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  functionId: string,
  filters: PlatformProjectContextFilters & PlatformTenantScope = {}
): Promise<LogicDraftRecord | null> {
  const drafts = await listAllPersistedLogicDrafts(appRoot, storage, persistence, {
    ...filters,
    includeArchived: false
  });
  return drafts.find((draft) => draft.status === "publish_ready"
    && publishedFunctionIdForDraft(draft) === functionId
    && logicRecordVisibleInScope(draft, filters)) ?? null;
}
