import type { PlatformOntologyService } from "../../core/runtime/platform_runtime_services.js";
import { parseOntologyProjectDatasetDataSourceId } from "../../ontology/registry/platform_ontology_dataset_sources.js";
import type {
  LogicFunctionOntologyEditExecutionContext,
  LogicFunctionOntologyEditPlanApplication,
  LogicFunctionOntologyEditPlanApplier,
  LogicFunctionOntologyEditPlanValidation
} from "./logic_function_action_executor.js";

export function createRoutedFunctionEditPlanApplier(options: {
  ontology: Pick<PlatformOntologyService, "registry">;
  dataConnection: LogicFunctionOntologyEditPlanApplier;
  projectDataset: LogicFunctionOntologyEditPlanApplier;
}): LogicFunctionOntologyEditPlanApplier {
  return {
    name: "routed_ontology_edit_plan",
    validate: async (context) => {
      const selected = selectApplier(context, options);
      return selected.applier
        ? selected.applier.validate(context)
        : blockedValidation(selected.blockers);
    },
    apply: async (context, executionOptions) => {
      const selected = selectApplier(context, options);
      return selected.applier
        ? selected.applier.apply(context, executionOptions)
        : blockedApplication(selected.blockers);
    }
  };
}

function selectApplier(
  context: LogicFunctionOntologyEditExecutionContext,
  options: {
    ontology: Pick<PlatformOntologyService, "registry">;
    dataConnection: LogicFunctionOntologyEditPlanApplier;
    projectDataset: LogicFunctionOntologyEditPlanApplier;
  }
): { applier?: LogicFunctionOntologyEditPlanApplier; blockers: string[] } {
  const ontology = options.ontology.registry({
    scope: "project",
    projectId: context.projectId,
    resourceId: context.resourceId,
    resourceType: context.resourceType
  });
  const objectEdits = context.editPlan.edits.filter((edit) => "objectTypeId" in edit);
  const datasetTargetCount = objectEdits.filter((edit) => {
    const objectType = ontology.objectTypes.find((candidate) => candidate.id === edit.objectTypeId);
    return objectType?.dataSources.some((source) => Boolean(parseOntologyProjectDatasetDataSourceId(source)));
  }).length;
  if (!datasetTargetCount) return { applier: options.dataConnection, blockers: [] };
  if (datasetTargetCount !== objectEdits.length || context.editPlan.edits.length !== objectEdits.length) {
    return {
      blockers: ["A Function Ontology edit plan cannot mix Project Dataset edits with Data Connection or link edits."]
    };
  }
  return { applier: options.projectDataset, blockers: [] };
}

function blockedValidation(blockers: string[]): LogicFunctionOntologyEditPlanValidation {
  return { ok: false, blockers, warnings: [] };
}

function blockedApplication(blockers: string[]): LogicFunctionOntologyEditPlanApplication {
  return {
    ok: false,
    mutationSubmitted: false,
    retryable: false,
    blockers,
    warnings: []
  };
}
