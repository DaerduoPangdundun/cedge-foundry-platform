import { useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import type { WorkshopResourceBinding } from "../model";
import {
  resolveWorkshopExternalObjectFocus,
  type WorkshopExternalObjectFocus
} from "../model/externalObjectFocus";
import type { WorkshopExternalRuntimeScene } from "../model/externalRuntimeObjectSet";
import { workshopRuntimeObjectFromPlatformRecord } from "../model/workshopObjectRuntime";
import { workshopObjectSelectionOutputs } from "../model/workshopObjectRuntime";
import { hydrateWorkshopSavedObjectSets } from "../model/workshopSavedObjectSetHydration";
import { isWorkshopObjectSelectionWidget } from "../model/objectSelectionVariables";
import {
  loadWorkshopSavedObjectSet,
  loadWorkshopValidatedDraftObjectType
} from "../clients/workshopClient";
import {
  isWorkshopSavedObjectSetVariable,
  isWorkshopValidatedDraftVariable
} from "../workshopScope";
import type {
  CanvasSection,
  ObjectSetVariable,
  PlacedWidget,
  WorkshopOutputObjectSets,
  WorkshopRuntimeObjectSetMetadata
} from "../workshopTypes";

interface WorkshopRuntimeSynchronizationOptions {
  activeDraftBinding: WorkshopResourceBinding | null;
  activeWorkshopBinding: WorkshopResourceBinding | null;
  bindMissingSavedObjectSets: (
    variables: ObjectSetVariable[],
    binding: WorkshopResourceBinding | null
  ) => Promise<ObjectSetVariable[]>;
  canvasSections: CanvasSection[];
  editingObjectSetVariableId: string | null;
  externalObjectFocus?: WorkshopExternalObjectFocus | null;
  externalObjectFocusAppliedRef: { current: string | null };
  externalObjectFocusPreservePage?: boolean;
  isCurrentWorkshopScope: (scope: {
    projectId: string;
    resourceId?: string | null;
    draftId?: string | null;
  }) => boolean;
  objectVariables: ObjectSetVariable[];
  outputObjectSets: WorkshopOutputObjectSets;
  placedWidgets: PlacedWidget[];
  setActiveObjectSelections: Dispatch<SetStateAction<Record<string, string>>>;
  setActivePageId: Dispatch<SetStateAction<string>>;
  setEditingObjectSetVariableId: Dispatch<SetStateAction<string | null>>;
  setObjectVariables: Dispatch<SetStateAction<ObjectSetVariable[]>>;
  setOutputObjectSets: Dispatch<SetStateAction<WorkshopOutputObjectSets>>;
  setRuntimeObjectSetMetadata: Dispatch<SetStateAction<WorkshopRuntimeObjectSetMetadata>>;
}

export function useWorkshopRuntimeSynchronization({
  activeDraftBinding,
  activeWorkshopBinding,
  bindMissingSavedObjectSets,
  canvasSections,
  editingObjectSetVariableId,
  externalObjectFocus,
  externalObjectFocusAppliedRef,
  externalObjectFocusPreservePage,
  isCurrentWorkshopScope,
  objectVariables,
  outputObjectSets,
  placedWidgets,
  setActiveObjectSelections,
  setActivePageId,
  setEditingObjectSetVariableId,
  setObjectVariables,
  setOutputObjectSets,
  setRuntimeObjectSetMetadata
}: WorkshopRuntimeSynchronizationOptions): void {
  const bindMissingSavedObjectSetsRef = useRef(bindMissingSavedObjectSets);
  const isCurrentWorkshopScopeRef = useRef(isCurrentWorkshopScope);
  bindMissingSavedObjectSetsRef.current = bindMissingSavedObjectSets;
  isCurrentWorkshopScopeRef.current = isCurrentWorkshopScope;

  useEffect(() => {
    const missingBindings = objectVariables.filter((variable) =>
      isWorkshopSavedObjectSetVariable(variable) && !variable.savedObjectSetId
    );
    if (!missingBindings.length) return;
    let cancelled = false;
    const requestBinding = activeWorkshopBinding ?? activeDraftBinding;
    bindMissingSavedObjectSetsRef.current(objectVariables, requestBinding)
      .then((nextVariables) => {
        if (cancelled || nextVariables === objectVariables) return;
        if (requestBinding && !isCurrentWorkshopScopeRef.current({
          projectId: requestBinding.projectId,
          resourceId: requestBinding.resourceId
        })) return;
        setObjectVariables(nextVariables);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [
    objectVariables,
    activeDraftBinding?.projectId,
    activeDraftBinding?.resourceId,
    activeWorkshopBinding?.projectId,
    activeWorkshopBinding?.resourceId,
    setObjectVariables
  ]);

  useEffect(() => {
    const binding = activeWorkshopBinding ?? activeDraftBinding;
    const savedVariables = objectVariables.filter((variable) =>
      isWorkshopSavedObjectSetVariable(variable) && Boolean(variable.savedObjectSetId)
    );
    const validatedDraftVariables = objectVariables.filter(isWorkshopValidatedDraftVariable);
    const runtimeVariables = [...savedVariables, ...validatedDraftVariables];
    if (!binding || !runtimeVariables.length) {
      setRuntimeObjectSetMetadata({});
      return undefined;
    }
    let cancelled = false;
    const controller = new AbortController();
    const requestScope = { projectId: binding.projectId, resourceId: binding.resourceId };
    const variableIds = new Set(runtimeVariables.map((variable) => variable.id));
    setOutputObjectSets((current) => ({
      ...current,
      ...Object.fromEntries(runtimeVariables.map((variable) => [variable.id, []]))
    }));
    setRuntimeObjectSetMetadata(Object.fromEntries(
      runtimeVariables.map((variable) => [variable.id, { state: "loading" }])
    ));

    Promise.all([
      hydrateWorkshopSavedObjectSets({
        variables: savedVariables.map((variable) => ({
          id: variable.id,
          objectTypeId: variable.objectTypeId,
          savedObjectSetId: variable.savedObjectSetId as string
        })),
        concurrency: 4,
        signal: controller.signal,
        loadObjectSet: (objectSetId, signal) => loadWorkshopSavedObjectSet({
          binding,
          objectSetId,
          signal
        })
      }),
      Promise.all(validatedDraftVariables.map(async (variable) => {
        try {
          const response = await loadWorkshopValidatedDraftObjectType({
            objectTypeId: variable.objectTypeId,
            projectId: binding.projectId,
            signal: controller.signal
          });
          const mismatched = response.items.find((record) => record.objectTypeId !== variable.objectTypeId);
          if (mismatched) {
            throw new Error(`Validated draft record ${mismatched.objectId} has type ${mismatched.objectTypeId}; expected ${variable.objectTypeId}.`);
          }
          return {
            state: "ready" as const,
            variableId: variable.id,
            records: response.items,
            metadata: {
              returned: response.items.length,
              total: response.total,
              totalMode: "exact" as const,
              membershipVersion: `validated-draft:${variable.objectTypeId}`,
              savedAt: response.generatedAt
            }
          };
        } catch (error) {
          if (controller.signal.aborted) throw error;
          return {
            state: "error" as const,
            variableId: variable.id,
            error: error instanceof Error && error.message.trim()
              ? error.message.trim()
              : "Validated draft object preview failed."
          };
        }
      }))
    ])
      .then(([savedResults, draftResults]) => [...savedResults, ...draftResults])
      .then((results) => {
        if (cancelled || !isCurrentWorkshopScopeRef.current(requestScope)) return;
        setOutputObjectSets((current) => ({
          ...current,
          ...Object.fromEntries(results.map((result) => [
            result.variableId,
            result.state === "ready"
              ? result.records.map(workshopRuntimeObjectFromPlatformRecord)
              : []
          ]))
        }));
        setRuntimeObjectSetMetadata(Object.fromEntries(
          results.map((result) => [
            result.variableId,
            result.state === "ready"
              ? { state: "ready", ...result.metadata }
              : { state: "error", error: result.error }
          ])
        ));
      })
      .catch((error: unknown) => {
        if (
          cancelled
          || controller.signal.aborted
          || !isCurrentWorkshopScopeRef.current(requestScope)
        ) return;
        const message = error instanceof Error && error.message.trim()
          ? error.message.trim()
          : "Saved ObjectSet hydration failed.";
        setOutputObjectSets((current) => ({
          ...current,
          ...Object.fromEntries(Array.from(variableIds, (variableId) => [variableId, []]))
        }));
        setRuntimeObjectSetMetadata(Object.fromEntries(
          Array.from(variableIds, (variableId) => [
            variableId,
            { state: "error", error: message }
          ])
        ));
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    activeDraftBinding?.projectId,
    activeDraftBinding?.resourceId,
    activeWorkshopBinding?.projectId,
    activeWorkshopBinding?.resourceId,
    objectVariables,
    setOutputObjectSets,
    setRuntimeObjectSetMetadata
  ]);

  useEffect(() => {
    if (!externalObjectFocus) return;
    const focusKey = [
      externalObjectFocus.objectTypeId,
      externalObjectFocus.objectId,
      externalObjectFocus.objectSetId ?? ""
    ].join(":");
    if (externalObjectFocusAppliedRef.current === focusKey) return;
    const target = resolveWorkshopExternalObjectFocus({
      focus: externalObjectFocus,
      variables: objectVariables,
      widgets: placedWidgets,
      sections: canvasSections,
      outputObjectSets
    });
    if (!target) return;
    externalObjectFocusAppliedRef.current = focusKey;
    const linkedSelectionWidgets = placedWidgets.filter((widget) =>
      widget.variableId === target.variableId && isWorkshopObjectSelectionWidget(widget.kind)
    );
    setActiveObjectSelections((current) => ({
      ...current,
      ...Object.fromEntries(linkedSelectionWidgets.map((widget) => [widget.id, target.object.id]))
    }));
    setOutputObjectSets((current) => linkedSelectionWidgets.reduce(
      (next, widget) => workshopObjectSelectionOutputs({
        current: next,
        objectId: target.object.id,
        sourceObjects: current[target.variableId] ?? [],
        widget
      }),
      current
    ));
    if (target.pageId && !externalObjectFocusPreservePage) setActivePageId(target.pageId);
  }, [
    canvasSections,
    externalObjectFocus,
    externalObjectFocusAppliedRef,
    externalObjectFocusPreservePage,
    objectVariables,
    outputObjectSets,
    placedWidgets,
    setActiveObjectSelections,
    setActivePageId,
    setOutputObjectSets
  ]);

  useEffect(() => {
    if (!editingObjectSetVariableId) return;
    if (!objectVariables.some((variable) => variable.id === editingObjectSetVariableId)) {
      setEditingObjectSetVariableId(null);
    }
  }, [editingObjectSetVariableId, objectVariables, setEditingObjectSetVariableId]);
}
