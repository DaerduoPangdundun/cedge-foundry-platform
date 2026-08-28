// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ActionType } from "../../../shared/types";
import type { WorkshopResourceBinding } from "../model";
import type { ObjectSetVariable, PlacedWidget } from "../workshopTypes";
import { useWorkshopActionFormController } from "./useWorkshopActionFormController";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const clientMocks = vi.hoisted(() => ({
  runWorkshopWidget: vi.fn()
}));

vi.mock("../clients/workshopClient", () => ({
  runWorkshopWidget: clientMocks.runWorkshopWidget
}));

const roots: Array<{ container: HTMLDivElement; root: Root }> = [];
let controller: ReturnType<typeof useWorkshopActionFormController> | undefined;

afterEach(() => {
  for (const { container, root } of roots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  controller = undefined;
  vi.clearAllMocks();
});

describe("useWorkshopActionFormController", () => {
  it("runs the configured success event only after a governed Action succeeds", async () => {
    const onActionSuccess = vi.fn();
    clientMocks.runWorkshopWidget.mockResolvedValue({
      runtimeObject: {
        id: "proposal-one",
        objectTypeId: "VesselMovementEvent",
        title: "Proposal one",
        properties: {},
        createdAt: "2026-07-30T00:00:00.000Z"
      },
      logicRun: null,
      proposal: null
    });
    mountController(onActionSuccess);

    await act(async () => {
      await controller?.submitActionForm(widget, action, {});
    });

    expect(clientMocks.runWorkshopWidget).toHaveBeenCalledWith(expect.objectContaining({
      actionId: action.id,
      widgetId: widget.id
    }));
    expect(onActionSuccess).toHaveBeenCalledOnce();
    expect(onActionSuccess).toHaveBeenCalledWith(widget);
  });

  it("does not run the success event when the governed Action fails", async () => {
    const onActionSuccess = vi.fn();
    clientMocks.runWorkshopWidget.mockRejectedValue(new Error("rejected"));
    mountController(onActionSuccess);

    await act(async () => {
      await controller?.submitActionForm(widget, action, {});
    });

    expect(onActionSuccess).not.toHaveBeenCalled();
  });
});

const widget: PlacedWidget = {
  id: "action-form-one",
  kind: "actionForm",
  sectionId: "main",
  actionId: "propose-review",
  outputVariableId: "proposal-output",
  actionFormSuccessPageId: "complete"
};

const outputVariable: ObjectSetVariable = {
  id: "proposal-output",
  name: "Proposal output",
  objectTypeId: "VesselMovementEvent"
};

const action = {
  id: "propose-review",
  ontology: { primaryObjectType: "VesselMovementEvent" },
  parameters: []
} as unknown as ActionType;

const binding: WorkshopResourceBinding = {
  projectId: "project-one",
  resourceId: "workshop-one",
  resourceType: "runtime-workshop"
};

function mountController(onActionSuccess: (widget: PlacedWidget) => void) {
  const container = document.createElement("div");
  const root = createRoot(container);
  document.body.append(container);
  roots.push({ container, root });
  act(() => root.render(<Harness onActionSuccess={onActionSuccess} />));
}

function Harness({ onActionSuccess }: { onActionSuccess: (widget: PlacedWidget) => void }) {
  controller = useWorkshopActionFormController({
    activeDraftBinding: binding,
    activeDraftId: "draft-one",
    activeProjectId: "project-one",
    activeWorkshopBinding: binding,
    isCurrentWorkshopScope: () => true,
    objectVariables: [outputVariable],
    onActionSuccess,
    onSelect: vi.fn(),
    placedWidgets: [widget],
    reconcileGeneratedObjectVariables: (widgets, variables) => ({
      changed: false,
      variables,
      widgets
    }),
    setActionFormValues: vi.fn(),
    setActionSubmitStatus: vi.fn(),
    setActiveVariableId: vi.fn(),
    setObjectVariables: vi.fn(),
    setOutputObjectSets: vi.fn(),
    setPlacedWidgets: vi.fn()
  });
  return null;
}
