import { describe, expect, it } from "vitest";
import { WORKSHOP_WIDGET_MANIFESTS, type WorkshopDraftPayload } from "#shared/workshop";
import { appendCanonicalWidget } from "./workshopCanonicalWidgetMutations";

describe("canonical Workshop widget mutations", () => {
  it("retains earlier unsaved widgets across consecutive additions", () => {
    const textInput = manifest("textInput");
    const actionForm = manifest("actionForm");
    const first = appendCanonicalWidget(moduleFixture(), textInput, "page-a");
    const second = appendCanonicalWidget(first.module, actionForm, "page-a");

    expect(second.module.widgets.map((widget) => widget.kind)).toEqual(["textInput", "actionForm"]);
    expect(second.module.widgets).toHaveLength(2);
    expect(second.module.layout.pages[0]?.root).toMatchObject({
      kind: "container",
      children: [
        { kind: "widget", widgetId: first.widgetId },
        { kind: "widget", widgetId: second.widgetId },
      ],
    });
  });

  it("places a new widget on the page currently being edited", () => {
    const addition = appendCanonicalWidget(moduleFixture(), manifest("metricCard"), "page-b");

    expect(addition.module.layout.pages[0]?.root).toMatchObject({ kind: "container", children: [] });
    expect(addition.module.layout.pages[1]?.root).toMatchObject({
      kind: "container",
      children: [{ kind: "widget", widgetId: addition.widgetId }],
    });
  });
});

function manifest(kind: string) {
  const value = WORKSHOP_WIDGET_MANIFESTS.find((candidate) => candidate.kind === kind);
  if (!value) throw new Error(`Missing Workshop manifest: ${kind}`);
  return value;
}

function moduleFixture(): WorkshopDraftPayload {
  return {
    schemaVersion: 1,
    id: "test-module",
    name: "Test module",
    description: "",
    variables: [],
    widgets: [],
    layout: {
      pages: [
        {
          id: "page-a",
          title: "Page A",
          externalId: "page-a",
          root: { id: "page-a:root", kind: "container", direction: "columns", children: [] },
        },
        {
          id: "page-b",
          title: "Page B",
          externalId: "page-b",
          root: { id: "page-b:root", kind: "container", direction: "columns", children: [] },
        },
      ],
      overlays: [],
    },
    events: [],
    settings: {
      defaultPageId: "page-a",
      routing: { enabled: true, preservePage: true },
      stateSaving: { enabled: false, preservePage: true },
      theme: "system",
    },
  };
}
