import type { Dispatch, SetStateAction } from "react";
import type { useI18n } from "../../../i18n/context";
import type { ObjectType } from "../../../shared/types";
import { objectTypeDisplayName } from "../../../shared/foundry-model";
import { saveWorkshopObjectSet } from "../clients/workshopClient";
import type { WorkshopResourceBinding } from "../model";
import type { WorkshopRuntimeScope } from "../model/workshopRuntimeScope";
import { isWorkshopSavedObjectSetVariable } from "../workshopScope";
import type { ObjectSetVariable, PlacedWidget } from "../workshopTypes";

type WorkshopI18n = ReturnType<typeof useI18n>;

interface WorkshopObjectSetControllerOptions {
  activeVariableId: string | null;
  activeWorkshopBinding: WorkshopResourceBinding | null;
  editingObjectSetVariableId: string | null;
  i18n: WorkshopI18n;
  isCurrentWorkshopScope: (scope: WorkshopRuntimeScope) => boolean;
  objectTypes: ObjectType[];
  objectVariables: ObjectSetVariable[];
  placedWidgets: PlacedWidget[];
  setActiveVariableId: Dispatch<SetStateAction<string | null>>;
  setEditingObjectSetVariableId: Dispatch<SetStateAction<string | null>>;
  setObjectVariables: Dispatch<SetStateAction<ObjectSetVariable[]>>;
}

export function useWorkshopObjectSetController({
  activeVariableId,
  activeWorkshopBinding,
  editingObjectSetVariableId,
  i18n,
  isCurrentWorkshopScope,
  objectTypes,
  objectVariables,
  placedWidgets,
  setActiveVariableId,
  setEditingObjectSetVariableId,
  setObjectVariables
}: WorkshopObjectSetControllerOptions) {
  async function saveObjectSetForObjectType(
    objectType: ObjectType,
    binding: WorkshopResourceBinding | null = activeWorkshopBinding
  ): Promise<Pick<ObjectSetVariable, "savedObjectSetId"> | undefined> {
    if (!binding) return undefined;
    try {
      const response = await saveWorkshopObjectSet({
        binding,
        name: `${objectTypeDisplayName(objectType, i18n)} Workshop ObjectSet`,
        description: "Workshop object variable backing set.",
        objectTypeId: objectType.id
      });
      if (!isCurrentWorkshopScope({ projectId: binding.projectId, resourceId: binding.resourceId })) {
        return undefined;
      }
      return { savedObjectSetId: response.objectSet.objectSetId };
    } catch {
      return undefined;
    }
  }

  async function bindMissingSavedObjectSets(
    variables: ObjectSetVariable[],
    binding: WorkshopResourceBinding | null = activeWorkshopBinding
  ): Promise<ObjectSetVariable[]> {
    let changed = false;
    const nextVariables = await Promise.all(variables.map(async (variable) => {
      if (!isWorkshopSavedObjectSetVariable(variable) || variable.savedObjectSetId) return variable;
      const objectType = objectTypes.find((candidate) => candidate.id === variable.objectTypeId);
      if (!objectType) return variable;
      const saved = await saveObjectSetForObjectType(objectType, binding);
      if (!saved) return variable;
      changed = true;
      return { ...variable, ...saved };
    }));
    return changed ? nextVariables : variables;
  }

  function createObjectSetVariable(
    objectType: ObjectType,
    saved?: Pick<ObjectSetVariable, "savedObjectSetId">
  ): ObjectSetVariable {
    const safeObjectId = objectType.id.replace(/[^a-z0-9]/gi, "-").toLowerCase();
    return {
      id: `var-${safeObjectId}-${Date.now().toString(36)}`,
      objectTypeId: objectType.id,
      name: `${objectTypeDisplayName(objectType, i18n)} ${objectVariables.length + 1}`,
      source: "saved_object_set",
      ...saved
    };
  }

  function updateObjectSetVariable(variableId: string, updates: Partial<ObjectSetVariable>): void {
    setObjectVariables((variables) => variables.map((variable) =>
      variable.id === variableId ? { ...variable, ...updates } : variable));
  }

  function updateEditingObjectSetVariableName(name: string): void {
    if (editingObjectSetVariableId) updateObjectSetVariable(editingObjectSetVariableId, { name });
  }

  function deleteEditingObjectSetVariable(): void {
    if (!editingObjectSetVariableId) return;
    if (placedWidgets.some((widget) => widget.variableId === editingObjectSetVariableId)) return;
    setObjectVariables((variables) => variables.filter((variable) => variable.id !== editingObjectSetVariableId));
    if (activeVariableId === editingObjectSetVariableId) setActiveVariableId(null);
    setEditingObjectSetVariableId(null);
  }

  function updateEditingObjectSetOperationalRole(
    operationalRole: NonNullable<ObjectSetVariable["operationalRole"]>
  ): void {
    if (editingObjectSetVariableId) updateObjectSetVariable(editingObjectSetVariableId, { operationalRole });
  }

  function updateEditingObjectSetVariableObjectType(objectTypeId: string): void {
    if (!editingObjectSetVariableId || !objectTypeId) return;
    updateObjectSetVariable(editingObjectSetVariableId, {
      objectTypeId,
      savedObjectSetId: undefined,
      objectSetTotal: undefined,
      objectSetTotalMode: undefined,
      membershipVersion: undefined,
      objectSetSavedAt: undefined
    });
    setActiveVariableId(editingObjectSetVariableId);
  }

  function updateEditingObjectSetVectorSearch(
    updates: Partial<Pick<ObjectSetVariable, "vectorSearchPropertyId" | "vectorSearchQueryWidgetId" | "vectorSearchK">>
  ): void {
    if (editingObjectSetVariableId) updateObjectSetVariable(editingObjectSetVariableId, updates);
  }

  return {
    bindMissingSavedObjectSets,
    createObjectSetVariable,
    deleteEditingObjectSetVariable,
    saveObjectSetForObjectType,
    updateEditingObjectSetOperationalRole,
    updateEditingObjectSetVariableName,
    updateEditingObjectSetVariableObjectType,
    updateEditingObjectSetVectorSearch
  };
}
