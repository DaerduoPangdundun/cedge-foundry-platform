import type {
  PlatformAgentApplicationVariable,
  PlatformAgentDraftRecord,
  PlatformAgentPublishedFunctionSummary
} from "#shared/agents";
import type { LogicFunctionDefinition, OntologyActionTypeCreateRequest } from "../../../shared/types";
import { useI18n } from "../../../i18n/context";
import {
  actionTypeRequestFromPublishedFunction,
  logicFunctionDefinitionFromPublishedFunction,
  publishedFunctionObjectTypeIds
} from "../model/publishedFunctionProjection";
import type {
  ApplyActionToolConfig,
  QueryObjectsToolConfig
} from "../model/types";

export function useAgentPublishedFunctionBridge({
  activeAgent,
  agentDescription,
  agentName,
  agentVariables,
  applyActionToolConfig,
  queryObjectsToolConfig,
  onCreateActionType,
  onOpenOntologyFunction,
  setPublishSuccess
}: {
  activeAgent: PlatformAgentDraftRecord | null;
  agentDescription: string;
  agentName: string;
  agentVariables: PlatformAgentApplicationVariable[];
  applyActionToolConfig: ApplyActionToolConfig;
  queryObjectsToolConfig: QueryObjectsToolConfig;
  onCreateActionType: (request: OntologyActionTypeCreateRequest) => void;
  onOpenOntologyFunction: (definition: LogicFunctionDefinition) => void;
  setPublishSuccess: (state: null) => void;
}) {
  const i18n = useI18n();

  function currentPublishedFunctionObjectTypeIds(): string[] {
    return publishedFunctionObjectTypeIds(agentVariables, queryObjectsToolConfig, applyActionToolConfig);
  }

  function toLogicFunctionDefinition(publishedFunction: PlatformAgentPublishedFunctionSummary): LogicFunctionDefinition {
    return logicFunctionDefinitionFromPublishedFunction({
      agentDescription,
      agentName,
      agentVariables,
      objectTypeIds: currentPublishedFunctionObjectTypeIds(),
      publishedFunction
    });
  }

  function createActionTypeFromPublishedFunction(publishedFunction: PlatformAgentPublishedFunctionSummary) {
    setPublishSuccess(null);
    onCreateActionType(actionTypeRequestFromPublishedFunction({
      agentVariables,
      objectTypeIds: currentPublishedFunctionObjectTypeIds(),
      publishedFunction,
      userInputLabel: i18n.t("agentStudio.question"),
      resourceName: activeAgent?.name ?? agentName,
      title: publishedFunction.functionName || agentName
    }));
  }

  function openPublishedFunctionInOntology(publishedFunction: PlatformAgentPublishedFunctionSummary) {
    setPublishSuccess(null);
    onOpenOntologyFunction(toLogicFunctionDefinition(publishedFunction));
  }

  return {
    createActionTypeFromPublishedFunction,
    logicFunctionDefinitionFromPublishedFunction: toLogicFunctionDefinition,
    openPublishedFunctionInOntology
  };
}
