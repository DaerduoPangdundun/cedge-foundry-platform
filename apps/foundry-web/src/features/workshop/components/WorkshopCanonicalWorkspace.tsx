import {
  Button,
  Callout,
  HTMLSelect,
  Icon,
  InputGroup,
  Menu,
  MenuItem,
  Tag,
} from "@blueprintjs/core";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { MessageKey } from "../../../i18n/core";
import { useI18n } from "../../../i18n/context";
import {
  validateAndCompileWorkshopModule,
  type WorkshopDraftPayload,
  type WorkshopEventBinding,
  type WorkshopPublishApprovalRecord,
  type WorkshopPublishValidationResult,
  type WorkshopVariable,
  type WorkshopVariableType,
  type WorkshopWidgetInstance,
  type WorkshopWidgetManifest,
} from "#shared/workshop";
import type { PlatformApplicationSummary } from "#shared/applications";
import type { ActionType } from "../../../shared/types";
import type { WorkshopDraftRecord, WorkshopSaveStatus } from "../workshopTypes";
import type { WorkshopResourceBinding } from "../model";
import { collectLayoutVariableIds, collectLayoutWidgetIds } from "../model/workshopLayoutScope";
import { WORKSHOP_DATA_PANEL_LABEL_KEY } from "../workshopCanonicalUiLabels";
import {
  workshopEventTriggerLabel,
  workshopVariableTypeLabel,
  workshopWidgetLabel,
} from "../workshopDisplayLabels";
import { WorkshopTopbar } from "./WorkshopTopbar";
import { WorkshopDraftStatusTags } from "./WorkshopDraftStatusTags";
import {
  WorkshopCanonicalEventsEditor,
  WorkshopCanonicalLayoutEditor,
  WorkshopCanonicalWidgetsEditor,
} from "./WorkshopCanonicalContractEditors";
import { ModulePreview } from "./WorkshopCanonicalModulePreview";
import { SettingsEditor, VariablesEditor } from "./WorkshopCanonicalEditors";
import {
  WorkshopPublishValidationPanel,
  WorkshopWidgetCatalogButton,
} from "./WorkshopCanonicalWorkspaceSupport";
import { WorkshopMobilePanelTabs } from "./WorkshopMobilePanelTabs";

export type EditorPanel = "apps" | "overview" | "pages" | "data" | "layers" | "objects" | "settings";

export const WORKSHOP_PANEL_ITEMS: ReadonlyArray<{
  group: "navigation" | "editor" | "configuration";
  id: EditorPanel;
  icon: "applications" | "document" | "page-layout" | "database" | "layers" | "cube" | "cog";
  labelKey: MessageKey;
}> = [
  { group: "navigation", id: "apps", icon: "applications", labelKey: "workshop.panel.apps" },
  { group: "navigation", id: "overview", icon: "document", labelKey: "workshop.panel.overview" },
  { group: "editor", id: "pages", icon: "page-layout", labelKey: "workshop.panel.pages" },
  { group: "editor", id: "data", icon: "database", labelKey: WORKSHOP_DATA_PANEL_LABEL_KEY },
  { group: "editor", id: "layers", icon: "layers", labelKey: "workshop.panel.layers" },
  { group: "editor", id: "objects", icon: "cube", labelKey: "workshop.panel.objects" },
  { group: "configuration", id: "settings", icon: "cog", labelKey: "workshop.panel.settings" },
];

type WorkshopOperationStatus = "idle" | "loading" | "saving" | "saved" | "publishing" | "published" | "error";
type WorkshopCompilation = ReturnType<typeof validateAndCompileWorkshopModule>;

export interface WorkshopCanonicalWorkspaceProps {
  actionTypes: ActionType[];
  appTitle: string;
  approval: WorkshopPublishApprovalRecord | null;
  approvalRequired: boolean;
  binding: WorkshopResourceBinding | null;
  compilation: WorkshopCompilation;
  draftId: string;
  error: string | null;
  module: WorkshopDraftPayload;
  objectTypes: ReadonlyArray<{ id: string; apiName?: string }>;
  panel: EditorPanel;
  previewMode: boolean;
  publishValidation: WorkshopPublishValidationResult | null;
  publishedApps: PlatformApplicationSummary[];
  records: WorkshopDraftRecord[];
  saveStatus: WorkshopSaveStatus;
  selectedPageId: string;
  selectedVariable: WorkshopVariable | null;
  selectedVariableId: string | null;
  selectedWidget: WorkshopWidgetInstance | null;
  selectedWidgetId: string | null;
  status: WorkshopOperationStatus;
  variablesById: Map<string, WorkshopVariable>;
  projectId: string;
  onAddEvent: () => string | void;
  onAddVariable: (kind: WorkshopVariableType["kind"]) => void;
  onAddWidget: (manifest: WorkshopWidgetManifest) => void;
  onChangeVariable: (variable: WorkshopVariable) => void;
  onChangeWidget: (widget: WorkshopWidgetInstance) => void;
  onCreateNew: () => void;
  onOpenRecord: (record: WorkshopDraftRecord) => void;
  onPanelChange: (panel: EditorPanel) => void;
  onPublishDraft: () => void;
  onRemoveVariable: (variableId: string) => void;
  onRemoveWidget: (widgetId: string) => void;
  onRequestPublishApproval: () => void;
  onSaveDraft: () => void;
  onSelectPage: (pageId: string) => void;
  onSelectPublishedApp: (app: PlatformApplicationSummary) => void;
  onSelectVariable: (variableId: string) => void;
  onSelectWidget: (widgetId: string) => void;
  onShare: () => void;
  onTogglePreview: () => void;
  onUpdate: (updater: (current: WorkshopDraftPayload) => WorkshopDraftPayload) => void;
}

export function WorkshopCanonicalWorkspace({
  actionTypes,
  appTitle,
  approval,
  approvalRequired,
  binding,
  compilation,
  draftId,
  error,
  module,
  objectTypes,
  panel,
  previewMode,
  publishValidation,
  publishedApps,
  records,
  saveStatus,
  selectedPageId,
  selectedVariable,
  selectedVariableId,
  selectedWidget,
  selectedWidgetId,
  status,
  variablesById,
  projectId,
  onAddEvent,
  onAddVariable,
  onAddWidget,
  onChangeVariable,
  onChangeWidget,
  onCreateNew,
  onOpenRecord,
  onPanelChange,
  onPublishDraft,
  onRemoveVariable,
  onRemoveWidget,
  onRequestPublishApproval,
  onSaveDraft,
  onSelectPage,
  onSelectPublishedApp,
  onSelectVariable,
  onSelectWidget,
  onShare,
  onTogglePreview,
  onUpdate,
}: WorkshopCanonicalWorkspaceProps) {
  const i18n = useI18n();
  const [inspectorOpen, setInspectorOpen] = useState(defaultInspectorOpen);
  const [navigationOpen, setNavigationOpen] = useState(defaultNavigationOpen);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [variableSearch, setVariableSearch] = useState("");
  const inspectorRef = useRef<HTMLDivElement>(null);
  const inspectorToggleRef = useRef<HTMLButtonElement>(null);
  const activePanelItem = WORKSHOP_PANEL_ITEMS.find((item) => item.id === panel);
  const panelIcon = activePanelItem?.icon ?? "applications";
  const panelLabel = i18n.t(activePanelItem?.labelKey ?? "workshop.panel.overview");
  const variablePanelLabel = panel === "objects"
    ? i18n.t("workshop.panel.objects")
    : i18n.t(WORKSHOP_DATA_PANEL_LABEL_KEY);
  const inspectorTitle = panel === "data" || panel === "objects"
    ? selectedVariable?.name ?? variablePanelLabel
    : panel === "layers"
      ? selectedWidget?.name ?? i18n.t("workshop.panel.layers")
      : panel === "settings"
        ? selectedEventId ?? panelLabel
      : panelLabel;
  const inspectorSubtitle = panel === "data" || panel === "objects"
    ? variablePanelLabel
    : panel === "layers"
      ? i18n.t("workshop.panel.layers")
      : panel === "pages"
        ? i18n.t("workshop.page")
        : panel === "settings"
          ? i18n.t("workshop.panel.settings")
          : i18n.t("workshop.panel.overview");
  const showInspectorSubtitle = inspectorSubtitle !== inspectorTitle;
  const objectVariables = module.variables.filter((variable) => variable.type.kind === "object_set");
  const selectedPage = module.layout.pages.find((page) => page.id === selectedPageId);
  const selectedPageWidgetIds = selectedPage ? collectLayoutWidgetIds(selectedPage.root) : [];
  const widgetsById = new Map(module.widgets.map((widget) => [widget.id, widget]));
  const selectedPageWidgets = selectedPageWidgetIds
    .map((widgetId) => widgetsById.get(widgetId))
    .filter((widget): widget is WorkshopWidgetInstance => Boolean(widget));
  const selectedPageVariableIds = selectedPage
    ? collectLayoutVariableIds(selectedPage.root, widgetsById, variablesById)
    : [];
  const selectedPageVariableIdSet = new Set(selectedPageVariableIds);
  const selectedPageVariables = selectedPageVariableIds
    .map((variableId) => variablesById.get(variableId))
    .filter((variable): variable is WorkshopVariable => Boolean(variable));
  const otherVariables = module.variables.filter((variable) => !selectedPageVariableIdSet.has(variable.id));
  const normalizedVariableSearch = variableSearch.trim().toLocaleLowerCase();
  const matchesVariableSearch = (variable: WorkshopVariable): boolean => !normalizedVariableSearch
    || variable.name.toLocaleLowerCase().includes(normalizedVariableSearch)
    || variable.id.toLocaleLowerCase().includes(normalizedVariableSearch);
  const filteredSelectedPageVariables = selectedPageVariables.filter(matchesVariableSearch);
  const filteredOtherVariables = otherVariables.filter(matchesVariableSearch);
  const filteredSelectedPageWidgets = selectedPageWidgets.filter((widget) => !normalizedVariableSearch || widget.name.toLocaleLowerCase().includes(normalizedVariableSearch) || widget.id.toLocaleLowerCase().includes(normalizedVariableSearch));

  function focusInspectorToggle(): void { window.requestAnimationFrame(() => inspectorToggleRef.current?.focus()); }
  function closeInspector(): void { setInspectorOpen(false); focusInspectorToggle(); }

  useEffect(() => {
    setSelectedEventId((current) => {
      if (current && module.events.some((event) => event.id === current)) return current;
      return module.events[0]?.id ?? null;
    });
  }, [module.events]);

  function handleAddEvent(): void {
    const eventId = onAddEvent();
    if (eventId) setSelectedEventId(eventId);
  }

  useEffect(() => {
    if (panel === "data" || panel === "objects" || panel === "layers" || panel === "pages" || panel === "settings") {
      setInspectorOpen(true);
    }
  }, [panel]);

  useEffect(() => {
    if (!inspectorOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeInspector();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [inspectorOpen]);

  useEffect(() => {
    if (previewMode) setInspectorOpen(false);
  }, [previewMode]);

  useLayoutEffect(() => {
    if (inspectorRef.current) inspectorRef.current.scrollTop = 0;
    document.querySelector<HTMLElement>(".workshop-native-canonical__catalog")?.scrollTo({ top: 0, left: 0 });
  }, [panel, selectedEventId, selectedPageId, selectedVariableId, selectedWidgetId]);

  useEffect(() => {
    if (panel !== "data" && panel !== "layers") setVariableSearch("");
  }, [panel, selectedPageId]);

  return (
    <section className={`workshop-app workshop-native-canonical ${previewMode ? "is-preview" : ""} ${inspectorOpen ? "has-inspector-open" : ""} ${navigationOpen ? "" : "is-navigation-collapsed"}`}>
      <WorkshopTopbar
        activeDraftId={draftId}
        appTitle={appTitle}
        previewMode={previewMode}
        publishApprovalRequired={approvalRequired}
        publishApprovalStatus={approval?.status ?? null}
        saveStatus={saveStatus}
        shareEnabled={publishedApps.some((app) => app.producerAppId === draftId)}
        savingOrPublishing={status === "saving" || status === "publishing"}
        onAppTitleChange={(name) => onUpdate((current) => ({ ...current, name }))}
        onPublishDraft={onPublishDraft}
        onRequestPublishApproval={onRequestPublishApproval}
        onSaveDraft={onSaveDraft}
        onShare={onShare}
        onTogglePreview={onTogglePreview}
      />
      <div className="workshop-shell">
        {inspectorOpen ? (
          <button
            aria-label={i18n.t("workshop.closeInspector")}
            className="workshop-inspector-backdrop"
            type="button"
          onClick={closeInspector}
          />
        ) : null}
        <nav className="workshop-inner-rail" aria-label={i18n.t("workshop.panelNav")}>
          <Button aria-controls="workshop-navigation-panel" aria-expanded={navigationOpen} aria-label={i18n.t(navigationOpen ? "workshop.closeNavigation" : "workshop.openNavigation")} className="workshop-inner-rail__toggle" icon={navigationOpen ? "double-chevron-left" : "double-chevron-right"} minimal onClick={() => setNavigationOpen((current) => !current)} title={i18n.t(navigationOpen ? "workshop.closeNavigation" : "workshop.openNavigation")} />
          {WORKSHOP_PANEL_ITEMS.map((item, index) => {
            const previousItem = WORKSHOP_PANEL_ITEMS[index - 1];
            return (
              <Fragment key={item.id}>
                {previousItem && previousItem.group !== item.group ? <span className="workshop-inner-rail__separator" aria-hidden="true" /> : null}
                <Button
                  aria-current={panel === item.id ? "page" : undefined}
                  aria-label={i18n.t(item.labelKey)}
                  className={panel === item.id ? "active" : ""}
                  icon={item.icon}
                  minimal
                  onClick={() => onPanelChange(item.id)}
                  title={i18n.t(item.labelKey)}
                />
              </Fragment>
            );
          })}
        </nav>

        <aside className="workshop-left-panel" id="workshop-navigation-panel">
          <div className="workshop-left-panel__header">
            <div className="workshop-left-panel__heading">
              <Icon aria-hidden="true" icon={panelIcon} size={16} />
              <strong>{panelLabel}</strong>
            </div>
            <div aria-label={i18n.t("workshop.draftStatus")} className="workshop-left-panel__statuses">
              <WorkshopDraftStatusTags approval={approval} approvalRequired={approvalRequired} status={status} />
            </div>
          </div>
          <div className="workshop-native-canonical__catalog">
            {panel === "apps" ? <>
              <Button className="workshop-new-app-action" fill icon="add" intent="primary" small text={i18n.t("workshop.newApp")} onClick={onCreateNew} />
              <div className="workshop-section-title"><strong>{i18n.t("workshop.drafts")}</strong><Tag minimal>{records.length}</Tag></div>
              {records.length > 0 ? <Menu>{records.map((record) => <MenuItem key={record.draftId} active={record.draftId === draftId} icon="application" text={workshopMenuText(record.title)} onClick={() => onOpenRecord(record)} />)}</Menu> : <WorkshopPanelEmpty icon="application" text={i18n.t("workshop.noDrafts")} />}
              <div className="workshop-section-title"><strong>{i18n.t("workshop.publishedApps")}</strong><Tag minimal>{publishedApps.length}</Tag></div>
              {publishedApps.length > 0 ? <Menu>{publishedApps.map((app) => <MenuItem key={app.applicationId} icon="cloud" text={workshopMenuText(app.title)} onClick={() => onSelectPublishedApp(app)} />)}</Menu> : <WorkshopPanelEmpty icon="cloud" text={i18n.t("workshop.noPublishedApps")} />}
            </> : null}
            {panel === "overview" ? <>
              <div className="workshop-section-title"><strong>{i18n.t("workshop.moduleContract")}</strong></div>
              <div className="workshop-native-canonical__summary-grid">
                <Tag icon="cube">{i18n.t("workshop.import.variables", { count: module.variables.length })}</Tag>
                <Tag icon="widget">{i18n.t("workshop.import.widgets", { count: module.widgets.length })}</Tag>
                <Tag icon="page-layout">{i18n.t("workshop.import.pages", { count: module.layout.pages.length })}</Tag>
                <Tag icon="flows">{i18n.t("workshop.import.events", { count: module.events.length })}</Tag>
              </div>
            </> : null}
            {panel === "pages" ? module.layout.pages.length > 0 ? <Menu>{module.layout.pages.map((page) => <MenuItem key={page.id} active={page.id === selectedPageId} icon="page-layout" text={workshopMenuText(page.title)} onClick={() => onSelectPage(page.id)} />)}</Menu> : <WorkshopPanelEmpty icon="page-layout" text={i18n.t("workshop.noPages")} /> : null}
            {panel === "data" ? <>
              <HTMLSelect
                aria-label={i18n.t("workshop.addVariable")}
                fill
                value=""
                onChange={(event) => onAddVariable(event.target.value as WorkshopVariableType["kind"])}
              >
                <option value="" disabled>{i18n.t("workshop.addVariable")}</option>
                {(["string", "boolean", "numeric", "date", "timestamp", "object_set", "object_set_filter", "struct", "array", "time_series_set"] as const)
                  .map((kind) => <option key={kind} value={kind}>{workshopVariableTypeLabel(kind, i18n)}</option>)}
              </HTMLSelect>
              <InputGroup
                aria-label={i18n.t("workshop.inspector.searchForVariable")}
                className="workshop-panel-search workshop-variable-search"
                leftIcon="search"
                placeholder={i18n.t("workshop.inspector.searchForVariable")}
                value={variableSearch}
                onChange={(event) => setVariableSearch(event.currentTarget.value)}
              />
              <div className="workshop-section-title workshop-variable-scope-title">
                <strong>{selectedPage?.title ?? i18n.t("workshop.page")}</strong>
                <Tag minimal>{filteredSelectedPageVariables.length}</Tag>
              </div>
              {filteredSelectedPageVariables.length > 0
                ? <Menu>{filteredSelectedPageVariables.map((variable) => <MenuItem key={variable.id} active={variable.id === selectedVariableId} icon="database" text={workshopMenuText(variable.name)} label={workshopVariableTypeLabel(variable.type.kind, i18n)} onClick={() => onSelectVariable(variable.id)} />)}</Menu>
                : <WorkshopPanelEmpty icon="database" text={i18n.t("workshop.noVariables")} />}
              {filteredOtherVariables.length > 0 ? <details className="workshop-variable-catalog-disclosure">
                <summary><span>{i18n.t(WORKSHOP_DATA_PANEL_LABEL_KEY)}</span><Tag minimal>{filteredOtherVariables.length}</Tag></summary>
                <Menu>{filteredOtherVariables.map((variable) => <MenuItem key={variable.id} active={variable.id === selectedVariableId} icon="database" text={workshopMenuText(variable.name)} label={workshopVariableTypeLabel(variable.type.kind, i18n)} onClick={() => onSelectVariable(variable.id)} />)}</Menu>
              </details> : null}
            </> : null}
            {panel === "layers" ? <>
              <InputGroup aria-label={i18n.t("workshop.inspector.searchForWidget")} className="workshop-panel-search" leftIcon="search" placeholder={i18n.t("workshop.inspector.searchForWidget")} value={variableSearch} onChange={(event) => setVariableSearch(event.currentTarget.value)} />
              <div className="workshop-section-title workshop-layers-scope-title">
                <strong>{selectedPage?.title ?? i18n.t("workshop.page")}</strong>
                <Tag minimal>{filteredSelectedPageWidgets.length}</Tag>
              </div>
              {filteredSelectedPageWidgets.length > 0
                ? <Menu>{filteredSelectedPageWidgets.map((widget) => <MenuItem key={widget.id} active={widget.id === selectedWidgetId} icon="layers" text={workshopMenuText(widget.name, workshopWidgetLabel(widget.kind, i18n))} title={`${widget.name} · ${workshopWidgetLabel(widget.kind, i18n)}`} onClick={() => onSelectWidget(widget.id)} />)}</Menu>
                : <WorkshopPanelEmpty icon="layers" text={normalizedVariableSearch ? i18n.t("workshop.noMatchingWidgets") : i18n.t("workshop.layersEmpty")} />}
            </> : null}
            {panel === "objects" ? <>
              <HTMLSelect
                aria-label={i18n.t("workshop.addObjectSetVariable")}
                fill
                value=""
                onChange={(event) => onAddVariable(event.target.value as WorkshopVariableType["kind"])}
              >
                <option value="" disabled>{i18n.t("workshop.addVariable")}</option>
                <option value="object_set">{i18n.t("workshop.addObjectSetVariable")}</option>
              </HTMLSelect>
              {objectVariables.length > 0
                ? <Menu>{objectVariables.map((variable) => <MenuItem key={variable.id} active={variable.id === selectedVariableId} icon="cube" text={workshopMenuText(variable.name)} label={variable.definition.kind === "ontology_object_set" && variable.definition.savedObjectSetId ? i18n.t("workshop.status.saved") : i18n.t("workshop.status.draft")} onClick={() => onSelectVariable(variable.id)} />)}</Menu>
                : <WorkshopPanelEmpty icon="cube" text={i18n.t("workshop.noObjects")} />}
            </> : null}
            {panel === "settings" ? <>
              <Button className="workshop-new-app-action" fill icon="add" intent="primary" small text={i18n.t("workshop.addEvent")} onClick={handleAddEvent} />
              {module.events.length > 0
                ? <Menu>{module.events.map((event) => <MenuItem active={event.id === selectedEventId} key={event.id} icon="flows" text={workshopMenuText(event.id)} label={workshopEventTriggerLabel(event.trigger.kind, i18n)} onClick={() => setSelectedEventId(event.id)} />)}</Menu>
                : <WorkshopPanelEmpty icon="flows" text={i18n.t("workshop.noEvents")} />}
            </> : null}
          </div>
        </aside>

        <main className={`workshop-canvas ${previewMode ? "is-preview" : ""}`}>
          <div className={previewMode ? "workshop-preview-bar" : "workshop-canvas-toolbar"}>
            {previewMode ? <><Icon icon="eye-open" /><span>{i18n.t("workshop.previewMode")}</span></> : <>
              <WorkshopMobilePanelTabs
                activePanel={panel}
                items={WORKSHOP_PANEL_ITEMS.map((item) => ({ id: item.id, icon: item.icon, label: i18n.t(item.labelKey) }))}
                moreLabel={i18n.t("workshop.morePanels")}
                onPanelChange={(nextPanel) => onPanelChange(nextPanel as EditorPanel)}
              />
              <div className="workshop-toolbar-group">
                <Icon aria-hidden="true" className="workshop-toolbar-label-icon" icon="layout-grid" size={14} />
                <strong className="workshop-toolbar-label">{i18n.t("workshop.canvas")}</strong>
                <Button active={panel === "pages"} aria-pressed={panel === "pages"} icon="page-layout" small text={i18n.t("workshop.panel.pages")} title={i18n.t("workshop.panel.pages")} onClick={() => onPanelChange("pages")} />
              </div>
              <span className="workshop-toolbar-widget-action">
                <WorkshopWidgetCatalogButton onAdd={(manifest) => { onPanelChange("layers"); onAddWidget(manifest); }} />
              </span>
              <div className="workshop-toolbar-divider" aria-hidden="true" />
              <div className="workshop-toolbar-group workshop-toolbar-group--compact">
                <Button active={panel === "data"} aria-pressed={panel === "data"} icon="database" minimal small text={i18n.t(WORKSHOP_DATA_PANEL_LABEL_KEY)} title={i18n.t(WORKSHOP_DATA_PANEL_LABEL_KEY)} onClick={() => onPanelChange("data")} />
                <Button active={panel === "objects"} aria-pressed={panel === "objects"} icon="cube" minimal small text={i18n.t("workshop.panel.objects")} title={i18n.t("workshop.panel.objects")} onClick={() => onPanelChange("objects")} />
              </div>
              <div className="workshop-toolbar-actions">
                <Tag className="workshop-toolbar-status-tag" minimal>{i18n.t("workshop.import.pages", { count: module.layout.pages.length })}</Tag>
                <Tag className="workshop-toolbar-status-tag" minimal>{i18n.t("workshop.import.widgets", { count: module.widgets.length })}</Tag>
                <Button
                  aria-controls="workshop-inspector"
                  aria-expanded={inspectorOpen}
                  aria-label={i18n.t(inspectorOpen ? "workshop.closeInspector" : "workshop.openInspector")}
                  className="workshop-inspector-toggle"
                  icon="properties"
                  minimal
                  small
                  ref={inspectorToggleRef}
                  title={i18n.t(inspectorOpen ? "workshop.closeInspector" : "workshop.openInspector")}
                  onClick={() => (inspectorOpen ? closeInspector() : setInspectorOpen(true))}
                />
              </div>
            </>}
          </div>
          <div className="workshop-native-canonical__canvas-body">
            <div aria-atomic="false" aria-live="polite" className="workshop-native-canonical__status-stack">
              {error ? <Callout intent="danger" title={i18n.t("workshop.operationFailed")}>{error}</Callout> : null}
              <WorkshopPublishValidationPanel validation={publishValidation} />
              {!compilation.ok ? <Callout intent="warning" title={i18n.t("workshop.moduleIssues", { count: compilation.issues.length })}>{compilation.issues.slice(0, 6).map((issue) => <div key={`${issue.path}:${issue.code}`}>{issue.path}: {issue.message}</div>)}</Callout> : null}
            </div>
            <ModulePreview onLayoutUpdate={previewMode ? undefined : onUpdate} actionTypes={actionTypes} binding={binding} compiled={compilation.compiled} module={module} onPageIdChange={onSelectPage} onWidgetSelect={previewMode ? undefined : (widgetId) => { onPanelChange("layers"); onSelectWidget(widgetId); }} pageId={selectedPageId} projectId={projectId} selectedWidgetId={selectedWidgetId} variablesById={variablesById} />
          </div>
        </main>

        <aside aria-describedby={showInspectorSubtitle ? "workshop-inspector-subtitle" : undefined} aria-labelledby="workshop-inspector-title" className="workshop-right-panel" id="workshop-inspector">
          <div className="workshop-inspector-titlebar">
            <div className="workshop-inspector-title">
              <Icon aria-hidden="true" icon={panelIcon} size={16} />
              <h2 id="workshop-inspector-title">{inspectorTitle}</h2>
            </div>
            {showInspectorSubtitle ? <span id="workshop-inspector-subtitle">{inspectorSubtitle}</span> : null}
            <Button
              aria-label={i18n.t("workshop.closeInspector")}
              className="workshop-inspector-close"
              icon="cross"
              minimal
              small
              title={i18n.t("workshop.closeInspector")}
              onClick={closeInspector}
            />
          </div>
          <div className="workshop-native-canonical__inspector" ref={inspectorRef}>
            {panel === "apps" || panel === "overview" ? <SettingsEditor module={module} onChange={onUpdate} /> : null}
            {panel === "data" || panel === "objects" ? <VariablesEditor objectTypes={objectTypes} variables={module.variables} selected={selectedVariable} onAdd={onAddVariable} onSelect={onSelectVariable} onChange={onChangeVariable} onRemove={onRemoveVariable} /> : null}
            {panel === "layers" ? <WorkshopCanonicalWidgetsEditor actionTypes={actionTypes} projectId={projectId} variables={module.variables} widgets={module.widgets} selected={selectedWidget} onAdd={onAddWidget} onSelect={onSelectWidget} onChange={onChangeWidget} onOpenDataPanel={() => onPanelChange("data")} onRemove={onRemoveWidget} /> : null}
            {panel === "pages" ? <WorkshopCanonicalLayoutEditor module={module} selectedPageId={selectedPageId} onSelectPage={onSelectPage} onDefaultPageChange={(defaultPageId) => onUpdate((current) => ({ ...current, settings: { ...current.settings, defaultPageId } }))} onChange={(layout: WorkshopDraftPayload["layout"]) => onUpdate((current) => ({ ...current, layout }))} /> : null}
            {panel === "settings" ? <><WorkshopCanonicalEventsEditor events={module.events} onAdd={handleAddEvent} onChange={(events: WorkshopEventBinding[]) => onUpdate((current) => ({ ...current, events }))} selectedEventId={selectedEventId} showAddAction={false} overlays={module.layout.overlays} pages={module.layout.pages} variables={module.variables} widgets={module.widgets} /><SettingsEditor module={module} onChange={onUpdate} /></> : null}
          </div>
        </aside>
      </div>
    </section>
  );
}

function workshopMenuText(value: string, detail?: string): JSX.Element {
  return <span className="workshop-canonical__menu-label" title={detail ? `${value} · ${detail}` : value}>{value}</span>;
}

function defaultInspectorOpen(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return true;
  return window.matchMedia("(min-width: 1181px)").matches;
}

function defaultNavigationOpen(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return true;
  return window.matchMedia("(min-width: 861px)").matches;
}

function WorkshopPanelEmpty({ icon, text }: { icon: "application" | "cloud" | "page-layout" | "database" | "layers" | "cube" | "flows"; text: string }) {
  return <div className="workshop-canonical__empty-state" role="status"><Icon icon={icon} aria-hidden="true" /><span>{text}</span></div>;
}
