// @vitest-environment happy-dom

import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import type { ObjectType } from "../../../shared/types";
import type { WorkshopResourceBinding } from "../model";
import type { ObjectSetVariable, PlacedWidget } from "../workshopTypes";
import { useWorkshopObjectSetController } from "./useWorkshopObjectSetController";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const clientMocks = vi.hoisted(() => ({ saveWorkshopObjectSet: vi.fn() }));
vi.mock("../clients/workshopClient", () => ({
  saveWorkshopObjectSet: clientMocks.saveWorkshopObjectSet
}));

const roots: Array<{ container: HTMLDivElement; root: Root }> = [];
let controller: ReturnType<typeof useWorkshopObjectSetController> | undefined;

afterEach(() => {
  roots.splice(0).forEach(({ container, root }) => {
    act(() => root.unmount());
    container.remove();
  });
  controller = undefined;
  vi.clearAllMocks();
});

describe("useWorkshopObjectSetController", () => {
  it("fails closed when a saved ObjectSet response no longer belongs to the active scope", async () => {
    clientMocks.saveWorkshopObjectSet.mockResolvedValue({ objectSet: { objectSetId: "set-one" } });
    mountController({ currentScope: false });

    await expect(controller!.saveObjectSetForObjectType(objectType)).resolves.toBeUndefined();
    expect(clientMocks.saveWorkshopObjectSet).toHaveBeenCalledWith(expect.objectContaining({ binding }));
  });

  it("keeps referenced variables and deletes only unreferenced variables", () => {
    mountController({ placedWidgets: [{
      id: "table-one",
      kind: "objectTable",
      sectionId: "left",
      variableId: "var-vessel"
    }] });
    act(() => controller!.deleteEditingObjectSetVariable());
    expect(document.querySelector("[data-variables]")?.textContent).toBe("var-vessel");

    mountController({ placedWidgets: [] });
    act(() => controller!.deleteEditingObjectSetVariable());
    expect(document.querySelectorAll("[data-variables]")[1]?.textContent).toBe("");
  });
});

function mountController({
  currentScope = true,
  placedWidgets = []
}: {
  currentScope?: boolean;
  placedWidgets?: PlacedWidget[];
}): void {
  const container = document.createElement("div");
  const root = createRoot(container);
  document.body.append(container);
  roots.push({ container, root });
  act(() => root.render(<Harness currentScope={currentScope} placedWidgets={placedWidgets} />));
}

function Harness({ currentScope, placedWidgets }: { currentScope: boolean; placedWidgets: PlacedWidget[] }) {
  const [variables, setVariables] = useState<ObjectSetVariable[]>([variable]);
  const [activeVariableId, setActiveVariableId] = useState<string | null>(variable.id);
  const [editingVariableId, setEditingVariableId] = useState<string | null>(variable.id);
  controller = useWorkshopObjectSetController({
    activeVariableId,
    activeWorkshopBinding: binding,
    editingObjectSetVariableId: editingVariableId,
    i18n: createI18n("en-US"),
    isCurrentWorkshopScope: () => currentScope,
    objectTypes: [objectType],
    objectVariables: variables,
    placedWidgets,
    setActiveVariableId,
    setEditingObjectSetVariableId: setEditingVariableId,
    setObjectVariables: setVariables
  });
  return <span data-variables>{variables.map(({ id }) => id).join(",")}</span>;
}

const binding: WorkshopResourceBinding = {
  projectId: "project-one",
  resourceId: "workshop-one",
  resourceType: "runtime-workshop"
};
const objectType = { id: "Vessel", name: "Vessel" } as ObjectType;
const variable: ObjectSetVariable = {
  id: "var-vessel",
  name: "Vessels",
  objectTypeId: "Vessel",
  source: "saved_object_set"
};
