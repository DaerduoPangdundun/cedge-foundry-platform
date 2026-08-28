// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import { OntologyBlueprintImportDialog } from "./OntologyBlueprintImportDialog";
import blueprintText from "./__fixtures__/sg-port-call-ontology-blueprint.json?raw";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await import("react");

  return {
    Button: ({ children, disabled, onClick, text, type }: {
      children?: ReactNode;
      disabled?: boolean;
      onClick?: () => void;
      text?: ReactNode;
      type?: "button" | "submit" | "reset";
    }) => React.createElement("button", { disabled, onClick, type: type ?? "button" }, children ?? text),
    Callout: ({ children }: { children?: ReactNode }) => React.createElement("div", null, children),
    Checkbox: ({ checked, disabled, label, onChange }: {
      checked?: boolean;
      disabled?: boolean;
      label?: ReactNode;
      onChange?: (event: React.ChangeEvent<HTMLInputElement>) => void;
    }) => React.createElement("label", null,
      React.createElement("input", { checked, disabled, onChange, type: "checkbox" }),
      label
    ),
    DialogBody: ({ children }: { children?: ReactNode }) => React.createElement("div", null, children),
    DialogFooter: ({ actions, children }: { actions?: ReactNode; children?: ReactNode }) =>
      React.createElement("footer", null, children, actions),
    Intent: { DANGER: "danger", PRIMARY: "primary", SUCCESS: "success", WARNING: "warning" },
    Tag: ({ children }: { children?: ReactNode }) => React.createElement("span", null, children)
  };
});

vi.mock("../../../components/LocalizedDialog", async () => {
  const React = await import("react");

  return {
    LocalizedDialog: ({ children, isOpen, title }: {
      children?: ReactNode;
      isOpen?: boolean;
      title?: ReactNode;
    }) => isOpen
      ? React.createElement("section", { "aria-label": title, role: "dialog" }, children)
      : null
  };
});

const projectId = "project-singapore-maritime-operations-english-86949451";
describe("OntologyBlueprintImportDialog", () => {
  const roots: Array<ReturnType<typeof createRoot>> = [];

  afterEach(() => {
    roots.splice(0).forEach((root) => act(() => root.unmount()));
    document.body.innerHTML = "";
  });

  it("previews and creates one validated ontology draft", async () => {
    const onImport = vi.fn(async () => undefined);
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.push(root);
    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <OntologyBlueprintImportDialog
          existingLinkTypes={[]}
          existingObjectTypes={[]}
          existingSourceMappings={[]}
          pendingLinkTypeIds={[]}
          pendingObjectTypeIds={[]}
          projectId={projectId}
          saving={false}
          onClose={vi.fn()}
          onImport={onImport}
        />
      </I18nProvider>
    ));
    const file = new File([blueprintText], "singapore-ontology.json", { type: "application/json" });
    Object.defineProperty(file, "text", { value: async () => blueprintText });
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    await act(async () => input?.dispatchEvent(new Event("change", { bubbles: true })));

    expect(document.body.textContent).toContain("8 object types");
    expect(document.body.textContent).toContain("128 properties");
    expect(document.body.textContent).toContain("3 link types");
    const create = [...document.querySelectorAll("button")]
      .find((button) => button.textContent === "Create governed draft");
    await act(async () => create?.click());
    expect(onImport).toHaveBeenCalledWith(expect.objectContaining({
      payload: expect.objectContaining({ projectId, objectTypes: expect.any(Array), links: expect.any(Array) })
    }), "singapore-ontology.json");
  });

  it("requires explicit confirmation before creating a governed update draft", async () => {
    const onImport = vi.fn(async () => undefined);
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.push(root);
    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <OntologyBlueprintImportDialog
          existingLinkTypes={[]}
          existingObjectTypes={[{
            id: "PortCall",
            primaryKey: "portCallId",
            displayField: "vesselName",
            dataSources: ["legacy_port_calls"],
            properties: [{ id: "portCallId", type: "string", required: true, sourceField: "portCallId" }]
          }]}
          existingSourceMappings={[]}
          pendingLinkTypeIds={[]}
          pendingObjectTypeIds={[]}
          projectId={projectId}
          saving={false}
          onClose={vi.fn()}
          onImport={onImport}
        />
      </I18nProvider>
    ));
    const file = new File([blueprintText], "singapore-ontology.json", { type: "application/json" });
    Object.defineProperty(file, "text", { value: async () => blueprintText });
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    await act(async () => input?.dispatchEvent(new Event("change", { bubbles: true })));

    expect(document.body.textContent).toContain("1 governed updates");
    expect(document.body.textContent).toContain("PortCall");
    const create = [...document.querySelectorAll("button")]
      .find((button) => button.textContent === "Create governed draft");
    expect(create?.hasAttribute("disabled")).toBe(true);
    const confirmation = document.querySelector<HTMLInputElement>('input[type="checkbox"]');
    await act(async () => confirmation?.click());
    expect(create?.hasAttribute("disabled")).toBe(false);
    await act(async () => create?.click());
    expect(onImport).toHaveBeenCalledOnce();
  });
});
