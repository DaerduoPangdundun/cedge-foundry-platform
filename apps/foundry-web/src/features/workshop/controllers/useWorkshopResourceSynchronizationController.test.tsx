// @vitest-environment happy-dom

import { act, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { useWorkshopResourceSynchronizationController } from "./useWorkshopResourceSynchronizationController";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const clientMocks = vi.hoisted(() => ({
  loadWorkshopBindings: vi.fn(),
  loadWorkshopDraft: vi.fn(),
  loadWorkshopDraftRecords: vi.fn(),
  loadWorkshopPublishApprovals: vi.fn(),
  loadWorkshopPublishedApps: vi.fn()
}));
vi.mock("../clients/workshopClient", () => clientMocks);

const roots: Array<{ container: HTMLDivElement; root: Root }> = [];
afterEach(() => {
  roots.splice(0).forEach(({ container, root }) => {
    act(() => root.unmount());
    container.remove();
  });
  vi.clearAllMocks();
});

describe("useWorkshopResourceSynchronizationController", () => {
  it("clears stale scope without issuing project requests when no project is available", () => {
    const state = synchronizationState();
    const container = document.createElement("div");
    const root = createRoot(container);
    roots.push({ container, root });
    act(() => root.render(<Harness state={state} />));

    expect(clientMocks.loadWorkshopBindings).not.toHaveBeenCalled();
    expect(clientMocks.loadWorkshopDraftRecords).not.toHaveBeenCalled();
    expect(clientMocks.loadWorkshopPublishedApps).not.toHaveBeenCalled();
    const activeDraftUpdater = state.setActiveDraftId.mock.calls[0]?.[0] as (current: string) => string;
    expect(activeDraftUpdater("stale-draft")).toBe("");
    expect(state.setWorkshopResourceBinding).toHaveBeenCalledWith(null);
  });
});

function Harness({ state }: { state: ReturnType<typeof synchronizationState> }) {
  const draftRecordsRef = useRef([]);
  const fingerprintRef = useRef<string | null>(null);
  const resetKeyRef = useRef<string | null>(null);
  useWorkshopResourceSynchronizationController({
    activeDraftBinding: null,
    activeDraftId: "stale-draft",
    activeProjectId: "",
    activeWorkshopBinding: null,
    currentDraftFingerprint: "",
    defaultPages: [{ id: "main", title: "Main" }],
    defaultProjectId: "",
    draftRecordsRef,
    i18n: createI18n("en-US"),
    isCurrentWorkshopScope: () => false,
    publishApproval: null,
    reconcileGeneratedObjectVariables: (widgets, variables) => ({
      changed: false,
      widgets,
      variables
    }),
    saveStatus: "local",
    savedDraftFingerprintRef: fingerprintRef,
    selectedWorkshopBinding: null,
    selectedWorkshopProjectId: "",
    selectedWorkshopResourceId: "",
    selectedWorkshopResourceName: "",
    sharedPublishedRouteTarget: null,
    state: state as never,
    workshopScopeResetKeyRef: resetKeyRef
  });
  return null;
}

function synchronizationState() {
  return {
    setActionFormValues: vi.fn(), setActionSubmitStatus: vi.fn(), setActiveDraftId: vi.fn(),
    setActiveObjectSelections: vi.fn(), setActivePageId: vi.fn(), setActivePanel: vi.fn(),
    setActiveVariableId: vi.fn(), setAppTitle: vi.fn(), setCanvasSections: vi.fn(),
    setDataSources: vi.fn(), setDraftRecords: vi.fn(), setEditingObjectSetVariableId: vi.fn(),
    setHideDividers: vi.fn(), setLastSavedAt: vi.fn(), setLayoutDirection: vi.fn(),
    setObjectVariables: vi.fn(), setOutputObjectSets: vi.fn(), setPages: vi.fn(),
    setPlacedWidgets: vi.fn(), setPreviewMode: vi.fn(), setProjectId: vi.fn(),
    setPublishApproval: vi.fn(), setPublishApprovalRequired: vi.fn(), setPublishValidation: vi.fn(),
    setPublishedApps: vi.fn(), setPurpose: vi.fn(), setSaveStatus: vi.fn(),
    setSelectedSectionId: vi.fn(), setSelectedWidgetId: vi.fn(), setSelectedWidgetInstanceId: vi.fn(),
    setWorkshopBindings: vi.fn(), setWorkshopMode: vi.fn(), setWorkshopResourceBinding: vi.fn()
  };
}
