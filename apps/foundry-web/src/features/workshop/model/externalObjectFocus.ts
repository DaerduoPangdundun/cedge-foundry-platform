import type {
  WorkshopCanvasSection,
  WorkshopObjectSetVariable,
  WorkshopPlacedWidget
} from "#shared/workshop";
import type { WorkshopOutputObjectSets, WorkshopRuntimeObject } from "../workshopTypes";
import { isWorkshopObjectSelectionWidget } from "./objectSelectionVariables";

export interface WorkshopExternalObjectFocus {
  objectTypeId: string;
  objectId: string;
  objectSetId?: string;
}

export interface WorkshopExternalObjectFocusTarget {
  variableId: string;
  widget: WorkshopPlacedWidget;
  object: WorkshopRuntimeObject;
  pageId?: string;
}

export function resolveWorkshopExternalObjectFocus({
  focus,
  variables,
  widgets,
  sections,
  outputObjectSets
}: {
  focus: WorkshopExternalObjectFocus;
  variables: WorkshopObjectSetVariable[];
  widgets: WorkshopPlacedWidget[];
  sections: WorkshopCanvasSection[];
  outputObjectSets: WorkshopOutputObjectSets;
}): WorkshopExternalObjectFocusTarget | null {
  const matchingVariables = variables.filter((variable) =>
    variable.objectTypeId === focus.objectTypeId
    && (!focus.objectSetId || variable.savedObjectSetId === focus.objectSetId)
  );
  for (const variable of matchingVariables) {
    const object = (outputObjectSets[variable.id] ?? []).find((candidate) => candidate.id === focus.objectId);
    if (!object) continue;
    const widget = widgets.find((candidate) =>
      candidate.variableId === variable.id && isWorkshopObjectSelectionWidget(candidate.kind)
    );
    if (!widget) continue;
    const pageId = sections.find((section) => section.id === widget.sectionId)?.pageId;
    return {
      variableId: variable.id,
      widget,
      object,
      ...(pageId ? { pageId } : {})
    };
  }
  return null;
}
