// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act, createElement, type ChangeEventHandler, type ReactNode } from "react";
import type { DataConnectionSourcePreviewResponse } from "#shared/data-connection";
import { createI18n } from "../../../../i18n";
import { SourceLiveExploreSource } from "./SourceLiveExploreSource";
import type { SourceExploreResource } from "../../domain/dataConnectionModel";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", () => ({
  Button: ({
    children,
    disabled,
    onClick,
    text,
    title,
    type = "button"
  }: {
    children?: ReactNode;
    disabled?: boolean;
    onClick?: () => void;
    text?: ReactNode;
    title?: string;
    type?: "button" | "submit" | "reset";
  }) => createElement("button", { disabled, onClick, title, type }, text ?? children),
  HTMLTable: ({ children }: { children?: ReactNode }) => createElement("table", null, children),
  Icon: ({ icon }: { icon: string }) => createElement("span", { "data-icon": icon }),
  InputGroup: ({ onChange, placeholder, value }: { onChange?: ChangeEventHandler<HTMLInputElement>; placeholder?: string; value?: string }) =>
    createElement("input", { onChange, placeholder, value }),
  ProgressBar: () => createElement("div", { role: "progressbar" }),
  Tag: ({ children }: { children?: ReactNode }) => createElement("span", null, children)
}));

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root) {
    act(() => root?.unmount());
  }
  container?.remove();
  root = null;
  container = null;
});

describe("SourceLiveExploreSource", () => {
  it("runs the matched governed sync contract from the primary action", () => {
    const resource: SourceExploreResource = {
      id: "tracker:4322",
      name: "Requirements",
      path: "DPT / Requirements",
      size: "12 rows",
      lastUpdated: "Jun 13, 2026, 6:00 PM",
      kind: "table",
      objectRef: "tracker:4322"
    };
    const runSelectedResourceSyncs = vi.fn();
    const openPlanner = vi.fn();

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root?.render(
        <SourceLiveExploreSource
          i18n={createI18n("en-US")}
          onOpenPlanner={openPlanner}
          onPlanWriteBack={vi.fn()}
          onPreviewResource={vi.fn()}
          onSaveResource={vi.fn()}
          previewResource={null}
          previewResourceId={null}
          resourceFilter=""
          resourceDiscoveryFailed={false}
          resourceDiscoveryLoading={false}
          resourcePreview={null}
          resourcePreviewFailed={false}
          resourcePreviewLoading={false}
          saveResourceDisabled={false}
          saveResourceFailedIds={new Set()}
          savedResourceIds={new Set()}
          selectedResourceIds={new Set([resource.id])}
          selectedResources={[resource]}
          selectedSyncContracts={[{
            id: "sync-codebeamer-tracker-items",
            name: "Codebeamer tracker items",
            target: "ontology/codebeamer"
          }]}
          selectedSyncRunSummary={null}
          setResourceFilter={vi.fn()}
          setSyncPaneOpen={vi.fn()}
          savingResourceIds={new Set()}
          sourceRoot="root"
          syncCreationRunning={false}
          syncPaneOpen
          syncPaneResources={[resource]}
          syncRunFailed={false}
          runSelectedResourceSyncs={runSelectedResourceSyncs}
          toggleResource={vi.fn()}
          visibleResources={[resource]}
          writebackAvailable={false}
        />
      );
    });

    const addSyncButton = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Run sync now");
    act(() => {
      addSyncButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(runSelectedResourceSyncs).toHaveBeenCalledOnce();
    expect(openPlanner).not.toHaveBeenCalled();
    expect(container.textContent).toContain("sync-codebeamer-tracker-items");
    expect(container.textContent).toContain("ontology/codebeamer");
    expect(container.textContent).not.toContain("/Manufacturing/raw");
  });

  it("renders connector object preview independently from sync selection", () => {
    const resource: SourceExploreResource = {
      id: "tracker:4322",
      name: "Requirements",
      path: "DPT / Requirements",
      size: "12 rows",
      lastUpdated: "Jun 13, 2026, 6:00 PM",
      kind: "table",
      objectRef: "tracker:4322"
    };
    const preview: DataConnectionSourcePreviewResponse = {
      ok: true,
      kind: "data_connection_source_preview",
      generatedAt: "2026-06-13T10:00:00.000Z",
      sourceId: "tracker:4322",
      sourceName: "Requirements",
      sampledAt: "2026-06-13T10:00:00.000Z",
      fields: [
        { name: "Item ID", type: "CHAR", origin: "Codebeamer", linked: 4 },
        { name: "Name", type: "TEXT", origin: "Codebeamer", linked: 4 }
      ],
      rows: [["1518", "Recovered requirement"]],
      rowCount: 1,
      masked: false,
      provenance: {
        provider: "connector_snapshot",
        actionable: true,
        actionability: "actionable_snapshot",
        snapshotId: "tracker:4322:previewRecords:2026-06-13T10:00:00.000Z",
        syncIds: [],
        ontologyDataSources: [],
        diagnostics: []
      }
    };
    const saveResource = vi.fn();
    const planWriteBack = vi.fn();

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root?.render(
        <SourceLiveExploreSource
          i18n={createI18n("en-US")}
          onOpenPlanner={vi.fn()}
          onPlanWriteBack={planWriteBack}
          onPreviewResource={vi.fn()}
          onSaveResource={saveResource}
          previewResource={resource}
          previewResourceId={resource.id}
          resourceFilter=""
          resourceDiscoveryFailed={false}
          resourceDiscoveryLoading={false}
          resourcePreview={preview}
          resourcePreviewFailed={false}
          resourcePreviewLoading={false}
          saveResourceDisabled={false}
          saveResourceFailedIds={new Set()}
          savedResourceIds={new Set()}
          selectedResourceIds={new Set()}
          selectedResources={[]}
          selectedSyncContracts={[]}
          selectedSyncRunSummary={null}
          setResourceFilter={vi.fn()}
          setSyncPaneOpen={vi.fn()}
          savingResourceIds={new Set()}
          sourceRoot="root"
          syncCreationRunning={false}
          syncPaneOpen
          syncPaneResources={[]}
          syncRunFailed={false}
          runSelectedResourceSyncs={vi.fn()}
          toggleResource={vi.fn()}
          visibleResources={[resource]}
          writebackAvailable
        />
      );
    });

    const text = container.textContent ?? "";
    expect(text).toContain("Requirements");
    expect(text).toContain("tracker:4322");
    expect(text).toContain("Item ID");
    expect(text).toContain("Recovered requirement");
    expect(text).toContain("Save source");
    expect(text).toContain("Governed writeback");
    expect(text).toContain("Plan writeback");
    expect(text).toContain("Select sync scope");

    const saveButton = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Save source");
    act(() => {
      saveButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(saveResource).toHaveBeenCalledWith(resource);

    const planButton = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Plan writeback");
    act(() => {
      planButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(planWriteBack).toHaveBeenCalledWith({
      currentValue: "Recovered requirement",
      fieldName: "Name",
      objectRef: "tracker:4322",
      recordId: "1518",
      value: "Recovered requirement"
    });
  });
});
