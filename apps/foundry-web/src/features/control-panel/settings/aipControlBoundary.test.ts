// @vitest-environment happy-dom

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { createI18n } from "../../../i18n";
import { I18nProvider } from "../../../i18n/context";
import type { AipControlSettings, AipProviderConnection, AipRegisteredModel } from "../../../shared/types";
import {
  AdvancedSettings,
  ModelRegistry,
  ProviderConnectionRegistry
} from "../model-registry/ModelRegistry";
import {
  controlPanelViewRequiresAipSettings,
  providerCredentialSavePlan,
  registeredModelCredentialSavePlan
} from "./aipControlBoundary";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  const clean = (props: Record<string, unknown>, omitted: string[]) => {
    const next = { ...props };
    for (const key of omitted) delete next[key];
    return next;
  };
  const Button = (props: Record<string, unknown>) => React.createElement(
    "button",
    clean(props, ["icon", "intent", "loading", "minimal", "small"])
  );
  const InputGroup = (props: Record<string, unknown>) => React.createElement(
    "input",
    clean(props, ["fill", "leftIcon"])
  );
  const HTMLSelect = (props: Record<string, unknown>) => React.createElement(
    "select",
    clean(props, ["fill"])
  );
  const selectionControl = (type: "checkbox" | "radio") => (props: Record<string, unknown>) => React.createElement(
    "input",
    { ...clean(props, ["label", "large"]), type }
  );
  return {
    Button,
    Callout: (props: Record<string, unknown>) => React.createElement("div", clean(props, ["intent", "title"])),
    Card: (props: Record<string, unknown>) => React.createElement("div", props),
    Checkbox: selectionControl("checkbox"),
    FormGroup: (props: Record<string, unknown>) => React.createElement("div", clean(props, ["label"])),
    HTMLSelect,
    Icon: ({ icon }: { icon: string }) => React.createElement("span", { "data-icon": icon }),
    InputGroup,
    Intent: { DANGER: "danger", NONE: "none", PRIMARY: "primary", SUCCESS: "success", WARNING: "warning" },
    Radio: selectionControl("radio"),
    Switch: selectionControl("checkbox"),
    Tag: (props: Record<string, unknown>) => React.createElement("span", clean(props, ["intent", "minimal"])),
    TextArea: (props: Record<string, unknown>) => React.createElement("textarea", clean(props, ["fill"]))
  };
});

const storedModel: AipRegisteredModel = {
  id: "deepseek-v4-pro",
  kind: "chat",
  displayName: "DeepSeek V4 Pro",
  provider: "deepseek",
  providerConnectionId: "deepseek",
  model: "deepseek-v4-pro",
  status: "enabled",
  capabilities: ["chat"],
  updatedAt: new Date(0).toISOString()
};

const storedProvider: AipProviderConnection = {
  id: "deepseek",
  kind: "chat",
  provider: "deepseek",
  displayName: "DeepSeek",
  status: "enabled",
  apiBase: "https://api.deepseek.com",
  updatedAt: new Date(0).toISOString()
};

const settings: AipControlSettings = {
  version: 1,
  aipEnabled: true,
  palantirModelAccess: { mode: "everyone" as const, groupIds: [] },
  registeredModelAccess: { mode: "everyone" as const, groupIds: [] },
  allowExperimentalModels: false,
  geoRestriction: "US",
  defaultChatModelId: storedModel.id,
  defaultEmbeddingModelId: "embedding",
  defaultSpeechModelId: "",
  providerConnections: [storedProvider],
  registeredModels: [storedModel],
  updatedAt: new Date(0).toISOString()
};

describe("AIP control boundaries", () => {
  it("lets credential-only operators save existing model and provider credentials without persisting settings", () => {
    expect(registeredModelCredentialSavePlan(settings, storedModel, false)).toEqual({
      canSaveCredential: true,
      persistSettings: false,
      target: storedModel
    });
    expect(providerCredentialSavePlan(settings, storedProvider, false)).toEqual({
      canSaveCredential: true,
      persistSettings: false,
      target: storedProvider
    });
  });

  it("only asks authorized AIP managers to persist newly introduced credential targets", () => {
    const newModel = { ...storedModel, id: "new-model", model: "new-model" };
    const newProvider = { ...storedProvider, id: "new-provider" };
    expect(registeredModelCredentialSavePlan(settings, newModel, true).persistSettings).toBe(true);
    expect(providerCredentialSavePlan(settings, newProvider, true).persistSettings).toBe(true);
    expect(registeredModelCredentialSavePlan(settings, newModel, false).persistSettings).toBe(false);
    expect(providerCredentialSavePlan(settings, newProvider, false).persistSettings).toBe(false);
    expect(registeredModelCredentialSavePlan(settings, newModel, false).canSaveCredential).toBe(false);
    expect(providerCredentialSavePlan(settings, newProvider, false).canSaveCredential).toBe(false);
  });

  it("does not couple non-AIP control panel views to AIP settings availability", () => {
    expect(controlPanelViewRequiresAipSettings("aipSettings")).toBe(true);
    expect(controlPanelViewRequiresAipSettings("authentication")).toBe(false);
    expect(controlPanelViewRequiresAipSettings("auditLog")).toBe(false);
  });

  it("locks global AIP configuration controls while leaving existing credential editors available", () => {
    const i18n = createI18n("en-US");
    const credentialPermissions = {
      canWriteUserCredential: true,
      canWritePlatformCredential: false
    };
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const render = (component: ReturnType<typeof createElement>) => act(() => {
      root.render(createElement(I18nProvider, { value: i18n, children: component }));
    });

    render(createElement(ProviderConnectionRegistry, {
        canManageConfiguration: false,
        connections: [storedProvider],
        credentialPermissions,
        palantirModelAccess: settings.palantirModelAccess,
        registeredModelAccess: settings.registeredModelAccess,
        savingCredentialProviderId: null,
        onPalantirModelAccessChange: vi.fn(),
        onRegisteredModelAccessChange: vi.fn(),
        onAddConnection: vi.fn(),
        onConnectionChange: vi.fn(),
        onRemoveConnection: vi.fn(),
        onSaveCredential: vi.fn()
      }));
    expect(Array.from(container.querySelectorAll('input[type="radio"]')).every((input) => input.hasAttribute("disabled"))).toBe(true);
    act(() => container.querySelector<HTMLButtonElement>('button[aria-label="Expand provider details"]')?.click());
    const providerApiBase = container.querySelector<HTMLInputElement>('input[name="aip-provider-api-base-deepseek"]');
    const providerApiKey = container.querySelector<HTMLInputElement>('input[name="aip-provider-api-key-deepseek"]');
    expect(providerApiBase?.disabled).toBe(true);
    expect(providerApiBase?.type).toBe("url");
    expect(providerApiBase?.autocomplete).toBe("url");
    expect(providerApiKey?.disabled).toBe(false);
    expect(providerApiKey?.autocomplete).toBe("new-password");

    render(createElement(ModelRegistry, {
        addLabel: "Add model",
        canManageConfiguration: false,
        credentialPermissions,
        defaultModelId: storedModel.id,
        defaultModelLabel: "Default model",
        kind: "chat",
        modelTestResults: {},
        models: [storedModel],
        providerConnections: [storedProvider],
        savingCredentialModelId: null,
        testingModelId: null,
        title: "Models",
        onAddModel: vi.fn(),
        onDefaultModelChange: vi.fn(),
        onModelChange: vi.fn(),
        onRemoveModel: vi.fn(),
        onSaveCredential: vi.fn(),
        onTestModel: vi.fn()
    }));
    act(() => container.querySelector<HTMLButtonElement>('button[aria-label="Expand model details"]')?.click());
    expect(container.querySelector<HTMLInputElement>('input[value="DeepSeek V4 Pro"]')?.disabled).toBe(true);
    const modelApiBase = container.querySelector<HTMLInputElement>('input[name="aip-model-api-base-deepseek-v4-pro"]');
    const modelApiKey = container.querySelector<HTMLInputElement>('input[name="aip-model-api-key-deepseek-v4-pro"]');
    expect(modelApiBase?.type).toBe("url");
    expect(modelApiBase?.autocomplete).toBe("url");
    expect(modelApiKey?.disabled).toBe(false);
    expect(modelApiKey?.autocomplete).toBe("new-password");

    render(createElement(AdvancedSettings, {
        aipEnabled: true,
        allowExperimentalModels: false,
        canManageConfiguration: false,
        geoRestriction: "US",
        onAipEnabledChange: vi.fn(),
        onExperimentalModelsChange: vi.fn()
      }));
    expect(Array.from(container.querySelectorAll('input[type="checkbox"]')).every((input) => input.hasAttribute("disabled"))).toBe(true);

    act(() => root.unmount());
    container.remove();
  });

  it("highlights only an enabled default model", () => {
    const i18n = createI18n("en-US");
    const credentialPermissions = {
      canWriteUserCredential: true,
      canWritePlatformCredential: true
    };
    const enabledNonDefault = {
      ...storedModel,
      id: "deepseek-v4-flash",
      displayName: "DeepSeek V4 Flash",
      model: "deepseek-v4-flash"
    };
    const disabledDefault = {
      ...storedModel,
      id: "deepseek-v4-disabled",
      displayName: "DeepSeek V4 Disabled",
      model: "deepseek-v4-disabled",
      status: "disabled" as const
    };
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const renderRegistry = (models: AipRegisteredModel[], defaultModelId: string) => act(() => {
      root.render(createElement(I18nProvider, {
        value: i18n,
        children: createElement(ModelRegistry, {
          addLabel: "Add model",
          canManageConfiguration: true,
          credentialPermissions,
          defaultModelId,
          defaultModelLabel: "Default model",
          kind: "chat",
          modelTestResults: {},
          models,
          providerConnections: [storedProvider],
          savingCredentialModelId: null,
          testingModelId: null,
          title: "Models",
          onAddModel: vi.fn(),
          onDefaultModelChange: vi.fn(),
          onModelChange: vi.fn(),
          onRemoveModel: vi.fn(),
          onSaveCredential: vi.fn(),
          onTestModel: vi.fn()
        })
      }));
    });

    renderRegistry([storedModel, enabledNonDefault], storedModel.id);
    let rows = Array.from(container.querySelectorAll<HTMLElement>(".aip-control-model-row"));
    expect(rows.find((row) => row.textContent?.includes("DeepSeek V4 Pro"))?.classList.contains("is-active-default")).toBe(true);
    expect(rows.find((row) => row.textContent?.includes("DeepSeek V4 Flash"))?.classList.contains("is-active-default")).toBe(false);

    renderRegistry([enabledNonDefault, disabledDefault], disabledDefault.id);
    rows = Array.from(container.querySelectorAll<HTMLElement>(".aip-control-model-row"));
    expect(rows.every((row) => !row.classList.contains("is-active-default"))).toBe(true);

    act(() => root.unmount());
    container.remove();
  });

  it("keeps model cards compact until details are explicitly expanded", () => {
    const i18n = createI18n("en-US");
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);

    act(() => {
      root.render(createElement(I18nProvider, {
        value: i18n,
        children: createElement(ModelRegistry, {
          addLabel: "Add model",
          canManageConfiguration: true,
          credentialPermissions: {
            canWriteUserCredential: true,
            canWritePlatformCredential: true
          },
          defaultModelId: storedModel.id,
          defaultModelLabel: "Default model",
          kind: "chat",
          modelTestResults: {},
          models: [{
            ...storedModel,
            capabilities: ["chat", "tools", "reasoning", "vision"]
          }],
          providerConnections: [storedProvider],
          savingCredentialModelId: null,
          testingModelId: null,
          title: "Models",
          onAddModel: vi.fn(),
          onDefaultModelChange: vi.fn(),
          onModelChange: vi.fn(),
          onRemoveModel: vi.fn(),
          onSaveCredential: vi.fn(),
          onTestModel: vi.fn()
        })
      }));
    });

    const row = container.querySelector<HTMLElement>(".aip-control-model-row");
    expect(row?.classList.contains("is-collapsed")).toBe(true);
    expect(row?.querySelector(".aip-control-model-editor")).toBeNull();
    expect(row?.textContent).toContain("+2");

    const expandButton = row?.querySelector<HTMLButtonElement>('button[aria-label="Expand model details"]');
    act(() => expandButton?.click());
    expect(row?.classList.contains("is-expanded")).toBe(true);
    expect(row?.querySelector(".aip-control-model-editor")).not.toBeNull();
    expect(row?.querySelector<HTMLButtonElement>('button[aria-label="Collapse model details"]')?.getAttribute("aria-expanded")).toBe("true");

    act(() => root.unmount());
    container.remove();
  });

  it("keeps provider cards white and compact until details are explicitly expanded", () => {
    const i18n = createI18n("en-US");
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);

    act(() => {
      root.render(createElement(I18nProvider, {
        value: i18n,
        children: createElement(ProviderConnectionRegistry, {
          canManageConfiguration: true,
          connections: [storedProvider],
          credentialPermissions: {
            canWriteUserCredential: true,
            canWritePlatformCredential: true
          },
          palantirModelAccess: settings.palantirModelAccess,
          registeredModelAccess: settings.registeredModelAccess,
          savingCredentialProviderId: null,
          onPalantirModelAccessChange: vi.fn(),
          onRegisteredModelAccessChange: vi.fn(),
          onAddConnection: vi.fn(),
          onConnectionChange: vi.fn(),
          onRemoveConnection: vi.fn(),
          onSaveCredential: vi.fn()
        })
      }));
    });

    const row = container.querySelector<HTMLElement>(".aip-control-provider-connection-row");
    expect(row?.classList.contains("is-collapsed")).toBe(true);
    expect(row?.classList.contains("is-enabled")).toBe(false);
    expect(row?.querySelector(".aip-control-provider-connection-editor")).toBeNull();
    expect(row?.querySelector(".aip-control-model-credential")).toBeNull();

    const expandButton = row?.querySelector<HTMLButtonElement>('button[aria-label="Expand provider details"]');
    act(() => expandButton?.click());
    expect(row?.classList.contains("is-expanded")).toBe(true);
    expect(row?.querySelector(".aip-control-provider-connection-editor")).not.toBeNull();
    expect(row?.querySelector(".aip-control-model-credential")).not.toBeNull();
    expect(row?.querySelector<HTMLButtonElement>('button[aria-label="Collapse provider details"]')?.getAttribute("aria-expanded")).toBe("true");

    act(() => root.unmount());
    container.remove();
  });

  it("shows Omni models in the LLM registry and exposes an Omni add action", () => {
    const i18n = createI18n("en-US");
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const onAddModel = vi.fn();
    const onModelChange = vi.fn();
    const omniModel: AipRegisteredModel = {
      ...storedModel,
      id: "minicpm-omni",
      kind: "omni",
      displayName: "MiniCPM-o 4.5 AWQ",
      provider: "openai_compatible",
      providerConnectionId: "openai_compatible-omni",
      model: "MiniCPM-o-4_5-awq",
      capabilities: ["chat", "vision", "audio_input", "video"]
    };

    act(() => {
      root.render(createElement(I18nProvider, {
        value: i18n,
        children: createElement(ModelRegistry, {
          addLabel: "Add chat model",
          additionalAddActions: [{ kind: "omni", label: "Add Omni model" }],
          canManageConfiguration: true,
          credentialPermissions: {
            canWriteUserCredential: true,
            canWritePlatformCredential: true
          },
          defaultModelId: omniModel.id,
          defaultModelLabel: "Default model",
          includedKinds: ["chat", "omni"],
          kind: "chat",
          modelTestResults: {},
          models: [storedModel, omniModel],
          providerConnections: [storedProvider],
          savingCredentialModelId: null,
          testingModelId: null,
          title: "Models",
          onAddModel,
          onDefaultModelChange: vi.fn(),
          onModelChange,
          onRemoveModel: vi.fn(),
          onSaveCredential: vi.fn(),
          onTestModel: vi.fn()
        })
      }));
    });

    expect(container.textContent).toContain("MiniCPM-o 4.5 AWQ");
    expect(container.textContent).toContain("Omni");
    act(() => container.querySelectorAll<HTMLButtonElement>('button[aria-label="Expand model details"]')[0]?.click());
    const modelKindSelect = Array.from(container.querySelectorAll("select")).find((select) =>
      Array.from(select.options).some((option) => option.value === "omni")
      && Array.from(select.options).some((option) => option.value === "chat")
    );
    expect(modelKindSelect).toBeTruthy();
    act(() => {
      if (!modelKindSelect) return;
      modelKindSelect.value = "omni";
      modelKindSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onModelChange).toHaveBeenCalledWith(0, expect.objectContaining({ kind: "omni" }));
    act(() => Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Add Omni model")?.click());
    expect(onAddModel).toHaveBeenCalledWith("omni");

    act(() => root.unmount());
    container.remove();
  });
});
