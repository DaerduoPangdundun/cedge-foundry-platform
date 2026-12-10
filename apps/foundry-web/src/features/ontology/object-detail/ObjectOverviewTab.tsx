import { Button, Callout, Icon, InputGroup, Spinner, Tag } from "@blueprintjs/core";
import { ontologyScopedResourceKey, type OntologyObjectUsageResponse } from "#shared/ontology";
import { useState } from "react";
import { EmptyState, MiniStat } from "../../../components/common";
import type { I18nApi } from "../../../i18n";
import type { LinkType, ObjectType, QueryPattern, Selection } from "../../../shared/types";
import { statusIntent } from "../../../shared/utils";
import type { ObjectActionRow } from "../../../shared/ontology-model";
import { localizedText } from "../../../shared/localized-text";
import { patternDisplayName } from "../../../shared/foundry-model";
import { PipelineNode } from "./ObjectDetailPrimitives";
import {
  buildObjectOverviewModel,
  type ObjectBackingDatasourceRow,
  type ObjectPropertyRow,
  type ObjectValidationItem,
  type ObjectValidationStatus
} from "./ObjectTypeDetailModel";
import { objectPropertyIcon } from "./ObjectPropertyIcon";

export function ObjectOverviewTab({
  canEdit = true,
  actionRows,
  approvalActionCount,
  backingDatasources,
  configuredProperties,
  displayName,
  generatedActionCount,
  i18n,
  objectType,
  relatedLinks,
  relatedPatterns,
  requiredPropertyCount,
  saving,
  telemetry = null,
  telemetryError = null,
  telemetryLoading = false,
  validationStatus,
  onCreateAction,
  onCreateLinkType,
  onCreateProperty,
  onOpenProperty,
  onOpenUsage,
  onSelect
}: {
  canEdit?: boolean;
  actionRows: ObjectActionRow[];
  approvalActionCount: number;
  backingDatasources: ObjectBackingDatasourceRow[];
  configuredProperties: ObjectPropertyRow[];
  displayName: string;
  generatedActionCount: number;
  i18n: I18nApi;
  objectType: ObjectType;
  relatedLinks: LinkType[];
  relatedPatterns: QueryPattern[];
  requiredPropertyCount: number;
  saving?: boolean;
  telemetry?: OntologyObjectUsageResponse | null;
  telemetryError?: string | null;
  telemetryLoading?: boolean;
  validationStatus: ObjectValidationStatus;
  onCreateAction: () => void;
  onCreateLinkType: () => void;
  onCreateProperty?: () => void;
  onOpenProperty: (propertyId: string) => void;
  onOpenUsage?: () => void;
  onSelect: (selection: Selection) => void;
}) {
  const overview = buildObjectOverviewModel({
    actionRows,
    backingDatasources,
    configuredProperties,
    displayName,
    generatedActionCount,
    i18n,
    objectType,
    relatedLinks,
    runtime: null,
    validationStatus
  });
  const usageCounts = telemetry?.daily.map((point) => point.interactions) ?? [];
  const maxUsageCount = Math.max(1, ...usageCounts);
  const dependentCount = relatedPatterns.length + actionRows.length + relatedLinks.length;
  const [linkSearchOpen, setLinkSearchOpen] = useState(false);
  const [linkSearch, setLinkSearch] = useState("");
  const [linkView, setLinkView] = useState<"graph" | "list">("graph");
  const [linkZoom, setLinkZoom] = useState(1);
  const normalizedLinkSearch = linkSearch.trim().toLocaleLowerCase();
  const visibleLinkRows = normalizedLinkSearch
    ? overview.linkRows.filter((link) =>
        `${link.name} ${link.id}`.toLocaleLowerCase().includes(normalizedLinkSearch)
      )
    : overview.linkRows;
  const [propertySearchOpen, setPropertySearchOpen] = useState(false);
  const [propertySearch, setPropertySearch] = useState("");
  const [actionSearchOpen, setActionSearchOpen] = useState(false);
  const [actionSearch, setActionSearch] = useState("");
  const [dependentKind, setDependentKind] = useState<"patterns" | "actions" | "links">(() =>
    actionRows.length ? "actions" : relatedPatterns.length ? "patterns" : "links"
  );
  const normalizedPropertySearch = propertySearch.trim().toLocaleLowerCase();
  const normalizedActionSearch = actionSearch.trim().toLocaleLowerCase();
  const visibleProperties = normalizedPropertySearch
    ? configuredProperties.filter((property) =>
        `${property.name} ${property.source} ${property.role}`.toLocaleLowerCase().includes(normalizedPropertySearch)
      )
    : configuredProperties;
  const visibleActions = normalizedActionSearch
    ? actionRows.filter((action) =>
        `${action.title} ${action.description} ${action.id}`.toLocaleLowerCase().includes(normalizedActionSearch)
      )
    : actionRows;
  const effectiveDependentKind = dependentKind === "patterns" && !relatedPatterns.length && actionRows.length
    ? "actions"
    : dependentKind === "actions" && !actionRows.length && relatedPatterns.length
      ? "patterns"
      : dependentKind === "links" && !relatedLinks.length && actionRows.length
        ? "actions"
        : dependentKind;

  return (
    <div className="object-resource-overview">
      <div className="object-resource-summary">
        <dl className="object-resource-meta">
          {overview.metaRows.map((row) => (
            <div key={row.id}>
              <dt>{row.label}</dt>
              <dd className={row.placeholder ? "placeholder" : undefined}>{row.value}</dd>
            </div>
          ))}
        </dl>
        <aside className="object-resource-status">
          <header className="object-resource-status__header">
            <span>
              <Icon icon="pulse" />
              <strong>{i18n.t("table.status")}</strong>
            </span>
          </header>
          <dl>
            {overview.statusRows.map((row) => (
              <div key={row.id}>
                <dt>{row.label}</dt>
                <dd>
                  <Tag
                    minimal
                    icon={row.icon as never}
                    intent={statusIntent(row.intentStatus)}
                    rightIcon={row.rightIcon as never}
                  >
                    {row.value}
                  </Tag>
                </dd>
              </div>
            ))}
          </dl>
          <dl>
            {overview.identifierRows.map((row) => (
              <div key={row.id}>
                <dt>{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
        </aside>
      </div>

      <div className="object-scan-strip">
        {overview.stats.map((stat) => <MiniStat key={stat.id} label={stat.label} value={stat.value} />)}
      </div>

      <div className="object-resource-grid">
        <section className="object-resource-card">
          <header>
            <h4>{i18n.t("detail.properties")}</h4>
            <Tag minimal>{i18n.number(configuredProperties.length)}</Tag>
            {requiredPropertyCount ? (
              <Tag minimal icon="asterisk" title={i18n.t("detail.required")}>
                {i18n.number(requiredPropertyCount)}
              </Tag>
            ) : null}
            {propertySearchOpen ? (
              <InputGroup
                aria-label={i18n.t("common.search")}
                autoFocus
                className="object-resource-inline-search"
                leftIcon="search"
                placeholder={i18n.t("common.search")}
                small
                value={propertySearch}
                onChange={(event) => setPropertySearch(event.currentTarget.value)}
              />
            ) : null}
            <Button
              active={propertySearchOpen}
              small
              minimal
              icon="search"
              aria-label={i18n.t("common.search")}
              onClick={() => {
                setPropertySearchOpen((open) => !open);
                if (propertySearchOpen) setPropertySearch("");
              }}
            />
            {canEdit && onCreateProperty ? <Button disabled={saving} small minimal icon="add" text={i18n.t("common.new")} onClick={onCreateProperty} /> : null}
          </header>
          <div className="object-resource-list">
            {visibleProperties.map((property) => (
              <div className="object-resource-row object-resource-row--property" key={property.id}>
                <Icon icon={objectPropertyIcon(property)} />
                <span>
                  <strong>{property.name}</strong>
                  <small>{property.source}</small>
                </span>
                <span className="object-resource-row__meta">
                  <Tag minimal>{property.role}</Tag>
                  {property.primary ? (
                    <Icon
                      className="object-resource-marker object-resource-marker--key"
                      icon="key"
                      title={i18n.t("detail.primaryKey")}
                    />
                  ) : property.required ? (
                    <Icon
                      className="object-resource-marker object-resource-marker--required"
                      icon="asterisk"
                      title={i18n.t("detail.required")}
                    />
                  ) : null}
                  {property.title ? <Icon className="object-resource-marker object-resource-marker--title" icon="bookmark" title={i18n.t("objectWizard.titleProperty")} /> : null}
                </span>
                <Button
                  small
                  minimal
                  icon="more"
                  aria-label={i18n.t("table.operations")}
                  onClick={() => onOpenProperty(property.id)}
                />
              </div>
            ))}
            {!visibleProperties.length ? (
              <EmptyState
                title={normalizedPropertySearch ? i18n.t("launch.noResults") : i18n.t("detail.noProperties")}
                description={normalizedPropertySearch ? propertySearch : i18n.t("detail.noPropertiesDescription")}
              />
            ) : null}
          </div>
        </section>

        <section className="object-resource-card object-resource-card--actions">
          <header>
            <h4>{i18n.t("detail.actions")}</h4>
            <Tag minimal>{i18n.number(actionRows.length)}</Tag>
            {approvalActionCount ? <Tag minimal icon="endorsed">{i18n.t("common.approvals", { count: i18n.number(approvalActionCount) })}</Tag> : null}
            {actionSearchOpen ? (
              <InputGroup
                aria-label={i18n.t("common.search")}
                autoFocus
                className="object-resource-inline-search"
                leftIcon="search"
                placeholder={i18n.t("common.search")}
                small
                value={actionSearch}
                onChange={(event) => setActionSearch(event.currentTarget.value)}
              />
            ) : null}
            <Button
              active={actionSearchOpen}
              small
              minimal
              icon="search"
              aria-label={i18n.t("common.search")}
              onClick={() => {
                setActionSearchOpen((open) => !open);
                if (actionSearchOpen) setActionSearch("");
              }}
            />
            {canEdit ? <Button disabled={saving} small minimal icon="add" text={i18n.t("common.new")} onClick={onCreateAction} /> : null}
          </header>
          <div className={`object-resource-list${visibleActions.length ? "" : " object-resource-list--empty"}`}>
            {overview.actionReference && !normalizedActionSearch ? (
              <div className="object-resource-group-row">
                <span>{overview.actionReference.label}</span>
                <div className="tag-row">
                  {overview.actionReference.generatedCount ? <Tag minimal>{i18n.t("detail.generated")}: {overview.actionReference.generatedCount}</Tag> : null}
                  <Tag minimal>{overview.actionReference.totalCount}</Tag>
                </div>
              </div>
            ) : null}
            {visibleActions.map((action) => (
              <Button
                className="object-resource-row object-resource-row--action"
                disabled={!action.payload}
                key={action.id}
                onClick={() => action.payload
                  ? onSelect({ type: "actionType", id: action.id, payload: action.payload })
                  : undefined}
                type="button"
              >
                <Icon icon="endorsed" />
                <span>
                  <strong>{action.title}</strong>
                  <small>{action.description}</small>
                </span>
                <span className="object-resource-row__meta">
                  <Tag minimal intent={statusIntent(action.riskLevel)}>
                    {action.generated ? i18n.t("detail.generated") : i18n.status(action.riskLevel ?? "ready")}
                  </Tag>
                  {action.approvalRequired ? <Icon className="object-resource-marker object-resource-marker--approval" icon="endorsed" title={i18n.t("table.approval")} /> : null}
                </span>
                <Icon className="object-resource-row__ops" icon="more" title={i18n.t("table.operations")} />
              </Button>
            ))}
            {!visibleActions.length ? (
              <EmptyState
                title={normalizedActionSearch ? i18n.t("launch.noResults") : i18n.t("detail.noRelatedActions")}
                description={normalizedActionSearch ? actionSearch : i18n.t("detail.noRelatedActionsDescription")}
              />
            ) : null}
          </div>
        </section>
      </div>

      <section className="object-resource-card object-resource-card--links">
        <header>
          <h4>{i18n.t("managerNav.linkTypes")}</h4>
          <Tag minimal>{i18n.number(relatedLinks.length)}</Tag>
          {linkSearchOpen ? (
            <InputGroup
              aria-label={i18n.t("common.search")}
              autoFocus
              className="object-resource-link-search"
              leftIcon="search"
              placeholder={i18n.t("common.search")}
              rightElement={linkSearch ? (
                <Button
                  aria-label={i18n.t("common.close")}
                  icon="cross"
                  minimal
                  onClick={() => setLinkSearch("")}
                  small
                />
              ) : undefined}
              small
              value={linkSearch}
              onChange={(event) => setLinkSearch(event.currentTarget.value)}
            />
          ) : null}
          <Button
            active={linkSearchOpen}
            small
            minimal
            icon="search"
            aria-label={i18n.t("common.search")}
            onClick={() => {
              setLinkSearchOpen((open) => !open);
              if (linkSearchOpen) setLinkSearch("");
            }}
          />
          {canEdit ? <Button disabled={saving} small minimal icon="add" text={i18n.t("common.new")} onClick={onCreateLinkType} /> : null}
          <Button
            active={linkView === "graph"}
            aria-pressed={linkView === "graph"}
            small
            minimal
            icon="git-branch"
            aria-label={i18n.t("managerNav.linkTypes")}
            onClick={() => setLinkView("graph")}
          />
          <Button
            active={linkView === "list"}
            aria-pressed={linkView === "list"}
            small
            minimal
            icon="menu"
            aria-label={i18n.t("table.operations")}
            onClick={() => setLinkView("list")}
          />
        </header>
        <div className={`object-resource-link-canvas is-${linkView}`} data-zoom={linkZoom.toFixed(1)}>
          {linkView === "graph" ? (
            <div className="ontology-pipeline-zoom-tools">
              <Button
                className="bp6-button bp6-small bp6-minimal"
                disabled={linkZoom >= 1.4}
                aria-label={i18n.t("detail.zoomIn")}
                onClick={() => setLinkZoom(Math.min(1.4, Number((linkZoom + 0.1).toFixed(1))))}
                type="button"
              >
                <Icon icon="zoom-in" />
              </Button>
              <Button
                className="bp6-button bp6-small bp6-minimal"
                disabled={linkZoom <= 0.7}
                aria-label={i18n.t("detail.zoomOut")}
                onClick={() => setLinkZoom(Math.max(0.7, Number((linkZoom - 0.1).toFixed(1))))}
                type="button"
              >
                <Icon icon="zoom-out" />
              </Button>
              <Button
                className="bp6-button bp6-small bp6-minimal"
                aria-label={i18n.t("detail.fitView")}
                onClick={() => setLinkZoom(1)}
                type="button"
              >
                <Icon icon="fullscreen" />
              </Button>
            </div>
          ) : null}
          {visibleLinkRows.length ? (
            linkView === "graph" ? (
              <div
                aria-label={i18n.t("managerNav.linkTypes")}
                className="object-resource-link-graph"
                style={{ transform: `scale(${linkZoom})` }}
              >
                <PipelineNode label={displayName} icon="cube" />
                <span aria-hidden="true" className="object-resource-link-graph__connector" />
                <div className="object-resource-link-graph__targets">
                  {visibleLinkRows.map((link) => {
                    const targetObjectTypeId = link.payload.from === objectType.id
                      ? link.payload.to
                      : link.payload.from;
                    return (
                      <Button key={ontologyScopedResourceKey(link.payload)} type="button" onClick={() => onSelect({ type: "link", id: link.id, payload: link.payload })}>
                        <Icon icon="git-branch" />
                        <span>
                          <strong>{link.name}</strong>
                          <small>{targetObjectTypeId}</small>
                        </span>
                      </Button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="object-resource-link-list">
                {visibleLinkRows.map((link) => (
                  <Button key={ontologyScopedResourceKey(link.payload)} type="button" onClick={() => onSelect({ type: "link", id: link.id, payload: link.payload })}>
                    <Icon icon="git-branch" />
                    <span><strong>{link.name}</strong><small>{link.id}</small></span>
                  </Button>
                ))}
              </div>
            )
          ) : (
            <div
              className="object-resource-link-empty"
              style={linkView === "graph" ? { transform: `scale(${linkZoom})` } : undefined}
            >
              <PipelineNode label={displayName} icon="cube" />
              {normalizedLinkSearch ? (
                <span>{i18n.t("launch.noResults")}</span>
              ) : (
                canEdit ? <Button disabled={saving} small outlined icon="add" text={i18n.t("createMenu.linkType.title")} onClick={onCreateLinkType} /> : null
              )}
            </div>
          )}
        </div>
      </section>

      <section className="object-resource-card object-resource-card--dependents">
        <header>
          <h4>{i18n.t("detail.dependents")}</h4>
          <Tag minimal>{i18n.number(dependentCount)}</Tag>
        </header>
        <div className="object-dependents-layout">
          <nav aria-label={i18n.t("detail.dependents")}>
            <Button active={effectiveDependentKind === "patterns"} alignText="left" icon="search-template" minimal onClick={() => setDependentKind("patterns")}>
              <span>{i18n.t("common.queryPatterns", { count: i18n.number(relatedPatterns.length) })}</span>
              <Tag minimal>{i18n.number(relatedPatterns.length)}</Tag>
            </Button>
            <Button active={effectiveDependentKind === "actions"} alignText="left" icon="endorsed" minimal onClick={() => setDependentKind("actions")}>
              <span>{i18n.t("detail.actions")}</span>
              <Tag minimal>{i18n.number(actionRows.length)}</Tag>
            </Button>
            <Button active={effectiveDependentKind === "links"} alignText="left" icon="git-branch" minimal onClick={() => setDependentKind("links")}>
              <span>{i18n.t("managerNav.linkTypes")}</span>
              <Tag minimal>{i18n.number(relatedLinks.length)}</Tag>
            </Button>
          </nav>
          <div className="object-dependent-items">
            {effectiveDependentKind === "patterns" ? relatedPatterns.map((pattern) => (
              <Button key={pattern.id} onClick={() => onSelect({ type: "queryPattern", id: pattern.id, payload: pattern })} type="button">
                <Icon icon="search-template" />
                <span><strong>{patternDisplayName(pattern, i18n)}</strong><small>{localizedText(pattern.description, i18n.locale) ?? ""}</small></span>
              </Button>
            )) : null}
            {effectiveDependentKind === "actions" ? actionRows.map((action) => (
              <Button key={action.id} disabled={!action.payload} onClick={() => action.payload ? onSelect({ type: "actionType", id: action.id, payload: action.payload }) : undefined} type="button">
                <Icon icon="endorsed" />
                <span><strong>{action.title}</strong><small>{action.description}</small></span>
              </Button>
            )) : null}
            {effectiveDependentKind === "links" ? relatedLinks.map((link) => (
              <Button key={ontologyScopedResourceKey(link)} onClick={() => onSelect({ type: "link", id: link.id, payload: link })} type="button">
                <Icon icon="git-branch" />
                <span><strong>{link.name ?? link.id}</strong><small>{link.id}</small></span>
              </Button>
            )) : null}
            {effectiveDependentKind === "patterns" && !relatedPatterns.length
              ? <EmptyState title={i18n.t("detail.noPatterns")} description={i18n.t("detail.noPatternsDescription")} />
              : null}
            {effectiveDependentKind === "actions" && !actionRows.length
              ? <EmptyState title={i18n.t("actions.noActions")} description={i18n.t("actions.noActionsDescription")} />
              : null}
            {effectiveDependentKind === "links" && !relatedLinks.length
              ? <EmptyState title={i18n.t("detail.noLinks")} description={i18n.t("detail.noLinksDescription")} />
              : null}
          </div>
        </div>
      </section>

      <div className="object-resource-bottom-grid">
        <section className="object-resource-card object-resource-card--data-summary">
          <header>
            <h4>{i18n.t("detail.data")}</h4>
            <Tag minimal>{i18n.number(backingDatasources.length)}</Tag>
          </header>
          <div className="object-data-summary-list">
            {backingDatasources.map((source) => (
              <div key={source.id}>
                <Icon icon={source.sourceKind === "project-dataset" ? "folder-open" : "th"} />
                <span><strong>{source.name}</strong><small>{source.path}</small></span>
                <Tag minimal intent={source.statusIntent}>{source.status}</Tag>
              </div>
            ))}
            {!backingDatasources.length ? <EmptyState title={i18n.t("detail.noRealBackingDatasource")} description={i18n.t("detail.backingDatasourceDescription")} /> : null}
          </div>
        </section>

        <section className="object-resource-card object-resource-card--usage-summary">
          <header>
            <h4>{i18n.t("detail.usage")}</h4>
            {onOpenUsage ? <Button minimal small onClick={onOpenUsage}>{i18n.t("ontology.objectUsage.seeMore")}</Button> : null}
          </header>
          {telemetryLoading ? <Spinner size={22} /> : null}
          {telemetryError ? <Callout intent="warning">{telemetryError || i18n.t("ontology.objectUsage.unavailable")}</Callout> : null}
          {telemetry ? (
            <>
              {telemetry.attributionComplete === false ? <small>{i18n.t("ontology.objectUsage.unattributed")}</small> : null}
              {!telemetry.coverage.complete ? (
                <Callout intent="warning" title={i18n.t("ontology.objectUsage.observedOnlyTitle")}>
                  {i18n.t("ontology.objectUsage.observedOnlyDescription", {
                    events: i18n.number(telemetry.coverage.eventCount)
                  })}
                </Callout>
              ) : null}
              {telemetry.daily.length ? (
                <div className="object-usage-chart" role="img" aria-label={i18n.t("ontology.objectUsage.dailyInteractions")}>
                  {telemetry.daily.map((point) => (
                    <span key={point.date} title={`${point.date}: ${i18n.number(point.interactions)}`}>
                      <i style={{
                        height: point.interactions ? `${Math.max(8, Math.round((point.interactions / maxUsageCount) * 88))}%` : "0",
                        minHeight: point.interactions ? 6 : 0
                      }} />
                    </span>
                  ))}
                </div>
              ) : <p className="muted">{i18n.t("ontology.objectUsage.noObservedActivity")}</p>}
              <div className="object-usage-legend">
                <span>{i18n.t("ontology.objectUsage.reads")} {i18n.number(telemetry.reads)}</span>
                <span>{i18n.t("ontology.objectUsage.writes")} {i18n.number(telemetry.writes)}</span>
                <span>{i18n.t("ontology.objectUsage.interactions")} {i18n.number(telemetry.interactions)}</span>
                <span>{i18n.t("ontology.objectUsage.activeUsers")} {i18n.number(telemetry.activeUsers)}</span>
              </div>
            </>
          ) : null}
        </section>
      </div>
    </div>
  );
}
