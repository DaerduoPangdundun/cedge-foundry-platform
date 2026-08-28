// @vitest-environment happy-dom

import { act, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSingaporePortCallMachineryDefinition } from "#shared/machinery-maritime";
import type { MachineryProjectMetadata } from "../services/machineryProjectClient";
import {
  loadMachineryProcessLogSetupOptions,
  preflightMachineryProcessLogSetup,
} from "../services/machineryProcessLogSetupClient";
import { MachineryDataSetupDialog } from "./MachineryDataSetupDialog";

vi.mock("../../../i18n/context", async () => {
  const { createI18n } = await import("../../../i18n");
  return { useI18n: () => createI18n("en-US") };
});

vi.mock("../services/machineryProcessLogSetupClient", () => ({
  loadMachineryProcessLogSetupOptions: vi.fn(),
  preflightMachineryProcessLogSetup: vi.fn(),
}));

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");
  return {
    Button: ({ children, icon: _icon, intent: _intent, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { icon?: string; intent?: string }) =>
      React.createElement("button", { ...props, type: "button" }, children),
    Callout: ({ children }: { children?: ReactNode }) => React.createElement("div", { role: "status" }, children),
    Drawer: ({ children, isOpen }: { children?: ReactNode; isOpen?: boolean }) =>
      isOpen ? React.createElement("section", null, children) : null,
    HTMLSelect: ({ children, fill: _fill, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { fill?: boolean }) =>
      React.createElement("select", props, children),
    Icon: ({ icon }: { icon?: string }) => React.createElement("span", { "data-icon": icon }),
    Radio: ({ labelElement, ...props }: InputHTMLAttributes<HTMLInputElement> & { labelElement?: ReactNode }) =>
      React.createElement("label", null, React.createElement("input", { ...props, type: "radio" }), labelElement),
    RadioGroup: ({ children, onChange, selectedValue }: { children?: ReactNode; onChange?: InputHTMLAttributes<HTMLInputElement>["onChange"]; selectedValue?: string }) =>
      React.createElement("fieldset", { onChange, "data-selected": selectedValue }, children),
    Spinner: () => React.createElement("span", { role: "progressbar" }),
    Tag: ({ children }: { children?: ReactNode }) => React.createElement("span", null, children),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let host: HTMLDivElement | undefined;

beforeEach(() => {
  vi.mocked(loadMachineryProcessLogSetupOptions).mockResolvedValue({
    ok: true,
    kind: "machinery_process_log_setup_options",
    generatedAt: "2026-08-13T00:00:00.000Z",
    projectId: "project-singapore-maritime-operations-english-86949451",
    changelogDatasets: [],
    platformEditHistory: {
      status: "adapter_unavailable",
      reason: "This platform has no indexed Object edit-history datasource adapter yet. Connect an external changelog dataset to build the governed Process Log.",
    },
  });
  vi.mocked(preflightMachineryProcessLogSetup).mockResolvedValue(preflightResponse());
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

describe("Machinery official Process Log setup side panel", () => {
  it("uses distinct semantic icons for each setup choice", async () => {
    render(
      <MachineryDataSetupDialog
        containerId="port-call-process"
        definition={createSingaporePortCallMachineryDefinition()}
        isOpen
        projectId="project-singapore-maritime-operations-english-86949451"
        projectMetadata={metadata()}
        onApply={() => undefined}
        onClose={() => undefined}
      />,
    );
    await act(async () => undefined);
    expect([...host!.querySelectorAll("[data-icon]")].map((icon) => icon.getAttribute("data-icon")))
      .toEqual([
        "database",
        "info-sign",
        "cube",
        "database",
        "property",
        "automatic-updates",
        "property",
        "database",
        "history",
      ]);
  });

  it("connects only the authoritative governed Singapore Process Log binding", async () => {
    const definition = createSingaporePortCallMachineryDefinition();
    const withoutBinding = { ...definition, logBindings: [] };
    const onApply = vi.fn();
    render(
      <MachineryDataSetupDialog
        containerId="port-call-process"
        definition={withoutBinding}
        isOpen
        projectId="project-singapore-maritime-operations-english-86949451"
        projectMetadata={metadata()}
        onApply={onApply}
        onClose={() => undefined}
      />,
    );

    expect(host?.querySelector(".machinery-drawer-header h4")?.textContent).toBe("Set up process data");
    expect(host?.textContent).toContain("Port call process log");
    expect(host?.textContent).toContain("Confirmation will verify its Pipeline and Ontology link");
    const connect = [...host!.querySelectorAll("button")].find(
      (button) => button.textContent?.includes("Review managed setup"),
    );
    expect(connect?.disabled).toBe(false);
    await act(async () => connect?.click());

    expect(preflightMachineryProcessLogSetup).toHaveBeenCalledWith(
      "project-singapore-maritime-operations-english-86949451",
      {
        processObjectTypeId: "PortCall",
        statePropertyId: "status",
        mode: "managed",
        source: "external_changelog",
        logObjectTypeId: "PortCallProcessLog",
      },
    );
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({
      logBindings: [expect.objectContaining({
        processObjectId: "port-call-object",
        logObjectTypeId: "PortCallProcessLog",
        fields: expect.objectContaining({ timestamp: "occurredAt" }),
      })],
      mining: expect.objectContaining({ source: "both" }),
    }));
  });

  it("keeps platform edit history unavailable until Ontology enables it", async () => {
    render(
      <MachineryDataSetupDialog
        containerId="port-call-process"
        definition={createSingaporePortCallMachineryDefinition()}
        isOpen
        projectId="project-singapore-maritime-operations-english-86949451"
        projectMetadata={metadata()}
        onApply={() => undefined}
        onClose={() => undefined}
      />,
    );
    await act(async () => undefined);
    const editHistory = [...host!.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
      .find((input) => input.value === "object_edit_history");
    expect(editHistory?.disabled).toBe(true);
    expect(host?.textContent).toContain("Enable Object edit history in Ontology Manager");
  });

  it("does not advertise platform edit history without the indexed adapter", async () => {
    const projectMetadata = metadata();
    const process = projectMetadata.catalog.objectTypes.find((item) => item.id === "PortCall");
    if (!process) throw new Error("PortCall fixture is missing.");
    process.editHistoryEnabled = true;
    render(
      <MachineryDataSetupDialog
        containerId="port-call-process"
        definition={createSingaporePortCallMachineryDefinition()}
        isOpen
        projectId="project-singapore-maritime-operations-english-86949451"
        projectMetadata={projectMetadata}
        onApply={() => undefined}
        onClose={() => undefined}
      />,
    );
    await act(async () => undefined);
    const editHistory = [...host!.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
      .find((input) => input.value === "object_edit_history");
    expect(editHistory?.disabled).toBe(true);
    expect(host?.textContent).toContain("no indexed Object edit-history datasource adapter yet");
  });

  it("keeps custom mapping separate from the managed Marketplace path", async () => {
    vi.mocked(preflightMachineryProcessLogSetup).mockResolvedValueOnce(preflightResponse("custom"));
    const onApply = vi.fn();
    render(
      <MachineryDataSetupDialog
        containerId="port-call-process"
        definition={{ ...createSingaporePortCallMachineryDefinition(), logBindings: [] }}
        isOpen
        projectId="project-singapore-maritime-operations-english-86949451"
        projectMetadata={metadata()}
        onApply={onApply}
        onClose={() => undefined}
      />,
    );
    const custom = [...host!.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
      .find((input) => input.value === "custom");
    act(() => custom?.click());
    expect(host?.textContent).toContain("Custom Process Log Object");
    const connect = [...host!.querySelectorAll("button")]
      .find((button) => button.textContent?.includes("Connect custom log"));
    await act(async () => connect?.click());
    expect(preflightMachineryProcessLogSetup).toHaveBeenLastCalledWith(
      "project-singapore-maritime-operations-english-86949451",
      expect.objectContaining({ mode: "custom", logObjectTypeId: "PortCallProcessLog" }),
    );
    expect(onApply).toHaveBeenCalledOnce();
  });

  it("maps the official changelog dataset schema before requesting installation", async () => {
    vi.mocked(loadMachineryProcessLogSetupOptions).mockResolvedValueOnce({
      ok: true,
      kind: "machinery_process_log_setup_options",
      generatedAt: "2026-08-13T00:00:00.000Z",
      projectId: "project-singapore-maritime-operations-english-86949451",
      changelogDatasets: [{
        resourceId: "port-call-changelog",
        name: "Port call changelog",
        resourceType: "upload-files",
        columns: [
          { id: "processId", label: "Process ID", type: "string" },
          { id: "state", label: "State", type: "string" },
          { id: "timestamp", label: "Timestamp", type: "timestamp" },
          { id: "isDeleted", label: "Deleted", type: "boolean" },
        ],
      }],
      platformEditHistory: {
        status: "adapter_unavailable",
        reason: "This platform has no indexed Object edit-history datasource adapter yet. Connect an external changelog dataset to build the governed Process Log.",
      },
    });
    vi.mocked(preflightMachineryProcessLogSetup).mockResolvedValueOnce({
      ...preflightResponse(),
      ok: false,
      status: "installation_required",
      binding: undefined,
      artifacts: {
        processObject: "ready",
        processLogObject: "missing",
        ontologyLink: "missing",
        pipeline: "missing",
      },
    });
    const onApply = vi.fn();
    render(
      <MachineryDataSetupDialog
        containerId="port-call-process"
        definition={{ ...createSingaporePortCallMachineryDefinition(), logBindings: [] }}
        isOpen
        projectId="project-singapore-maritime-operations-english-86949451"
        projectMetadata={metadata(false)}
        onApply={onApply}
        onClose={() => undefined}
      />,
    );
    await act(async () => undefined);
    const datasetSelect = [...host!.querySelectorAll("select")].find((select) =>
      [...select.options].some((option) => option.value === "port-call-changelog"),
    );
    await act(async () => {
      if (datasetSelect) {
        datasetSelect.value = "port-call-changelog";
        datasetSelect.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
    const review = [...host!.querySelectorAll("button")]
      .find((button) => button.textContent?.includes("Review managed setup"));
    expect(review?.disabled).toBe(false);
    await act(async () => review?.click());
    expect(preflightMachineryProcessLogSetup).toHaveBeenLastCalledWith(
      "project-singapore-maritime-operations-english-86949451",
      expect.objectContaining({
        sourceDatasetResourceId: "port-call-changelog",
        changelogFields: {
          processId: "processId",
          state: "state",
          timestamp: "timestamp",
          isDeleted: "isDeleted",
        },
      }),
    );
    expect(onApply).not.toHaveBeenCalled();
    expect(host?.textContent).toContain("must install its governed Pipeline");
  });
});

function render(node: ReactNode) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root?.render(node));
}

function metadata(includeProcessLog = true): MachineryProjectMetadata {
  return {
    catalog: {
      actionTypes: [],
      links: [],
      objectTypes: [
        {
          id: "PortCall",
          label: "Port call",
          editHistoryEnabled: false,
          properties: [{ id: "status", label: "Status", type: "enum", enumValues: ["planned"] }],
        },
        ...(includeProcessLog ? [{
          id: "PortCallProcessLog",
          label: "Port call process log",
          editHistoryEnabled: false,
          properties: [
            property("logId", "string"),
            property("portCallId", "string"),
            property("oldState", "string"),
            property("newState", "string"),
            property("occurredAt", "datetime"),
            property("isLatest", "boolean"),
            property("durationMillis", "long"),
            property("path", "string"),
            property("actionTypeRid", "string"),
            property("owningRid", "string"),
          ],
        }] : []),
      ],
    },
    bindings: {
      processBindings: [],
      logBindings: [],
      linkBindings: [],
      actionBindings: [],
      dataBindingsReady: true,
      actionBindingsReady: true,
      issues: [],
    },
  };
}

function property(id: string, type: "string" | "datetime" | "boolean" | "long") {
  return { id, label: id, type, enumValues: [] };
}

function preflightResponse(mode: "managed" | "custom" = "managed") {
  return {
    ok: true,
    kind: "machinery_process_log_setup_preflight" as const,
    generatedAt: "2026-08-13T00:00:00.000Z",
    projectId: "project-singapore-maritime-operations-english-86949451",
    status: "ready" as const,
    mode,
    source: "external_changelog" as const,
    processObjectTypeId: "PortCall",
    statePropertyId: "status",
    binding: {
      logObjectTypeId: "PortCallProcessLog",
      fields: {
        logId: "logId",
        processId: "portCallId",
        oldState: "oldState",
        newState: "newState",
        timestamp: "occurredAt",
        latest: "isLatest",
        durationMillis: "durationMillis",
        path: "path",
        actionTypeRid: "actionTypeRid",
        owningRid: "owningRid",
      },
    },
    artifacts: {
      processObject: "ready" as const,
      processLogObject: "ready" as const,
      ontologyLink: mode === "managed" ? "ready" as const : "not_required" as const,
      pipeline: mode === "managed" ? "ready" as const : "not_required" as const,
    },
    editHistoryEnabled: false,
    platformEditHistory: {
      status: "adapter_unavailable" as const,
      reason: "This platform has no indexed Object edit-history datasource adapter yet. Connect an external changelog dataset to build the governed Process Log.",
    },
    issues: [],
  };
}
