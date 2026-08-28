// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorkshopWidgetInstance } from "#shared/workshop";
import type { WorkshopRuntimeObject } from "../workshopTypes";
import { searchWorkshopDocuments } from "../clients/workshopClient";
import { WorkshopCanonicalStandardWidgetPreview } from "./WorkshopCanonicalStandardWidgetPreview";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";

vi.mock("../clients/workshopClient", () => ({ searchWorkshopDocuments: vi.fn() }));

vi.mock("@blueprintjs/core", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  const element = (tag: string) => ({ children, fill: _fill, icon: _icon, intent: _intent, loading: _loading, minimal: _minimal, text, ...props }: Record<string, unknown>) =>
    React.createElement(tag, props, (children ?? text) as React.ReactNode);
  return {
    Button: element("button"),
    Callout: element("div"),
    Checkbox: ({ checked: _checked, label, onChange: _onChange, ...props }: Record<string, unknown>) =>
      React.createElement("label", props, React.createElement("input", { type: "checkbox" }), label as React.ReactNode),
    HTMLTable: element("table"),
    Icon: element("span"),
    InputGroup: element("input"),
    Spinner: element("span"),
    Tag: element("span"),
    TextArea: element("textarea"),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("Workshop canonical standard widget preview", () => {
  it("publishes text values and canonical change events", () => {
    const onEvent = vi.fn();
    const onValueOutput = vi.fn();
    const container = renderPreview(widget("textInput", { multiline: true }), [], onEvent, onValueOutput);
    const textarea = container.querySelector("textarea")!;

    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
      setter?.call(textarea, "family query");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(onValueOutput).toHaveBeenCalledWith("value", "family query");
    expect(onEvent).toHaveBeenCalledWith("change");
  });

  it("renders governed numeric records as an interactive chart instead of a kind placeholder", () => {
    const container = renderPreview(widget("chartXY", { valueProperty: "score" }), [record("one", 2), record("two", 5)], vi.fn(), vi.fn());

    expect(container.textContent).toContain("Standard widget");
    expect(container.textContent).toContain("score");
    expect(container.querySelectorAll(".workshop-chart-preview > span")).toHaveLength(2);
  });

  it("runs governed document search and publishes canonical result objects", async () => {
    vi.mocked(searchWorkshopDocuments).mockResolvedValue({
      ok: true,
      kind: "workshop_document_search",
      generatedAt: "2026-01-01T00:00:00.000Z",
      query: "policy",
      limit: 10,
      retrieval: "vector",
      embedding: { status: "embedded" },
      results: [{
        id: "chunk-1",
        sourceId: "policy-1",
        pageNumber: 3,
        heading: "Admissions policy",
        text: "Policy evidence",
        highlights: ["Policy"],
        score: 0.92,
        source: { id: "policy-1", title: "Policy", fileName: "policy.pdf" },
      }],
    });
    const onObjectOutput = vi.fn();
    const container = renderPreview(widget("documentSearch", { defaultQuery: "policy" }), [], vi.fn(), vi.fn(), onObjectOutput, true);

    await act(async () => Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Search")!.click());

    expect(searchWorkshopDocuments).toHaveBeenCalledWith(expect.objectContaining({ request: expect.objectContaining({ query: "policy" }) }));
    expect(onObjectOutput).toHaveBeenCalledWith("results", [expect.objectContaining({ id: "chunk-1", objectTypeId: "WorkshopDocumentSearchResult" })]);
  });
});

function renderPreview(
  configuredWidget: WorkshopWidgetInstance,
  records: WorkshopRuntimeObject[],
  onEvent: (eventId: string) => void,
  onValueOutput: (portId: string, value: unknown) => void,
  onObjectOutput: (portId: string, records: WorkshopRuntimeObject[]) => void = () => undefined,
  withBinding = false,
): HTMLDivElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push({ container, root });
  act(() => root.render(
    <I18nProvider value={createI18n("en-US")}>
      <WorkshopCanonicalStandardWidgetPreview
        binding={withBinding ? { projectId: "project", resourceId: "resource", resourceType: "runtime-workshop" } : null}
        inputValue=""
        onEvent={onEvent}
        onObjectOutput={onObjectOutput}
        onValueOutput={onValueOutput}
        projectId="project"
        records={records}
        widget={configuredWidget}
      />
    </I18nProvider>
  ));
  return container;
}

function widget(kind: WorkshopWidgetInstance["kind"], configuration: Record<string, unknown>): WorkshopWidgetInstance {
  return { id: "standard", kind, name: "Standard widget", inputs: {}, outputs: {}, configuration };
}

function record(id: string, score: number): WorkshopRuntimeObject {
  return { id, objectTypeId: "Example", title: id, properties: { score: String(score) }, createdAt: "2026-01-01T00:00:00.000Z" };
}
