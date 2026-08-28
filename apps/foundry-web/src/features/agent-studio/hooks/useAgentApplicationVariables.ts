import { useRef, useState } from "react";
import type { PlatformAgentApplicationVariable } from "#shared/agents";

import { apiPost } from "../../../shared/api";
import { useI18n } from "../../../i18n/context";
import {
  projectCatalogQuery,
  queryObjectsDataBindingFromObjectType
} from "../model/agentStudioModel";
import {
  runtimeAgentRequestScope,
  type RuntimeAgentResourceBinding
} from "../model/resourceBinding";
import type {
  ApplicationVariableKind,
  ObjectSetSaveResponse,
  RuntimeObjectTypeOption
} from "../model/types";

type UseAgentApplicationVariablesOptions = {
  currentProjectId: string | null;
  getCurrentBinding: () => RuntimeAgentResourceBinding | null;
  projectRequiredMessage: string;
  setAgentNotice: (message: string | null) => void;
};

export function useAgentApplicationVariables({
  currentProjectId,
  getCurrentBinding,
  projectRequiredMessage,
  setAgentNotice
}: UseAgentApplicationVariablesOptions) {
  const i18n = useI18n();
  const [agentVariables, setAgentVariables] = useState<PlatformAgentApplicationVariable[]>([]);
  const [applicationVariableMenuOpen, setApplicationVariableMenuOpen] = useState(false);
  const [activeApplicationVariable, setActiveApplicationVariable] = useState<ApplicationVariableKind | null>(null);
  const [activeApplicationVariableId, setActiveApplicationVariableId] = useState<string | null>(null);
  const [objectTypePickerOpen, setObjectTypePickerOpen] = useState(false);
  const [savingObjectSet, setSavingObjectSet] = useState(false);
  const variableSequence = useRef(0);

  function activeVariable(): PlatformAgentApplicationVariable | null {
    return agentVariables.find((variable) => variable.variableId === activeApplicationVariableId) ?? null;
  }

  function applyAgentVariables(variables: PlatformAgentApplicationVariable[]) {
    setAgentVariables(variables.map((variable) => ({
      ...variable,
      accessMode: variable.accessMode === "READ_WRITE" ? "READ_WRITE" : "READ_ONLY"
    })));
    setApplicationVariableMenuOpen(false);
    setActiveApplicationVariable(null);
    setActiveApplicationVariableId(null);
    setObjectTypePickerOpen(false);
  }

  function resetApplicationVariables() {
    applyAgentVariables([]);
  }

  function openApplicationVariable(kind: ApplicationVariableKind) {
    const variableId = `${kind}-${Date.now().toString(36)}-${(++variableSequence.current).toString(36)}`;
    const variable: PlatformAgentApplicationVariable = {
      variableId,
      kind,
      name: kind === "objectSet" ? i18n.t("agentStudio.runtimeCapabilitySet") : i18n.t("agentStudio.stringVariable"),
      llmVisible: kind === "string",
      accessMode: "READ_ONLY"
    };
    setAgentVariables((variables) => [...variables, variable]);
    setActiveApplicationVariable(kind);
    setActiveApplicationVariableId(variableId);
    setApplicationVariableMenuOpen(false);
    setObjectTypePickerOpen(kind === "objectSet");
  }

  function toggleApplicationVariableMenu() {
    setApplicationVariableMenuOpen((open) => {
      const nextOpen = !open;
      if (nextOpen) {
        setActiveApplicationVariable(null);
        setActiveApplicationVariableId(null);
        setObjectTypePickerOpen(false);
      }
      return nextOpen;
    });
  }

  function updateActiveVariable(patch: Partial<PlatformAgentApplicationVariable>) {
    const variableId = activeApplicationVariableId;
    if (!variableId) return;
    setAgentVariables((variables) => variables.map((variable) =>
      variable.variableId === variableId ? { ...variable, ...patch } : variable
    ));
  }

  function deleteActiveVariable() {
    const variableId = activeApplicationVariableId;
    if (!variableId) return;
    setAgentVariables((variables) => variables.filter((variable) => variable.variableId !== variableId));
    setActiveApplicationVariable(null);
    setActiveApplicationVariableId(null);
    setObjectTypePickerOpen(false);
  }

  async function bindObjectTypeToActiveVariable(objectType: RuntimeObjectTypeOption) {
    const variable = activeVariable();
    if (!variable) return;

    if (variable.kind !== "objectSet") {
      updateActiveVariable({ objectTypeId: objectType.id });
      setObjectTypePickerOpen(false);
      return;
    }

    setSavingObjectSet(true);
    try {
      const binding = getCurrentBinding();
      if (!binding) {
        setAgentNotice(projectRequiredMessage);
        return;
      }
      const scope = runtimeAgentRequestScope(binding);
      const objectDataBinding = queryObjectsDataBindingFromObjectType(objectType, currentProjectId);
      const queryScope = objectDataBinding
        ? {
            projectId: objectDataBinding.projectId,
            resourceId: objectDataBinding.resourceId,
            resourceType: objectDataBinding.resourceType
          }
        : { projectId: scope.projectId };
      // Authorize the save at project scope so the owning runtime-agent and
      // the Ontology-declared data source remain distinct governed scopes.
      const response = await apiPost<ObjectSetSaveResponse>(`/api/object-sets/save?${projectCatalogQuery(binding.projectId)}`, {
        name: i18n.t("agentStudio.objectSetName", { label: objectType.label }),
        description: i18n.t("agentStudio.objectSetBackingDescription"),
        owner: "agent-studio",
        requireNonEmpty: true,
        ...scope,
        query: {
          objectTypeId: objectType.id,
          limit: 100,
          ...queryScope
        },
        securityPolicyId: "agent-studio-default"
      });
      updateActiveVariable({
        objectTypeId: objectType.id,
        savedObjectSetId: response.objectSet.objectSetId,
        objectSetTotal: response.objectSet.total,
        membershipVersion: response.objectSet.membershipVersion,
        objectSetSavedAt: response.objectSet.savedAt
      });
      setObjectTypePickerOpen(false);
      setAgentNotice(i18n.t("agentStudio.savedObjectSetBound", { label: objectType.label }));
    } catch (error) {
      setAgentNotice(error instanceof Error ? error.message : i18n.t("agentStudio.objectSetSaveFailed"));
    } finally {
      setSavingObjectSet(false);
    }
  }

  function selectApplicationVariable(variable: PlatformAgentApplicationVariable) {
    setActiveApplicationVariable(variable.kind);
    setActiveApplicationVariableId(variable.variableId);
    setApplicationVariableMenuOpen(false);
    setObjectTypePickerOpen(false);
  }

  function closeApplicationVariable() {
    setActiveApplicationVariable(null);
    setActiveApplicationVariableId(null);
    setObjectTypePickerOpen(false);
  }

  return {
    agentVariables,
    setAgentVariables,
    applicationVariableMenuOpen,
    activeApplicationVariable,
    activeApplicationVariableId,
    objectTypePickerOpen,
    setObjectTypePickerOpen,
    savingObjectSet,
    applyAgentVariables,
    resetApplicationVariables,
    openApplicationVariable,
    toggleApplicationVariableMenu,
    updateActiveVariable,
    deleteActiveVariable,
    bindObjectTypeToActiveVariable,
    selectApplicationVariable,
    closeApplicationVariable
  };
}
