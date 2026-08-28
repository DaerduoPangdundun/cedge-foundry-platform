// @vitest-environment happy-dom

import { act, type ReactNode } from "react";
import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  SelectHTMLAttributes
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../../i18n";
import { I18nProvider } from "../../../../i18n/context";
import type { MapLayerState } from "../../model/shared/mapTypes";
import { MapTemplateSaveDialog } from "./MapTemplateSaveDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const logicMocks = vi.hoisted(() => ({ loadMapLogicRegistry: vi.fn() }));
vi.mock("../../runtime/services/mapFunctionService", () => ({
  loadMapLogicRegistry: logicMocks.loadMapLogicRegistry
}));

vi.mock("@blueprintjs/core", () => ({
  Button: ({ text, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & {
    text?: ReactNode;
  }) => <button {...props}>{text ?? props.children}</button>,
  Callout: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Checkbox: ({
    checked,
    label,
    ...props
  }: InputHTMLAttributes<HTMLInputElement> & { label?: ReactNode }) => (
    <label><input checked={checked} type="checkbox" {...props} />{label}</label>
  ),
  Dialog: ({
    children,
    isOpen,
    title
  }: {
    children: ReactNode;
    isOpen: boolean;
    title: ReactNode;
  }) => isOpen ? <section><h1>{title}</h1>{children}</section> : null,
  HTMLSelect: ({
    options,
    ...props
  }: SelectHTMLAttributes<HTMLSelectElement> & {
    options: Array<{ label: string; value: string }>;
  }) => (
    <select {...props}>
      {options.map((option) => (
        <option key={option.value} value={option.value}>{option.label}</option>
      ))}
    </select>
  ),
  InputGroup: (props: InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
  Switch: ({
    checked,
    label,
    ...props
  }: InputHTMLAttributes<HTMLInputElement> & { label?: ReactNode }) => (
    <label><input checked={checked} type="checkbox" {...props} />{label}</label>
  )
}));

const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  logicMocks.loadMapLogicRegistry.mockReset();
});

const layer = {
  id: "vessels",
  name: "Vessels",
  objectType: {
    id: "vessel",
    name: "Vessel",
    displayName: "Vessel",
    spatial: { pointBindings: [], trackBindings: [], shapeBindings: [] }
  },
  records: [],
  points: [],
  excludedObjectIds: [],
  status: "ready",
  visible: true,
  locked: false,
  color: "#137CBD",
  style: { opacity: 1, displays: [] }
} as unknown as MapLayerState;

describe("MapTemplateSaveDialog", () => {
  it("removes an object parameter when its layer is excluded", () => {
    const onSave = vi.fn();
    const container = document.createElement("div");
    const root = createRoot(container);
    mountedRoots.push({ container, root });

    act(() => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <MapTemplateSaveDialog
          catalog={null}
          error={null}
          isOpen
          layers={[layer]}
          name="Vessel template"
          onClose={vi.fn()}
          onNameChange={vi.fn()}
          onSave={onSave}
          saving={false}
          timelineOpen={false}
        />
      </I18nProvider>
    ));

    const parameter = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    act(() => parameter.click());
    const layerMode = container.querySelector<HTMLSelectElement>("select")!;
    expect(layerMode.value).toBe("styling");
    act(() => {
      layerMode.value = "excluded";
      layerMode.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(parameter.checked).toBe(false);
    const form = container.querySelector("form")!;
    act(() => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));

    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      parameters: [],
      searchArounds: []
    }));
    expect(onSave.mock.calls[0]?.[0].layerModes.get("vessels")).toBe("excluded");
  });

  it("maps published function scalar inputs to generated template parameters", async () => {
    logicMocks.loadMapLogicRegistry.mockResolvedValue({
      functions: [{
        id: "nearby-vessels",
        title: "Nearby vessels",
        description: "",
        version: "1.0.0",
        status: "stable",
        inputs: [
          { id: "vessels", label: "Vessels", type: "object_set", objectTypeId: "vessel", required: true },
          { id: "radius", label: "Radius", type: "number", required: true }
        ],
        outputs: [{
          id: "result",
          label: "Result",
          type: "object",
          required: true,
          structFields: [{ id: "objectRids", name: "objectRids", type: "object_set" }]
        }],
        blocks: [],
        toolBindings: [],
        actionBindings: [],
        ontologyBinding: { objectTypeIds: ["vessel"], readPolicy: "current_user" },
        execution: {
          defaultMode: "read_only",
          allowedModes: ["read_only"],
          reviewPolicy: "none",
          auditLevel: "summary"
        },
        evalSuiteIds: [],
        tags: [],
        projectBinding: { projectId: "project-one", resourceId: "logic-one" },
        updatedAt: "2026-07-25T00:00:00.000Z"
      }]
    });
    const onSave = vi.fn();
    const container = document.createElement("div");
    const root = createRoot(container);
    mountedRoots.push({ container, root });

    await act(async () => root.render(
      <I18nProvider value={createI18n("en-US")}>
        <MapTemplateSaveDialog
          catalog={null}
          error={null}
          isOpen
          layers={[layer]}
          name="Vessel template"
          onClose={vi.fn()}
          onNameChange={vi.fn()}
          onSave={onSave}
          projectId="project-one"
          saving={false}
          timelineOpen={false}
        />
      </I18nProvider>
    ));
    await act(async () => Promise.resolve());

    const checkboxes = () => Array.from(
      container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
    );
    act(() => checkboxes()[0]!.click());
    const functionCheckbox = checkboxes().find((checkbox) => (
      checkbox.parentElement?.textContent?.includes("Nearby vessels")
    ));
    expect(functionCheckbox).toBeDefined();
    act(() => functionCheckbox!.click());
    act(() => container.querySelector("form")!.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true })
    ));

    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      parameters: expect.arrayContaining([
        expect.objectContaining({ id: "object-vessels", type: "object" }),
        expect.objectContaining({
          id: "function-nearby-vessels-radius",
          type: "double",
          required: true
        })
      ]),
      searchArounds: expect.arrayContaining([
        expect.objectContaining({
          kind: "function",
          functionId: "nearby-vessels",
          objectInputId: "vessels",
          outputId: "result",
          argumentMappings: {
            radius: {
              kind: "parameter",
              parameterId: "function-nearby-vessels-radius"
            }
          }
        })
      ])
    }));
  });
});
