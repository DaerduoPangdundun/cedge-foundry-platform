import { Alert, AnchorButton, Button, Callout, HTMLSelect, Icon, Intent, Menu, MenuItem, Popover, Tag } from "@blueprintjs/core";
import { useState } from "react";
import { createPortal } from "react-dom";
import { ontologyResourceBinding, parseOntologyProjectDatasetDataSourceId, resolveOntologyLinkObjectType, type OntologyWorkingState } from "#shared/ontology";
import { EmptyState } from "../../../components/common";
import { useI18n } from "../../../i18n/context";
import { localizedText } from "../../../shared/localized-text";
import { ontologyLinkDisplayStatus } from "../../../shared/ontology-link-status";
import type { OntologyAuxiliaryUsageModel, OntologyAuxiliaryUsageRow } from "../../../shared/ontology-usage-model";
import type { OntologyLinkEditorJoinMethod } from "../../../shared/ontology-auxiliary-resource-model";
import type { DataSource, LinkDetailTab, LinkType, ObjectType } from "../../../shared/types";
import { statusIntent } from "../../../shared/utils";
import { GeneratedJoinTableMaintenance } from "./GeneratedJoinTableMaintenance";
import { LinkTypeGovernancePanel } from "./LinkTypeGovernancePanel";
import { linkTypeEditReadiness, linkTypeReadinessStatus } from "./LinkTypeReadinessModel";
import { ProjectOntologyResourceAccessManager } from "../../files/project/ProjectOntologyResourceAccessManager";
import "./LinkTypeDetail.css";

export function LinkTypeDetail({
  activeTab,
  dataSources,
  link,
  objectTypes,
  canManageDefinitionAccess = false,
  projectId,
  governanceRefreshKey,
  saving,
  workingStates = [],
  usage,
  backToObjectType = false,
  onTabChange,
  onBack,
  onDelete,
  onEdit,
  onOpenObjectType,
  onOpenUsageTarget,
  onOpenReviewDraft
}: {
  activeTab: LinkDetailTab;
  dataSources: DataSource[];
  link: LinkType;
  objectTypes: ObjectType[];
  canManageDefinitionAccess?: boolean;
  projectId?: string | null;
  governanceRefreshKey?: string;
  saving: boolean;
  workingStates?: OntologyWorkingState[];
  usage?: OntologyAuxiliaryUsageModel;
  backToObjectType?: boolean;
  onTabChange: (tab: LinkDetailTab) => void;
  onBack: () => void;
  onDelete?: () => Promise<void>;
  onEdit?: (method?: OntologyLinkEditorJoinMethod) => void;
  onOpenObjectType?: (objectType: ObjectType) => void;
  onOpenUsageTarget?: (row: OntologyAuxiliaryUsageRow) => void;
  onOpenReviewDraft?: (draftId: string) => void;
}) {
  const i18n = useI18n();
  const [deleteDraftOpen, setDeleteDraftOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const source = resolveOntologyLinkObjectType(objectTypes, link, link.from, projectId ?? undefined);
  const target = resolveOntologyLinkObjectType(objectTypes, link, link.to, projectId ?? undefined);
  const sourceName = localizedText(source?.label, i18n.locale) ?? source?.name ?? link.from;
  const targetName = localizedText(target?.label, i18n.locale) ?? target?.name ?? link.to;
  const linkName = localizedText(link.label, i18n.locale) ?? link.id;
  const resourceId = ontologyResourceBinding(link).resourceId;
  const fromSideName = localizedText(link.fromSide?.displayName, i18n.locale) ?? sourceName;
  const toSideName = localizedText(link.toSide?.displayName, i18n.locale) ?? targetName;
  const fromSidePluralDisplayName = localizedText(link.fromSide?.pluralDisplayName, i18n.locale);
  const toSidePluralDisplayName = localizedText(link.toSide?.pluralDisplayName, i18n.locale);
  const fromSidePluralRequired = link.cardinality === "many_to_one" || link.cardinality === "many_to_many";
  const toSidePluralRequired = link.cardinality === "one_to_many" || link.cardinality === "many_to_many";
  const sourceProperties = source?.properties ?? [];
  const targetProperties = target?.properties ?? [];
  const backingSources = dataSources.filter((sourceItem) => link.dataSources.includes(sourceItem.id));
  const generatedJoinResource = link.datasetJoin?.generatedResource;
  const datasourceCount = backingSources.length + (generatedJoinResource && !backingSources.some((item) => item.id === link.datasetJoin?.dataSourceId) ? 1 : 0);
  const editReadiness = linkTypeEditReadiness(link, dataSources);
  const joinMethod = link.joinMethod === "foreign_key"
    ? "foreign-key"
    : link.joinMethod === "dataset"
      ? "dataset"
      : link.joinMethod === "object_type"
        ? "object-type"
        : link.joinMethod === "property"
          ? "legacy-property"
        : link.sourceProperty && link.targetProperty
          ? "foreign-key"
          : link.datasetJoin
            ? "dataset"
            : link.backingObject
              ? "object-type"
              : "registry-native";
  const backingObjectType = resolveOntologyLinkObjectType(objectTypes, link, link.backingObject?.objectTypeId, projectId ?? undefined);
  const status = ontologyLinkDisplayStatus(link);
  const cardinality = i18n.t(`detail.cardinality.${link.cardinality}`);
  const detailTabs: Array<{ id: LinkDetailTab; icon: string; label: string; count?: number }> = [
    { id: "overview", icon: "dashboard", label: i18n.t("detail.overview") },
    { id: "security", icon: "shield", label: i18n.t("detail.security") },
    {
      id: "datasources",
      icon: "database",
      label: i18n.t("ontology.datasources"),
      count: datasourceCount
    },
    { id: "governance", icon: "endorsed", label: i18n.t("ontology.linkGovernance.tab") },
    { id: "usage", icon: "timeline-events", label: i18n.t("detail.usage"), count: usage?.rows.length ?? 0 }
  ];
  const navigationTarget = typeof document === "undefined"
    ? null
    : document.querySelector<HTMLElement>("[data-ontology-detail-navigation-slot]");
  const backLabel = i18n.t(backToObjectType ? "detail.objectTypeTitle" : "managerNav.linkTypes");
  const endpointSummary = `${sourceName} ↔ ${targetName}`;
  function detailNavigation(compact = false) {
    return (
    <div className={`link-detail-navigation${compact ? " link-detail-navigation--compact" : ""}`}>
      <nav className="manager-quick-nav object-context-nav" aria-label={i18n.t("detail.linkType")}>
        <Button
          className="manager-quick-link"
          icon="arrow-left"
          minimal
          onClick={onBack}
          text={backLabel}
          title={backLabel}
          type="button"
        />
        {!compact ? <div className="object-context-card link-context-card" title={`${linkName}\n${endpointSummary}`}>
          <span className="object-context-card__icon link-context-card__icon">
            <Icon icon="git-merge" />
          </span>
          <span>
            <strong>{linkName}</strong>
            <small>{endpointSummary}</small>
          </span>
          <Icon className="object-context-card__status" icon={status === "active" ? "tick-circle" : "info-sign"} />
        </div> : null}
      </nav>
      <nav className="section-nav object-detail-section-nav" aria-label={i18n.t("detail.linkType")}>
        {detailTabs.map((tab) => (
          <Button
            aria-label={tab.label}
            aria-current={activeTab === tab.id ? "true" : undefined}
            className={activeTab === tab.id ? "nav-item active" : "nav-item"}
            icon={tab.icon as never}
            key={tab.id}
            minimal
            onClick={() => onTabChange(tab.id)}
            title={tab.label}
            type="button"
          >
            <strong className="link-detail-navigation__label">{tab.label}</strong>
            {typeof tab.count === "number" ? <Tag minimal>{i18n.number(tab.count)}</Tag> : null}
          </Button>
        ))}
      </nav>
    </div>
    );
  }

  return (
    <>
      {navigationTarget ? createPortal(detailNavigation(), navigationTarget) : null}
      <section className="link-detail-workspace">
        <main className="link-detail-main">
        {detailNavigation(true)}
        <header className="link-detail-header">
          <div>
            <h1 className="link-detail-header__name">{linkName}</h1>
            <span className="link-detail-header__title">
              <span className="link-detail-header__endpoint-group">
                <Icon icon="cube" />
                {source && onOpenObjectType ? (
                  <Button
                    className="link-detail-header__endpoint"
                    minimal
                    type="button"
                    onClick={() => onOpenObjectType(source)}
                  >
                    {sourceName}
                  </Button>
                ) : <strong>{sourceName}</strong>}
              </span>
              <span className="link-detail-header__endpoint-group">
                <Icon icon="git-branch" />
                <Icon icon="office" />
                {target && onOpenObjectType ? (
                  <Button
                    className="link-detail-header__endpoint"
                    minimal
                    type="button"
                    onClick={() => onOpenObjectType(target)}
                  >
                    {targetName}
                  </Button>
                ) : <strong>{targetName}</strong>}
              </span>
            </span>
            <small>{cardinality} {i18n.t("detail.linkType")}</small>
          </div>
          {onEdit || onDelete ? (
            <div className="link-detail-header__actions">
              <Popover
                content={(
                  <Menu>
                    {onEdit ? <MenuItem icon="edit" text={i18n.t("ontology.auxEditor.editDraft")} onClick={() => onEdit()} /> : null}
                    {onDelete ? (
                      <MenuItem
                        icon="trash"
                        intent="danger"
                        text={i18n.t("ontology.auxEditor.deleteDraft")}
                        onClick={() => {
                          setDeleteError(null);
                          setDeleteDraftOpen(true);
                        }}
                      />
                    ) : null}
                  </Menu>
                )}
                placement="bottom-end"
              >
                <Button disabled={saving} rightIcon="caret-down" text={i18n.t("detail.actionsMenu")} />
              </Popover>
            </div>
          ) : null}
        </header>

        {activeTab === "overview" ? (
          <div className="link-detail-overview">
            <section className="link-detail-summary">
              <dl>
                <div><dt>{i18n.t("detail.ontology")}</dt><dd>{i18n.t("detail.defaultOntology")}</dd></div>
                <div><dt>{i18n.t("detail.description")}</dt><dd>{localizedText(link.description, i18n.locale) ?? "—"}</dd></div>
                <div><dt>{i18n.t("ontology.auxEditor.cardinality")}</dt><dd>{cardinality}</dd></div>
                {resourceId ? <div><dt>{i18n.t("ontology.linkWizard.resourceScope")}</dt><dd>{link.resourceName || link.projectBinding?.resourceName || resourceId}</dd></div> : null}
              </dl>
              <dl>
                <div><dt>{i18n.t("table.status")}</dt><dd><Tag minimal intent={statusIntent(status)}>{i18n.status(status)}</Tag></dd></div>
                <div><dt>{i18n.t("detail.identifier")}</dt><dd><code>{link.id}</code></dd></div>
                <div><dt>RID</dt><dd><code>{link.rid ?? i18n.t("common.notAvailable")}</code></dd></div>
              </dl>
            </section>

            <section className="link-configuration-card">
              <header><strong>{i18n.t("ontology.auxEditor.fromSideMetadata")} / {i18n.t("ontology.auxEditor.toSideMetadata")}</strong></header>
              <div className="link-detail-summary">
                <dl>
                  <div><dt>{i18n.t("ontology.auxEditor.fromSideMetadata")}</dt><dd>{fromSideName}</dd></div>
                  <div>
                    <dt>{i18n.t("ontology.auxEditor.sidePluralDisplayName")}</dt>
                    <dd>{fromSidePluralDisplayName ?? (fromSidePluralRequired
                      ? <Tag minimal intent={Intent.WARNING}>{i18n.t("detail.notConfigured")} · {i18n.t("detail.required")}</Tag>
                      : i18n.t("common.notAvailable"))}</dd>
                  </div>
                  <div><dt>{i18n.t("detail.apiName")}</dt><dd><code>{link.fromSide?.apiName ?? i18n.t("common.notAvailable")}</code></dd></div>
                  <div><dt>{i18n.t("detail.visibility")}</dt><dd>{link.fromSide?.visibility ? i18n.t(`detail.visibility${upperFirst(link.fromSide.visibility)}` as never) : i18n.t("common.notAvailable")}</dd></div>
                </dl>
                <dl>
                  <div><dt>{i18n.t("ontology.auxEditor.toSideMetadata")}</dt><dd>{toSideName}</dd></div>
                  <div>
                    <dt>{i18n.t("ontology.auxEditor.sidePluralDisplayName")}</dt>
                    <dd>{toSidePluralDisplayName ?? (toSidePluralRequired
                      ? <Tag minimal intent={Intent.WARNING}>{i18n.t("detail.notConfigured")} · {i18n.t("detail.required")}</Tag>
                      : i18n.t("common.notAvailable"))}</dd>
                  </div>
                  <div><dt>{i18n.t("detail.apiName")}</dt><dd><code>{link.toSide?.apiName ?? i18n.t("common.notAvailable")}</code></dd></div>
                  <div><dt>{i18n.t("detail.visibility")}</dt><dd>{link.toSide?.visibility ? i18n.t(`detail.visibility${upperFirst(link.toSide.visibility)}` as never) : i18n.t("common.notAvailable")}</dd></div>
                </dl>
              </div>
            </section>

            <section className="link-configuration-card">
              <header><strong>{i18n.t("detail.linkConfiguration")}</strong></header>
              <div className="link-configuration-card__body">
                <span className="link-configuration-label">{i18n.t("detail.joinMethod")}</span>
                <div className="link-join-methods">
                  {joinMethod === "registry-native" ? (
                    <Button
                      aria-pressed
                      className="is-selected"
                      disabled={!onEdit || saving}
                      onClick={() => onEdit?.("registry_native")}
                      title={onEdit ? i18n.t("detail.actionsMenu") : undefined}
                      type="button"
                    ><Icon icon="data-lineage" /><span>{i18n.t("ontology.linkWizard.registryNative")}</span></Button>
                  ) : null}
                  <Button
                    aria-pressed={joinMethod === "foreign-key"}
                    className={joinMethod === "foreign-key" ? "is-selected" : ""}
                    disabled={!onEdit || saving}
                    onClick={() => onEdit?.("foreign_key")}
                    title={onEdit ? i18n.t("detail.actionsMenu") : undefined}
                    type="button"
                  ><Icon icon="key" /><span>{i18n.t("detail.foreignKey")}</span></Button>
                  <Button
                    aria-pressed={joinMethod === "dataset"}
                    className={joinMethod === "dataset" ? "is-selected" : ""}
                    disabled={!onEdit || saving}
                    onClick={() => onEdit?.("dataset")}
                    title={onEdit ? i18n.t("detail.actionsMenu") : undefined}
                    type="button"
                  ><Icon icon="th" /><span>{i18n.t("detail.datasetJoin")}</span></Button>
                  <Button
                    aria-pressed={joinMethod === "object-type"}
                    className={joinMethod === "object-type" ? "is-selected" : ""}
                    disabled={!onEdit || saving}
                    onClick={() => onEdit?.("object_type")}
                    title={onEdit ? i18n.t("detail.actionsMenu") : undefined}
                    type="button"
                  ><Icon icon="cube" /><span>{i18n.t("detail.objectTypeJoin")}</span></Button>
                </div>
                <p>{joinMethod === "dataset"
                  ? i18n.t("ontology.linkWizard.datasetDescription")
                  : joinMethod === "object-type"
                    ? i18n.t("ontology.linkWizard.objectTypeDescription")
                    : joinMethod === "registry-native"
                      ? i18n.t("ontology.linkWizard.registryNativeNotice")
                      : joinMethod === "legacy-property"
                        ? i18n.t("detail.linkEdits.legacy_property_unsupported")
                      : i18n.t("detail.linkForeignKeyDescription")}</p>
                {joinMethod === "legacy-property" ? (
                  <Callout icon="warning-sign" intent={Intent.WARNING}>
                    {i18n.t("detail.linkEdits.legacy_property_unsupported")}
                  </Callout>
                ) : null}
                {joinMethod === "dataset" && link.datasetJoin ? (
                  <dl className="link-detail-summary">
                    <div><dt>{i18n.t("ontology.linkWizard.backingDatasource")}</dt><dd><code>{link.datasetJoin.dataSourceId}</code></dd></div>
                    <div><dt>{i18n.t("ontology.linkWizard.sourceJoinColumn")}</dt><dd><code>{link.datasetJoin.fromColumn}</code> → <code>{link.datasetJoin.fromProperty}</code></dd></div>
                    <div><dt>{i18n.t("ontology.linkWizard.targetJoinColumn")}</dt><dd><code>{link.datasetJoin.toColumn}</code> → <code>{link.datasetJoin.toProperty}</code></dd></div>
                  </dl>
                ) : null}
                {joinMethod === "object-type" && link.backingObject ? (
                  <dl className="link-detail-summary">
                    <div><dt>{i18n.t("ontology.linkWizard.backingObjectType")}</dt><dd>
                      {backingObjectType && onOpenObjectType ? (
                        <Button minimal onClick={() => onOpenObjectType(backingObjectType)} text={localizedText(backingObjectType.label, i18n.locale) ?? backingObjectType.id} type="button" />
                      ) : localizedText(backingObjectType?.label, i18n.locale) ?? link.backingObject.objectTypeId}
                    </dd></div>
                    <div><dt>{i18n.t("ontology.linkWizard.backingSourceProperty")}</dt><dd><code>{link.backingObject.fromProperty}</code></dd></div>
                    <div><dt>{i18n.t("ontology.linkWizard.backingTargetProperty")}</dt><dd><code>{link.backingObject.toProperty}</code></dd></div>
                  </dl>
                ) : null}
                <div className="link-mapping-canvas">
                  <div className="link-mapping-diagram" aria-hidden="true">
                    <span className="source"><Icon icon="cube" /></span>
                    <i />
                    <span className="target"><Icon icon="office" /></span>
                  </div>
                  <div className="link-mapping-selectors">
                    <label>
                      <span>{i18n.t("detail.sourceObject")}</span>
                      <HTMLSelect disabled fill value={link.from} options={[{ label: sourceName, value: link.from }]} />
                      {joinMethod !== "registry-native" ? (
                        <>
                          <span>{i18n.t("detail.sourceProperty")}</span>
                          <HTMLSelect disabled fill value={link.sourceProperty ?? link.datasetJoin?.fromProperty ?? ""} options={propertyOptions(sourceProperties, i18n.locale)} />
                        </>
                      ) : null}
                    </label>
                    <Icon icon="exchange" />
                    <label>
                      <span>{i18n.t("detail.targetObject")}</span>
                      <HTMLSelect disabled fill value={link.to} options={[{ label: targetName, value: link.to }]} />
                      {joinMethod !== "registry-native" ? (
                        <>
                          <span>{i18n.t("detail.targetProperty")}</span>
                          <HTMLSelect disabled fill value={link.targetProperty ?? link.datasetJoin?.toProperty ?? ""} options={propertyOptions(targetProperties, i18n.locale)} />
                        </>
                      ) : null}
                    </label>
                  </div>
                </div>
              </div>
            </section>
          </div>
        ) : null}

        {activeTab === "security" ? (
          <>
            <section className="link-detail-tab-card">
              <header><Icon icon="shield" /><strong>{i18n.t("detail.security")}</strong></header>
              <dl>
                <div><dt>{i18n.t("ontology.auxEditor.fromSideMetadata")}</dt><dd>{link.fromSide?.visibility ?? i18n.t("common.notAvailable")}</dd></div>
                <div><dt>{i18n.t("ontology.auxEditor.toSideMetadata")}</dt><dd>{link.toSide?.visibility ?? i18n.t("common.notAvailable")}</dd></div>
                <div>
                  <dt>{i18n.t("detail.linkEdits.readiness")}</dt>
                  <dd>
                    <Tag minimal intent={statusIntent(linkTypeReadinessStatus(editReadiness))}>
                      {i18n.status(linkTypeReadinessStatus(editReadiness))}
                    </Tag>
                  </dd>
                </div>
              </dl>
              <Callout icon={editReadiness.state === "ready" ? "tick-circle" : "info-sign"} intent={editReadiness.state === "blocked" ? Intent.WARNING : Intent.PRIMARY}>
                {i18n.t(`detail.linkEdits.${editReadiness.reason}` as never)}
              </Callout>
            </section>
            {canManageDefinitionAccess && projectId ? (
              <div className="ontology-definition-access-panel">
                <ProjectOntologyResourceAccessManager
                  projectId={projectId}
                  resourceId={link.id}
                  resourceKind="link_type"
                  resourceLabel={linkName}
                />
              </div>
            ) : null}
          </>
        ) : null}

        {activeTab === "datasources" ? (
          <>
            {generatedJoinResource ? (
              <GeneratedJoinTableMaintenance
                key={JSON.stringify([generatedJoinResource.projectId, generatedJoinResource.resourceId])}
                projectId={generatedJoinResource.projectId}
                resourceId={generatedJoinResource.resourceId}
              />
            ) : null}
            <section className="link-detail-tab-card">
              <header><Icon icon="database" /><strong>{i18n.t("ontology.datasources")}</strong><Tag minimal>{i18n.number(backingSources.length)}</Tag></header>
              <div className="link-detail-resource-list">
                {backingSources.map((sourceItem) => {
                  const label = sourceItem.resourceName ?? localizedText(sourceItem.label, i18n.locale) ?? sourceItem.name ?? sourceItem.id;
                  const binding = parseOntologyProjectDatasetDataSourceId(sourceItem.id);
                  const usesMaintenance = generatedJoinResource && sourceItem.id === link.datasetJoin?.dataSourceId;
                  const previewHref = binding && !usesMaintenance
                    ? `/foundry/?${new URLSearchParams({ section: "datasetPreview", projectId: binding.projectId, resourceId: binding.resourceId })}`
                    : undefined;
                  return (
                    <div className="link-detail-resource-list__row" key={sourceItem.id}>
                      <Icon icon="th" />
                      <span className="link-detail-resource-list__label"><strong>{label}</strong><small>{sourceItem.id}</small></span>
                      <div className="link-detail-resource-list__data-actions">
                        <Tag minimal intent={statusIntent(sourceItem.status)}>{i18n.status(sourceItem.status)}</Tag>
                        {previewHref ? (
                          <AnchorButton
                            aria-label={`${i18n.t("datasetPreview.tab.preview")} · ${label}`}
                            href={previewHref}
                            icon="share"
                            minimal
                            rel="noopener noreferrer"
                            role="link"
                            small
                            target="_blank"
                            text={i18n.t("datasetPreview.tab.preview")}
                          />
                        ) : null}
                      </div>
                    </div>
                  );
                })}
                {!backingSources.length && !generatedJoinResource ? <EmptyState title={i18n.t("detail.noRealBackingDatasource")} description={i18n.t("detail.backingDatasourceDescription")} /> : null}
              </div>
            </section>
          </>
        ) : null}

        {activeTab === "governance" ? (
          <LinkTypeGovernancePanel
            linkTypeId={link.id}
            projectId={projectId ?? null}
            refreshKey={governanceRefreshKey}
            workingStates={workingStates}
            onOpenReviewDraft={onOpenReviewDraft}
          />
        ) : null}

        {activeTab === "usage" ? (
          <section className="link-detail-tab-card">
            <header><Icon icon="timeline-events" /><strong>{i18n.t("detail.usage")}</strong><Tag minimal>{i18n.number(usage?.rows.length ?? 0)}</Tag></header>
            <div className="link-detail-resource-list">
              {(usage?.rows ?? []).map((row) => {
                const content = (
                  <>
                    <Icon icon={row.icon as never} />
                    <span className="link-detail-resource-list__label"><strong>{row.label}</strong><small>{row.detail}</small></span>
                    <Tag className="link-detail-resource-list__usage-kind" minimal>{row.kind}</Tag>
                  </>
                );
                return row.target && onOpenUsageTarget
                  ? <Button className="link-detail-resource-list__action" key={row.id} minimal onClick={() => onOpenUsageTarget(row)}>{content}</Button>
                  : <div className="link-detail-resource-list__row" key={row.id}>{content}</div>;
              })}
              {!usage?.rows.length ? <EmptyState title={i18n.t("ontology.usage.empty")} description={i18n.t("ontology.usage.emptyDescription")} /> : null}
            </div>
          </section>
        ) : null}
        </main>
      </section>
      <Alert
        cancelButtonText={i18n.t("common.cancel")}
        confirmButtonText={i18n.t("ontology.auxEditor.deleteDraft")}
        canEscapeKeyCancel={!saving}
        canOutsideClickCancel={!saving}
        icon="trash"
        intent={Intent.DANGER}
        isOpen={deleteDraftOpen}
        loading={saving}
        onCancel={() => {
          if (!saving) {
            setDeleteDraftOpen(false);
            setDeleteError(null);
          }
        }}
        onConfirm={() => {
          if (!onDelete) return;
          void onDelete()
            .then(() => {
              setDeleteDraftOpen(false);
              setDeleteError(null);
            })
            .catch((error: unknown) => {
              setDeleteError(error instanceof Error ? error.message : String(error));
            });
        }}
      >
        {deleteError ? <Callout intent="danger" icon="error">{deleteError}</Callout> : null}
        <strong>{i18n.t("ontology.auxEditor.deleteDraftConfirmTitle", { name: linkName })}</strong>
        <p>{i18n.t("ontology.auxEditor.deleteDraftConfirmDescription", { name: linkName })}</p>
      </Alert>
    </>
  );
}

function upperFirst(value: string): string {
  return `${value.charAt(0).toUpperCase()}${value.slice(1)}`;
}

function propertyOptions(properties: ObjectType["properties"], locale: string) {
  return [
    { label: "—", value: "" },
    ...properties.map((property) => ({
      label: localizedText(property.label, locale) ?? property.name ?? property.id,
      value: property.id
    }))
  ];
}
