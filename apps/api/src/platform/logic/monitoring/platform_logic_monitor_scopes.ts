import type { ActionTypeDefinition } from "#shared/actions";
import type {
  LogicFunctionMonitorScope,
  LogicFunctionId
} from "#shared/logic";
import { workshopActionTypeIds, workshopFunctionIds, type WorkshopDraftPayload } from "#shared/workshop";
import type {
  PlatformActionService,
  PlatformWorkshopService,
  PlatformWorkflowLineageService
} from "../../../core/runtime/platform_runtime_services.js";
import type {
  DeveloperApplicationService
} from "../../developer-applications/developer_application_service.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { platformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { LogicServiceError } from "../models/platform_logic_errors.js";
import { projectServiceAccessElevation } from "../../projects/access/platform_project_access_elevation.js";

export interface LogicFunctionMonitorScopeResolution {
  functionIds: LogicFunctionId[];
  diagnostics: string[];
  resourceFound?: boolean;
}

export interface LogicFunctionMonitorScopeResolverDependencies {
  actions?: PlatformActionService;
  developerApplications?: DeveloperApplicationService;
  workshop?: PlatformWorkshopService;
  workflowLineage?: PlatformWorkflowLineageService;
  actor?: string;
}

export type LogicFunctionMonitorScopeResolver = (
  scope: LogicFunctionMonitorScope,
  tenant: PlatformTenantScope
) => Promise<LogicFunctionMonitorScopeResolution>;

export function createLogicFunctionMonitorScopeResolver(
  dependencies: LogicFunctionMonitorScopeResolverDependencies
): LogicFunctionMonitorScopeResolver {
  const actor = dependencies.actor?.trim() || "platform:logic-function-monitor-scheduler";
  return async (scope, tenantScope) => {
    const tenant = platformTenantScope(tenantScope);
    if (scope.kind === "function") {
      return { functionIds: [scope.functionId], diagnostics: [], resourceFound: true };
    }
    if (scope.kind === "workflow_lineage") {
      if (!dependencies.workflowLineage) {
        throw new LogicServiceError("Workflow Lineage dynamic monitor scope is not attached", 503);
      }
      const lineage = await dependencies.workflowLineage.lineage("en", {
        ...tenant,
        projectId: scope.projectId
      });
      const functionIds = uniqueStrings(lineage.nodes.flatMap((node) => {
        if (node.kind !== "aip" || node.provenance.sourceContract !== "logic.registry") return [];
        const payload = recordValue(node.payload);
        const lineageLogic = recordValue(payload?.workflowLineageLogic);
        const functionId = stringValue(lineageLogic?.functionId) ?? stringValue(payload?.id);
        return functionId ? [functionId] : [];
      }));
      return {
        functionIds,
        resourceFound: true,
        diagnostics: functionIds.length
          ? []
          : [`Workflow Lineage project '${scope.projectId}' currently declares no Logic Functions.`]
      };
    }
    if (scope.kind === "workshop") {
      if (!dependencies.workshop) {
        throw new LogicServiceError("Workshop dynamic monitor scope is not attached", 503);
      }
      const access = {
        ...tenant,
        projectId: scope.projectId,
        ...projectServiceAccessElevation(
          "logic-function-monitor-scheduler",
          "resolve scheduled Logic monitor Workshop scope",
          { projectId: scope.projectId, resourceId: scope.resourceId, resourceType: "runtime-workshop" }
        ),
        actor
      };
      const [drafts, published] = await Promise.all([
        dependencies.workshop.listDrafts(access),
        dependencies.workshop.listPublishedApps(access)
      ]);
      const resource = [...published, ...drafts].find((candidate) =>
        candidate.draftId === scope.resourceId
        || candidate.appId === scope.resourceId
        || candidate.resourceId === scope.resourceId
      );
      if (!resource) {
        return {
          functionIds: [],
          resourceFound: false,
          diagnostics: [`Workshop resource '${scope.resourceId}' is no longer available.`]
        };
      }
      const functionIds = uniqueStrings([
        ...workshopPayloadFunctionIds(resource.payload),
        ...actionFunctionIds(
          workshopActionTypeIds(resource.payload),
          dependencies.actions,
          scope.projectId
        )
      ]);
      return {
        functionIds,
        resourceFound: true,
        diagnostics: functionIds.length
          ? []
          : [`Workshop resource '${scope.resourceId}' currently uses no Logic Functions.`]
      };
    }
    if (!dependencies.developerApplications) {
      throw new LogicServiceError("OSDK application dynamic monitor scope is not attached", 503);
    }
    const applications = await dependencies.developerApplications.list(scope.projectId, 500, {
      ...tenant,
      actor,
      projectId: scope.projectId
    });
    const application = applications.find((candidate) =>
      candidate.applicationId === scope.resourceId || candidate.slug === scope.resourceId
    );
    if (!application || application.status === "archived") {
      return {
        functionIds: [],
        resourceFound: false,
        diagnostics: [`OSDK application '${scope.resourceId}' is no longer available.`]
      };
    }
    const functionIds = uniqueStrings([
      ...application.resourceSelection.logicFunctionIds,
      ...actionFunctionIds(
        application.resourceSelection.actionTypeIds,
        dependencies.actions,
        scope.projectId
      )
    ]);
    return {
      functionIds,
      resourceFound: true,
      diagnostics: functionIds.length
        ? []
        : [`OSDK application '${scope.resourceId}' currently selects no Logic Functions.`]
    };
  };
}

export function workshopPayloadFunctionIds(payload: WorkshopDraftPayload): string[] {
  return workshopFunctionIds(payload);
}

function actionFunctionIds(
  actionTypeIds: readonly string[],
  actions: PlatformActionService | undefined,
  projectId: string
): string[] {
  if (!actions || !actionTypeIds.length) return [];
  const definitions = actions.registryForScope({ scope: "project", projectId }).actionTypes;
  const requested = new Set(actionTypeIds);
  return uniqueStrings(definitions.flatMap((definition) =>
    requested.has(definition.id) ? actionDefinitionFunctionIds(definition) : []
  ));
}

function actionDefinitionFunctionIds(definition: ActionTypeDefinition): string[] {
  const executor = recordValue(definition.executor);
  const functionBinding = recordValue(executor?.function);
  const functionId = stringValue(functionBinding?.functionId);
  return functionId ? [functionId] : [];
}

function uniqueStrings(values: readonly string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean))).sort();
}

function recordValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
