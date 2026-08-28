// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
import type { Dispatch, SetStateAction } from "react";
import type { ActionType, ObjectType, Selection } from "../../../shared/types";
import type { useI18n } from "../../../i18n/context";
import { documentSearchWorkshopDataSource } from "../model/documentSearchRuntime";
import {
  createWorkshopObjectSelectionActiveVariable,
  isWorkshopObjectSelectionWidget,
} from "../model/objectSelectionVariables";
import { buildWorkshopTemplateLayout } from "../model/workshopTemplates";
import {
  isWorkshopSavedObjectSetVariable,
  workshopActionPrimaryObjectTypeId,
} from "../workshopScope";
import { defaultMachineryWidgetSettings } from "../model/machineryWidgetSettingsModel";
import type {
  CanvasSection,
  CanvasSectionId,
  LayoutDirection,
  ObjectSetVariable,
  PlacedWidget,
  WorkshopDataSource,
  WorkshopTemplateId,
  WidgetKind,
} from "../workshopTypes";

type WorkshopI18n = ReturnType<typeof useI18n>;

interface WorkshopWidgetCreationControllerOptions {
  actions: ActionType[];
  actionsForObject: (objectType: ObjectType | null) => ActionType[];
  activeObject: ObjectType | null;
  activePageId: string;
  activeVariable: ObjectSetVariable | null;
  appObjectTypeIdSet: Set<string>;
  appObjectTypes: ObjectType[];
  appSidebarObject: ObjectType | null;
  bindSelectedWidgetVariable: (variableId: string) => void;
  canvasSections: CanvasSection[];
  createActionOutputVariable: (
    producerWidgetId: string,
    actionOutputIndex: number,
    objectTypeId: string,
    producerKind?: WidgetKind,
  ) => ObjectSetVariable;
  createObjectSetVariable: (
    objectType: ObjectType,
    saved?: Pick<ObjectSetVariable, "savedObjectSetId">,
  ) => ObjectSetVariable;
  filteredObjectTypes: ObjectType[];
  i18n: WorkshopI18n;
  isActionOutputWidget: (kind: WidgetKind) => boolean;
  nextObjectSetVariableName: () => string;
  objectSelectionActiveObjectVariableName: (index: number) => string;
  objectTypes: ObjectType[];
  objectVariables: ObjectSetVariable[];
  onSelect: (selection: Selection) => void;
  placedWidgets: PlacedWidget[];
  preferredDocumentChunkObjectType: () => ObjectType | null;
  reconcileGeneratedObjectVariables: (
    widgets: PlacedWidget[],
    variables: ObjectSetVariable[],
  ) => {
    widgets: PlacedWidget[];
    variables: ObjectSetVariable[];
    changed: boolean;
  };
  saveObjectSetForObjectType: (
    objectType: ObjectType,
  ) => Promise<Pick<ObjectSetVariable, "savedObjectSetId"> | undefined>;
  selectedSectionId: CanvasSectionId;
  selectedWidgetId: WidgetKind;
  setActiveVariableId: Dispatch<SetStateAction<string | null>>;
  setCanvasSections: Dispatch<SetStateAction<CanvasSection[]>>;
  setDataSources: Dispatch<SetStateAction<WorkshopDataSource[]>>;
  setEditingObjectSetVariableId: Dispatch<SetStateAction<string | null>>;
  setLayoutDirection: Dispatch<SetStateAction<LayoutDirection>>;
  setObjectVariables: Dispatch<SetStateAction<ObjectSetVariable[]>>;
  setPlacedWidgets: Dispatch<SetStateAction<PlacedWidget[]>>;
  setSelectedSectionId: Dispatch<SetStateAction<CanvasSectionId>>;
  setSelectedWidgetId: Dispatch<SetStateAction<WidgetKind>>;
  setSelectedWidgetInstanceId: Dispatch<SetStateAction<string | null>>;
  setWidgetCatalogSectionId: Dispatch<SetStateAction<CanvasSectionId | null>>;
  unboundObjectSetTypeId: string;
  visibleCanvasSections: CanvasSection[];
  widgetCatalogSectionId: CanvasSectionId | null;
}

export function useWorkshopWidgetCreationController(
  options: WorkshopWidgetCreationControllerOptions,
) {
  const {
    actions,
    actionsForObject,
    activeObject,
    activePageId,
    activeVariable,
    appObjectTypeIdSet,
    appObjectTypes,
    appSidebarObject,
    bindSelectedWidgetVariable,
    canvasSections,
    createActionOutputVariable,
    createObjectSetVariable,
    filteredObjectTypes,
    i18n,
    isActionOutputWidget,
    nextObjectSetVariableName,
    objectSelectionActiveObjectVariableName,
    objectTypes,
    objectVariables,
    onSelect,
    placedWidgets,
    preferredDocumentChunkObjectType,
    reconcileGeneratedObjectVariables,
    saveObjectSetForObjectType,
    selectedSectionId,
    selectedWidgetId,
    setActiveVariableId,
    setCanvasSections,
    setDataSources,
    setEditingObjectSetVariableId,
    setLayoutDirection,
    setObjectVariables,
    setPlacedWidgets,
    setSelectedSectionId,
    setSelectedWidgetId,
    setSelectedWidgetInstanceId,
    setWidgetCatalogSectionId,
    unboundObjectSetTypeId,
    visibleCanvasSections,
    widgetCatalogSectionId,
  } = options;

  function addAndBindObjectSetVariableForSelectedWidget(objectTypeId?: string) {
    const nextObject = objectTypeId
      ? (objectTypes.find((objectType) => objectType.id === objectTypeId) ??
        null)
      : (filteredObjectTypes[0] ?? objectTypes[0] ?? null);
    const safeObjectId = (nextObject?.id ?? unboundObjectSetTypeId)
      .replace(/[^a-z0-9]/gi, "-")
      .toLowerCase();
    const variable: ObjectSetVariable = {
      id: `var-${safeObjectId}-${Date.now().toString(36)}`,
      objectTypeId: nextObject?.id ?? unboundObjectSetTypeId,
      name: nextObjectSetVariableName(),
      source: "saved_object_set",
    };
    setObjectVariables((variables) => [...variables, variable]);
    bindSelectedWidgetVariable(variable.id);
    setActiveVariableId(variable.id);
    setEditingObjectSetVariableId(variable.id);
  }

  async function ensureVariableForObject(
    objectType: ObjectType,
  ): Promise<ObjectSetVariable | null> {
    const existing = objectVariables.find(
      (variable) =>
        variable.objectTypeId === objectType.id &&
        isWorkshopSavedObjectSetVariable(variable),
    );
    if (existing) {
      if (!existing.savedObjectSetId) {
        const saved = await saveObjectSetForObjectType(objectType);
        if (saved) {
          const nextVariable = { ...existing, ...saved };
          setObjectVariables((variables) =>
            variables.map((variable) =>
              variable.id === existing.id ? nextVariable : variable,
            ),
          );
          setActiveVariableId(nextVariable.id);
          return nextVariable;
        }
      }
      setActiveVariableId(existing.id);
      return existing;
    }
    const saved = await saveObjectSetForObjectType(objectType);
    const variable = createObjectSetVariable(objectType, saved);
    setObjectVariables((variables) => [...variables, variable]);
    setActiveVariableId(variable.id);
    return variable;
  }

  function openWidgetCatalog(sectionId: CanvasSectionId = selectedSectionId) {
    setWidgetCatalogSectionId(sectionId);
  }

  async function addWidget(
    sectionId: CanvasSectionId = selectedSectionId,
    kind: WidgetKind = selectedWidgetId,
  ) {
    const sectionWasEmpty = !placedWidgets.some(
      (widget) => widget.sectionId === sectionId,
    );
    const widgetId = `widget-${sectionId}-${kind}-${Date.now().toString(36)}`;
    if (kind === "objectDetail" || kind === "documentSearch") {
      const documentSearchObject =
        kind === "documentSearch" ? preferredDocumentChunkObjectType() : null;
      const variable = documentSearchObject
        ? await ensureVariableForObject(documentSearchObject)
        : null;
      const widget: PlacedWidget = {
        id: widgetId,
        kind,
        sectionId,
        ...(variable ? { variableId: variable.id } : {}),
      };
      if (kind === "documentSearch") {
        setDataSources((sources) =>
          sources.some(
            (source) => source.id === documentSearchWorkshopDataSource.id,
          )
            ? sources
            : [...sources, documentSearchWorkshopDataSource],
        );
      }
      placeWidget(widget, variable, documentSearchObject);
      return;
    }
    if (kind === "textInput") {
      const widget: PlacedWidget = {
        id: widgetId,
        kind,
        sectionId,
        textInputValueName: `Text input ${placedWidgets.filter((candidate) => candidate.kind === "textInput").length + 1} String value`,
        textInputPlaceholder: "Ask a question...",
        textInputSubmitOnEnter: true,
      };
      placeWidget(widget, null, null);
      return;
    }
    if (kind === "machineryOverview") {
      const processObject =
        objectTypes.find((objectType) => objectType.id === "PortCall") ??
        activeObject ??
        appSidebarObject ??
        filteredObjectTypes[0] ??
        objectTypes[0] ??
        null;
      if (!processObject) return;
      const variable = await ensureVariableForObject(processObject);
      if (!variable) return;
      const widget: PlacedWidget = {
        id: widgetId,
        kind,
        sectionId,
        variableId: variable.id,
        machinerySettings: defaultMachineryWidgetSettings(),
        layoutWidthPercent: 100,
        layoutHeight: 640,
      };
      placeWidget(widget, variable, processObject);
      return;
    }
    const isActionOutputWidgetKind = isActionOutputWidget(kind);
    const primaryAction = preferredWorkshopAction(actions, placedWidgets);
    const actionObjectType = primaryAction
      ? (objectTypes.find(
          (objectType) =>
            objectType.id === workshopActionPrimaryObjectTypeId(primaryAction),
        ) ?? null)
      : null;
    const scopedActiveObject =
      activeObject &&
      (!appObjectTypes.length || appObjectTypeIdSet.has(activeObject.id))
        ? activeObject
        : appSidebarObject;
    const nextObject = isActionOutputWidgetKind
      ? (actionObjectType ??
        scopedActiveObject ??
        filteredObjectTypes[0] ??
        objectTypes[0])
      : (scopedActiveObject ?? filteredObjectTypes[0] ?? objectTypes[0]);
    const variable =
      isActionOutputWidgetKind || !nextObject
        ? null
        : (activeVariable ?? (await ensureVariableForObject(nextObject)));
    if (!isActionOutputWidgetKind && nextObject && !variable) return;
    const candidateActions = nextObject ? actionsForObject(nextObject) : [];
    const actionForWidget = isActionOutputWidgetKind
      ? (candidateActions[0] ?? primaryAction)
      : (candidateActions[0] ?? null);
    const outputObjectTypeId =
      workshopActionPrimaryObjectTypeId(actionForWidget) ?? nextObject?.id;
    const outputVariable =
      isActionOutputWidgetKind && outputObjectTypeId
        ? createActionOutputVariable(
            widgetId,
            placedWidgets.filter((candidate) =>
              isActionOutputWidget(candidate.kind),
            ).length + 1,
            outputObjectTypeId,
            kind,
          )
        : null;
    const activeObjectVariable =
      isWorkshopObjectSelectionWidget(kind) && variable
        ? createWorkshopObjectSelectionActiveVariable({
            name: objectSelectionActiveObjectVariableName(
              placedWidgets.filter((candidate) =>
                isWorkshopObjectSelectionWidget(candidate.kind),
              ).length + 1,
            ),
            objectTypeId: variable.objectTypeId,
            producerWidgetId: widgetId,
          })
        : null;
    const widget: PlacedWidget = {
      id: widgetId,
      kind,
      sectionId,
      ...(variable ? { variableId: variable.id } : {}),
      ...(outputVariable ? { outputVariableId: outputVariable.id } : {}),
      ...(activeObjectVariable
        ? { activeVariableId: activeObjectVariable.id }
        : {}),
      ...(actionForWidget?.id ? { actionId: actionForWidget.id } : {}),
    };
    if (isActionOutputWidgetKind && sectionWasEmpty) {
      setCanvasSections((sections) =>
        sections.map((section, index) =>
          section.id === sectionId && !section.title?.trim()
            ? {
                ...section,
                title: `${i18n.number(index + 1)}. Submit your Request`,
              }
            : section,
        ),
      );
    }
    for (const generatedVariable of [outputVariable, activeObjectVariable]) {
      if (!generatedVariable) continue;
      setObjectVariables((variables) =>
        variables.some((candidate) => candidate.id === generatedVariable.id)
          ? variables
          : [...variables, generatedVariable],
      );
    }
    if (outputVariable) setActiveVariableId(outputVariable.id);
    placeWidget(widget, variable, nextObject ?? null);
  }

  function placeWidget(
    widget: PlacedWidget,
    variable: ObjectSetVariable | null,
    objectType: ObjectType | null,
  ) {
    setPlacedWidgets((widgets) => [...widgets, widget]);
    setSelectedSectionId(widget.sectionId);
    setSelectedWidgetId(widget.kind);
    setSelectedWidgetInstanceId(widget.id);
    onSelect({
      type: "workshopWidget",
      id: widget.id,
      payload: { widget, variable, objectType },
    });
  }

  async function addWidgetFromCatalog(kind: WidgetKind) {
    const sectionId = widgetCatalogSectionId ?? selectedSectionId;
    setWidgetCatalogSectionId(null);
    await addWidget(sectionId, kind);
  }

  function applyTemplateLayoutToActivePage(
    template: ReturnType<typeof buildWorkshopTemplateLayout>,
    variables: ObjectSetVariable[],
  ) {
    const sectionIdMap = new Map(
      template.sections.map((section) => [
        section.id,
        `${activePageId}-${section.id}`,
      ]),
    );
    const widgetIdMap = new Map(
      template.widgets.map((widget) => [
        widget.id,
        `${activePageId}-${widget.id}`,
      ]),
    );
    const scopedSections = template.sections.map((section) => ({
      ...section,
      id: sectionIdMap.get(section.id) ?? `${activePageId}-${section.id}`,
      pageId: activePageId,
    }));
    const scopedWidgets = template.widgets.map((widget) => ({
      ...widget,
      id: widgetIdMap.get(widget.id) ?? `${activePageId}-${widget.id}`,
      sectionId:
        sectionIdMap.get(widget.sectionId) ??
        `${activePageId}-${widget.sectionId}`,
      ...(widget.pdfViewerInitialSearchWidgetId
        ? {
            pdfViewerInitialSearchWidgetId:
              widgetIdMap.get(widget.pdfViewerInitialSearchWidgetId) ??
              widget.pdfViewerInitialSearchWidgetId,
          }
        : {}),
    }));
    const replacedSectionIds = new Set(
      visibleCanvasSections.map((section) => section.id),
    );
    const retainedSections = canvasSections.filter(
      (section) => !replacedSectionIds.has(section.id),
    );
    const retainedWidgets = placedWidgets.filter(
      (widget) => !replacedSectionIds.has(widget.sectionId),
    );
    const reconciled = reconcileGeneratedObjectVariables(
      [...retainedWidgets, ...scopedWidgets],
      variables,
    );
    setCanvasSections([...retainedSections, ...scopedSections]);
    setPlacedWidgets(reconciled.widgets);
    setObjectVariables(reconciled.variables);
    setSelectedSectionId(scopedSections[0]?.id ?? "");
    setSelectedWidgetInstanceId(
      template.selectedWidgetInstanceId
        ? (widgetIdMap.get(template.selectedWidgetInstanceId) ?? null)
        : null,
    );
    setSelectedWidgetId(template.selectedWidgetId);
    setLayoutDirection(template.layoutDirection);
    return { scopedWidgets };
  }

  async function applyTemplate(templateId: WorkshopTemplateId) {
    if (templateId === "documentSearch") {
      const objectType = preferredDocumentChunkObjectType();
      const variable = objectType
        ? await ensureVariableForObject(objectType)
        : null;
      const template = buildWorkshopTemplateLayout({
        templateId,
        t: (key) => i18n.t(key),
        ...(variable ? { variableId: variable.id } : {}),
      });
      setDataSources((sources) =>
        sources.some(
          (source) => source.id === documentSearchWorkshopDataSource.id,
        )
          ? sources
          : [...sources, documentSearchWorkshopDataSource],
      );
      const baseVariables =
        variable &&
        !objectVariables.some((candidate) => candidate.id === variable.id)
          ? [...objectVariables, variable]
          : objectVariables;
      const applied = applyTemplateLayoutToActivePage(template, baseVariables);
      onSelect({
        type: "workshopTemplate",
        id: templateId,
        payload: {
          templateId,
          objectType,
          variable,
          widgets: applied.scopedWidgets,
        },
      });
      return;
    }
    const scopedActiveObject =
      activeObject &&
      (!appObjectTypes.length || appObjectTypeIdSet.has(activeObject.id))
        ? activeObject
        : appSidebarObject;
    const primaryAction = preferredWorkshopAction(actions, placedWidgets);
    const actionObjectType = primaryAction
      ? (objectTypes.find(
          (candidate) =>
            candidate.id === workshopActionPrimaryObjectTypeId(primaryAction),
        ) ?? null)
      : null;
    const objectType = workshopTemplateObjectType({
      actionObjectType,
      scopedActiveObject,
      templateId,
    });
    const variable = objectType
      ? activeVariable?.objectTypeId === objectType.id
        ? activeVariable
        : await ensureVariableForObject(objectType)
      : null;
    if (objectType && !variable) return;
    const candidateActions = objectType ? actionsForObject(objectType) : [];
    const actionId = workshopTemplateUsesActionContext(templateId)
      ? (candidateActions[0]?.id ??
        (actionObjectType?.id === objectType?.id
          ? primaryAction?.id
          : undefined))
      : undefined;
    const template = buildWorkshopTemplateLayout({
      templateId,
      t: (key) => i18n.t(key),
      ...(variable ? { variableId: variable.id } : {}),
      ...(actionId ? { actionId } : {}),
    });
    const baseVariables =
      variable &&
      !objectVariables.some((candidate) => candidate.id === variable.id)
        ? [...objectVariables, variable]
        : objectVariables;
    const applied = applyTemplateLayoutToActivePage(template, baseVariables);
    onSelect({
      type: "workshopTemplate",
      id: templateId,
      payload: {
        templateId,
        objectType,
        variable,
        widgets: applied.scopedWidgets,
      },
    });
  }

  return {
    addAndBindObjectSetVariableForSelectedWidget,
    addWidgetFromCatalog,
    applyTemplate,
    ensureVariableForObject,
    openWidgetCatalog,
  };
}

function preferredWorkshopAction(
  actions: ActionType[],
  placedWidgets: PlacedWidget[],
): ActionType | null {
  const actionById = new Map(actions.map((action) => [action.id, action]));
  const currentAction = placedWidgets
    .map((widget) => widget.actionId)
    .filter((actionId): actionId is string => Boolean(actionId))
    .map((actionId) => actionById.get(actionId))
    .find((action): action is ActionType => Boolean(action));
  return currentAction ?? actions[0] ?? null;
}

export function workshopTemplateUsesActionContext(
  templateId: WorkshopTemplateId,
): boolean {
  return (
    templateId === "details" ||
    templateId === "inbox" ||
    templateId === "settings"
  );
}

export function workshopTemplateObjectType({
  actionObjectType,
  scopedActiveObject,
  templateId,
}: {
  actionObjectType: ObjectType | null;
  scopedActiveObject: ObjectType | null;
  templateId: WorkshopTemplateId;
}): ObjectType | null {
  if (scopedActiveObject) return scopedActiveObject;
  return workshopTemplateUsesActionContext(templateId)
    ? actionObjectType
    : null;
}
