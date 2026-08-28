// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
import { Button, Icon, InputGroup, Switch, Tag, TextArea } from "@blueprintjs/core";
import type { PlatformApplicationSummary } from "#shared/applications";
import type { WorkshopPublishApprovalRecord } from "#shared/workshop";
import { useI18n } from "../../../i18n/context";
import type { ActionType, ObjectType } from "../../../shared/types";
import { count, statusIntent } from "../../../shared/utils";
import { objectTypeDisplayName } from "../../../shared/foundry-model";
import { templateOptions, widgetPalette } from "../workshopConfig";
import { workshopVariableWithRuntimeObjectSetMetadata } from "../model/runtimeObjectSetMetadata";
import { WorkshopPageBar } from "./WorkshopPageBar";
import type {
  CanvasSection,
  LayoutDirection,
  ObjectSetVariable,
  Page,
  PlacedWidget,
  Toolbox,
  WorkshopDataSource,
  WorkshopDraftRecord,
  WorkshopPanel,
  WorkshopPanelItem,
  WorkshopRuntimeObjectSetMetadata,
  WorkshopTemplateId
} from "../workshopTypes";

export function WorkshopSidebar({
  activeDraftId,
  activeObject,
  activePageId,
  appObjectTypes,
  activePanel,
  canvasSections,
  dataSources,
  dataSourceCandidates,
  draftRecords,
  filteredObjectTypes,
  hideDividers,
  lastSavedLabel,
  layoutDirection,
  localQuery,
  objectTypes,
  objectVariables,
  runtimeObjectSetMetadata,
  panelItems,
  pages,
  placedWidgets,
  publishApprovalRequired,
  publishApprovalStatus,
  publishedAppRows,
  publishedAppsCount,
  purpose,
  relatedActions,
  relatedToolboxes,
  selectedSectionId,
  selectedWidgetInstanceId,
  formatDraftTimestamp,
  onActivePanelChange,
  onAddDataSource,
  onAddPage,
  onAddSection,
  onApplyTemplate,
  onCreateNewDraft,
  onLayoutDirectionChange,
  onLocalQueryChange,
  onPublishedAppSelect,
  onPurposeChange,
  onPageChange,
  onRemovePage,
  onRenamePage,
  onRemoveDataSource,
  onSelectDraftRecord,
  onSelectObject,
  onSelectObjectType,
  onSelectSection,
  onSelectWidget,
  onToggleHideDividers,
  sectionTitle
}: {
  activeDraftId: string;
  activeObject: ObjectType | null;
  activePageId: string;
  appObjectTypes: ObjectType[];
  activePanel: WorkshopPanel;
  canvasSections: CanvasSection[];
  dataSources: WorkshopDataSource[];
  dataSourceCandidates: WorkshopDataSource[];
  draftRecords: WorkshopDraftRecord[];
  filteredObjectTypes: ObjectType[];
  hideDividers: boolean;
  lastSavedLabel: string;
  layoutDirection: LayoutDirection;
  localQuery: string;
  objectTypes: ObjectType[];
  objectVariables: ObjectSetVariable[];
  runtimeObjectSetMetadata: WorkshopRuntimeObjectSetMetadata;
  panelItems: WorkshopPanelItem[];
  pages: Page[];
  placedWidgets: PlacedWidget[];
  publishApprovalRequired: boolean;
  publishApprovalStatus: WorkshopPublishApprovalRecord["status"] | null;
  publishedAppRows: PlatformApplicationSummary[];
  publishedAppsCount: number;
  purpose: string;
  relatedActions: ActionType[];
  relatedToolboxes: Toolbox[];
  selectedSectionId: string;
  selectedWidgetInstanceId: string | null;
  formatDraftTimestamp: (value: string | undefined) => string;
  onActivePanelChange: (panel: WorkshopPanel) => void;
  onAddDataSource: (dataSource: WorkshopDataSource) => void;
  onAddPage: () => void;
  onAddSection: () => void;
  onApplyTemplate: (templateId: WorkshopTemplateId) => void | Promise<void>;
  onCreateNewDraft: () => void;
  onLayoutDirectionChange: (layoutDirection: LayoutDirection) => void;
  onLocalQueryChange: (query: string) => void;
  onPublishedAppSelect: (app: PlatformApplicationSummary) => void;
  onPurposeChange: (purpose: string) => void;
  onPageChange: (pageId: string) => void;
  onRemovePage: (pageId: string) => void;
  onRenamePage: (pageId: string, title: string) => void;
  onRemoveDataSource: (dataSourceId: string) => void;
  onSelectDraftRecord: (record: WorkshopDraftRecord) => void;
  onSelectObject: (objectType: ObjectType) => void | Promise<void>;
  onSelectObjectType: (objectType: ObjectType) => void;
  onSelectSection: (sectionId: string) => void;
  onSelectWidget: (widget: PlacedWidget) => void;
  onToggleHideDividers: () => void;
  sectionTitle: (section: CanvasSection, index: number) => string;
}) {
  const i18n = useI18n();
  const activePanelLabel = panelItems.find((item) => item.id === activePanel)?.label ?? i18n.t("workshop.panel.overview");
  const approvalStatusLabel = publishApprovalStatus
    ? {
        approved: i18n.t("workshop.approval.approved"),
        pending: i18n.t("workshop.approval.pending"),
        rejected: i18n.t("workshop.approval.rejected")
      }[publishApprovalStatus]
    : "";
  const approvalStatusIcon = publishApprovalStatus === "approved"
    ? "tick-circle"
    : publishApprovalStatus === "rejected"
      ? "cross-circle"
      : "time";

  return (
    <>
      <nav className="workshop-inner-rail" aria-label={i18n.t("workshop.panelNav")}>
        {panelItems.map((item) => (
          <button className={activePanel === item.id ? "active" : ""} key={item.id} onClick={() => onActivePanelChange(item.id)} title={item.label} type="button">
            <Icon icon={item.icon as never} />
          </button>
        ))}
      </nav>

      <aside className="workshop-left-panel">
        <div className="workshop-left-panel__header">
          <strong>{activePanelLabel}</strong>
          <div className="workshop-left-panel__statuses" aria-label={i18n.t("workshop.draftStatus")}>
            <Tag minimal icon="git-branch">{i18n.t("common.mainBranch")}</Tag>
            <Tag minimal icon="cloud-upload">{lastSavedLabel}</Tag>
            {publishApprovalStatus ? (
              <Tag minimal icon={approvalStatusIcon}>{approvalStatusLabel}</Tag>
            ) : null}
            {publishApprovalRequired ? (
              <Tag minimal icon="lock">{i18n.t("workshop.approval.required")}</Tag>
            ) : null}
          </div>
        </div>

        {activePanel === "apps" ? (
          <AppsPanel
            activeDraftId={activeDraftId}
            draftRecords={draftRecords}
            formatDraftTimestamp={formatDraftTimestamp}
            publishedAppRows={publishedAppRows}
            publishedAppsCount={publishedAppsCount}
            onCreateNewDraft={onCreateNewDraft}
            onPublishedAppSelect={onPublishedAppSelect}
            onSelectDraftRecord={onSelectDraftRecord}
          />
        ) : null}

        {activePanel === "overview" ? (
          <OverviewPanel
            activeObject={activeObject}
            appObjectTypes={appObjectTypes}
            objectVariables={objectVariables}
            runtimeObjectSetMetadata={runtimeObjectSetMetadata}
            publishedAppRows={publishedAppRows}
            purpose={purpose}
            relatedActions={relatedActions}
            relatedToolboxes={relatedToolboxes}
            onPublishedAppSelect={onPublishedAppSelect}
            onPurposeChange={onPurposeChange}
            onSelectObjectType={onSelectObjectType}
            onShowObjectsPanel={() => onActivePanelChange("objects")}
          />
        ) : null}

        {activePanel === "pages" ? (
          <WorkshopPageBar
            activePageId={activePageId}
            pages={pages}
            onAddPage={onAddPage}
            onPageChange={onPageChange}
            onRemovePage={onRemovePage}
            onRenamePage={onRenamePage}
          />
        ) : null}

        {activePanel === "layers" ? (
          <LayersPanel
            canvasSections={canvasSections}
            placedWidgets={placedWidgets}
            selectedSectionId={selectedSectionId}
            selectedWidgetInstanceId={selectedWidgetInstanceId}
            onAddSection={onAddSection}
            onSelectSection={onSelectSection}
            onSelectWidget={onSelectWidget}
            sectionTitle={sectionTitle}
          />
        ) : null}

        {activePanel === "dataSources" ? (
          <DataSourcesPanel
            candidates={dataSourceCandidates}
            dataSources={dataSources}
            query={localQuery}
            onAddDataSource={onAddDataSource}
            onQueryChange={onLocalQueryChange}
            onRemoveDataSource={onRemoveDataSource}
          />
        ) : null}

        {activePanel === "objects" ? (
          <ObjectsPanel
            activeObject={activeObject}
            filteredObjectTypes={filteredObjectTypes}
            localQuery={localQuery}
            objectVariables={objectVariables}
            onLocalQueryChange={onLocalQueryChange}
            onSelectObject={onSelectObject}
          />
        ) : null}

        {activePanel === "settings" ? (
          <SettingsPanel
            hideDividers={hideDividers}
            lastSavedLabel={lastSavedLabel}
            layoutDirection={layoutDirection}
            onApplyTemplate={onApplyTemplate}
            onLayoutDirectionChange={onLayoutDirectionChange}
            onToggleHideDividers={onToggleHideDividers}
          />
        ) : null}
      </aside>
    </>
  );
}

function AppsPanel({
  activeDraftId,
  draftRecords,
  formatDraftTimestamp,
  publishedAppRows,
  publishedAppsCount,
  onCreateNewDraft,
  onPublishedAppSelect,
  onSelectDraftRecord
}: {
  activeDraftId: string;
  draftRecords: WorkshopDraftRecord[];
  formatDraftTimestamp: (value: string | undefined) => string;
  publishedAppRows: PlatformApplicationSummary[];
  publishedAppsCount: number;
  onCreateNewDraft: () => void;
  onPublishedAppSelect: (app: PlatformApplicationSummary) => void;
  onSelectDraftRecord: (record: WorkshopDraftRecord) => void;
}) {
  const i18n = useI18n();

  return (
    <>
      <Button className="workshop-new-app-action" fill small intent="primary" icon="add" onClick={onCreateNewDraft}>
        {i18n.t("workshop.newApp")}
      </Button>
      <section className="workshop-side-section">
        <div className="workshop-section-title">
          <strong>{i18n.t("workshop.drafts")}</strong>
          <Tag minimal>{i18n.number(draftRecords.length)}</Tag>
        </div>
        {draftRecords.length ? (
          <div className="workshop-app-list">
            {draftRecords.map((record) => (
              <button className={record.draftId === activeDraftId ? "active" : ""} key={record.draftId} onClick={() => onSelectDraftRecord(record)} type="button">
                <Icon icon="document" />
                <span>
                  <strong>{record.title || record.payload.title || i18n.t("workshop.untitledApp")}</strong>
                  <small>{formatDraftTimestamp(record.updatedAt)} / v{record.version}</small>
                </span>
                <Tag minimal>{record.draftId === activeDraftId ? i18n.t("workshop.activeDraft") : i18n.t("status.draft")}</Tag>
              </button>
            ))}
          </div>
        ) : (
          <p className="workshop-config-muted">{i18n.t("workshop.noDrafts")}</p>
        )}
      </section>
      <section className="workshop-side-section">
        <div className="workshop-section-title">
          <strong>{i18n.t("workshop.publishedApps")}</strong>
          <Tag minimal>{i18n.number(publishedAppsCount)}</Tag>
        </div>
        {publishedAppRows.length ? (
          <PublishedAppList apps={publishedAppRows} onSelect={onPublishedAppSelect} />
        ) : (
          <p className="workshop-config-muted">{i18n.t("workshop.noPublishedApps")}</p>
        )}
      </section>
    </>
  );
}

function DataSourcesPanel({
  candidates,
  dataSources,
  query,
  onAddDataSource,
  onQueryChange,
  onRemoveDataSource
}: {
  candidates: WorkshopDataSource[];
  dataSources: WorkshopDataSource[];
  query: string;
  onAddDataSource: (dataSource: WorkshopDataSource) => void;
  onQueryChange: (query: string) => void;
  onRemoveDataSource: (dataSourceId: string) => void;
}) {
  const i18n = useI18n();
  const addedIds = new Set(dataSources.map((source) => source.id));
  const sourceMatchesQuery = (source: WorkshopDataSource) => {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) return true;
    return [source.name, source.sourceType, source.system, source.sourceRid, ...(source.outputs ?? [])]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(normalizedQuery));
  };
  const visibleCandidates = candidates.filter(sourceMatchesQuery);

  return (
    <>
      <InputGroup
        leftIcon="search"
        placeholder={i18n.t("workshop.searchDataSources")}
        value={query}
        onChange={(event) => onQueryChange(event.currentTarget.value)}
      />
      <section className="workshop-side-section">
        <div className="workshop-section-title">
          <strong>{i18n.t("workshop.dataSources")}</strong>
          <Tag minimal>{i18n.number(dataSources.length)}</Tag>
        </div>
        {dataSources.length ? (
          <div className="workshop-data-source-list">
            {dataSources.map((source) => (
              <article key={source.id}>
                <Icon icon={dataSourceIcon(source.sourceType)} />
                <span>
                  <strong>{source.name}</strong>
                  <small>{source.system ?? source.sourceType} / {(source.outputs ?? []).join(", ") || i18n.t("common.notAvailable")}</small>
                </span>
                <Button minimal small icon="cross" aria-label={i18n.t("workshop.removeDataSource")} onClick={() => onRemoveDataSource(source.id)} />
              </article>
            ))}
          </div>
        ) : (
          <p className="workshop-config-muted">{i18n.t("workshop.noDataSources")}</p>
        )}
      </section>
      <section className="workshop-side-section">
        <div className="workshop-section-title">
          <strong>{i18n.t("workshop.availableDataSources")}</strong>
          <Tag minimal>{i18n.number(visibleCandidates.length)}</Tag>
        </div>
        <div className="workshop-data-source-list">
          {visibleCandidates.map((source) => {
            const added = addedIds.has(source.id);
            return (
              <button disabled={added} key={source.id} onClick={() => onAddDataSource(source)} type="button">
                <Icon icon={dataSourceIcon(source.sourceType)} />
                <span>
                  <strong>{source.name}</strong>
                  <small>{source.system ?? source.sourceType}</small>
                </span>
                <Tag minimal intent={added ? "success" : "none"}>{added ? i18n.t("workshop.dataSourceAdded") : i18n.t("workshop.add")}</Tag>
              </button>
            );
          })}
        </div>
      </section>
    </>
  );
}

function dataSourceIcon(sourceType: WorkshopDataSource["sourceType"]): "database" | "cloud" | "globe-network" | "panel-table" | "data-lineage" {
  if (sourceType === "postgres") return "database";
  if (sourceType === "s3") return "cloud";
  if (sourceType === "rest_api") return "globe-network";
  if (sourceType === "dataset") return "panel-table";
  return "data-lineage";
}

function OverviewPanel({
  activeObject,
  appObjectTypes,
  objectVariables,
  runtimeObjectSetMetadata,
  publishedAppRows,
  purpose,
  relatedActions,
  relatedToolboxes,
  onPublishedAppSelect,
  onPurposeChange,
  onSelectObjectType,
  onShowObjectsPanel
}: {
  activeObject: ObjectType | null;
  appObjectTypes: ObjectType[];
  objectVariables: ObjectSetVariable[];
  runtimeObjectSetMetadata: WorkshopRuntimeObjectSetMetadata;
  publishedAppRows: PlatformApplicationSummary[];
  purpose: string;
  relatedActions: ActionType[];
  relatedToolboxes: Toolbox[];
  onPublishedAppSelect: (app: PlatformApplicationSummary) => void;
  onPurposeChange: (purpose: string) => void;
  onSelectObjectType: (objectType: ObjectType) => void;
  onShowObjectsPanel: () => void;
}) {
  const i18n = useI18n();
  const objectCountForType = (objectTypeId: string) => {
    const backingVariable = objectVariables.find((variable) => variable.objectTypeId === objectTypeId && variable.source === "saved_object_set")
      ?? objectVariables.find((variable) => variable.objectTypeId === objectTypeId && !variable.source);
    const renderedVariable = workshopVariableWithRuntimeObjectSetMetadata(backingVariable ?? null, runtimeObjectSetMetadata);
    const count = renderedVariable?.objectSetTotal ?? 0;
    return `${i18n.number(count)}${renderedVariable?.objectSetTotalMode === "lower_bound" ? "+" : ""}`;
  };

  return (
    <>
      <TextArea
        aria-label={i18n.t("workshop.description")}
        autoResize
        className="workshop-overview-description"
        fill
        placeholder={i18n.t("workshop.descriptionPlaceholder")}
        value={purpose}
        onChange={(event) => onPurposeChange(event.currentTarget.value)}
      />
      <section className="workshop-side-section">
        <div className="workshop-section-title">
          <strong>{i18n.t("workshop.objectTypes")}</strong>
          <span className="workshop-section-title-actions">
            <Tag minimal>{i18n.number(appObjectTypes.length)}</Tag>
            <Button
              small
              minimal
              icon="add"
              aria-label={i18n.t("workshop.addObjectType")}
              title={i18n.t("workshop.addObjectType")}
              onClick={onShowObjectsPanel}
            />
          </span>
        </div>
        {appObjectTypes.length ? (
          <div className="workshop-object-list workshop-object-type-list">
            {appObjectTypes.map((objectType) => (
              <button
                className={activeObject?.id === objectType.id ? "active" : ""}
                key={objectType.id}
                onClick={() => onSelectObjectType(objectType)}
                type="button"
              >
                <Icon icon="cube" />
                <span>
                  <strong>{objectTypeDisplayName(objectType, i18n)}</strong>
                </span>
                <Tag minimal>{objectCountForType(objectType.id)}</Tag>
              </button>
            ))}
          </div>
        ) : (
          <div className="workshop-object-empty-card">
            <div className="workshop-object-empty-card__art">
              <Icon icon="cross" />
              <Icon icon="cube" />
              <span />
            </div>
            <p>{i18n.t("workshop.objectTypeHelp")}</p>
          </div>
        )}
      </section>

      <section className="workshop-side-section">
        <div className="workshop-section-title">
          <strong>{i18n.t("workshop.capabilities")}</strong>
        </div>
        <div className="workshop-capability-list">
          <button disabled type="button">
            <Icon icon="endorsed" />
            <span>{i18n.t("workshop.actions")}</span>
            <Tag minimal>{i18n.number(relatedActions.length)}</Tag>
          </button>
          <button disabled type="button">
            <Icon icon="widget" />
            <span>{i18n.t("workshop.customWidgets")}</span>
            <Tag minimal>0</Tag>
          </button>
          <button disabled type="button">
            <Icon icon="properties" />
            <span>{i18n.t("workshop.derivedProperties")}</span>
            <Tag minimal>{i18n.number(activeObject?.derivedSignals?.length ?? 0)}</Tag>
          </button>
          <button disabled type="button">
            <Icon icon="folder-open" />
            <span>{i18n.t("workshop.embeddedResources")}</span>
            <Tag minimal>{i18n.number(relatedToolboxes.length)}</Tag>
          </button>
          <button disabled type="button">
            <Icon icon="function" />
            <span>{i18n.t("workshop.functions")}</span>
            <Tag minimal>0</Tag>
          </button>
        </div>
      </section>

      <section className="workshop-history-card">
        <strong>{i18n.t("workshop.history")}</strong>
        {publishedAppRows.length ? (
          <PublishedAppList apps={publishedAppRows} onSelect={onPublishedAppSelect} showActionCount />
        ) : (
          <span>{i18n.t("workshop.historyItem")}</span>
        )}
      </section>
    </>
  );
}

function LayersPanel({
  canvasSections,
  placedWidgets,
  selectedSectionId,
  selectedWidgetInstanceId,
  onAddSection,
  onSelectSection,
  onSelectWidget,
  sectionTitle
}: {
  canvasSections: CanvasSection[];
  placedWidgets: PlacedWidget[];
  selectedSectionId: string;
  selectedWidgetInstanceId: string | null;
  onAddSection: () => void;
  onSelectSection: (sectionId: string) => void;
  onSelectWidget: (widget: PlacedWidget) => void;
  sectionTitle: (section: CanvasSection, index: number) => string;
}) {
  const i18n = useI18n();

  return (
    <section className="workshop-side-section workshop-layer-tree">
      <div className="workshop-section-title">
        <strong>{i18n.t("workshop.panel.layers")}</strong>
        <Button small minimal icon="add" onClick={onAddSection} />
      </div>
      {canvasSections.map((section, sectionIndex) => {
        const sectionWidgets = placedWidgets.filter((widget) => widget.sectionId === section.id);
        return (
          <div className={`workshop-layer-section ${selectedSectionId === section.id ? "active" : ""}`} key={section.id}>
            <button onClick={() => onSelectSection(section.id)} type="button">
              <Icon icon="page-layout" />
              <span>{sectionTitle(section, sectionIndex)}</span>
              <Tag minimal>{i18n.t("workshop.sectionWidgets", { count: i18n.number(sectionWidgets.length) })}</Tag>
            </button>
            <div>
              {sectionWidgets.map((widget) => {
                const widgetDefinition = widgetPalette.find((candidate) => candidate.id === widget.kind) ?? widgetPalette[0];
                return (
                  <button
                    className={selectedWidgetInstanceId === widget.id ? "active" : ""}
                    key={widget.id}
                    onClick={() => onSelectWidget(widget)}
                    type="button"
                  >
                    <Icon icon={widgetDefinition.icon as never} />
                    <span>{i18n.t(widgetDefinition.labelKey)}</span>
                  </button>
                );
              })}
              {!sectionWidgets.length ? <p>{i18n.t("workshop.layersEmpty")}</p> : null}
            </div>
          </div>
        );
      })}
    </section>
  );
}

function ObjectsPanel({
  activeObject,
  filteredObjectTypes,
  localQuery,
  objectVariables,
  onLocalQueryChange,
  onSelectObject
}: {
  activeObject: ObjectType | null;
  filteredObjectTypes: ObjectType[];
  localQuery: string;
  objectVariables: ObjectSetVariable[];
  onLocalQueryChange: (query: string) => void;
  onSelectObject: (objectType: ObjectType) => void | Promise<void>;
}) {
  const i18n = useI18n();

  return (
    <section className="workshop-side-section workshop-objects-panel">
      <div className="workshop-section-title">
        <strong>{i18n.t("workshop.availableObjectTypes")}</strong>
        <Tag minimal>{i18n.number(filteredObjectTypes.length)}</Tag>
      </div>
      <InputGroup
        leftIcon="search"
        placeholder={i18n.t("workshop.searchObjects")}
        value={localQuery}
        onChange={(event) => onLocalQueryChange(event.currentTarget.value)}
      />
      <div className="workshop-object-list">
        {filteredObjectTypes.map((objectType) => {
          const existingVariable = objectVariables.find((variable) => variable.objectTypeId === objectType.id);
          return (
            <button
              className={activeObject?.id === objectType.id ? "active" : ""}
              key={objectType.id}
              onClick={() => { void onSelectObject(objectType); }}
              type="button"
            >
              <Icon icon={existingVariable?.savedObjectSetId ? "tick-circle" : "cube"} />
              <span>
                <strong>{objectTypeDisplayName(objectType, i18n)}</strong>
                <small>
                  {existingVariable?.savedObjectSetId ? i18n.t("workshop.savedObjectSet") : i18n.t("workshop.unsavedObjectSet")}
                  {" - "}
                  {i18n.t("common.properties", { count: i18n.number(count(objectType.properties)) })}
                </small>
              </span>
            </button>
          );
        })}
        {!filteredObjectTypes.length ? <p className="workshop-config-muted">{i18n.t("workshop.noObjectTypes")}</p> : null}
      </div>
    </section>
  );
}

function SettingsPanel({
  hideDividers,
  lastSavedLabel,
  layoutDirection,
  onApplyTemplate,
  onLayoutDirectionChange,
  onToggleHideDividers
}: {
  hideDividers: boolean;
  lastSavedLabel: string;
  layoutDirection: LayoutDirection;
  onApplyTemplate: (templateId: WorkshopTemplateId) => void | Promise<void>;
  onLayoutDirectionChange: (layoutDirection: LayoutDirection) => void;
  onToggleHideDividers: () => void;
}) {
  const i18n = useI18n();

  return (
    <section className="workshop-side-section workshop-settings-panel">
      <div className="workshop-section-title">
        <strong>{i18n.t("workshop.draftStatus")}</strong>
        <Tag minimal>{lastSavedLabel}</Tag>
      </div>
      <Switch checked={hideDividers} label={i18n.t("workshop.hideSectionDividers")} onChange={onToggleHideDividers} />
      <div className="workshop-segmented workshop-segmented--layout" role="group" aria-label={i18n.t("workshop.layoutDirection")}>
        <button className={layoutDirection === "columns" ? "active" : ""} onClick={() => onLayoutDirectionChange("columns")} type="button">
          {i18n.t("workshop.columns")}
        </button>
        <button className={layoutDirection === "rows" ? "active" : ""} onClick={() => onLayoutDirectionChange("rows")} type="button">
          {i18n.t("workshop.rows")}
        </button>
        <button className={layoutDirection === "f_pattern" ? "active" : ""} onClick={() => onLayoutDirectionChange("f_pattern")} type="button">
          {i18n.t("workshop.fPattern")}
        </button>
      </div>
      <div className="workshop-template-options compact">
        {templateOptions.map((template) => (
          <button key={template.id} onClick={() => { void onApplyTemplate(template.id); }} type="button">
            <Icon icon={template.icon as never} />
            <span>{i18n.t(template.labelKey)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

function PublishedAppList({
  apps,
  showActionCount = false,
  onSelect
}: {
  apps: PlatformApplicationSummary[];
  showActionCount?: boolean;
  onSelect: (app: PlatformApplicationSummary) => void;
}) {
  const i18n = useI18n();

  return (
    <div className="workshop-published-list">
      {apps.map((app) => (
        <button key={app.applicationId} onClick={() => onSelect(app)} type="button">
          <Icon icon={app.status === "invalid" ? "error" : app.status === "validation_warning" ? "warning-sign" : "application"} />
          <span>
            <strong>{app.title}</strong>
            <small>
              {i18n.t("common.objectTypes", { count: i18n.number(app.counts.objectTypes) })}
              {showActionCount ? (
                <>
                  {" / "}
                  {i18n.t("common.actions", { count: i18n.number(app.counts.actionTypes) })}
                </>
              ) : null}
            </small>
          </span>
          <Tag minimal intent={statusIntent(app.status === "invalid" ? "error" : app.status === "validation_warning" ? "warning" : "published")}>
            {showActionCount ? i18n.number(app.version) : `v${app.version}`}
          </Tag>
        </button>
      ))}
    </div>
  );
}
