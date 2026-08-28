// @vitest-environment happy-dom

import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n, type Locale } from "../../i18n";
import { I18nProvider } from "../../i18n/context";
import type { ProductRailNavItem, SectionId } from "../../shared/types";
import type { ProductContextMode } from "./ProductContextActions";
import { applicationPanelPosition, ProductTopBar, reorderTemporarySectionIds } from "./ProductTopBar";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@blueprintjs/core", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  return {
    Icon: ({ icon, className }: { icon: string; className?: string }) =>
      React.createElement("span", { className, "data-icon": icon })
  };
});

vi.mock("@carbon/icons-react", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  const MockIcon = ({ className }: { className?: string }) => React.createElement("span", { className });
  const MockChartNetwork = ({ className }: { className?: string }) => React.createElement("span", {
    className,
    "data-carbon-icon": "chart-network"
  });
  const MockFlowStream = ({ className }: { className?: string }) => React.createElement("span", {
    className,
    "data-carbon-icon": "flow-stream"
  });
  return {
    Apps: MockIcon,
    Catalog: MockIcon,
    ChartLine: MockIcon,
    ChartNetwork: MockChartNetwork,
    ChatBot: MockIcon,
    Code: MockIcon,
    CodeReference: MockIcon,
    Cube: MockIcon,
    FlowStream: MockFlowStream,
    Dashboard: MockIcon,
    DataBase: MockIcon,
    Help: MockIcon,
    DataVis_1: MockIcon,
    FlowModeler: MockIcon,
    Map: MockIcon,
    Notebook: MockIcon,
    Pipelines: MockIcon,
    Search: MockIcon,
    Settings: MockIcon,
    Sql: MockIcon,
    Store: MockIcon,
    TreeViewAlt: MockIcon
  };
});

vi.mock("./ProductRailIcon", async () => {
  const React = await vi.importActual<typeof import("react")>("react");
  return {
    ProductRailIcon: ({ icon }: { icon: string }) => React.createElement("span", { "data-rail-icon": icon })
  };
});

const mountedRoots: Array<{ container: HTMLDivElement; root: Root }> = [];

afterEach(() => {
  for (const { container, root } of mountedRoots.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

describe("ProductTopBar Japanese labels", () => {
  it("renders the account, workspace, and application menu through Japanese i18n", () => {
    const container = renderTopBar();

    expect(container.textContent).toContain("利用者：基盤管理者");
    expect(container.textContent).toContain("作業領域設定");
    expect(container.textContent).toContain("機能一覧");
    expect(container.textContent).not.toContain("Account -");
    expect(container.textContent).not.toContain("Workspace settings");

    act(() => languageButton(container).click());

    expect(container.textContent).toContain("現在の表示言語：");
    expect(container.textContent).toContain("日本語（日本）");
    expect(container.textContent).toContain("表示言語を選択：");
    expect(container.textContent).not.toContain("当前地区");
    expect(container.textContent).not.toContain("选择其他地区");

    act(() => appCenterButton(container).click());

    expect(container.textContent).toContain("業務支援 AI 設計");
    expect(container.textContent).toContain("基盤管理");
    expect(container.textContent).toContain("業務処理設計");
    expect(container.textContent).toContain("外部情報接続");
    expect(container.textContent).toContain("予測モデル管理");
    expect(container.textContent).toContain("データ照会");
    expect(container.textContent).not.toContain("AIP Agent Studio");
    expect(container.textContent).not.toContain("Control Panel");
    expect(container.textContent).not.toContain("SQL Studio");
  });

  it("keeps planned languages visible but disabled", () => {
    const onLocaleChange = vi.fn();
    const container = renderTopBar({ onLocaleChange });

    act(() => languageButton(container).click());

    const options = Array.from(container.querySelectorAll<HTMLButtonElement>(".locale-menu__option"));
    const availableOptions = options.filter((option) => !option.disabled);
    const plannedOptions = options.filter((option) => option.disabled);

    expect(options).toHaveLength(11);
    expect(availableOptions).toHaveLength(4);
    expect(plannedOptions).toHaveLength(7);
    for (const option of plannedOptions) {
      expect(option.getAttribute("aria-disabled")).toBe("true");
      expect(option.className).toContain("is-disabled");
    }

    act(() => plannedOptions[0]?.click());
    expect(onLocaleChange).not.toHaveBeenCalled();

    act(() => availableOptions[0]?.click());
    expect(onLocaleChange).toHaveBeenCalledWith("zh-CN");
  });
});

describe("ProductTopBar platform identity", () => {
  it("aligns its upper-left corner below the application trigger and expands right", () => {
    expect(applicationPanelPosition({ left: 435, bottom: 68 }, 1_775)).toEqual({
      left: 435,
      top: 68,
      width: 960
    });
    expect(applicationPanelPosition({ left: 900, bottom: 58 }, 1_280)).toEqual({
      left: 320,
      top: 58,
      width: 960
    });
    expect(applicationPanelPosition({ left: 435, bottom: 58 }, 720)).toEqual({
      left: 0,
      top: 58,
      width: 720
    });
  });

  it("reorders temporary application tabs without moving fixed navigation", () => {
    expect(reorderTemporarySectionIds(
      ["map", "notepad", "sqlStudio"],
      "sqlStudio",
      "map"
    )).toEqual(["sqlStudio", "map", "notepad"]);
  });

  it("preloads an application module when its app-center tile receives intent", () => {
    const onSectionPreload = vi.fn();
    const container = renderTopBar({ onSectionPreload });

    act(() => appCenterButton(container).click());
    const sqlTile = container.querySelector<HTMLButtonElement>('[data-section-id="sqlStudio"]');
    expect(sqlTile).not.toBeNull();
    act(() => sqlTile?.focus());

    expect(onSectionPreload).toHaveBeenCalledWith("sqlStudio");
  });

  it("opens Object Explorer from the platform application center", () => {
    const onSectionChange = vi.fn();
    const container = renderTopBar({ onSectionChange });

    act(() => appCenterButton(container).click());
    const objectExplorerTile = container.querySelector<HTMLButtonElement>('[data-section-id="objectExplorer"]');
    expect(objectExplorerTile).not.toBeNull();
    act(() => objectExplorerTile?.click());

    expect(onSectionChange).toHaveBeenCalledWith("objectExplorer");
  });

  it("uses a dedicated system-network icon for Vertex", () => {
    const container = renderTopBar();

    act(() => appCenterButton(container).click());
    const vertexTile = container.querySelector<HTMLButtonElement>('[data-section-id="vertex"]');

    expect(vertexTile?.querySelector('[data-carbon-icon="chart-network"]')).not.toBeNull();
  });

  it("exposes Machinery with a dedicated process-flow icon", () => {
    const onSectionChange = vi.fn();
    const container = renderTopBar({ onSectionChange });

    act(() => appCenterButton(container).click());
    const machineryTile = container.querySelector<HTMLButtonElement>('[data-section-id="machinery"]');

    expect(machineryTile).not.toBeNull();
    expect(machineryTile?.querySelector('[data-carbon-icon="flow-stream"]')).not.toBeNull();
    act(() => machineryTile?.click());
    expect(onSectionChange).toHaveBeenCalledWith("machinery");
  });

  it("opens Developer Console in the top application tab strip", () => {
    const container = renderTopBar({ activeSection: "developerConsole" });

    const activeTab = container.querySelector<HTMLButtonElement>('.product-top-bar__temporary-tab-main[aria-current="page"]');
    expect(activeTab?.getAttribute("aria-label")).toBe("Developer Console");
    expect(activeTab?.textContent).toContain("Developer Console");
  });

  it("returns to the current application's home inside project context", () => {
    const onApplicationHome = vi.fn();
    const container = renderTopBar({
      contextName: "Customs operations",
      contextSectionTitle: "Code Repositories",
      onApplicationHome,
      projectId: "customs-operations",
      showContextChrome: true
    });

    const home = container.querySelector<HTMLButtonElement>(".product-top-bar__context-home");
    expect(home?.getAttribute("aria-label")).toBe(createI18n("ja-JP").t("app.returnToApplicationHome"));
    expect(home?.getAttribute("title")).toBe(createI18n("ja-JP").t("app.returnToApplicationHome"));
    expect(home?.querySelector('[data-icon="arrow-left"]')).not.toBeNull();
    expect(home?.querySelector(".product-top-bar__brand-mark")).toBeNull();
    act(() => home?.click());
    expect(onApplicationHome).toHaveBeenCalledOnce();
    expect(container.textContent).not.toContain("CedgeCo.");
    expect(container.textContent).not.toContain("Foundry");
    expect(container.querySelector('[title="Customs operations"]')).not.toBeNull();
    expect(container.textContent).toContain("Customs op...");
    expect(container.textContent).toContain("Code Repositories");
  });

  it("renders a section label instead of a second brand when no project context exists", () => {
    const container = renderTopBar({
      contextName: "",
      contextSectionTitle: "Files",
      showContextChrome: true
    });

    expect(container.querySelectorAll(".product-top-bar__context-home")).toHaveLength(1);
    expect(container.querySelector(".product-top-bar__home-brand")).toBeNull();
    expect(container.querySelector(".product-top-bar__context-crumb")?.textContent).toBe("Files");
  });

  it("keeps application-home actions without exposing project-internal identity", () => {
    const container = renderTopBar({
      contextActions: <button type="button">New AIP agent</button>,
      contextMenu: false,
      contextName: "Singapore shipping demo",
      contextSectionTitle: "AIP Agent Studio",
      projectId: "singapore-shipping-demo",
      showContextChrome: true
    });

    expect(container.querySelector(".product-top-bar__brand")).not.toBeNull();
    expect(container.querySelector(".product-top-bar__context-brand")).toBeNull();
    expect(container.textContent).not.toContain("Singapore shipping demo");
    expect(container.textContent).not.toContain("AIP Agent Studio");
    expect(container.textContent).toContain("New AIP agent");
  });

  it("shows only the supplied resource navigation and actions in resource context", () => {
    const container = renderTopBar({
      activeSection: "sqlStudio",
      contextActions: <button type="button">Open SQL console</button>,
      contextCrumb: <><button type="button">Home</button><strong>Windchill WRS/OData</strong></>,
      contextMode: "resource",
      contextName: "Singapore shipping demo",
      projectId: "singapore-shipping-demo",
      showContextChrome: true
    });

    expect(container.querySelector(".product-top-bar.is-resource-context")).not.toBeNull();
    expect(container.querySelector(".product-top-bar__context-home")).toBeNull();
    expect(container.querySelector(".product-top-bar__center")).toBeNull();
    expect(container.textContent).toContain("Home");
    expect(container.textContent).toContain("Windchill WRS/OData");
    expect(container.textContent).toContain("Open SQL console");
  });

  it("keeps project-home and application navigation beside the editable Workshop name", () => {
    const container = renderTopBar({
      activeSection: "workshop",
      contextActions: <button type="button">Save draft</button>,
      contextCrumb: <input aria-label="Application name" value="Family operations" readOnly />,
      contextName: "Hong Kong School project",
      contextSectionTitle: "Application builder",
      projectId: "hong-kong-school",
      showContextChrome: true,
    });

    expect(container.querySelector(".product-top-bar.is-workshop-application-context")).not.toBeNull();
    expect(container.querySelector(".product-top-bar__context-home [data-icon='arrow-left']")).not.toBeNull();
    expect(container.querySelector<HTMLInputElement>("[aria-label='Application name']")?.value).toBe("Family operations");
    expect(container.querySelector(".product-top-bar__center")).not.toBeNull();
    expect(container.querySelector(".product-top-bar__pinned-item")).not.toBeNull();
    const appTrigger = container.querySelector<HTMLButtonElement>(".product-top-bar__app-trigger");
    expect(appTrigger?.getAttribute("aria-label")).toBeTruthy();
    expect(appTrigger?.getAttribute("title")).toBe(appTrigger?.getAttribute("aria-label"));
    expect(container.textContent).not.toContain("Hong Kong School project");
    expect(container.textContent).not.toContain("Application builder");
    expect(container.textContent).toContain("Save draft");
  });

  it("keeps a named closable application-builder window beside the app center", () => {
    const onSectionChange = vi.fn();
    const container = renderTopBar({
      activeSection: "workshop",
      contextCrumb: <input aria-label="Application name" value="Family operations" readOnly />,
      contextName: "Hong Kong School project",
      contextSectionTitle: "Application builder",
      projectId: "hong-kong-school",
      showContextChrome: true,
      onSectionChange,
    });

    const windowTab = container.querySelector<HTMLElement>(".product-top-bar__temporary-tab");
    const close = windowTab?.querySelector<HTMLButtonElement>(".product-top-bar__temporary-tab-close");
    const workshopLabel = createI18n("ja-JP").t("section.workshop.label");

    expect(windowTab).not.toBeNull();
    expect(windowTab?.classList.contains("is-active")).toBe(true);
    expect(windowTab?.parentElement?.getAttribute("role")).toBe("tablist");
    expect(windowTab?.textContent).toContain(workshopLabel);
    const main = windowTab?.querySelector<HTMLButtonElement>(".product-top-bar__temporary-tab-main");
    expect(main?.getAttribute("role")).toBe("tab");
    expect(main?.getAttribute("aria-selected")).toBe("true");
    expect(main?.tabIndex).toBe(0);
    expect(main?.getAttribute("aria-haspopup")).toBeNull();
    expect(close?.getAttribute("aria-label")).toContain(workshopLabel);

    act(() => close?.click());
    expect(onSectionChange).toHaveBeenCalledWith("overview");
  });

  it("keeps a compact closable Workshop window in the narrow shell", () => {
    const container = renderTopBar({
      activeSection: "workshop",
      contextCrumb: <input aria-label="Application name" value="Family operations" readOnly />,
      contextName: "Hong Kong School project",
      contextSectionTitle: "Application builder",
      projectId: "hong-kong-school",
      showContextChrome: true,
    });

    const narrowWindow = container.querySelector<HTMLElement>(".product-top-bar__narrow-workshop-window");
    const close = narrowWindow?.querySelector<HTMLButtonElement>(".product-top-bar__narrow-workshop-window-close");

    expect(narrowWindow).not.toBeNull();
    expect(narrowWindow?.textContent).toContain(createI18n("ja-JP").t("section.workshop.label"));
    expect(narrowWindow?.querySelector<HTMLInputElement>("[aria-label='Application name']")?.value).toBe("Family operations");
    expect(close?.getAttribute("aria-label")).toContain(createI18n("ja-JP").t("section.workshop.label"));
  });

  it("routes the Workshop project-home control to the overview section", () => {
    const onSectionChange = vi.fn();
    const container = renderTopBar({
      activeSection: "workshop",
      contextCrumb: <input aria-label="Application name" value="Family operations" readOnly />,
      projectId: "hong-kong-school",
      showContextChrome: true,
      onSectionChange,
    });
    const projectHome = container.querySelector<HTMLButtonElement>(".product-top-bar__pinned-item");

    expect(projectHome).not.toBeNull();
    act(() => projectHome?.click());
    expect(onSectionChange).toHaveBeenCalledWith("overview");
  });

  it("hides platform utilities inside an application", () => {
    const container = renderTopBar({
      activeSection: "map",
      showContextChrome: true,
      showPlatformUtilities: false
    });

    expect(container.querySelectorAll(".product-top-bar__actions > .product-top-bar__icon-button")).toHaveLength(0);
    expect(container.querySelector(".product-top-bar__account")).toBeNull();
  });

  it("keeps the platform assistant and account on the platform home", () => {
    const container = renderTopBar({
      activeSection: "overview",
      showPlatformUtilities: true
    });

    expect(container.querySelector('[aria-label="Platform assistant"]')).not.toBeNull();
    expect(container.querySelector(".product-top-bar__account")).not.toBeNull();
  });

  it("disables global search while an account dialog owns focus", () => {
    const container = renderTopBar({ globalSearchDisabled: true });
    const searchInput = container.querySelector<HTMLInputElement>(".product-top-bar__search input");

    expect(searchInput?.disabled).toBe(true);
    act(() => window.dispatchEvent(new KeyboardEvent("keydown", { ctrlKey: true, key: "k" })));
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it("keeps global search compact until the search button is used", () => {
    const container = renderTopBar();
    const search = container.querySelector<HTMLElement>(".product-top-bar__search");
    const trigger = container.querySelector<HTMLButtonElement>(".product-top-bar__search-trigger");

    expect(search?.classList.contains("is-expanded")).toBe(false);
    expect(trigger?.getAttribute("aria-expanded")).toBe("false");

    act(() => trigger?.click());

    expect(search?.classList.contains("is-expanded")).toBe(true);
    expect(trigger?.getAttribute("aria-expanded")).toBe("true");
  });
});

function renderTopBar(options: {
  activeSection?: SectionId;
  contextActions?: ReactNode;
  contextCrumb?: ReactNode;
  contextMenu?: ReactNode;
  contextMode?: ProductContextMode;
  contextName?: string;
  contextSectionTitle?: string;
  globalSearchDisabled?: boolean;
  onApplicationHome?: () => void;
  onLocaleChange?: (locale: Locale) => void;
  onSectionChange?: (section: SectionId) => void;
  onSectionPreload?: (section: SectionId) => void;
  projectId?: string;
  showContextChrome?: boolean;
  showPlatformUtilities?: boolean;
} = {}): HTMLDivElement {
  const container = document.createElement("div");
  const root = createRoot(container);
  const i18n = createI18n("ja-JP");
  const items: ProductRailNavItem[] = [
    navItem("overview", i18n.t("section.overview.label"), i18n.t("section.overview.description")),
    navItem("files", i18n.t("section.files.label"), i18n.t("section.files.description")),
    navItem("agentStudio", i18n.t("section.agentStudio.label"), i18n.t("section.agentStudio.description")),
    navItem("controlPanel", i18n.t("section.controlPanel.label"), i18n.t("section.controlPanel.description")),
    navItem("aipLogic", i18n.t("section.aipLogic.label"), i18n.t("section.aipLogic.description")),
    navItem("dataConnection", i18n.t("section.dataConnection.label"), i18n.t("section.dataConnection.description")),
    navItem("modelStudio", i18n.t("section.modelStudio.label"), i18n.t("section.modelStudio.description")),
    navItem("sqlStudio", i18n.t("section.sqlStudio.label"), i18n.t("section.sqlStudio.description")),
    navItem("vertex", i18n.t("section.vertex.label"), i18n.t("section.vertex.description")),
    navItem("machinery", i18n.t("section.machinery.label"), i18n.t("section.machinery.description")),
    navItem("developerConsole", i18n.t("section.developerConsole.label"), i18n.t("section.developerConsole.description")),
    navItem("workshop", i18n.t("section.workshop.label"), i18n.t("section.workshop.description")),
    navItem("map", i18n.t("section.map.label"), i18n.t("section.map.description")),
    navItem("objectExplorer", i18n.t("section.objectExplorer.label"), i18n.t("section.objectExplorer.description")),
    {
      id: "assist",
      action: "assist",
      icon: "chat",
      label: "Platform assistant"
    }
  ];

  document.body.append(container);
  mountedRoots.push({ container, root });

  act(() => {
    root.render(
      <I18nProvider value={i18n}>
        <ProductTopBar
          accountDisplayName={i18n.t("account.platformAdmin")}
          activeSection={options.activeSection ?? "overview"}
          contextActions={options.contextActions}
          contextCrumb={options.contextCrumb}
          contextMenu={options.contextMenu}
          contextMode={options.contextMode}
          contextName={options.contextName ?? ""}
          contextSectionTitle={options.contextSectionTitle ?? i18n.t("section.overview.label")}
          globalSearchDisabled={options.globalSearchDisabled}
          items={items}
          locale="ja-JP"
          projectId={options.projectId}
          query=""
          searchPlaceholder="社内のあらゆるものを検索"
          showContextChrome={options.showContextChrome ?? false}
          showPlatformUtilities={options.showPlatformUtilities ?? true}
          workspaceName={i18n.t("workspace.brand")}
          onAccountOpen={() => undefined}
          onAssistOpen={() => undefined}
          onApplicationHome={options.onApplicationHome ?? (() => undefined)}
          onLocaleChange={options.onLocaleChange ?? (() => undefined)}
          onQueryChange={() => undefined}
          onSearchResultOpen={() => undefined}
          onSectionChange={options.onSectionChange ?? (() => undefined)}
          onSectionPreload={options.onSectionPreload}
        />
      </I18nProvider>
    );
  });

  return container;
}

function navItem(targetSection: ProductRailNavItem["targetSection"], label: string, description: string): ProductRailNavItem {
  return {
    id: targetSection ?? label,
    icon: "cube",
    label,
    description,
    targetSection
  };
}

function appCenterButton(container: HTMLElement): HTMLButtonElement {
  const match = Array.from(container.querySelectorAll("button")).find((button) => button.className === "product-top-bar__app-trigger");
  if (!match) throw new Error("Could not find the product top bar application trigger");
  return match as HTMLButtonElement;
}

function languageButton(container: HTMLElement): HTMLButtonElement {
  const match = Array.from(container.querySelectorAll("button")).find((button) => button.getAttribute("aria-label") === "表示言語");
  if (!match) throw new Error("Could not find the product top bar language trigger");
  return match as HTMLButtonElement;
}
