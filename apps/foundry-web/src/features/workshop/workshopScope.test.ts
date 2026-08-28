// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
import { describe, expect, it } from "vitest";
import { WORKSHOP_RESOURCE_TYPE, normalizeWorkshopDraftPayload } from "#shared/workshop";
import type { ActionType } from "../../shared/types";
import { createProjectNewResourceSelection } from "../files/model/filesProjectModel";
import type { ObjectSetVariable, PlacedWidget, WorkshopDraftRecord } from "./workshopTypes";
import { workshopBindingFromSelection } from "./model";
import { mergeWorkshopDraftRecords, workshopDraftFingerprint } from "./model/draftModel";
import { dataConnectionTrainingWorkshopSources } from "./workshopConfig";
import { buildWorkshopAppScope } from "./workshopScope";

describe("Workshop app scope", () => {
  it("keeps action object types first while preserving placed local variables", () => {
    const scope = buildWorkshopAppScope({
      actionsById: new Map([[supportAction.id, supportAction]]),
      objectVariables: [
        savedVariable("sales", "Sales"),
        savedVariable("support-active", "SupportRequest"),
        actionOutputVariable("support-output", "SupportRequest", "form-1")
      ],
      placedWidgets: [
        { id: "form-1", kind: "actionForm", sectionId: "left", actionId: supportAction.id, variableId: "sales", outputVariableId: "support-output" },
        { id: "detail-1", kind: "objectDetail", sectionId: "right", variableId: "sales" }
      ]
    });

    expect(scope.objectTypeIds).toEqual(["SupportRequest", "Sales"]);
    expect(scope.objectVariables.map((variable) => variable.id)).toEqual(["sales", "support-active", "support-output"]);
  });

  it("does not surface unused local variables just because an action is present", () => {
    const scope = buildWorkshopAppScope({
      actionsById: new Map([[supportAction.id, supportAction]]),
      objectVariables: [
        savedVariable("sales", "Sales"),
        actionOutputVariable("support-output", "SupportRequest", "form-1")
      ],
      placedWidgets: [
        { id: "form-1", kind: "actionForm", sectionId: "left", actionId: supportAction.id, outputVariableId: "support-output" }
      ]
    });

    expect(scope.objectTypeIds).toEqual(["SupportRequest"]);
    expect(scope.objectVariables.map((variable) => variable.id)).toEqual(["support-output"]);
  });

  it("keeps button group action outputs available to downstream widgets", () => {
    const scope = buildWorkshopAppScope({
      actionsById: new Map([[supportAction.id, supportAction]]),
      objectVariables: [
        actionOutputVariable("button-output", "SupportRequest", "button-1")
      ],
      placedWidgets: [
        { id: "button-1", kind: "buttonGroup", sectionId: "left", actionId: supportAction.id, outputVariableId: "button-output" },
        { id: "result-list", kind: "objectList", sectionId: "left", variableId: "button-output" }
      ]
    });

    expect(scope.objectTypeIds).toEqual(["SupportRequest"]);
    expect(scope.objectVariables.map((variable) => variable.id)).toEqual(["button-output"]);
  });

  it("uses placed widget variables for data-only pages", () => {
    const scope = buildWorkshopAppScope({
      actionsById: new Map(),
      objectVariables: [
        savedVariable("sales", "Sales"),
        savedVariable("support-active", "SupportRequest")
      ],
      placedWidgets: [
        { id: "table-1", kind: "objectTable", sectionId: "main", variableId: "sales" }
      ]
    });

    expect(scope.objectTypeIds).toEqual(["Sales"]);
    expect(scope.objectVariables.map((variable) => variable.id)).toEqual(["sales"]);
  });

  it("keeps object list active object variables in app scope", () => {
    const scope = buildWorkshopAppScope({
      actionsById: new Map(),
      objectVariables: [
        savedVariable("sales", "Sales"),
        activeObjectVariable("sales-active", "Sales", "list-1")
      ],
      placedWidgets: [
        { id: "list-1", kind: "objectList", sectionId: "main", variableId: "sales", activeVariableId: "sales-active" },
        { id: "detail-1", kind: "objectDetail", sectionId: "main", variableId: "sales-active" }
      ]
    });

    expect(scope.objectTypeIds).toEqual(["Sales"]);
    expect(scope.objectVariables.map((variable) => variable.id)).toEqual(["sales", "sales-active"]);
  });

  it("builds large app scopes without quadratic producer lookups", () => {
    const itemCount = 30_000;
    const placedWidgets = Array.from({ length: itemCount }, (_, index) => ({
      id: `widget-${index}`,
      kind: "objectList" as const,
      sectionId: "main",
      variableId: `variable-${index}`
    }));
    const objectVariables = Array.from({ length: itemCount }, (_, index) =>
      actionOutputVariable(`variable-${index}`, "LargeObjectType", `widget-${index}`)
    );
    const startedAt = performance.now();

    const scope = buildWorkshopAppScope({
      actionsById: new Map(),
      objectVariables,
      placedWidgets
    });

    expect(scope.objectVariables).toHaveLength(itemCount);
    expect(scope.objectTypeIds).toEqual(["LargeObjectType"]);
    expect(performance.now() - startedAt).toBeLessThan(500);
  });

  it("binds Files-created runtime-workshop resources", () => {
    const selection = createProjectNewResourceSelection(
      {
        id: "project-one",
        kind: "project",
        name: "Project One",
        portfolio: "Manufacturing",
        role: "owner",
        lastViewed: "2026-05-31T00:00:00.000Z",
        icon: "folder-close",
        section: "workshop"
      },
      { id: WORKSHOP_RESOURCE_TYPE, category: "application" },
      {
        projectId: "project-one",
        resourceId: "resource-one",
        resourceType: WORKSHOP_RESOURCE_TYPE,
        name: "Workshop One"
      } as never
    );

    expect(workshopBindingFromSelection(selection)).toEqual({
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: WORKSHOP_RESOURCE_TYPE,
      resourceName: "Workshop One"
    });
  });

  it("keeps Data Connection training sources as draft-tracked Workshop inputs", () => {
    expect(dataConnectionTrainingWorkshopSources.map((source) => source.name)).toEqual([
      "Data Connection Training - Postgres (bthomas)",
      "Data Connection Training - REST API (bthomas)",
      "Data Connection Training - S3 (bthomas)"
    ]);
    expect(dataConnectionTrainingWorkshopSources[0]?.connectionDetails).toEqual(expect.arrayContaining([
      "database.sandbox.training.palantir.com",
      "Port 5432"
    ]));
    expect(dataConnectionTrainingWorkshopSources.flatMap((source) => source.outputMappings ?? [])).toEqual(expect.arrayContaining([
      "plants_raw",
      "plants",
      "plant_downtime_new_raw"
    ]));

    const baseDraft = {
      title: "Training app",
      projectId: "project-one",
      purpose: "",
      canvasSections: [{ id: "left" }],
      objectVariables: [],
      placedWidgets: [],
      layoutDirection: "columns" as const,
      hideDividers: false
    };

    const withPostgres = workshopDraftFingerprint({
      ...baseDraft,
      dataSources: dataConnectionTrainingWorkshopSources.slice(0, 1)
    });
    const withAllSources = workshopDraftFingerprint({
      ...baseDraft,
      dataSources: dataConnectionTrainingWorkshopSources
    });
    const withHiddenHeader = workshopDraftFingerprint({
      ...baseDraft,
      canvasSections: [{ id: "left", hideHeader: true }],
      dataSources: dataConnectionTrainingWorkshopSources.slice(0, 1)
    });

    expect(withPostgres).not.toBe(withAllSources);
    expect(withPostgres).not.toBe(withHiddenHeader);
  });

  it("preserves canonical section styling and widget configuration through draft normalization", () => {
    const draft = normalizeWorkshopDraftPayload({
      schemaVersion: 1,
      id: "header-test",
      name: "Header test",
      description: "",
      variables: [{
        id: "question:value",
        name: "Question value",
        type: { kind: "string" },
        definition: { kind: "widget_output", widgetId: "question", outputId: "value" }
      }],
      widgets: [{
        id: "question",
        kind: "textInput",
        name: "Question",
        inputs: {},
        outputs: { value: { variableId: "question:value" } },
        configuration: {
          placeholder: "Ask a question",
          multiline: true,
          submitOnEnter: true
        }
      }, {
        id: "buttons",
        kind: "buttonGroup",
        name: "Buttons",
        inputs: {}, outputs: {}, configuration: {}
      }],
      layout: {
        pages: [{
          id: "main",
          title: "Main",
          externalId: "main",
          root: {
            id: "left",
            kind: "section",
            title: "Search",
            style: { hideHeader: true },
            content: { id: "left:content", kind: "container", direction: "columns", children: [] }
          }
        }],
        overlays: []
      },
      events: [],
      settings: {
        defaultPageId: "main",
        routing: { enabled: true, preservePage: true },
        stateSaving: { enabled: false, preservePage: true }
      }
    });

    expect(draft.layout.pages[0]?.root).toMatchObject({
      id: "left",
      kind: "section",
      title: "Search",
      style: { hideHeader: true }
    });
    expect(draft.widgets[0]).toMatchObject({
      id: "question",
      kind: "textInput",
      configuration: { placeholder: "Ask a question", multiline: true, submitOnEnter: true }
    });
    expect(draft.widgets[1]).toMatchObject({ id: "buttons", kind: "buttonGroup" });
  });

  it("preserves canonical multi-page navigation and page-scoped layout roots", () => {
    const draft = normalizeWorkshopDraftPayload({
      schemaVersion: 1,
      id: "maritime",
      name: "Maritime decision center",
      description: "Six coordinated operating workspaces",
      variables: [],
      widgets: [],
      layout: {
        pages: [
          { id: "overview", title: "Integrated overview", externalId: "overview", root: { id: "overview-map", kind: "section", title: "Map", content: { id: "overview-map:content", kind: "container", direction: "columns", children: [] } } },
          { id: "decision", title: "Decision lab", externalId: "decision", root: { id: "decision-options", kind: "section", title: "Options", content: { id: "decision-options:content", kind: "container", direction: "columns", children: [] } } }
        ],
        overlays: []
      },
      events: [],
      settings: { defaultPageId: "overview", routing: { enabled: true, preservePage: true }, stateSaving: { enabled: false, preservePage: true } }
    }, { strict: true });

    expect(draft.layout.pages.map(({ id, title }) => ({ id, title }))).toEqual([
      { id: "overview", title: "Integrated overview" },
      { id: "decision", title: "Decision lab" }
    ]);
    expect(draft.layout.pages.map((page) => page.root.id)).toEqual(["overview-map", "decision-options"]);
  });

  it("rejects legacy page-scoped sections instead of rebuilding a projection", () => {
    expect(() => normalizeWorkshopDraftPayload({
      pages: [{ id: "overview", title: "Overview" }],
      canvasSections: [{ id: "orphan", pageId: "missing" }],
      objectVariables: [],
      placedWidgets: [],
      layoutDirection: "columns",
      hideDividers: false
    }, { strict: true })).toThrow("Legacy Workshop field canvasSections is not accepted");
  });

  it("keeps freshly saved drafts when a stale draft list arrives late", () => {
    const oldDraft = draftRecord("old-draft", "project-one", "2026-06-19T10:00:00.000Z");
    const savedDraft = draftRecord("new-draft", "project-one", "2026-06-19T10:00:03.000Z");

    const merged = mergeWorkshopDraftRecords({
      currentRecords: [savedDraft],
      fetchedRecords: [oldDraft],
      preserveUpdatedAfter: "2026-06-19T10:00:01.000Z",
      projectId: "project-one"
    });

    expect(merged.map((record) => record.draftId)).toEqual(["new-draft", "old-draft"]);
  });
});

const supportAction = action("create_support_request", "SupportRequest");

function action(id: string, primaryObjectType: string): ActionType {
  return {
    id,
    title: "Create support request",
    description: "",
    objectTypes: [primaryObjectType],
    ontology: {
      primaryObjectType,
      affectedObjectTypes: [primaryObjectType],
      effectObjectTypes: [primaryObjectType]
    },
    parameters: []
  } as unknown as ActionType;
}

function savedVariable(id: string, objectTypeId: string): ObjectSetVariable {
  return {
    id,
    objectTypeId,
    name: id,
    source: "saved_object_set",
    savedObjectSetId: `set-${id}`
  };
}

function actionOutputVariable(id: string, objectTypeId: string, producerWidgetId: string): ObjectSetVariable {
  return {
    id,
    objectTypeId,
    name: id,
    source: "action_output",
    producerWidgetId,
    defaultValue: "empty_object_set"
  };
}

function activeObjectVariable(id: string, objectTypeId: string, producerWidgetId: string): ObjectSetVariable {
  return {
    id,
    objectTypeId,
    name: id,
    source: "active_object",
    producerWidgetId,
    defaultValue: "empty_object_set"
  };
}

function draftRecord(draftId: string, projectId: string, updatedAt: string): WorkshopDraftRecord {
  return {
    draftId,
    appId: draftId,
    projectId,
    title: draftId,
    purpose: "",
    payload: {
      schemaVersion: 1,
      title: draftId,
      projectId,
      purpose: "",
      canvasSections: [],
      objectVariables: [],
      placedWidgets: [],
      layoutDirection: "columns",
      hideDividers: false
    },
    createdAt: updatedAt,
    updatedAt,
    savedBy: "test",
    version: 1
  };
}
