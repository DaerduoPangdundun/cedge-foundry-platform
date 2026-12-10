import type { PlatformApplicationRegistryService, PlatformObjectService, PlatformOntologyService, PlatformFoundryConfigService } from "../../../core/runtime/platform_runtime_services.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { AgentBusinessSituationReader } from "../../agent-supervision/platform_agent_supervision.js";
import { buildOperationalApplicationSituation } from "./platform_operational_application_situation.js";

export function createOperationalApplicationMonitorReader(options: {
  applications: () => PlatformApplicationRegistryService | undefined;
  objects: PlatformObjectService; ontology: PlatformOntologyService;
  foundryConfig: () => PlatformFoundryConfigService | undefined; persistence: PlatformPersistenceService;
}): AgentBusinessSituationReader {
  return async ({ scope, source, context, signal, cursor }) => {
    signal.throwIfAborted();
    const principal = context.principal;
    if (!principal || principal.id !== scope.actor || !context.objectAccess) throw new Error("Business monitoring requires the original scoped credential");
    const filters = { organizationId: scope.organizationId, spaceId: scope.spaceId, projectId: scope.projectId,
      actor: scope.actor, actorGroups: principal.groups, actorPermissions: principal.permissions, actorMarkingIds: principal.markingIds,
      ...(source.applicationResourceId!==undefined&&source.applicationResourceType!==undefined
        ?{resourceId:source.applicationResourceId,resourceType:source.applicationResourceType}:{}) };
    if((source.applicationResourceId===undefined)!==(source.applicationResourceType===undefined))throw new Error("Business source resource identity is incomplete");
    const applications = options.applications(), foundryConfig = options.foundryConfig();
    if (!applications || !foundryConfig) throw new Error("Business monitoring services are not ready");
    const current = await applications.get(source.applicationId, filters);
    signal.throwIfAborted();
    if (!current.app || current.app.projectId !== scope.projectId || current.app.version !== source.applicationVersion
      || source.applicationResourceId!==undefined&&(current.app.resourceId!==source.applicationResourceId||current.app.resourceType!==source.applicationResourceType)
      || !current.app.assetReferences.some(reference => reference.kind === "saved_object_set" && reference.id === source.objectSetId && reference.bindingId === source.bindingId)) {
      throw new Error("Business monitor requires an accessible, pinned application and its declared ObjectSet binding");
    }
    const response = await buildOperationalApplicationSituation(applications, source.applicationId, filters, {
      currentApplicationResponse: current, objects: options.objects, ontology: options.ontology,
      foundryConfig: foundryConfig.forTenant({ organizationId: scope.organizationId, spaceId: scope.spaceId }),
      persistence: options.persistence, objectSetAccess: context.objectAccess, limitPerSource: 100,
      ...(cursor ? { objectIdsCursor: cursor } : {}),
      sourceBinding: { objectSetId: source.objectSetId, ...(source.bindingId ? { bindingId: source.bindingId } : {}) }
    });
    signal.throwIfAborted();
    return response;
  };
}
