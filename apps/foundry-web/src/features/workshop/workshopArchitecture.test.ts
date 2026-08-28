import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { WORKSHOP_WIDGET_KINDS } from "#shared/workshop";

const LEGACY_MAIN_FIELDS = [
  "canvasSections",
  "dataSources",
  "hideDividers",
  "layoutDirection",
  "objectVariables",
  "placedWidgets",
];

describe("Workshop canonical architecture", () => {
  it("makes the canonical editor the only Workshop product entry", () => {
    const entry = readFileSync(new URL("./Workshop.tsx", import.meta.url), "utf8");
    expect(entry.trim()).toBe(
      'export { WorkshopCanonicalApp as Workshop } from "./WorkshopCanonicalApp";',
    );
  });

  it("keeps legacy flat fields out of the active editor and save client", () => {
    const activeEditor = readFileSync(new URL("./WorkshopCanonicalApp.tsx", import.meta.url), "utf8");
    const client = readFileSync(new URL("./clients/workshopClient.ts", import.meta.url), "utf8");
    for (const field of LEGACY_MAIN_FIELDS) {
      expect(activeEditor).not.toContain(field);
      expect(client).not.toMatch(new RegExp(`draft\\.${field}\\b`));
    }
    expect(activeEditor).toContain("WORKSHOP_WIDGET_MANIFESTS");
    expect(activeEditor).toContain("validateAndCompileWorkshopModule");
  });

  it("renders the restored Workshop shell directly from canonical contracts", () => {
    const activeEditor = readFileSync(new URL("./WorkshopCanonicalApp.tsx", import.meta.url), "utf8");
    const workspace = readFileSync(new URL("./components/WorkshopCanonicalWorkspace.tsx", import.meta.url), "utf8");
    const activeSources = `${activeEditor}\n${workspace}`;
    expect(activeSources).toContain('className="workshop-shell"');
    expect(activeSources).toContain('className="workshop-left-panel"');
    expect(activeSources).toContain('`workshop-canvas ${previewMode ? "is-preview" : ""}`');
    expect(activeSources).toContain('className="workshop-right-panel"');
    expect(activeSources).toContain("module.variables");
    expect(activeSources).toContain("module.widgets");
    expect(activeSources).toContain("module.layout.pages");
    expect(activeSources).toContain("workshop-inner-rail__separator");
  });

  it("lets the canonical shell consume the full content row below the product top bar", () => {
    const canonicalCss = readFileSync(new URL("./WorkshopCanonicalApp.css", import.meta.url), "utf8");
    const canvasShellCss = readFileSync(new URL("./components/styles/WorkshopCanvasShell.css", import.meta.url), "utf8");
    expect(canonicalCss).toContain(".workshop-app.workshop-native-canonical");
    expect(canonicalCss).toContain("grid-template-rows: minmax(0, 1fr)");
    expect(canonicalCss).toContain(".workshop-native-canonical__runtime-canvas.has-runtime-error");
    expect(canvasShellCss).toContain(".workshop-canvas-toolbar .bp6-button");
    expect(canvasShellCss).toContain("min-height: 30px");
    expect(canonicalCss).toContain(".workshop-canonical__preview-container--flow > .workshop-canonical__preview-widget-frame:has(.workshop-machinery-overview)");
    expect(canonicalCss).toContain("flex: 1 1 100%");
  });

  it("keeps the Workshop top-bar context at a normal content width", () => {
    const topbarCss = readFileSync(
      new URL("../../styles/layout/ProductTopBar.css", import.meta.url),
      "utf8",
    );
    expect(topbarCss).not.toContain("minmax(320px, 520px)");
    expect(topbarCss).toContain("clamp(240px, 17vw, 280px)");
    expect(topbarCss).toContain("minmax(190px, 240px)");
    expect(topbarCss).toContain("@media (min-width: 1441px)");
    expect(topbarCss).toContain("@media (max-width: 900px)");
    expect(topbarCss).toContain(".product-top-bar__pinned-item > span");
    expect(topbarCss).toContain(".product-top-bar__app-trigger[aria-current=\"page\"]");
    expect(topbarCss).toContain(".product-top-bar.is-workshop-application-context .product-top-bar__rail-fill");
    expect(topbarCss).toContain(".product-top-bar.is-workshop-application-context .product-top-bar__temporary-tab");
    expect(topbarCss).toContain(".product-top-bar.is-workshop-application-context .product-top-bar__temporary-nav");
    expect(topbarCss).toContain(".product-top-bar.is-workshop-application-context .product-top-bar__temporary-tab.is-active");
    expect(topbarCss).toContain(".product-top-bar.is-workshop-application-context .product-top-bar__temporary-tab-close");
    expect(topbarCss).toContain(".product-top-bar__narrow-workshop-window");
    expect(topbarCss).toContain(".product-top-bar__narrow-workshop-window-context");
    expect(topbarCss).toContain(".product-top-bar__narrow-workshop-window-label");
    expect(topbarCss).toContain("grid-template-columns: 176px minmax(0, 1fr)");
    expect(topbarCss).toContain(".product-top-bar.is-workshop-application-context .product-top-bar__narrow-workshop-window-context .workshop-title-input");
    expect(topbarCss).toContain("min-width: 72px");
    expect(topbarCss).toContain("grid-template-columns: 160px minmax(0, 1fr)");
    const topbar = readFileSync(new URL("../../components/layout/ProductTopBar.tsx", import.meta.url), "utf8");
    expect(topbar).toContain('className="product-top-bar__narrow-workshop-window"');
    expect(topbarCss).toContain("box-shadow: inset 0 -2px 0 #0f62fe");
    expect(topbarCss).toContain("max-width: 72px");
    expect(topbarCss).toContain("width: 160px");
    expect(topbarCss).toContain("flex: 0 0 24px");
    expect(topbarCss).toContain("grid-template-columns: minmax(200px, 240px) minmax(0, 1fr) minmax(0, max-content)");
    expect(topbarCss).toContain(".product-top-bar__context-actions .workshop-context-actions > .bp6-button");
    expect(topbarCss).toContain(".product-top-bar__app-panel");
    expect(topbarCss).toContain("position: fixed");
    expect(topbarCss).toContain("width: min(960px, 100vw)");
    expect(topbarCss).not.toContain("transform: translateX(-50%)");
    expect(topbar).toContain("applicationPanelPosition(event.currentTarget.getBoundingClientRect(), window.innerWidth)");
    expect(topbar).toContain("style={appPanelPosition as CSSProperties | undefined}");
    expect(topbarCss).toContain("@container (max-width: 440px)");
    expect(topbarCss).toContain("@media (max-width: 400px)");
    expect(topbarCss).toContain(".product-top-bar__context-actions .workshop-context-actions > .bp6-button .bp6-button-text");
    expect(topbarCss).toContain("overflow: hidden");
  });

  it("keeps the canonical shell side columns at conventional workspace widths", () => {
    const shellCss = readFileSync(new URL("./WorkshopShell.css", import.meta.url), "utf8");
    const responsiveCss = readFileSync(new URL("./WorkshopResponsive.css", import.meta.url), "utf8");
    expect(shellCss).toContain("grid-template-columns: 40px 204px minmax(560px, 1fr) 320px");
    expect(responsiveCss).toContain("grid-template-columns: 40px 188px minmax(420px, 1fr)");
    expect(shellCss).toContain(".workshop-inner-rail__separator");
    expect(shellCss).toContain("background: #eef1f4;");
    expect(shellCss).toContain("color: #52606d;");
    expect(shellCss).toContain("box-shadow: inset 3px 0 0 #2d72d2;");
    expect(shellCss).not.toContain("background: #252a31;");
    expect(responsiveCss).toContain(".workshop-native-canonical .workshop-inspector-toggle");
    expect(responsiveCss).toContain("@media (min-width: 1181px)");
    expect(responsiveCss).toContain(".workshop-native-canonical:not(.is-preview):not(.has-inspector-open) .workshop-shell");
    expect(responsiveCss).toContain(".workshop-native-canonical:not(.is-preview):not(.has-inspector-open) .workshop-right-panel");
    expect(responsiveCss).toContain(".workshop-native-canonical.is-navigation-collapsed:not(.is-preview) .workshop-shell");
    expect(responsiveCss).toContain("grid-template-columns: 40px minmax(560px, 1fr) 320px");
    expect(responsiveCss).toContain("@media (min-width: 861px) and (max-width: 1180px)");
    expect(responsiveCss).toContain(".workshop-native-canonical:not(.is-preview).has-inspector-open .workshop-right-panel");
    expect(responsiveCss).toContain(".workshop-native-canonical:not(.is-preview).has-inspector-open .workshop-inspector-backdrop");
    expect(responsiveCss).toContain(".workshop-mobile-panel-tabs");
    expect(responsiveCss).toContain(".workshop-mobile-panel-more");
    expect(responsiveCss).toContain("[aria-expanded=\"true\"]");
  });

  it("keeps the active inspector hierarchy compact and sectioned", () => {
    const canonicalCss = readFileSync(new URL("./WorkshopCanonicalApp.css", import.meta.url), "utf8");
    const workspace = readFileSync(new URL("./components/WorkshopCanonicalWorkspace.tsx", import.meta.url), "utf8");
    expect(canonicalCss).toContain(".workshop-native-canonical__inspector .workshop-canonical__section-heading");
    expect(canonicalCss).toContain("border-top: 1px solid #e5e8eb");
    expect(canonicalCss).toContain(".workshop-native-canonical__inspector .bp6-form-group");
    expect(canonicalCss).toContain(".workshop-native-canonical__inspector .bp6-form-content");
    expect(canonicalCss).toContain(".workshop-native-canonical__inspector .workshop-canonical__configuration-columns");
    expect(canonicalCss).toContain(".workshop-native-canonical__inspector .workshop-canonical__machinery-color-rule");
    expect(canonicalCss).toContain("grid-template-columns: minmax(0, 1fr);");
    expect(canonicalCss).toContain("max-width: 100%;");
    expect(canonicalCss).toContain(".workshop-native-canonical__inspector .bp6-callout");
    expect(canonicalCss).toContain("max-width: calc(100% - 40px)");
    expect(canonicalCss).toContain(".workshop-native-canonical__status-stack");
    expect(canonicalCss).toContain(".workshop-native-canonical__status-stack .workshop-validation-panel.ready");
    expect(canonicalCss).toContain("grid-template-columns: max-content max-content minmax(0, 1fr)");
    expect(workspace).toContain('aria-live="polite"');
    expect(workspace).toContain('aria-atomic="false"');
    expect(workspace).toContain('aria-controls="workshop-inspector"');
    expect(workspace).toContain('aria-labelledby="workshop-inspector-title"');
    expect(workspace).toContain('aria-describedby={showInspectorSubtitle ? "workshop-inspector-subtitle" : undefined}');
    expect(workspace).toContain("focusInspectorToggle");
    expect(workspace).toContain("ref={inspectorToggleRef}");
    expect(workspace).toContain("useState(defaultInspectorOpen)");
    expect(workspace).toContain('window.matchMedia("(min-width: 1181px)")');
    expect(workspace).toContain("useState(defaultNavigationOpen)");
    expect(workspace).toContain('window.matchMedia("(min-width: 861px)")');
    expect(workspace).toContain('aria-controls="workshop-navigation-panel"');
    expect(workspace).toContain('className="workshop-inner-rail__toggle"');
    expect(workspace).toContain('className="workshop-inspector-backdrop"');
    expect(workspace).toContain('className="workshop-left-panel__heading"');
    expect(workspace).toContain("WorkshopDraftStatusTags");
    expect(workspace).toContain('aria-label={i18n.t("workshop.draftStatus")}');
    expect(workspace).toContain('className="workshop-inspector-title"');
    expect(workspace).toContain('className="workshop-toolbar-label-icon"');
    const mobilePanelTabs = readFileSync(new URL("./components/WorkshopMobilePanelTabs.tsx", import.meta.url), "utf8");
    expect(mobilePanelTabs).toContain('className="workshop-mobile-panel-tabs"');
    expect(mobilePanelTabs).toContain('className="workshop-mobile-panel-more"');
    expect(mobilePanelTabs).toContain('icon="more"');
    expect(mobilePanelTabs).toContain("PRIMARY_PANEL_IDS");
    expect(mobilePanelTabs).toContain('aria-haspopup="menu"');
    expect(workspace).toContain('active={panel === "pages"}');
    expect(workspace).toContain('active={panel === "data"}');
    expect(workspace).toContain('active={panel === "objects"}');
    expect(workspace).toContain('panel === "objects"');
    expect(workspace).toContain('i18n.t("workshop.panel.objects")');
    expect(canonicalCss).toContain(".workshop-native-canonical .workshop-left-panel");
    expect(canonicalCss).toContain("overflow: hidden");
    expect(canonicalCss).toContain(".workshop-native-canonical .workshop-right-panel");
    const shellCss = readFileSync(new URL("./WorkshopShell.css", import.meta.url), "utf8");
    const inspectorShellCss = readFileSync(new URL("./components/styles/WorkshopInspectorShell.css", import.meta.url), "utf8");
    expect(shellCss).toContain(".workshop-left-panel__heading");
    expect(inspectorShellCss).toContain(".workshop-inspector-title");
    const canvasShellCss = readFileSync(new URL("./components/styles/WorkshopCanvasShell.css", import.meta.url), "utf8");
    expect(canvasShellCss).toContain(".workshop-toolbar-label-icon");
    expect(canonicalCss).toContain(".workshop-canonical__machinery-metric-summary");
    expect(canonicalCss).toContain(".workshop-canonical__machinery-metric-body");
    expect(canonicalCss).toContain(".workshop-native-canonical__catalog .bp6-menu-item:focus-visible");
    expect(canonicalCss).toContain(".workshop-native-canonical__catalog .workshop-canonical__menu-label");
    expect(canonicalCss).toContain(".workshop-canonical__empty-state");
    expect(canonicalCss).toContain(".workshop-native-canonical__inspector .workshop-canonical__editor-grid > .bp6-card");
    expect(canonicalCss).toContain(".workshop-native-canonical__inspector button:not(.bp6-button):focus-visible");
    expect(canonicalCss).toContain(".workshop-canonical__empty-state:not(:has(.bp6-icon))");
    expect(canonicalCss).toContain("scrollbar-gutter: stable");
    expect(canonicalCss).toContain(".workshop-native-canonical .workshop-toolbar-actions");
    expect(canonicalCss).toContain(".workshop-map-empty-action");
    expect(canonicalCss).toContain("@media (max-width: 520px)");
    expect(canonicalCss).toContain(".workshop-native-canonical .workshop-canvas-toolbar .bp6-button .bp6-button-text");
    const modulePreview = readFileSync(new URL("./components/WorkshopCanonicalModulePreview.tsx", import.meta.url), "utf8");
    const pageTabs = readFileSync(new URL("./components/WorkshopRuntimePageTabs.tsx", import.meta.url), "utf8");
    const nestedTabs = readFileSync(new URL("./components/WorkshopNestedPreviewTabs.tsx", import.meta.url), "utf8");
    expect(modulePreview).toContain("aria-pressed={onSelect ? selected : undefined}");
    expect(modulePreview).toContain('role={onSelect ? "button" : "group"}');
    expect(modulePreview).toContain('className="workshop-canonical__empty-state" role="status"');
    expect(modulePreview).toContain("WorkshopRuntimePageTabs");
    expect(pageTabs).toContain('role="tablist"');
    expect(pageTabs).toContain('role="tab"');
    expect(modulePreview).toContain('role="tabpanel"');
    expect(modulePreview).toContain('className="workshop-runtime-page-header"');
    expect(canonicalCss).toContain(".workshop-runtime-page-header h1");
    expect(pageTabs).toContain('aria-controls={`workshop-runtime-page-panel-${page.id}`}');
    expect(pageTabs).toContain('onKeyDown={(event) => handleKeyDown(event, page.id)}');
    expect(pageTabs).toContain('tabIndex={page.id === activeId ? 0 : -1}');
    expect(modulePreview).toContain("WorkshopNestedPreviewTabs");
    expect(nestedTabs).toContain('role="tablist"');
    expect(nestedTabs).toContain('aria-labelledby={`workshop-tab-${activeTab.id}`}');
    expect(nestedTabs).toContain('onKeyDown={(event) => onKeyDown(event, tab.id)}');
    expect(workspace).toContain('i18n.t("workshop.noPages")');
    expect(workspace).toContain('i18n.t("workshop.noVariables")');
    expect(workspace).toContain('i18n.t("workshop.layersEmpty")');
    expect(workspace).toContain('i18n.t("workshop.noObjects")');
    expect(workspace).toContain('i18n.t("workshop.addVariable")');
    expect(workspace).toContain('i18n.t("workshop.addObjectSetVariable")');
    expect(workspace).toContain('onAddVariable(event.target.value as WorkshopVariableType["kind"])');
    expect(workspace).toContain('i18n.t("workshop.addEvent")');
    expect(workspace).toContain('onClick={handleAddEvent}');
    expect(workspace).toContain("showAddAction={false}");
    expect(workspace).toContain('selectedEventId');
    expect(workspace).toContain('onClick={() => setSelectedEventId(event.id)}');
    expect(workspace).toContain('selectedEventId ?? panelLabel');
    expect(workspace).toContain('aria-label={i18n.t("workshop.addVariable")}');
    expect(workspace).toContain('aria-label={i18n.t("workshop.addObjectSetVariable")}');
    expect(workspace).toContain('i18n.t("workshop.noEvents")');
    expect(workspace).toContain("showInspectorSubtitle");
    expect(workspace).toContain("workshopWidgetLabel");
    expect(workspace).toContain("workshopVariableTypeLabel");
    expect(workspace).toContain("workshopEventTriggerLabel");
    expect(workspace).toContain("workshopMenuText");
    const contractEditors = readFileSync(new URL("./components/WorkshopCanonicalContractEditors.tsx", import.meta.url), "utf8");
    expect(contractEditors).toContain('className="workshop-canonical__port-disclosure"');
    expect(contractEditors).toContain('className="workshop-canonical__port-disclosure-summary"');
    expect(contractEditors).toContain('open={inputPortCount <= 4}');
    expect(contractEditors).toContain('open={outputPortCount <= 4}');
    expect(canonicalCss).toContain(".workshop-canonical__port-disclosure-body");
    const mapConfiguration = readFileSync(new URL("./components/configuration/WorkshopMapConfigurationEditor.tsx", import.meta.url), "utf8");
    const mapLocalConfiguration = readFileSync(new URL("./components/configuration/WorkshopMapLocalConfigurationEditor.tsx", import.meta.url), "utf8");
    expect(mapConfiguration).toContain('className="workshop-canonical__map-settings-disclosure"');
    expect(mapConfiguration).toContain('className="workshop-canonical__map-settings-summary"');
    expect(mapLocalConfiguration).toContain('title={objectSetVariables.length ? i18n.t("workshop.map.addObjectLayer") : i18n.t("workshop.addObjectSetVariable")}');
    expect(mapLocalConfiguration).toContain('className="workshop-map-empty-action"');
    expect(mapLocalConfiguration).toContain("onOpenDataPanel");
    expect(mapConfiguration).toContain("onOpenDataPanel={onOpenDataPanel}");
    expect(mapConfiguration).toContain('defaultOpen>');
    expect(canonicalCss).toContain(".workshop-canonical__map-settings-body");
    expect(contractEditors).toContain("workshopWidgetLabel");
    expect(contractEditors).toContain("workshopVariableTypeLabel");
    expect(contractEditors).toContain("selectedEventId?: string | null");
    expect(contractEditors).toContain("data-event-id={event.id}");
    expect(contractEditors).toContain("const visibleEvents = selectedEvent ? [selectedEvent] : []");
    expect(contractEditors).toContain('className="workshop-canonical__event-effect-disclosure"');
    expect(contractEditors).toContain('className="workshop-canonical__event-effect-summary"');
    expect(contractEditors).toContain("defaultOpen={effectIndex === 0}");
    expect(contractEditors).toContain('key={`${event.id}:${effect.kind}:${effectIndex}`}');
    expect(contractEditors).toContain("const selectedPageIndex = Math.max");
    expect(contractEditors).toContain("const selectedPage = module.layout.pages[selectedPageIndex]");
    expect(contractEditors).toContain('className="workshop-canonical__layout-page is-selected"');
    expect(contractEditors).not.toContain("module.layout.pages.map((page, index) => (");
    expect(canonicalCss).toContain(".workshop-canonical__event-effect-summary");
    const variableEditors = readFileSync(new URL("./components/WorkshopCanonicalEditors.tsx", import.meta.url), "utf8");
    expect(variableEditors).toContain("workshopOperationalRoleLabel");
    expect(variableEditors).toContain('icon="info-sign" role="status"');
    expect(variableEditors).toContain('className="workshop-canonical__variable-settings-disclosure"');
    expect(variableEditors).toContain('className="workshop-canonical__variable-settings-summary"');
    expect(canonicalCss).toContain(".workshop-canonical__variable-settings-body");
    expect(contractEditors).toContain('icon="info-sign" role="status"');
    const machinerySettings = readFileSync(new URL("./components/WorkshopMachinerySettingsEditor.tsx", import.meta.url), "utf8");
    expect(machinerySettings).toContain('machinery.inspector.deleteView');
    expect(machinerySettings).toContain('title={`${i18n.t("machinery.inspector.moveViewUp")}: ${view.label}`}');
    expect(machinerySettings).toContain('<strong title={view.id}>{view.label}</strong>');
    expect(machinerySettings).toContain('className="workshop-canonical__machinery-metric-disclosure"');
    expect(machinerySettings).toContain('onToggle={(event) => toggleMetricView');
    expect(contractEditors).toContain('className="workshop-canonical__widget-settings-disclosure"');
    expect(contractEditors).toContain('label={i18n.t("machinery.inspector.viewSettings")}');
    expect(contractEditors).toContain('<WorkshopMachinerySettingsEditor showHeading={false}');
    expect(contractEditors).toContain('className="workshop-canonical__widget-settings-summary"');
    expect(contractEditors).toContain('if (event.key !== "Enter" && event.key !== " ") return;');
    expect(canonicalCss).toContain(".workshop-canonical__widget-settings-summary");
    const displayLabels = readFileSync(new URL("./workshopDisplayLabels.ts", import.meta.url), "utf8");
    expect(displayLabels).toContain("workshopWidgetLabel");
    expect(displayLabels).toContain("workshopVariableTypeLabel");
    expect(displayLabels).toContain("workshopOperationalRoleLabel");
    expect(canonicalCss).toContain(".workshop-app.workshop-native-canonical .workshop-canvas:has(.workshop-object-set-load-callout)");
    expect(canonicalCss).toContain(".workshop-native-canonical__page-bar");
    expect(canonicalCss).toContain("position: sticky;");
    expect(canonicalCss).toContain("top: 0;");
    expect(workspace).toContain("workshop-toolbar-status-tag");
    expect(workspace).toContain('className="workshop-toolbar-widget-action"');
    expect(workspace).not.toContain("<WorkshopWidgetCatalogButton fill onAdd={onAddWidget}");
    expect(canvasShellCss).toContain(".workshop-toolbar-widget-action");
    expect(workspace).toContain("const inspectorRef = useRef<HTMLDivElement>(null)");
    expect(workspace).toContain("inspectorRef.current.scrollTop = 0");
    expect(workspace).toContain("[panel, selectedEventId, selectedPageId, selectedVariableId, selectedWidgetId]");
  });

  it("keeps canonical custom controls keyboard-visible", () => {
    const appCss = readFileSync(new URL("./WorkshopCanonicalApp.css", import.meta.url), "utf8");
    const actionCss = readFileSync(
      new URL("./components/styles/WorkshopCanvasActions.css", import.meta.url),
      "utf8",
    );
    const shellCss = readFileSync(
      new URL("./components/styles/WorkshopCanvasShell.css", import.meta.url),
      "utf8",
    );
    const widgetCss = readFileSync(
      new URL("./components/styles/WorkshopCanvasWidgets.css", import.meta.url),
      "utf8",
    );
    const standardWidgets = readFileSync(
      new URL("./components/WorkshopCanonicalStandardWidgetPreview.tsx", import.meta.url),
      "utf8",
    );
    expect(appCss).toContain(".workshop-canonical__object-table button:focus-visible");
    expect(actionCss).toContain(".workshop-graph-preview button:focus-visible");
    expect(shellCss).toContain(".workshop-document-search-results button:focus-visible");
    expect(widgetCss).toContain(".workshop-button-group-primary:focus-visible");
    expect(widgetCss).toContain(".workshop-filter-list-item:focus-within");
    expect(standardWidgets).toContain("<Checkbox");
    expect(standardWidgets).not.toContain("<input checked={selected.includes");
  });

  it("keeps the widget catalog usable at compact widths", () => {
    const catalog = readFileSync(new URL("./components/WorkshopWidgetCatalog.tsx", import.meta.url), "utf8");
    const catalogTrigger = readFileSync(
      new URL("./components/WorkshopCanonicalWorkspaceSupport.tsx", import.meta.url),
      "utf8",
    );
    expect(catalog).toContain('role="tablist"');
    expect(catalog).toContain('role="tabpanel"');
    expect(catalog).toContain('id="workshop-widget-catalog-dialog"');
    expect(catalog).toContain("handleCategoryKeyDown");
    expect(catalogTrigger).toContain('aria-haspopup="dialog"');
    expect(catalogTrigger).toContain('aria-controls="workshop-widget-catalog-dialog"');
    expect(catalogTrigger).toContain("focusCatalogTrigger");
    const catalogCss = readFileSync(
      new URL("./components/styles/WorkshopCanvasCatalog.css", import.meta.url),
      "utf8",
    );
    expect(catalogCss).toContain("@media (max-width: 760px)");
    expect(catalogCss).toContain("@media (max-width: 520px)");
    expect(catalogCss).toContain("inset: var(--product-top-bar-height, 58px) 0 0");
    expect(catalogCss).toContain("calc(100vh - var(--product-top-bar-height, 58px) - 24px)");
    expect(catalogCss).toContain(".workshop-widget-catalog-grid button:focus-visible");
    const objectSetDialogCss = readFileSync(new URL("./components/WorkshopObjectSetDefinitionDialog.css", import.meta.url), "utf8");
    expect(objectSetDialogCss).toContain("inset: var(--product-top-bar-height, 58px) 0 0");
    expect(objectSetDialogCss).toContain("@media (max-width: 760px)");
  });

  it("keeps canonical Map controls in a visible overlay layer", () => {
    const widgetCss = readFileSync(
      new URL("./components/styles/WorkshopCanvasWidgets.css", import.meta.url),
      "utf8",
    );
    expect(widgetCss).toContain(".workshop-map-basemap-picker,");
    expect(widgetCss).toContain(".workshop-map-interactions");
    expect(widgetCss).toContain("z-index: 5");
    expect(widgetCss).toContain(".workshop-map-selection-panel");
    expect(widgetCss).toContain(".workshop-map-preview:has(.workshop-map-interactions)");
    expect(widgetCss).toContain(".workshop-map-interactions {");
    expect(widgetCss).toContain("max-width: calc(100% - 64px)");
    const mapView = readFileSync(
      new URL("./components/WorkshopMapWidgetView.tsx", import.meta.url),
      "utf8",
    );
    expect(mapView).toContain('i18n.t("workshop.map.openFullMap")');
    expect(mapView).toContain('className="workshop-map-empty" role="status"');
    expect(mapView).toContain('icon="info-sign"');
  });

  it("auto-opens an existing draft and loads unsaved canonical ObjectSets by object type", () => {
    const activeEditor = readFileSync(new URL("./WorkshopCanonicalApp.tsx", import.meta.url), "utf8");
    const modulePreview = readFileSync(new URL("./components/WorkshopCanonicalModulePreview.tsx", import.meta.url), "utf8");
    const activeSources = `${activeEditor}\n${modulePreview}`;
    expect(activeSources).toContain("openRecord(records.find");
    expect(activeSources).toContain("loadWorkshopCanonicalObjectType");
    expect(activeSources).toContain("definition.objectTypeIds");
    expect(activeSources).not.toContain("if (!binding || !savedObjectSetKey)");
  });

  it("routes user Action submissions through the governed proposal mode", () => {
    const client = readFileSync(new URL("./clients/workshopClient.ts", import.meta.url), "utf8");
    expect(client).toContain('mode: "submit"');
    expect(client).not.toMatch(/mode:\s*"submit"[\s\S]{0,120}dryRun:\s*true/);
  });

  it("keeps the official Map configuration hierarchy behind bounded components", () => {
    const widgetEditor = readFileSync(
      new URL("./components/WorkshopCanonicalContractEditors.tsx", import.meta.url),
      "utf8",
    );
    const configurationDirectory = new URL("./components/configuration/", import.meta.url);
    const configurationFiles = readdirSync(configurationDirectory)
      .filter((file) => file.endsWith(".tsx") && !file.endsWith(".test.tsx"));
    expect(widgetEditor).toContain("WorkshopMapConfigurationEditor");
    expect(configurationFiles).toEqual(expect.arrayContaining([
      "WorkshopMapConfigurationEditor.tsx",
      "WorkshopMapDrawingConfigurationEditor.tsx",
      "WorkshopMapLocalConfigurationEditor.tsx",
      "WorkshopMapObjectLayerEditor.tsx",
      "WorkshopMapSharedStyleEditor.tsx",
      "WorkshopMapGeometryDisplayEditor.tsx",
      "WorkshopMapInterfaceConfigurationEditor.tsx",
      "WorkshopMapTemplateConfigurationEditor.tsx",
      "WorkshopMapValueSourceEditor.tsx",
      "WorkshopMapLoadingMethodConfiguration.tsx",
      "WorkshopMapOpacityConfiguration.tsx",
      "WorkshopMapPointDisplayConfiguration.tsx",
      "WorkshopMapPointGeometryConfiguration.tsx",
      "WorkshopMapTrackConfiguration.tsx",
      "WorkshopMapChoroplethConfiguration.tsx",
    ]));
    for (const file of configurationFiles) {
      const source = readFileSync(new URL(file, configurationDirectory), "utf8");
      expect(source.split(/\r?\n/).length, file).toBeLessThan(300);
    }
    const templatePreview = readFileSync(
      new URL("./components/WorkshopCanonicalMapTemplatePreview.tsx", import.meta.url),
      "utf8",
    );
    const templateEditor = readFileSync(
      new URL("./components/configuration/WorkshopMapTemplateConfigurationEditor.tsx", import.meta.url),
      "utf8",
    );
    const templateSections = readFileSync(
      new URL("./components/configuration/WorkshopMapTemplateConfigurationSections.tsx", import.meta.url),
      "utf8",
    );
    expect(templateEditor).not.toContain('t("workshop.map.resourceControl")');
    expect(templateSections).toContain('t("workshop.map.resourceControl")');
    expect(templatePreview).toContain('lazy(async () =>');
    expect(templatePreview).toContain('import("../../map/app/MapApp")');
  });

  it("keeps the Workshop Map canvas lifecycle split into bounded runtime hooks", () => {
    const widget = readFileSync(
      new URL("./components/WorkshopMapWidget.tsx", import.meta.url),
      "utf8",
    );
    const view = readFileSync(
      new URL("./components/WorkshopMapWidgetView.tsx", import.meta.url),
      "utf8",
    );
    expect(widget.split(/\r?\n/).length, "WorkshopMapWidget.tsx").toBeLessThanOrEqual(1_800);
    expect(widget).toContain("WorkshopMapWidgetView");
    expect(widget).not.toContain("<MapTimeline");
    expect(widget).not.toContain("<MapObjectSelectionDetail");
    expect(view).toContain("export function WorkshopMapWidgetView");
    expect(view).toContain("<MapTimeline");
    expect(view).toContain("<WorkshopMapObservability");
    expect(view.split(/\r?\n/).length, "WorkshopMapWidgetView.tsx").toBeLessThanOrEqual(900);
    expect(widget).toContain("useWorkshopMapMarkers({");
    expect(widget).toContain("useWorkshopMapHeatmapLayers({");
    expect(widget).toContain("useWorkshopMapRuntimeLinks({");
    expect(widget).toContain("useWorkshopMapGeoshapeLayer({");

    const runtimeFiles = [
      "useWorkshopMapMarkers.ts",
      "useWorkshopMapSupplementalLayers.ts",
      "useWorkshopMapGeoshapeLayer.ts",
      "useWorkshopMapRuntimeInitialization.ts",
    ];
    for (const file of runtimeFiles) {
      const source = readFileSync(new URL(`./runtime/${file}`, import.meta.url), "utf8");
      expect(source.split(/\r?\n/).length, file).toBeLessThanOrEqual(300);
    }
  });

  it("keeps the widget inspector entrypoint separate from setup and display panels", () => {
    const inspector = readFileSync(
      new URL("./components/inspector/WorkshopWidgetInspector.tsx", import.meta.url),
      "utf8",
    );
    const setupPanels = readFileSync(
      new URL("./components/inspector/WorkshopWidgetInspectorPanels.tsx", import.meta.url),
      "utf8",
    );
    const displayPanels = readFileSync(
      new URL("./components/inspector/WorkshopWidgetInspectorDisplay.tsx", import.meta.url),
      "utf8",
    );
    expect(inspector.split(/\r?\n/).length, "WorkshopWidgetInspector.tsx").toBeLessThanOrEqual(450);
    expect(setupPanels.split(/\r?\n/).length, "WorkshopWidgetInspectorPanels.tsx").toBeLessThanOrEqual(1_600);
    expect(displayPanels.split(/\r?\n/).length, "WorkshopWidgetInspectorDisplay.tsx").toBeLessThanOrEqual(300);
    expect(inspector).toContain("WorkshopWidgetInspectorPanels");
    expect(inspector).toContain("WorkshopWidgetInspectorDisplay");
    expect(inspector).not.toContain("function ActionFormSetup");
    expect(setupPanels).toContain("export function ActionFormSetup");
    expect(displayPanels).toContain("export function WidgetDisplaySetup");
  });

  it("has a native canonical renderer for every registered Workshop widget kind", () => {
    const activeEditor = readFileSync(new URL("./WorkshopCanonicalApp.tsx", import.meta.url), "utf8");
    const modulePreview = readFileSync(new URL("./components/WorkshopCanonicalModulePreview.tsx", import.meta.url), "utf8");
    const standardWidgets = readFileSync(new URL("./components/WorkshopCanonicalStandardWidgetPreview.tsx", import.meta.url), "utf8");
    const actionWidgets = readFileSync(new URL("./components/WorkshopCanonicalActionWidgetPreview.tsx", import.meta.url), "utf8");
    const nativeSources = `${activeEditor}\n${modulePreview}\n${standardWidgets}\n${actionWidgets}`;
    for (const kind of WORKSHOP_WIDGET_KINDS) {
      expect(nativeSources, kind).toContain(`"${kind}"`);
    }
    expect(nativeSources).toContain("isCanonicalStandardWidget(widget.kind)");
    expect(nativeSources).toContain('widget.kind === "actionForm" || widget.kind === "buttonGroup"');
  });

  it("keeps the canonical editor and runtime preview split into bounded modules", () => {
    const activeEditor = readFileSync(new URL("./WorkshopCanonicalApp.tsx", import.meta.url), "utf8");
    const workspace = readFileSync(new URL("./components/WorkshopCanonicalWorkspace.tsx", import.meta.url), "utf8");
    const editors = readFileSync(new URL("./components/WorkshopCanonicalEditors.tsx", import.meta.url), "utf8");
    const topbar = readFileSync(new URL("./components/WorkshopTopbar.tsx", import.meta.url), "utf8");
    const modulePreview = readFileSync(new URL("./components/WorkshopCanonicalModulePreview.tsx", import.meta.url), "utf8");
    const shellCss = readFileSync(new URL("./WorkshopShell.css", import.meta.url), "utf8");
    expect(activeEditor.split(/\r?\n/).length, "WorkshopCanonicalApp.tsx").toBeLessThanOrEqual(1_000);
    expect(workspace.split(/\r?\n/).length, "WorkshopCanonicalWorkspace.tsx").toBeLessThanOrEqual(500);
    expect(editors.split(/\r?\n/).length, "WorkshopCanonicalEditors.tsx").toBeLessThanOrEqual(400);
    expect(activeEditor).toContain("WorkshopCanonicalWorkspace");
    expect(activeEditor).toContain("function selectPage(pageId: string)");
    expect(activeEditor).toContain("if (selectedPageId !== pageId) setSelectedWidgetId(null);");
    expect(activeEditor).toContain("function selectPanel(nextPanel: EditorPanel)");
    expect(activeEditor).toContain('if (nextPanel !== "layers") setSelectedWidgetId(null);');
    expect(activeEditor).toContain("setSelectedWidgetId(null);");
    expect(activeEditor).toContain('nextPanel === "objects"');
    expect(activeEditor).toContain('selectedVariable.type.kind !== "object_set"');
    expect(activeEditor).not.toContain("<ModulePreview");
    expect(activeEditor).not.toContain("<VariablesEditor");
    expect(workspace).toContain("export function WorkshopCanonicalWorkspace");
    expect(workspace).toContain("<ModulePreview");
    expect(workspace).toContain("<VariablesEditor");
    expect(workspace).not.toContain("loadWorkshopDraftRecords");
    expect(workspace).not.toContain("record.version");
    expect(workspace).not.toContain("app.version");
    expect(workspace).not.toContain('icon="git-branch"');
    expect(workspace).not.toContain(">main<");
    expect(workspace).toContain("WorkshopPanelEmpty");
    expect(workspace).toContain("collectLayoutWidgetIds");
    expect(workspace).toContain("selectedPageWidgets");
    expect(workspace).toContain("workshop-layers-scope-title");
    expect(workspace).toContain("collectLayoutVariableIds");
    expect(workspace).toContain("selectedPageVariableIds");
    expect(workspace).toContain("workshop-variable-search");
    expect(workspace).toContain("searchForWidget");
    expect(workspace).toContain("filteredSelectedPageWidgets");
    expect(workspace).toContain("WorkshopMobilePanelTabs");
    expect(shellCss).toContain(".workshop-panel-search");
    expect(workspace).toContain("workshop-variable-catalog-disclosure");
    expect(workspace).not.toContain("module.widgets.map((widget) => <MenuItem key={widget.id} active={widget.id === selectedWidgetId}");
    expect(workspace).toContain('document.querySelector<HTMLElement>(".workshop-native-canonical__catalog")?.scrollTo({ top: 0, left: 0 })');
    expect(workspace).toContain('className={panel === item.id ? "active" : ""}');
    expect(workspace).toContain("minimal");
    expect(workspace).toContain("onWidgetSelect");
    expect(editors).toContain("export function VariablesEditor");
    expect(editors).toContain("export function SettingsEditor");
    expect(topbar).not.toContain('icon="undo"');
    expect(topbar).not.toContain('icon="redo"');
    expect(topbar).not.toContain('icon="more"');
    expect(topbar).toContain('className="workshop-save-draft-action"');
    expect(topbar).toContain('className="workshop-publish-action"');
    expect(topbar).not.toContain('className="bp6-button bp6-');
    expect(modulePreview.split(/\r?\n/).length, "WorkshopCanonicalModulePreview.tsx").toBeLessThanOrEqual(1_000);
    expect(modulePreview).toContain("PreviewWidgetFrame");
    expect(modulePreview).toContain('role={onSelect ? "button" : "group"}');
    expect(modulePreview).toContain('event.key !== "Enter" && event.key !== " "');
  });

  it("keeps the active canonical Workshop path fully type-checked", () => {
    const activeFiles = [
      "WorkshopCanonicalApp.tsx",
      "components/WorkshopCanonicalWorkspace.tsx",
      "components/WorkshopCanonicalEditors.tsx",
      "components/WorkshopCanonicalContractEditors.tsx",
      "components/WorkshopCanonicalCoreWidgetConfiguration.tsx",
      "components/WorkshopCanonicalStandardWidgetPreview.tsx",
      "components/WorkshopCanonicalActionWidgetPreview.tsx",
      "components/WorkshopCanonicalMapPreview.tsx",
      "components/WorkshopCanonicalMapTemplatePreview.tsx",
      "components/WorkshopRuntimePageTabs.tsx",
      "components/WorkshopNestedPreviewTabs.tsx",
      "components/WorkshopMapWidget.tsx",
      "components/WorkshopMapWidgetView.tsx",
      "components/inspector/WorkshopWidgetInspector.tsx",
      "components/inspector/WorkshopWidgetInspectorPanels.tsx",
      "components/inspector/WorkshopWidgetInspectorDisplay.tsx",
      "components/WorkshopMachineryOverviewWidget.tsx",
      "model/workshopLayoutScope.ts",
      "model/workshopCanonicalEventRuntime.ts",
    ];
    for (const file of activeFiles) {
      const source = readFileSync(new URL(`./${file}`, import.meta.url), "utf8");
      expect(source, file).not.toContain("@ts-nocheck");
    }
  });

  it("keeps Workshop Machinery enum loading on the project metadata client", () => {
    const machineryWidget = readFileSync(
      new URL("./components/WorkshopMachineryOverviewWidget.tsx", import.meta.url),
      "utf8",
    );
    expect(machineryWidget).toContain(
      'import { loadMachineryStateEnumValues } from "../../machinery/services/machineryProjectClient";',
    );
    expect(machineryWidget).not.toContain(
      "loadMachineryStateEnumValues,\n  queryMachineryRuntimeProcessOutput",
    );
  });

  it("keeps the Machinery canvas grouped into summary, controls, and graph bands", () => {
    const machineryCss = readFileSync(
      new URL("./components/styles/WorkshopMachineryOverview.css", import.meta.url),
      "utf8",
    );
    expect(machineryCss).toContain(".workshop-machinery-header {");
    expect(machineryCss).toContain("margin: 0 10px 8px;");
    expect(machineryCss).toContain("border-radius: 3px;");
    expect(machineryCss).toContain(".workshop-machinery-toolbar {");
    expect(machineryCss).toContain("background: #f6f7f9;");
    expect(machineryCss).toContain(".workshop-machinery-body {");
    expect(machineryCss).toContain("border-top: 1px solid #d8dce3;");
    const machineryWidget = readFileSync(
      new URL("./components/WorkshopMachineryOverviewWidget.tsx", import.meta.url),
      "utf8",
    );
    expect(machineryWidget).toContain("<MachineryGraphViewport");
    expect(machineryWidget).toContain("fitOnMount");
  });
});
