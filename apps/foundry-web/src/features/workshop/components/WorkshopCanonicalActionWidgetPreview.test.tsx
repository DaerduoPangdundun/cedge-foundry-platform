// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorkshopWidgetInstance } from "#shared/workshop";
import type { ActionType } from "../../../shared/types";
import { runWorkshopWidget } from "../clients/workshopClient";
import type { WorkshopRuntimeObject } from "../workshopTypes";
import { WorkshopCanonicalActionWidgetPreview } from "./WorkshopCanonicalActionWidgetPreview";

vi.mock("../clients/workshopClient", () => ({ runWorkshopWidget: vi.fn() }));
vi.mock("@blueprintjs/core", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  const element = (tag: string) => ({ children, fill: _fill, icon: _icon, intent: _intent, loading: _loading, minimal: _minimal, text, ...props }: Record<string, unknown>) =>
    React.createElement(tag, props, (children ?? text) as React.ReactNode);
  return {
    Button: element("button"),
    Callout: element("div"),
    FormGroup: element("label"),
    HTMLSelect: element("select"),
    InputGroup: element("input"),
    Spinner: element("span"),
    Tag: element("span"),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  vi.clearAllMocks();
  for (const { container, root } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("Workshop canonical Action widget preview", () => {
  it("submits through the governed Workshop run route and publishes the affected object", async () => {
    const runtimeObject = { id: "proposal", objectTypeId: "Proposal", title: "Proposal", properties: {}, createdAt: "2026-01-01T00:00:00.000Z" };
    vi.mocked(runWorkshopWidget).mockResolvedValue({ runtimeObject } as Awaited<ReturnType<typeof runWorkshopWidget>>);
    const onEvent = vi.fn();
    const onObjectOutput = vi.fn();
    const container = renderAction(onEvent, onObjectOutput);

    await act(async () => container.querySelector<HTMLButtonElement>(".workshop-button-group-primary")!.click());

    expect(runWorkshopWidget).toHaveBeenCalledWith(expect.objectContaining({
      actionId: "action-1",
      draftId: "draft-1",
      widgetId: "action-widget",
    }));
    expect(onObjectOutput).toHaveBeenCalledWith("affected_objects", [runtimeObject]);
    expect(onEvent.mock.calls.map(([eventId]) => eventId)).toEqual(["click", "action_success"]);
  });
});

function renderAction(onEvent: (eventId: string) => void, onObjectOutput: (portId: string, records: WorkshopRuntimeObject[]) => void): HTMLDivElement {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push({ container, root });
  const widget: WorkshopWidgetInstance = {
    id: "action-widget",
    kind: "buttonGroup",
    name: "Run action",
    inputs: {},
    outputs: {},
    configuration: { actionTypeId: "action-1" },
  };
  const action = { id: "action-1", title: "Create proposal", riskLevel: "low", parameters: [] } as unknown as ActionType;
  act(() => root.render(<WorkshopCanonicalActionWidgetPreview
    actionTypes={[action]}
    binding={{ projectId: "project", resourceId: "resource", resourceType: "runtime-workshop" }}
    draftId="draft-1"
    onEvent={onEvent}
    onObjectOutput={onObjectOutput}
    records={[]}
    widget={widget}
  />));
  return container;
}
