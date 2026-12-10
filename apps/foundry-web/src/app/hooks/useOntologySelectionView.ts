import { useMemo } from "react";
import {
  ontologyResourceCategoryForSelection,
  selectedActionTypeForSelection,
  selectedFunctionForSelection,
  selectedObjectTypeForSelection
} from "../../shared/selection-model";
import { buildObjectDetailNavStats } from "../../shared/ontology-object-detail-model";
import type {
  ActionType,
  FoundryData,
  LogicFunctionDefinition,
  ObjectDetailNavStats,
  ObjectType,
  OntologyResourceCategory,
  Selection
} from "../../shared/types";

export function useOntologySelectionView(options: {
  effectiveData: FoundryData;
  isOntologyObjectDetail: boolean;
  projectId?: string | null;
  selection: Selection;
}) {
  const selectedOntologyObjectType = useMemo<ObjectType | null>(() => {
    if (!options.isOntologyObjectDetail) return null;
    return selectedObjectTypeForSelection(options.effectiveData.ontology?.objectTypes ?? [], options.selection);
  }, [options.effectiveData.ontology?.objectTypes, options.isOntologyObjectDetail, options.selection]);

  const selectedOntologyActionType = useMemo<ActionType | null>(() => {
    if (!options.isOntologyObjectDetail) return null;
    return selectedActionTypeForSelection(options.effectiveData.actions?.actionTypes ?? [], options.selection);
  }, [options.effectiveData.actions?.actionTypes, options.isOntologyObjectDetail, options.selection]);

  const selectedOntologyFunction = useMemo<LogicFunctionDefinition | null>(() => {
    if (!options.isOntologyObjectDetail) return null;
    return selectedFunctionForSelection(options.effectiveData.logic?.functions ?? [], options.selection);
  }, [options.effectiveData.logic?.functions, options.isOntologyObjectDetail, options.selection]);

  const selectedOntologyResourceCategory = useMemo<OntologyResourceCategory | null>(
    () => ontologyResourceCategoryForSelection(options.selection),
    [options.selection]
  );

  const selectedObjectDetailStats = useMemo<ObjectDetailNavStats | null>(() => {
    if (!selectedOntologyObjectType) return null;
    return buildObjectDetailNavStats({
      objectType: selectedOntologyObjectType,
      objectTypes: options.effectiveData.ontology?.objectTypes,
      projectId: options.projectId,
      links: options.effectiveData.ontology?.links ?? [],
      actionTypes: options.effectiveData.actions?.actionTypes ?? [],
      dataSources: options.effectiveData.ontology?.dataSources ?? []
    });
  }, [
    options.effectiveData.actions?.actionTypes,
    options.effectiveData.ontology?.dataSources,
    options.effectiveData.ontology?.links,
    options.effectiveData.ontology?.objectTypes,
    options.projectId,
    selectedOntologyObjectType
  ]);

  return {
    selectedObjectDetailStats,
    selectedOntologyActionType,
    selectedOntologyFunction,
    selectedOntologyObjectType,
    selectedOntologyResourceCategory,
    showObjectPreviewDock: options.isOntologyObjectDetail && Boolean(selectedOntologyObjectType)
  };
}
