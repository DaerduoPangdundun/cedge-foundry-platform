import { actionRegistryForScopeWithOverlays } from "../../../actions/registry/service.js";
import { normalizeSelection } from "../developer_application_selection.js";
import type { ActionTypeRegistryResponse } from "#shared/actions";
import type { DeveloperApplicationRecord, DeveloperApplicationResourceSelection, DeveloperApplicationValidationIssue, DeveloperApplicationValidationResult, PlatformSdkOperationId } from "#shared/developer-applications";
import type { LogicFunctionDefinition, LogicRegistryResponse } from "#shared/logic";
import type { OntologyRegistryResponse } from "#shared/ontology";
import type { DeveloperApplicationAccessContext, CreateDeveloperApplicationServiceOptions } from "../contracts/developer_application_contract.js";
import { unique, isString } from "./developer_application_values.js";
import type { DeveloperApplicationRuntime } from "../runtime/developer_application_runtime.js";

type Ports = Pick<
  DeveloperApplicationRuntime,
  | "now"
  | "tenant"
>;

export interface ValidationSnapshot {
  result: DeveloperApplicationValidationResult;
  ontology: OntologyRegistryResponse;
  actions: ActionTypeRegistryResponse;
  logicFunctions: LogicFunctionDefinition[];
}

export function resourceSelectionIssues(
  application: DeveloperApplicationRecord,
  selection: DeveloperApplicationResourceSelection,
  ontology: OntologyRegistryResponse,
  actions: ActionTypeRegistryResponse,
  logic: LogicRegistryResponse,
  visibleLogicFunctions: LogicFunctionDefinition[],
): DeveloperApplicationValidationIssue[] {
  const issues: DeveloperApplicationValidationIssue[] = [];
  if (!ontology.ok || !actions.ok || !logic.ok) {
    issues.push(
      issue(
        "error",
        "registry_invalid",
        "registry",
        [
          ...(!ontology.ok ? [`Ontology registry is invalid: ${ontology.configuration.validation.errors.join("; ")}`] : []),
          ...(!actions.ok ? ["Action registry is invalid."] : []),
          ...(!logic.ok ? ["Logic registry is invalid."] : []),
        ].join(" "),
      ),
    );
  }
  if (
    !selection.objectTypeIds.length &&
    !selection.interfaceTypeIds.length &&
    !selection.linkTypeIds.length &&
    !selection.actionTypeIds.length &&
    !selection.logicFunctionIds.length &&
    !selection.platformOperations.length &&
    !selection.operationBindings?.length
  ) {
    issues.push(
      issue(
        "error",
        "selection_empty",
        "registry",
        "At least one application resource or platform operation must be selected.",
      ),
    );
  }
  const objectTypes = byId(ontology.objectTypes);
  const interfaceTypes = byId(ontology.interfaces ?? []);
  const links = byId(ontology.links);
  const actionTypes = byId(actions.actionTypes);
  const logicFunctions = byId(visibleLogicFunctions);
  selectedResourceIssues(
    selection.objectTypeIds,
    objectTypes,
    "objectTypeIds",
    application.projectId,
    issues,
  );
  selectedResourceIssues(
    selection.interfaceTypeIds,
    interfaceTypes,
    "interfaceTypeIds",
    application.projectId,
    issues,
  );
  selectedResourceIssues(
    selection.linkTypeIds,
    links,
    "linkTypeIds",
    application.projectId,
    issues,
  );
  selectedResourceIssues(
    selection.actionTypeIds,
    actionTypes,
    "actionTypeIds",
    application.projectId,
    issues,
  );
  selectedResourceIssues(
    selection.logicFunctionIds,
    logicFunctions,
    "logicFunctionIds",
    application.projectId,
    issues,
  );

  const selectedObjects = new Set(selection.objectTypeIds);
  const selectedInterfaces = new Set(selection.interfaceTypeIds);
  const selectedActions = new Set(selection.actionTypeIds);
  const selectedLinks = new Set(selection.linkTypeIds);
  const selectedOperations = new Set(selection.platformOperations);
  for (const interfaceId of selection.interfaceTypeIds) {
    const interfaceType = interfaceTypes.get(interfaceId);
    if (!interfaceType) continue;
    for (const dependency of interfaceType.extendsInterfaceIds ?? []) {
      requireDependency(
        selectedInterfaces,
        dependency,
        "interfaceTypeIds",
        interfaceId,
        issues,
      );
    }
  }
  for (const linkId of selection.linkTypeIds) {
    const link = links.get(linkId);
    if (!link) continue;
    requireDependency(
      selectedObjects,
      link.from,
      "linkTypeIds",
      linkId,
      issues,
    );
    requireDependency(selectedObjects, link.to, "linkTypeIds", linkId, issues);
  }
  for (const actionId of selection.actionTypeIds) {
    const action = actionTypes.get(actionId);
    if (!action) continue;
    const dependencies = unique([
      ...action.objectTypes,
      action.ontology.primaryObjectType,
      ...action.ontology.affectedObjectTypes,
      ...action.ontology.effectObjectTypes,
      ...action.parameters
        .map((parameter) => parameter.objectType)
        .filter(isString),
      ...action.effects.map((effect) => effect.target),
    ]);
    for (const dependency of dependencies)
      requireDependency(
        selectedObjects,
        dependency,
        "actionTypeIds",
        actionId,
        issues,
      );
  }
  for (const functionId of selection.logicFunctionIds) {
    const fn = logicFunctions.get(functionId);
    if (!fn) continue;
    for (const dependency of fn.ontologyBinding.objectTypeIds) {
      requireDependency(
        selectedObjects,
        dependency,
        "logicFunctionIds",
        functionId,
        issues,
      );
    }
    for (const dependency of fn.ontologyBinding.linkTypeIds ?? []) {
      requireDependency(
        selectedLinks,
        dependency,
        "logicFunctionIds",
        functionId,
        issues,
      );
    }
    for (const binding of fn.actionBindings) {
      requireDependency(
        selectedActions,
        binding.actionTypeId,
        "logicFunctionIds",
        functionId,
        issues,
      );
    }
  }
  if (selection.objectTypeIds.length || selection.interfaceTypeIds.length) {
    requireOperation(
      selectedOperations,
      "objects.query",
      "objectTypeIds",
      issues,
    );
    requireOperation(
      selectedOperations,
      "objects.read",
      "objectTypeIds",
      issues,
    );
  }
  if (selection.linkTypeIds.length)
    requireOperation(
      selectedOperations,
      "objects.traverse",
      "linkTypeIds",
      issues,
    );
  if (selection.actionTypeIds.length) {
    requireOperation(
      selectedOperations,
      "actions.validate",
      "actionTypeIds",
      issues,
    );
    requireOperation(
      selectedOperations,
      "actions.propose",
      "actionTypeIds",
      issues,
    );
  }
  if (selection.logicFunctionIds.length)
    requireOperation(
      selectedOperations,
      "logic.run",
      "logicFunctionIds",
      issues,
    );
  return uniqueIssues(issues);
}

export function selectedResourceIssues<T extends { id: string; projectId?: string }>(
  ids: string[],
  resources: Map<string, T>,
  field: keyof DeveloperApplicationResourceSelection,
  projectId: string,
  issues: DeveloperApplicationValidationIssue[],
): void {
  for (const id of ids) {
    const resource = resources.get(id);
    if (!resource) {
      issues.push(
        issue(
          "error",
          "resource_not_found",
          field,
          `Selected resource '${id}' was not found in the scoped registry.`,
          id,
        ),
      );
    } else if (resource.projectId && resource.projectId !== projectId) {
      issues.push(
        issue(
          "error",
          "resource_outside_project_scope",
          field,
          `Selected resource '${id}' belongs to another project.`,
          id,
        ),
      );
    }
  }
}

export function requireDependency(
  selected: Set<string>,
  dependencyId: string,
  field: keyof DeveloperApplicationResourceSelection,
  resourceId: string,
  issues: DeveloperApplicationValidationIssue[],
): void {
  if (selected.has(dependencyId)) return;
  issues.push(
    issue(
      "error",
      "resource_dependency_missing",
      field,
      `Selected resource '${resourceId}' requires '${dependencyId}', which is not explicitly selected.`,
      resourceId,
      dependencyId,
    ),
  );
}

export function requireOperation(
  selected: Set<PlatformSdkOperationId>,
  operation: PlatformSdkOperationId,
  field: keyof DeveloperApplicationResourceSelection,
  issues: DeveloperApplicationValidationIssue[],
): void {
  if (selected.has(operation)) return;
  issues.push(
    issue(
      "error",
      "resource_dependency_missing",
      field,
      `Selected resources require platform operation '${operation}'.`,
      undefined,
      operation,
    ),
  );
}

export function issue(
  severity: DeveloperApplicationValidationIssue["severity"],
  code: DeveloperApplicationValidationIssue["code"],
  field: DeveloperApplicationValidationIssue["field"],
  message: string,
  resourceId?: string,
  dependencyId?: string,
): DeveloperApplicationValidationIssue {
  return {
    severity,
    code,
    field,
    message,
    ...(resourceId ? { resourceId } : {}),
    ...(dependencyId ? { dependencyId } : {}),
  };
}

export function uniqueIssues(
  issues: DeveloperApplicationValidationIssue[],
): DeveloperApplicationValidationIssue[] {
  const seen = new Set<string>();
  return issues.filter((entry) => {
    const key = `${entry.severity}\0${entry.code}\0${entry.field}\0${entry.resourceId ?? ""}\0${entry.dependencyId ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function byId<T extends { id: string }>(values: T[]): Map<string, T> {
  return new Map(values.map((value) => [value.id, value]));
}

export function selectedDefinitions<T>(
  ids: string[],
  definitions: Map<string, T>,
): T[] {
  return ids
    .map((id) => definitions.get(id))
    .filter((value): value is T => value !== undefined);
}

export type DeveloperApplicationSelectionValidator = (application: DeveloperApplicationRecord, context: DeveloperApplicationAccessContext) => Promise<ValidationSnapshot>;

export function createDeveloperApplicationSelectionValidator(ports: Ports, options: Pick<CreateDeveloperApplicationServiceOptions, "ontology" | "actions" | "logic" | "resolveOperationBinding" | "agents">): DeveloperApplicationSelectionValidator {
  const { now, tenant } = ports;
  const validateSelection = async (
    application: DeveloperApplicationRecord,
    context: DeveloperApplicationAccessContext,
  ): Promise<ValidationSnapshot> => {
    const selection = normalizeSelection(application.resourceSelection);
    const ontology = options.ontology.registry({
      scope: "project",
      projectId: application.projectId,
      ...tenant(context),
    });
    const actionScope = {
      scope: "project",
      projectId: application.projectId,
      ...tenant(context),
      actor: context.actor,
      ...(context.actorGroups ? { actorGroups: context.actorGroups } : {}),
    } as const;
    const { registry: actions } = await actionRegistryForScopeWithOverlays({ actions: options.actions }, actionScope);
    const logic = await options.logic.registry(tenant(context));
    const visibleLogicFunctions = logic.functions.filter(
      (fn) =>
        !fn.projectBinding ||
        fn.projectBinding.projectId === application.projectId,
    );
    const issues = resourceSelectionIssues(
      application,
      selection,
      ontology,
      actions,
      logic,
      visibleLogicFunctions,
    );
    for (const binding of selection.operationBindings ?? []) {
      try {
        if (!options.resolveOperationBinding) throw new Error("Operation binding authority unavailable");
        await options.resolveOperationBinding(binding, { ...context, projectId: application.projectId });
      } catch {
        issues.push({
          severity: "error", code: "resource_not_found", field: "operationBindings", resourceId: binding.operation.apiName,
          message: "The exact operation target, contract or publication is unavailable."
        });
      }
    }
    for (const alias of selection.resourceAliases ?? []) {
      if (alias.kind !== "agent") continue;
      const agent = options.agents ? await options.agents.get(alias.agentId!, {
        ...tenant(context), projectId: application.projectId, resourceId: alias.resourceId,
        resourceType: "runtime-agent", actor: context.actor, actorGroups: context.actorGroups,
      }) : null;
      if (!agent || agent.agentId !== alias.agentId || agent.projectId !== application.projectId
        || agent.resourceId !== alias.resourceId || agent.resourceType !== "runtime-agent" || agent.status !== "published")
        issues.push({          
severity: "error", code: "resource_not_found", field: "resourceAliases", resourceId: alias.resourceId,
          message: `Agent alias '${alias.name}' must reference a published Agent in this project.`        
});
    }
    return {
      result: {
        ok: !issues.some((issue) => issue.severity === "error"),
        generatedAt: now(),
        applicationId: application.applicationId,
        projectId: application.projectId,
        normalizedSelection: selection,
        sourceVersions: {
          ontologyRegistryVersion: ontology.version,
          actionRegistryVersion: actions.version,
          logicRegistryVersion: logic.version,
        },
        issues,
      },
      ontology,
      actions,
      logicFunctions: visibleLogicFunctions,
    };
  };
  return validateSelection;
}
