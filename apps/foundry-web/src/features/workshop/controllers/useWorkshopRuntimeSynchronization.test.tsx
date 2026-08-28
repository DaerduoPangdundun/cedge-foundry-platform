// @vitest-environment happy-dom

import { act, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlatformSavedObjectSetResponse } from "#shared/objects";
import type { WorkshopResourceBinding } from "../model";
import type {
  ObjectSetVariable,
  WorkshopOutputObjectSets,
  WorkshopRuntimeObjectSetMetadata
} from "../workshopTypes";
import { useWorkshopRuntimeSynchronization } from "./useWorkshopRuntimeSynchronization";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const clientMocks = vi.hoisted(() => ({
  loadWorkshopSavedObjectSet: vi.fn(),
  loadWorkshopValidatedDraftObjectType: vi.fn()
}));

vi.mock("../clients/workshopClient", () => ({
  loadWorkshopSavedObjectSet: clientMocks.loadWorkshopSavedObjectSet,
  loadWorkshopValidatedDraftObjectType: clientMocks.loadWorkshopValidatedDraftObjectType
}));

const roots: Array<{ container: HTMLDivElement; root: Root }> = [];
const savedVariable: ObjectSetVariable = {
  id: "var-vessels",
  name: "Vessels",
  objectTypeId: "Vessel",
  source: "saved_object_set",
  savedObjectSetId: "set-vessels"
};

afterEach(() => {
  for (const { container, root } of roots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  vi.clearAllMocks();
});

describe("useWorkshopRuntimeSynchronization", () => {
  it("hydrates once across unrelated renders even when caller identities change", async () => {
    clientMocks.loadWorkshopSavedObjectSet.mockResolvedValue(savedResponse());
    const container = document.createElement("div");
    const root = createRoot(container);
    document.body.append(container);
    roots.push({ container, root });

    act(() => root.render(<SynchronizationHarness />));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.querySelector("[data-records]")?.textContent).toBe("vessel-one");
    expect(clientMocks.loadWorkshopSavedObjectSet).toHaveBeenCalledTimes(1);

    const rerender = container.querySelector("button");
    expect(rerender).not.toBeNull();
    act(() => rerender!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await Promise.resolve();

    expect(container.querySelector("[data-tick]")?.textContent).toBe("1");
    expect(container.querySelector("[data-records]")?.textContent).toBe("vessel-one");
    expect(clientMocks.loadWorkshopSavedObjectSet).toHaveBeenCalledTimes(1);
  });

  it("hydrates validated draft variables without creating a saved ObjectSet", async () => {
    clientMocks.loadWorkshopValidatedDraftObjectType.mockResolvedValue({
      ok: true,
      kind: "object_query",
      generatedAt: "2026-08-09T00:00:00.000Z",
      objectTypeId: "SchoolFamilyProfile",
      total: 1,
      items: [{
        objectTypeId: "SchoolFamilyProfile",
        objectId: "family-one",
        displayName: "Wong family",
        properties: { synthetic: true }
      }],
      page: { limit: 100, nextCursor: null }
    });
    const variable: ObjectSetVariable = {
      id: "draft-families",
      name: "Families",
      objectTypeId: "SchoolFamilyProfile",
      source: "validated_draft"
    };
    const container = document.createElement("div");
    const root = createRoot(container);
    document.body.append(container);
    roots.push({ container, root });

    act(() => root.render(<SynchronizationHarness initialVariables={[variable]} />));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.querySelector("[data-records]")?.textContent).toBe("family-one");
    expect(clientMocks.loadWorkshopValidatedDraftObjectType).toHaveBeenCalledWith(expect.objectContaining({
      objectTypeId: "SchoolFamilyProfile",
      projectId: "project-one"
    }));
    expect(clientMocks.loadWorkshopSavedObjectSet).not.toHaveBeenCalled();
  });
});

function SynchronizationHarness({ initialVariables = [savedVariable] }: { initialVariables?: ObjectSetVariable[] }) {
  const [tick, setTick] = useState(0);
  const [objectVariables, setObjectVariables] = useState<ObjectSetVariable[]>(initialVariables);
  const [outputObjectSets, setOutputObjectSets] = useState<WorkshopOutputObjectSets>({});
  const [, setMetadata] = useState<WorkshopRuntimeObjectSetMetadata>({});
  const [, setActiveSelections] = useState<Record<string, string>>({});
  const [, setActivePageId] = useState("page-one");
  const [, setEditingVariableId] = useState<string | null>(null);
  const focusRef = useRef<string | null>(null);

  useWorkshopRuntimeSynchronization({
    activeDraftBinding: null,
    activeWorkshopBinding: {
      projectId: "project-one",
      resourceId: "workshop-one",
      resourceType: "runtime-workshop"
    } satisfies WorkshopResourceBinding,
    bindMissingSavedObjectSets: async (variables) => variables,
    canvasSections: [],
    editingObjectSetVariableId: null,
    externalObjectFocus: null,
    externalObjectFocusAppliedRef: focusRef,
    isCurrentWorkshopScope: () => true,
    objectVariables,
    outputObjectSets,
    placedWidgets: [],
    setActiveObjectSelections: setActiveSelections,
    setActivePageId,
    setEditingObjectSetVariableId: setEditingVariableId,
    setObjectVariables,
    setOutputObjectSets,
    setRuntimeObjectSetMetadata: setMetadata
  });

  return (
    <>
      <button onClick={() => setTick((current) => current + 1)}>rerender</button>
      <span data-tick>{tick}</span>
      <span data-records>{Object.values(outputObjectSets).flat().map((item) => item.id).join(",")}</span>
    </>
  );
}

function savedResponse(): PlatformSavedObjectSetResponse {
  const savedAt = "2026-07-30T00:00:00.000Z";
  return {
    ok: true,
    kind: "saved_object_set",
    generatedAt: savedAt,
    objectSet: {
      objectSetId: "set-vessels",
      sourceObjectSetId: "set-vessels",
      name: "Vessels",
      query: { objectTypeId: "Vessel" },
      objectTypeId: "Vessel",
      total: 1,
      objectIds: ["vessel-one"],
      membershipVersion: "membership-one",
      savedAt,
      updatedAt: savedAt
    },
    records: [{
      objectTypeId: "Vessel",
      objectId: "vessel-one",
      displayName: "Vessel One",
      properties: {}
    }]
  };
}
