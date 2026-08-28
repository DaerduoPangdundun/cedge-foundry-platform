// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
import { useState, type Dispatch, type SetStateAction } from "react";
import type { I18nApi } from "../../../i18n";
import type { ActionType, ObjectType, Selection } from "../../../shared/types";
import { defaultCanvasSections } from "../workshopConfig";
import type {
  CanvasSection,
  CanvasSectionId,
  ObjectSetVariable,
  PlacedWidget,
  WorkshopActionFormValues,
  WorkshopActionSubmitStatus,
  WorkshopOutputObjectSets,
  WidgetKind
} from "../workshopTypes";
import { moveWorkshopWidgetToSection } from "../model/workshopWidgetPlacement";

export function useWorkshopCanvasEditingController({
  actions,
  actionsForObject,
  activePageId,
  defaultPageId,
  canvasSections,
  i18n,
  objectTypes,
  objectVariables,
  placedWidgets,
  onSelect,
  selectedSection,
  selectedWidgetInstanceId,
  setActiveVariableId,
  setActionFormValues,
  setActionSubmitStatus,
  setCanvasSections,
  setObjectVariables,
  setOutputObjectSets,
  setPlacedWidgets,
  setSelectedSectionId,
  setSelectedWidgetId,
  setSelectedWidgetInstanceId
}: {
  actions: ActionType[];
  actionsForObject: (objectType: ObjectType | null) => ActionType[];
  activePageId: string;
  defaultPageId: string;
  canvasSections: CanvasSection[];
  i18n: I18nApi;
  objectTypes: ObjectType[];
  objectVariables: ObjectSetVariable[];
  placedWidgets: PlacedWidget[];
  onSelect: (selection: Selection) => void;
  selectedSection: CanvasSection;
  selectedWidgetInstanceId: string | null;
  setActiveVariableId: Dispatch<SetStateAction<string | null>>;
  setActionFormValues: Dispatch<SetStateAction<WorkshopActionFormValues>>;
  setActionSubmitStatus: Dispatch<SetStateAction<Record<string, WorkshopActionSubmitStatus>>>;
  setCanvasSections: Dispatch<SetStateAction<CanvasSection[]>>;
  setObjectVariables: Dispatch<SetStateAction<ObjectSetVariable[]>>;
  setOutputObjectSets: Dispatch<SetStateAction<WorkshopOutputObjectSets>>;
  setPlacedWidgets: Dispatch<SetStateAction<PlacedWidget[]>>;
  setSelectedSectionId: Dispatch<SetStateAction<CanvasSectionId>>;
  setSelectedWidgetId: Dispatch<SetStateAction<WidgetKind>>;
  setSelectedWidgetInstanceId: Dispatch<SetStateAction<string | null>>;
}) {
  const [sectionClipboard, setSectionClipboard] = useState<{
    section: CanvasSection;
    widgets: PlacedWidget[];
    producedVariables: ObjectSetVariable[];
  } | null>(null);

  function selectPlacedWidget(widget: PlacedWidget) {
    setSelectedWidgetInstanceId(widget.id);
    setSelectedWidgetId(widget.kind);
    setSelectedSectionId(widget.sectionId);
    if (widget.variableId) setActiveVariableId(widget.variableId);
    const variable = widget.variableId ? objectVariables.find((candidate) => candidate.id === widget.variableId) ?? null : null;
    const objectType = variable ? objectTypes.find((candidate) => candidate.id === variable.objectTypeId) ?? null : null;
    onSelect({ type: "workshopWidget", id: widget.id, payload: { widget, variable, objectType } });
  }

  function selectSection(sectionId: CanvasSectionId) {
    setSelectedSectionId(sectionId);
    setSelectedWidgetInstanceId(null);
  }

  function bindSelectedWidgetVariable(variableId: string) {
    if (!variableId) {
      if (selectedWidgetInstanceId) {
        setPlacedWidgets((widgets) => widgets.map((widget) => {
          if (widget.id !== selectedWidgetInstanceId) return widget;
          const isStandaloneActionWidget = widget.kind === "actionForm" || widget.kind === "buttonGroup";
          return {
            ...widget,
            variableId: undefined,
            activeVariableId: undefined,
            actionId: isStandaloneActionWidget ? widget.actionId : undefined
          };
        }));
      }
      setActiveVariableId(null);
      return;
    }
    if (!selectedWidgetInstanceId) {
      setActiveVariableId(variableId);
      return;
    }
    setPlacedWidgets((widgets) => widgets.map((widget) => {
      if (widget.id !== selectedWidgetInstanceId) return widget;
      const variable = objectVariables.find((candidate) => candidate.id === variableId) ?? null;
      const objectType = variable ? objectTypes.find((candidate) => candidate.id === variable.objectTypeId) ?? null : null;
      const isActionOutputWidget = widget.kind === "actionForm" || widget.kind === "buttonGroup";
      const candidateActions = objectType ? actionsForObject(objectType) : [];
      const availableActions = isActionOutputWidget && !candidateActions.length ? actions : candidateActions;
      const actionStillAvailable = widget.actionId && availableActions.some((action) => action.id === widget.actionId);
      return {
        ...widget,
        variableId,
        actionId: isActionOutputWidget && !actionStillAvailable ? undefined : widget.actionId
      };
    }));
    setActiveVariableId(variableId);
  }

  function bindSelectedWidgetAction(actionId: string) {
    if (!selectedWidgetInstanceId) return;
    setPlacedWidgets((widgets) => widgets.map((widget) => widget.id === selectedWidgetInstanceId
      ? { ...widget, actionId: actionId || undefined }
      : widget
    ));
    const action = actions.find((candidate) => candidate.id === actionId);
    if (action) onSelect({ type: "workshopActionType", id: action.id, payload: action });
  }

  function updateSelectedWidgetActionFormLayout(layout: "form" | "table") {
    if (!selectedWidgetInstanceId) return;
    setPlacedWidgets((widgets) => widgets.map((widget) => widget.id === selectedWidgetInstanceId ? {
      ...widget,
      actionFormLayout: layout
    } : widget));
  }

  function updateSelectedWidgetActionFormInvalidState(state: "disabled" | "hidden") {
    if (!selectedWidgetInstanceId) return;
    setPlacedWidgets((widgets) => widgets.map((widget) => widget.id === selectedWidgetInstanceId ? {
      ...widget,
      actionFormInvalidState: state
    } : widget));
  }

  function updateSelectedWidgetActionFormCustomTitle(value: boolean) {
    if (!selectedWidgetInstanceId) return;
    setPlacedWidgets((widgets) => widgets.map((widget) => widget.id === selectedWidgetInstanceId ? {
      ...widget,
      actionFormCustomTitle: value || undefined
    } : widget));
  }

  function updateSelectedWidgetParameterDefault(parameterId: string, value: string) {
    if (!selectedWidgetInstanceId) return;
    setPlacedWidgets((widgets) => widgets.map((widget) => {
      if (widget.id !== selectedWidgetInstanceId) return widget;
      const parameterDefaults = {
        ...(widget.parameterDefaults ?? {}),
        [parameterId]: value
      };
      if (!value.trim()) delete parameterDefaults[parameterId];
      return {
        ...widget,
        parameterDefaults: Object.keys(parameterDefaults).length ? parameterDefaults : undefined
      };
    }));
  }

  function updateSelectedWidgetActionFormHideHeader(value: boolean) {
    if (!selectedWidgetInstanceId) return;
    setPlacedWidgets((widgets) => widgets.map((widget) => widget.id === selectedWidgetInstanceId ? {
      ...widget,
      actionFormHideHeader: value || undefined
    } : widget));
  }

  function updateSelectedWidgetActionFormSuccessPage(pageId: string) {
    if (!selectedWidgetInstanceId) return;
    setPlacedWidgets((widgets) => widgets.map((widget) => widget.id === selectedWidgetInstanceId ? {
      ...widget,
      actionFormSuccessPageId: pageId || undefined
    } : widget));
  }

  function updateSelectedWidgetOutputVariable(variableId: string) {
    if (!selectedWidgetInstanceId) return;
    setPlacedWidgets((widgets) => widgets.map((widget) => widget.id === selectedWidgetInstanceId ? {
      ...widget,
      outputVariableId: variableId || undefined
    } : widget));
  }

  function removeWidget(widgetId: string) {
    setPlacedWidgets((widgets) => widgets.filter((widget) => widget.id !== widgetId));
    setObjectVariables((variables) => variables.filter((variable) => variable.producerWidgetId !== widgetId));
    setActionFormValues((current) => {
      if (!current[widgetId]) return current;
      const next = { ...current };
      delete next[widgetId];
      return next;
    });
    setActionSubmitStatus((current) => {
      if (!current[widgetId]) return current;
      const next = { ...current };
      delete next[widgetId];
      return next;
    });
    setOutputObjectSets((current) => {
      const removedOutputIds = objectVariables
        .filter((variable) => variable.producerWidgetId === widgetId)
        .map((variable) => variable.id);
      if (!removedOutputIds.length) return current;
      const next = { ...current };
      removedOutputIds.forEach((variableId) => {
        delete next[variableId];
      });
      return next;
    });
    if (selectedWidgetInstanceId === widgetId) setSelectedWidgetInstanceId(null);
  }

  function moveWidget(
    widgetId: string,
    targetSectionId: CanvasSectionId,
    targetSlotIndex: number,
    horizontalSide?: "left" | "right",
    anchorWidgetId?: string
  ) {
    const widget = placedWidgets.find((candidate) => candidate.id === widgetId);
    if (!widget || !canvasSections.some((section) => section.id === targetSectionId)) return;
    setPlacedWidgets((widgets) => moveWorkshopWidgetToSection(
      widgets,
      widgetId,
      targetSectionId,
      targetSlotIndex,
      horizontalSide,
      anchorWidgetId
    ));
    setSelectedSectionId(targetSectionId);
    setSelectedWidgetInstanceId(widgetId);
  }

  function resizeWidget(
    widgetId: string,
    updates: Partial<Pick<PlacedWidget, "layoutWidthPercent" | "layoutHeight">>
  ) {
    setPlacedWidgets((widgets) => widgets.map((widget) => widget.id === widgetId
      ? { ...widget, ...updates }
      : widget
    ));
  }

  function createCanvasSection(index: number): CanvasSection {
    return {
      id: `section-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      pageId: activePageId,
      title: i18n.t("workshop.section.numbered", { count: i18n.number(index) })
    };
  }

  function insertSectionAdjacent(position: "before" | "after") {
    const pageSections = canvasSections.filter((section) => (section.pageId ?? defaultPageId) === activePageId);
    const nextIndex = pageSections.length + 1;
    const section = createCanvasSection(nextIndex);
    const selectedIndex = canvasSections.findIndex((candidate) => candidate.id === selectedSection.id);
    const insertIndex = selectedIndex >= 0
      ? selectedIndex + (position === "after" ? 1 : 0)
      : canvasSections.length;
    setCanvasSections((sections) => [
      ...sections.slice(0, insertIndex),
      section,
      ...sections.slice(insertIndex)
    ]);
    setSelectedSectionId(section.id);
    setSelectedWidgetInstanceId(null);
  }

  function addSectionInside() {
    insertSectionAdjacent("after");
  }

  function addSectionBefore() {
    insertSectionAdjacent("before");
  }

  function addSectionAfter() {
    insertSectionAdjacent("after");
  }

  function moveSelectedSection(direction: -1 | 1) {
    const pageSections = canvasSections.filter((section) => (section.pageId ?? defaultPageId) === activePageId);
    const pageIndex = pageSections.findIndex((section) => section.id === selectedSection.id);
    const nextPageSection = pageSections[pageIndex + direction];
    if (pageIndex < 0 || !nextPageSection) return;
    setCanvasSections((sections) => {
      const next = [...sections];
      const currentIndex = next.findIndex((section) => section.id === selectedSection.id);
      const nextIndex = next.findIndex((section) => section.id === nextPageSection.id);
      [next[currentIndex], next[nextIndex]] = [next[nextIndex], next[currentIndex]];
      return next;
    });
  }

  function removeSelectedSection() {
    const pageSections = canvasSections.filter((section) => (section.pageId ?? defaultPageId) === activePageId);
    if (pageSections.length <= 1) return;
    const nextSections = canvasSections.filter((section) => section.id !== selectedSection.id);
    const nextSelected = nextSections.find((section) => (section.pageId ?? defaultPageId) === activePageId) ?? defaultCanvasSections[0];
    setCanvasSections(nextSections);
    setPlacedWidgets((widgets) => widgets.filter((widget) => widget.sectionId !== selectedSection.id));
    setSelectedSectionId(nextSelected.id);
    setSelectedWidgetInstanceId(null);
  }

  function selectedSectionClipboardPayload() {
    const widgets = placedWidgets.filter((widget) => widget.sectionId === selectedSection.id);
    const widgetIds = new Set(widgets.map((widget) => widget.id));
    return {
      section: { ...selectedSection },
      widgets: widgets.map((widget) => ({ ...widget })),
      producedVariables: objectVariables
        .filter((variable) => variable.producerWidgetId && widgetIds.has(variable.producerWidgetId))
        .map((variable) => ({ ...variable }))
    };
  }

  function copySelectedSection() {
    setSectionClipboard(selectedSectionClipboardPayload());
  }

  function cutSelectedSection() {
    const pageSections = canvasSections.filter((section) => (section.pageId ?? defaultPageId) === activePageId);
    if (pageSections.length <= 1) return;
    setSectionClipboard(selectedSectionClipboardPayload());
    removeSelectedSection();
  }

  function pasteSection() {
    if (!sectionClipboard) return;

    const createId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const sectionId = createId("section");
    const widgetIdMap = new Map(sectionClipboard.widgets.map((widget) => [widget.id, createId("widget")]));
    const variableIdMap = new Map(sectionClipboard.producedVariables.map((variable) => [variable.id, createId("variable")]));
    const section: CanvasSection = {
      ...sectionClipboard.section,
      id: sectionId,
      pageId: activePageId
    };
    const widgets = sectionClipboard.widgets.map((widget): PlacedWidget => ({
      ...widget,
      id: widgetIdMap.get(widget.id) ?? createId("widget"),
      sectionId,
      variableId: widget.variableId ? variableIdMap.get(widget.variableId) ?? widget.variableId : undefined,
      activeVariableId: widget.activeVariableId ? variableIdMap.get(widget.activeVariableId) ?? widget.activeVariableId : undefined,
      outputVariableId: widget.outputVariableId ? variableIdMap.get(widget.outputVariableId) ?? widget.outputVariableId : undefined
    }));
    const producedVariables = sectionClipboard.producedVariables.map((variable): ObjectSetVariable => ({
      ...variable,
      id: variableIdMap.get(variable.id) ?? createId("variable"),
      producerWidgetId: variable.producerWidgetId
        ? widgetIdMap.get(variable.producerWidgetId) ?? variable.producerWidgetId
        : undefined,
      vectorSearchQueryWidgetId: variable.vectorSearchQueryWidgetId
        ? widgetIdMap.get(variable.vectorSearchQueryWidgetId) ?? variable.vectorSearchQueryWidgetId
        : undefined
    }));
    const selectedIndex = canvasSections.findIndex((candidate) => candidate.id === selectedSection.id);
    const insertIndex = selectedIndex >= 0 ? selectedIndex + 1 : canvasSections.length;

    setCanvasSections((sections) => [
      ...sections.slice(0, insertIndex),
      section,
      ...sections.slice(insertIndex)
    ]);
    setPlacedWidgets((current) => [...current, ...widgets]);
    if (producedVariables.length) setObjectVariables((current) => [...current, ...producedVariables]);
    setSelectedSectionId(sectionId);
    setSelectedWidgetInstanceId(null);
  }

  function renameSection(sectionId: CanvasSectionId, title: string) {
    setCanvasSections((sections) => sections.map((section) => section.id === sectionId
      ? { ...section, title }
      : section
    ));
  }

  return {
    addSectionAfter,
    addSectionBefore,
    addSectionInside,
    bindSelectedWidgetAction,
    bindSelectedWidgetVariable,
    canPasteSection: sectionClipboard !== null,
    copySelectedSection,
    cutSelectedSection,
    moveWidget,
    moveSelectedSection,
    pasteSection,
    removeSelectedSection,
    removeWidget,
    resizeWidget,
    renameSection,
    selectPlacedWidget,
    selectSection,
    updateSelectedWidgetActionFormCustomTitle,
    updateSelectedWidgetActionFormHideHeader,
    updateSelectedWidgetActionFormInvalidState,
    updateSelectedWidgetActionFormLayout,
    updateSelectedWidgetActionFormSuccessPage,
    updateSelectedWidgetOutputVariable,
    updateSelectedWidgetParameterDefault
  };
}
