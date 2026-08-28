import { Alert, Button, Callout, Checkbox, Classes, HTMLTable, Icon, InputGroup, Intent, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type {
  OntologyDiscoverPreferences,
  OntologyDiscoverSectionId,
  OntologyVersionsResponse
} from "#shared/ontology";
import type { FoundryConfigDraftResponse } from "#shared/foundry-config";
import { EmptyState, Panel } from "../../../components/common";
import { LocalizedDialog } from "../../../components/LocalizedDialog";
import { useI18n } from "../../../i18n/context";
import type { FoundryConfigWorkspaceResponse, LinkType, ObjectType, OntologyGroup, Selection } from "../../../shared/types";
import type { ActionType, LogicFunctionDefinition } from "../../../shared/types";
import { statusIntent } from "../../../shared/utils";
import { actionName } from "../../../shared/action-type-model";
import { buildFunctionCatalogRowModel } from "../../../shared/ontology-function-model";
import { localizedText } from "../../../shared/localized-text";
import { apiGet, apiPost } from "../../../shared/api";
import {
  loadOntologyDiscoverPreferences,
  rememberOntologyDiscoverObject,
  saveOntologyDiscoverPreferences
} from "./OntologyDiscoverClient";
import {
  buildOntologyDiscoverAuxiliaryGroups,
  buildOntologyDiscoverCardModel,
  buildOntologyDiscoverGroups,
  buildOntologyHistoryRows,
  favoriteOntologyGroups,
  filterOntologyHistoryVersions,
  formatHistoryTimestamp,
  formatOntologySyncTimestamp,
  restorableObjectTypeResources,
  ONTOLOGY_DISCOVER_PREVIEW_LIMIT
} from "./OntologyOverviewModel";
import { reviewValidationWarningProjection } from "../review-changes/ReviewChangesModel";
import "./OntologyOverview.css";

export function OntologyDiscover({
  foundryConfig,
  generatedAt,
  groups,
  links,
  actionTypes,
  logicFunctions,
  objectTypes,
  projectId,
  refreshing,
  onConfigure,
  onRefresh,
  onSelectAction,
  onSelectFunction,
  onSelectGroup,
  onSelectLink,
  onViewAll,
  onSelect
}: {
  foundryConfig: FoundryConfigWorkspaceResponse | null;
  generatedAt?: string;
  groups: OntologyGroup[];
  links: LinkType[];
  actionTypes: ActionType[];
  logicFunctions: LogicFunctionDefinition[];
  objectTypes: ObjectType[];
  projectId: string | null;
  refreshing: boolean;
  onConfigure: () => void;
  onRefresh: () => void;
  onSelectAction: (actionType: ActionType) => void;
  onSelectFunction: (definition: LogicFunctionDefinition) => void;
  onSelectGroup: (group: OntologyGroup) => void;
  onSelectLink: (link: LinkType) => void;
  onViewAll: (category: "objectTypes" | "actionTypes" | "functions" | "linkTypes") => void;
  onSelect: (objectType: ObjectType) => void;
}) {
  const i18n = useI18n();
  const [preferences, setPreferences] = useState<OntologyDiscoverPreferences | null>(null);
  const [draftPreferences, setDraftPreferences] = useState<OntologyDiscoverPreferences | null>(null);
  const [configureOpen, setConfigureOpen] = useState(false);
  const [savingPreferences, setSavingPreferences] = useState(false);
  const [preferencesError, setPreferencesError] = useState<string | null>(null);
  const ontologyRefreshedAt = formatOntologySyncTimestamp(generatedAt, i18n);
  const { sortedObjectTypes, pendingDraftObjectTypes, recentRuntimeObjectTypes } = buildOntologyDiscoverGroups(objectTypes, foundryConfig);
  const { recentActionTypes, recentFunctions } = buildOntologyDiscoverAuxiliaryGroups(actionTypes, logicFunctions);
  useEffect(() => {
    let cancelled = false;
    if (!projectId) return;
    setPreferences((current) => current?.projectId === projectId ? current : defaultDiscoverPreferences(projectId));
    setPreferencesError(null);
    void loadOntologyDiscoverPreferences(projectId).then((response) => {
      if (!cancelled) setPreferences(response.preferences);
    }).catch((error: unknown) => {
      if (!cancelled) setPreferencesError(
        error instanceof Error
          ? error.message
          : i18n.t("ontology.discover.preferencesUnavailable")
      );
    });
    return () => {
      cancelled = true;
    };
  }, [projectId]);
  const objectTypeById = useMemo(() => new Map(objectTypes.map((item) => [item.id, item])), [objectTypes]);
  const favoriteObjectTypes = (preferences?.favoriteObjectTypeIds ?? [])
    .map((id) => objectTypeById.get(id))
    .filter((item): item is ObjectType => Boolean(item));
  const favoriteGroups = favoriteOntologyGroups(groups, preferences?.favoriteGroupIds ?? []);
  const sections = new Set(preferences?.sections ?? ["favorites", "recent", "groups", "actions", "functions", "links"]);
  const selectObjectType = (objectType: ObjectType) => {
    if (projectId) {
      void rememberOntologyDiscoverObject(projectId, objectType.id)
        .then((next) => setPreferences(next.preferences))
        .catch(() => undefined);
    }
    onSelect(objectType);
  };
  const openConfigure = () => {
    if (!preferences && !projectId) {
      onConfigure();
      return;
    }
    setDraftPreferences(structuredClone(preferences ?? defaultDiscoverPreferences(projectId!)));
    setConfigureOpen(true);
  };
  const savePreferences = async () => {
    if (!projectId || !draftPreferences) return;
    setSavingPreferences(true);
    try {
      const response = await saveOntologyDiscoverPreferences(draftPreferences);
      setPreferences(response.preferences);
      setConfigureOpen(false);
    } finally {
      setSavingPreferences(false);
    }
  };

  return (
    <div aria-busy={refreshing} className={refreshing ? "ontology-discover is-refreshing" : "ontology-discover"}>
      <div className="ontology-discover__toolbar">
        <div className="ontology-discover__heading">
          <span className="ontology-discover__title">
            <strong>{i18n.t("ontology.discover.latestObjectTypes")}</strong>
            <Tag minimal>{i18n.number(sortedObjectTypes.length)}</Tag>
          </span>
          <span className="ontology-discover__meta">
            {ontologyRefreshedAt ? <small>{i18n.t("ontology.discover.ontologyRefreshed", { time: ontologyRefreshedAt })}</small> : null}
          </span>
        </div>
        <div className="ontology-discover__actions">
          <Button small minimal icon="refresh" loading={refreshing} text={i18n.t("common.refresh")} onClick={onRefresh} />
          <Button small minimal icon="panel-stats" text={i18n.t("ontology.configure")} onClick={openConfigure} />
          <Button small minimal rightIcon="arrow-right" text={i18n.t("ontology.discover.seeAll")} onClick={() => onViewAll("objectTypes")} />
        </div>
      </div>

      {refreshing && !sortedObjectTypes.length ? <OntologyDiscoverLoading /> : null}
      {preferencesError ? (
        <Callout intent="warning">
          {i18n.t("ontology.discover.preferencesUnavailableDescription", { error: preferencesError })}
        </Callout>
      ) : null}

      {pendingDraftObjectTypes.length ? (
        <section className="ontology-discover-section ontology-discover-section--drafts">
          <header className="ontology-discover-section__header">
            <span>
              <strong>{i18n.t("ontology.discover.pendingDraftObjectTypes")}</strong>
              <Tag minimal intent="warning">{i18n.number(pendingDraftObjectTypes.length)}</Tag>
            </span>
            <small>{i18n.t("ontology.discover.pendingDraftObjectTypesDescription")}</small>
          </header>
          <div className="ontology-discover-grid">
            {pendingDraftObjectTypes.map((objectType) => (
              <OntologyDiscoverCard groups={groups} key={objectType.id} links={links} objectType={objectType} onSelect={selectObjectType} />
            ))}
          </div>
        </section>
      ) : null}

      {sections.has("favorites") && favoriteObjectTypes.length ? (
        <section className="ontology-discover-section">
          <header className="ontology-discover-section__header">
            <span>
              <strong>{i18n.t("ontology.discover.favoriteObjectTypes")}</strong>
              <Tag minimal>{i18n.number(favoriteObjectTypes.length)}</Tag>
            </span>
          </header>
          <div className="ontology-discover-grid">
            {favoriteObjectTypes.map((objectType) => (
              <OntologyDiscoverCard groups={groups} key={objectType.id} links={links} objectType={objectType} onSelect={selectObjectType} />
            ))}
          </div>
        </section>
      ) : null}
      {sections.has("recent") && recentRuntimeObjectTypes.length ? (
        <section className="ontology-discover-section ontology-discover-section--recent">
          <header className="ontology-discover-section__header">
            <span><strong>{i18n.t("ontology.discover.latestObjectTypes")}</strong></span>
          </header>
          <div className="ontology-discover-grid">
            {recentRuntimeObjectTypes.map((objectType) => (
              <OntologyDiscoverCard groups={groups} key={objectType.id} links={links} objectType={objectType} onSelect={selectObjectType} />
            ))}
          </div>
        </section>
      ) : null}
      {sections.has("groups") && favoriteGroups.length ? (
        <section className="ontology-discover-section">
          <header className="ontology-discover-section__header">
            <span>
              <strong>{i18n.t("ontology.discover.favoriteGroups")}</strong>
              <Tag minimal>{i18n.number(favoriteGroups.length)}</Tag>
            </span>
          </header>
          <div className="ontology-discover-grid">
            {favoriteGroups.map((group) => (
              <Button
                className="ontology-discover-card ontology-discover-card--group"
                key={group.id}
                onClick={() => onSelectGroup(group)}
                type="button"
              >
                <span className="ontology-discover-card__icon"><Icon icon="applications" /></span>
                <span className="ontology-discover-card__body">
                  <strong>{localizedText(group.label, i18n.locale) ?? group.name ?? group.id}</strong>
                  <small>{group.apiName ?? group.id}</small>
                </span>
                <span className="ontology-discover-card__dependencies">
                  {i18n.t("common.objectTypes", { count: i18n.number(group.objectTypeIds.length) })}
                </span>
                <em>{localizedText(group.description, i18n.locale) ?? i18n.t("ontology.discover.noDescription")}</em>
              </Button>
            ))}
          </div>
        </section>
      ) : null}
      {sections.has("actions") && recentActionTypes.length ? (
        <section className="ontology-discover-section">
          <header className="ontology-discover-section__header">
            <span>
              <strong>{i18n.t("ontology.discover.latestActionTypes")}</strong>
              <Tag minimal>{i18n.number(actionTypes.length)}</Tag>
            </span>
            <Button small minimal rightIcon="arrow-right" text={i18n.t("ontology.discover.seeAll")} onClick={() => onViewAll("actionTypes")} />
          </header>
          <div className="ontology-discover-grid">
            {recentActionTypes.map((actionType) => (
              <OntologyDiscoverActionCard actionType={actionType} key={actionType.id} onSelect={onSelectAction} />
            ))}
          </div>
        </section>
      ) : null}
      {sections.has("functions") && recentFunctions.length ? (
        <section className="ontology-discover-section">
          <header className="ontology-discover-section__header">
            <span>
              <strong>{i18n.t("ontology.discover.latestFunctions")}</strong>
              <Tag minimal>{i18n.number(logicFunctions.length)}</Tag>
            </span>
            <Button small minimal rightIcon="arrow-right" text={i18n.t("ontology.discover.seeAll")} onClick={() => onViewAll("functions")} />
          </header>
          <div className="ontology-discover-grid">
            {recentFunctions.map((definition) => (
              <OntologyDiscoverFunctionCard definition={definition} key={definition.id} onSelect={onSelectFunction} />
            ))}
          </div>
        </section>
      ) : null}
      {sections.has("links") && links.length ? (
        <section className="ontology-discover-section">
          <header className="ontology-discover-section__header">
            <span>
              <strong>{i18n.t("ontology.discover.linkTypes")}</strong>
              <Tag minimal>{i18n.number(links.length)}</Tag>
            </span>
            <Button small minimal rightIcon="arrow-right" text={i18n.t("ontology.discover.seeAll")} onClick={() => onViewAll("linkTypes")} />
          </header>
          <div className="ontology-discover-grid">
            {links.slice(0, ONTOLOGY_DISCOVER_PREVIEW_LIMIT).map((link) => (
              <OntologyDiscoverLinkCard key={link.id} link={link} onSelect={onSelectLink} />
            ))}
          </div>
        </section>
      ) : null}
      {!refreshing
        && !pendingDraftObjectTypes.length
        && !recentRuntimeObjectTypes.length
        && !recentActionTypes.length
        && !recentFunctions.length
        ? <EmptyState title={i18n.t("ontology.noObjects")} description={i18n.t("ontology.noObjectsDescription")} />
        : null}
      <LocalizedDialog
        isOpen={configureOpen}
        title={i18n.t("ontology.discover.configureTitle")}
        onClose={() => setConfigureOpen(false)}
      >
        <div className={Classes.DIALOG_BODY}>
          <h4>{i18n.t("ontology.discover.sections")}</h4>
          {(["favorites", "recent", "groups", "actions", "functions", "links"] as OntologyDiscoverSectionId[]).map((section) => (
            <Checkbox
              checked={draftPreferences?.sections.includes(section) ?? false}
              key={section}
              label={i18n.t(`ontology.discover.section.${section}`)}
              onChange={() => setDraftPreferences((current) => current ? {
                ...current,
                sections: current.sections.includes(section)
                  ? current.sections.filter((item) => item !== section)
                  : [...current.sections, section]
              } : current)}
            />
          ))}
          <h4>{i18n.t("ontology.discover.favoriteObjectTypes")}</h4>
          <div style={{ maxHeight: 260, overflow: "auto" }}>
            {sortedObjectTypes.filter((item) => !item.localDraft).map((objectType) => (
              <Checkbox
                checked={draftPreferences?.favoriteObjectTypeIds.includes(objectType.id) ?? false}
                key={objectType.id}
                label={localizedText(objectType.label, i18n.locale) ?? objectType.name ?? objectType.id}
                onChange={() => setDraftPreferences((current) => current ? {
                  ...current,
                  favoriteObjectTypeIds: current.favoriteObjectTypeIds.includes(objectType.id)
                    ? current.favoriteObjectTypeIds.filter((id) => id !== objectType.id)
                    : [...current.favoriteObjectTypeIds, objectType.id]
                } : current)}
              />
            ))}
          </div>
          <h4>{i18n.t("ontology.discover.favoriteGroups")}</h4>
          {groups.map((group) => (
            <Checkbox
              checked={draftPreferences?.favoriteGroupIds.includes(group.id) ?? false}
              key={group.id}
              label={localizedText(group.label, i18n.locale) ?? group.name ?? group.id}
              onChange={() => setDraftPreferences((current) => current ? {
                ...current,
                favoriteGroupIds: current.favoriteGroupIds.includes(group.id)
                  ? current.favoriteGroupIds.filter((id) => id !== group.id)
                  : [...current.favoriteGroupIds, group.id]
              } : current)}
            />
          ))}
        </div>
        <div className={Classes.DIALOG_FOOTER}>
          <div className={Classes.DIALOG_FOOTER_ACTIONS}>
            <Button text={i18n.t("common.cancel")} onClick={() => setConfigureOpen(false)} />
            <Button
              intent="primary"
              loading={savingPreferences}
              text={i18n.t("common.save")}
              onClick={() => void savePreferences()}
            />
          </div>
        </div>
      </LocalizedDialog>
    </div>
  );
}

function defaultDiscoverPreferences(projectId: string): OntologyDiscoverPreferences {
  return {
    projectId,
    favoriteObjectTypeIds: [],
    favoriteGroupIds: [],
    recentObjectTypeIds: [],
    sections: ["favorites", "recent", "groups", "actions", "functions", "links"],
    updatedAt: new Date().toISOString()
  };
}

function OntologyDiscoverLinkCard({
  link,
  onSelect
}: {
  link: LinkType;
  onSelect: (link: LinkType) => void;
}) {
  const i18n = useI18n();
  const displayName = localizedText(link.label, i18n.locale) ?? link.name ?? link.id;
  const description = localizedText(link.description, i18n.locale);
  return (
    <button className="ontology-discover-card ontology-discover-card--link" onClick={() => onSelect(link)} type="button">
      <span className="ontology-discover-card__icon"><Icon icon="link" /></span>
      <span className="ontology-discover-card__body">
        <strong>{displayName}</strong>
        <small>{link.id}</small>
      </span>
      <span className="ontology-discover-card__dependencies">{link.from} → {link.to}</span>
      <span className="ontology-discover-card__groups">
        <span className="ontology-discover-card__group">
          <Icon icon="flows" size={13} />
          <strong>{i18n.t(`detail.cardinality.${link.cardinality}`)}</strong>
        </span>
      </span>
      <em>{description || i18n.t("ontology.discover.noDescription")}</em>
    </button>
  );
}

function OntologyDiscoverActionCard({
  actionType,
  onSelect
}: {
  actionType: ActionType;
  onSelect: (actionType: ActionType) => void;
}) {
  const i18n = useI18n();
  return (
    <button className="ontology-discover-card ontology-discover-card--action" onClick={() => onSelect(actionType)} type="button">
      <span className="ontology-discover-card__icon"><Icon icon="flash" /></span>
      <span className="ontology-discover-card__body">
        <strong>{actionName(actionType)}</strong>
        <small>{i18n.t("ontology.functionVersion", { version: actionType.version })}</small>
      </span>
      <span className="ontology-discover-card__dependencies">
        {i18n.t("ontology.discover.objectTypeBindings", { count: i18n.number(actionType.objectTypes.length) })}
      </span>
      <span className="ontology-discover-card__groups">
        <span className="ontology-discover-card__group">
          <Icon icon="shield" size={13} />
          <strong>{i18n.status(actionType.executionMode)}</strong>
        </span>
        {actionType.approvalRequired ? <Tag minimal intent="warning">{i18n.t("ontology.discover.approvalRequired")}</Tag> : null}
      </span>
      <em>{actionType.description || i18n.t("ontology.discover.noDescription")}</em>
    </button>
  );
}

function OntologyDiscoverFunctionCard({
  definition,
  onSelect
}: {
  definition: LogicFunctionDefinition;
  onSelect: (definition: LogicFunctionDefinition) => void;
}) {
  const i18n = useI18n();
  const row = buildFunctionCatalogRowModel({ definition, i18n });
  return (
    <button className="ontology-discover-card ontology-discover-card--function" onClick={() => onSelect(definition)} type="button">
      <span className="ontology-discover-card__icon"><Icon icon="function" /></span>
      <span className="ontology-discover-card__body">
        <strong>{row.displayName}</strong>
        <small>{row.versionLabel}</small>
      </span>
      <span className="ontology-discover-card__dependencies">{row.objectLabel}</span>
      <span className="ontology-discover-card__groups">
        <span className="ontology-discover-card__group">
          <Icon icon="exchange" size={13} />
          <strong>{row.inputLabel}</strong>
        </span>
        <Tag minimal intent={statusIntent(row.status)}>{i18n.status(row.status)}</Tag>
      </span>
      <em>{row.description || i18n.t("ontology.discover.noDescription")}</em>
    </button>
  );
}

export function OntologyDiscoverLoading() {
  const i18n = useI18n();
  return (
    <section className="ontology-discover-section" aria-label={i18n.status("loading")}>
      <header className="ontology-discover-section__header">
        <span>
          <strong>{i18n.status("loading")}</strong>
          <Tag minimal intent="warning">{i18n.t("common.refresh")}</Tag>
        </span>
      </header>
      <div className="ontology-discover-grid" aria-hidden="true">
        {Array.from({ length: 3 }, (_, index) => (
          <div className="ontology-discover-card ontology-discover-card--loading" key={index}>
            <span className="ontology-discover-card__icon" />
            <span className="ontology-discover-card__body">
              <span />
              <small />
            </span>
            <span className="ontology-discover-card__status" />
            <span className="ontology-discover-card__stats" />
            <em />
          </div>
        ))}
      </div>
    </section>
  );
}

function OntologyDiscoverCard({
  groups,
  links,
  objectType,
  onSelect
}: {
  groups: OntologyGroup[];
  links: LinkType[];
  objectType: ObjectType;
  onSelect: (objectType: ObjectType) => void;
}) {
  const i18n = useI18n();
  const card = buildOntologyDiscoverCardModel({ groups, i18n, links, objectType });
  return (
    <button className={card.className} onClick={() => onSelect(objectType)} title={card.dependencyLabel} type="button">
      <span className="ontology-discover-card__icon">
        <Icon icon="cube" />
      </span>
      <span className="ontology-discover-card__body">
        <strong>{card.displayName}</strong>
        <small>{card.sampleLabel}</small>
      </span>
      <span className="ontology-discover-card__signals">
        <span className="ontology-discover-card__signal">
          <Icon icon="link" size={12} />
          <span>{card.dependencyLabel}</span>
        </span>
        <span className="ontology-discover-card__signal">
          <Icon icon="form" size={12} />
          <span>{card.propertyLabel}</span>
        </span>
        <span className="ontology-discover-card__signal">
          <Icon icon="database" size={12} />
          <span>{card.sourceLabel}</span>
        </span>
        <Tag minimal intent={statusIntent(card.status)}>
          {i18n.status(card.status)}
        </Tag>
      </span>
      <span className="ontology-discover-card__groups">
        {card.groupBadges.map((group) => (
          <span className="ontology-discover-card__group" key={group.label}>
            <Icon icon="grid-view" size={13} />
            <strong>{group.label}</strong>
            {group.count !== undefined ? <Tag minimal>{i18n.number(group.count)}</Tag> : null}
          </span>
        ))}
      </span>
      <em>{card.description || i18n.t("ontology.discover.noDescription")}</em>
    </button>
  );
}

export function OntologyHistory({
  canEdit,
  foundryConfig,
  objectTypes,
  projectId,
  onConfigure,
  onOpenReviewDraft,
  onSelect
}: {
  canEdit: boolean;
  foundryConfig: FoundryConfigWorkspaceResponse | null;
  objectTypes: ObjectType[];
  projectId: string | null;
  onConfigure: () => void;
  onOpenReviewDraft: (draftId: string) => void;
  onSelect: (selection: Selection) => void;
}) {
  const i18n = useI18n();
  const [versions, setVersions] = useState<OntologyVersionsResponse | null>(null);
  const [restoreBusy, setRestoreBusy] = useState<string | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<{ objectTypeId: string; at: string; label: string } | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyQuery, setHistoryQuery] = useState("");
  const [visibleVersionCount, setVisibleVersionCount] = useState(20);
  const [expandedVersionIds, setExpandedVersionIds] = useState<string[]>([]);
  const rows = buildOntologyHistoryRows({ foundryConfig, i18n, objectTypes });
  const filteredVersions = useMemo(
    () => filterOntologyHistoryVersions(versions?.versions ?? [], historyQuery),
    [historyQuery, versions]
  );
  const visibleVersions = filteredVersions.slice(0, visibleVersionCount);
  useEffect(() => {
    if (!projectId) return;
    void apiGet<OntologyVersionsResponse>(
      `/api/ontology/versions?projectId=${encodeURIComponent(projectId)}&limit=100`
    ).then(setVersions).catch((error: unknown) => setHistoryError(
      error instanceof Error ? error.message : i18n.t("ontology.history.unavailable")
    ));
  }, [projectId, foundryConfig?.generatedAt]);
  useEffect(() => setVisibleVersionCount(20), [historyQuery]);
  const restoreObjectType = async (objectTypeId: string, at: string) => {
    if (!canEdit || !projectId) return;
    setRestoreBusy(`${objectTypeId}:${at}`);
    setHistoryError(null);
    try {
      const result = await apiPost<{ draft: FoundryConfigDraftResponse["draft"] }>(
        `/api/ontology/history/restore-object-type?projectId=${encodeURIComponent(projectId)}`,
        { projectId, objectTypeId, at }
      );
      onOpenReviewDraft(result.draft.draftId);
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : i18n.t("ontology.history.restoreFailed"));
    } finally {
      setRestoreBusy(null);
    }
  };

  return (
    <div className="ontology-history">
      <Panel
        className="ontology-resource-header-bar"
        icon="history"
        title={i18n.t("ontology.history.title")}
        headingDescription={i18n.t("ontology.history.subtitle")}
        headingAccessory={<Button small icon="cog" text={i18n.t("ontology.configure")} onClick={onConfigure} />}
      >
        {null}
      </Panel>
      {historyError ? <Callout intent="warning">{historyError}</Callout> : null}
      {versions?.versions.length ? (
        <>
          <div className="ontology-history__versions-heading">
            <span>
              <h3>{i18n.t("ontology.history.publishedVersions")}</h3>
              <Tag minimal>{filteredVersions.length}</Tag>
            </span>
            <InputGroup
              leftIcon="search"
              placeholder={i18n.t("ontology.history.searchVersions")}
              value={historyQuery}
              onChange={(event) => setHistoryQuery(event.currentTarget.value)}
            />
          </div>
          <HTMLTable compact interactive className="ontology-history-table">
            <thead>
              <tr>
                <th aria-label={i18n.t("ontology.history.details")} />
                <th>{i18n.t("ontology.history.version")}</th>
                <th>{i18n.t("ontology.history.actor")}</th>
                <th>{i18n.t("ontology.history.published")}</th>
                <th>{i18n.t("ontology.history.resources")}</th>
              </tr>
            </thead>
            <tbody>
              {visibleVersions.map((version) => {
                const restorable = restorableObjectTypeResources(version);
                const expanded = expandedVersionIds.includes(version.versionId);
                return [
                  <tr key={`${version.versionId}:summary`}>
                    <td className="ontology-history-table__toggle">
                      <Button
                        aria-label={i18n.t(expanded ? "ontology.history.collapse" : "ontology.history.expand")}
                        icon={expanded ? "chevron-up" : "chevron-down"}
                        minimal
                        small
                        onClick={() => setExpandedVersionIds((current) => expanded
                          ? current.filter((id) => id !== version.versionId)
                          : [...current, version.versionId])}
                      />
                    </td>
                    <td>
                      <strong>{version.versionId}</strong>
                      <small>{i18n.t(version.state === "active"
                        ? "ontology.history.state.active"
                        : "ontology.history.state.superseded")}</small>
                    </td>
                    <td>{version.publishedBy}</td>
                    <td>{formatHistoryTimestamp(version.publishedAt, i18n)}</td>
                    <td>{version.affectedResources.length}</td>
                  </tr>
                  , expanded ? (
                    <tr className="ontology-history-table__details" key={`${version.versionId}:details`}>
                      <td colSpan={5}>
                        <div>
                          <strong>{i18n.t("ontology.history.changedResources")}</strong>
                          <span>
                            {version.affectedResources.map((resource) => {
                              const canRestore = restorable.some((candidate) => candidate.id === resource.id);
                              return canEdit && canRestore ? (
                                <Button
                                  key={`${resource.kind}:${resource.id}`}
                                  minimal
                                  small
                                  icon="history"
                                  loading={restoreBusy === `${resource.id}:${version.publishedAt}`}
                                  disabled={restoreBusy !== null}
                                  text={resource.label ?? resource.id}
                                  onClick={() => setRestoreTarget({
                                    objectTypeId: resource.id,
                                    at: version.publishedAt,
                                    label: resource.label ?? resource.id
                                  })}
                                />
                              ) : (
                                <Tag key={`${resource.kind}:${resource.id}`} minimal>
                                  {resource.label ?? resource.id}
                                </Tag>
                              );
                            })}
                            {!version.affectedResources.length ? "—" : null}
                          </span>
                        </div>
                      </td>
                    </tr>
                  ) : null
                ];
              })}
            </tbody>
          </HTMLTable>
          {!filteredVersions.length ? (
            <EmptyState
              title={i18n.t("launch.noResults")}
              description={i18n.t("ontology.history.searchNoResults")}
            />
          ) : null}
          {visibleVersions.length < filteredVersions.length ? (
            <Button
              className="ontology-history__load-more"
              icon="more"
              text={i18n.t("ontology.history.loadMore", {
                count: Math.min(20, filteredVersions.length - visibleVersions.length)
              })}
              onClick={() => setVisibleVersionCount((current) => current + 20)}
            />
          ) : null}
          <h3>{i18n.t("ontology.history.draftActivity")}</h3>
        </>
      ) : null}
      <HTMLTable compact interactive className="ontology-history-table">
        <thead>
          <tr>
            <th>{i18n.t("table.name")}</th>
            <th>{i18n.t("table.status")}</th>
            <th>{i18n.t("ontology.history.updatedAt")}</th>
            <th>{i18n.t("reviewChanges.title")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} onClick={() => onSelect({ type: "ontologyHistory", id: row.id, payload: row.payload })}>
              <td>
                <strong>{row.title}</strong>
                <small>{row.detail}</small>
              </td>
              <td><Tag minimal intent={statusIntent(row.status)}>{i18n.status(row.status)}</Tag></td>
              <td>{formatHistoryTimestamp(row.updatedAt, i18n)}</td>
              <td>
                {row.draftId ? (
                  <Button
                    icon="changes"
                    minimal
                    small
                    text={i18n.t("reviewChanges.title")}
                    onClick={(event) => {
                      event.stopPropagation();
                      onOpenReviewDraft(row.draftId!);
                    }}
                  />
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </HTMLTable>
      {!rows.length ? <EmptyState title={i18n.t("ontology.history.emptyTitle")} description={i18n.t("ontology.history.emptyDescription")} /> : null}
      <Alert
        cancelButtonText={i18n.t("common.cancel")}
        confirmButtonText={i18n.t("ontology.history.restoreObjectType")}
        canEscapeKeyCancel={restoreBusy === null}
        canOutsideClickCancel={restoreBusy === null}
        icon="history"
        intent={Intent.WARNING}
        isOpen={canEdit && restoreTarget !== null}
        loading={restoreBusy !== null}
        onCancel={() => {
          if (restoreBusy === null) setRestoreTarget(null);
        }}
        onConfirm={() => {
          if (restoreBusy !== null) return;
          const target = restoreTarget;
          setRestoreTarget(null);
          if (target) void restoreObjectType(target.objectTypeId, target.at);
        }}
      >
        <strong>{i18n.t("ontology.history.restoreConfirmTitle")}</strong>
        <p>{i18n.t("ontology.history.restoreDescription", { name: restoreTarget?.label ?? "" })}</p>
      </Alert>
    </div>
  );
}

export function OntologyUnsavedChanges({
  foundryConfig,
  onOpenReviewDraft
}: {
  foundryConfig: FoundryConfigWorkspaceResponse | null;
  onOpenReviewDraft: (draftId: string) => void;
}) {
  const i18n = useI18n();
  const drafts = (foundryConfig?.drafts ?? [])
    .filter((draft) => draft.status !== "published" && draft.status !== "rejected")
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  const warningProjection = useMemo(
    () => reviewValidationWarningProjection(drafts),
    [drafts]
  );
  return (
    <div className="ontology-history">
      <Panel
        className="ontology-resource-header-bar"
        icon="changes"
        title={i18n.t("managerNav.unsavedChanges")}
        headingDescription={i18n.t("ontology.unsaved.subtitle")}
      >
        {null}
      </Panel>
      <HTMLTable compact interactive className="ontology-history-table">
        <thead>
          <tr>
            <th>{i18n.t("table.name")}</th>
            <th>{i18n.t("ontology.unsaved.author")}</th>
            <th>{i18n.t("ontology.unsaved.revision")}</th>
            <th>{i18n.t("table.validation")}</th>
            <th>{i18n.t("table.status")}</th>
            <th>{i18n.t("ontology.history.updatedAt")}</th>
            <th>{i18n.t("reviewChanges.title")}</th>
          </tr>
        </thead>
        <tbody>
          {drafts.map((draft) => {
            const warnings = warningProjection.byDraftId.get(draft.draftId) ?? [];
            return (
            <tr key={draft.draftId} onClick={() => onOpenReviewDraft(draft.draftId)}>
              <td><strong>{draft.title}</strong><small>{draft.kind}</small></td>
              <td>{draft.createdBy}</td>
              <td>{draft.revision ?? 1}</td>
              <td>
                <Tag minimal intent={draft.validation?.errors.length ? "danger" : warnings.length ? "warning" : "success"}>
                  {i18n.t("ontology.unsaved.validationSummary", {
                    errors: i18n.number(draft.validation?.errors.length ?? 0),
                    warnings: i18n.number(warnings.length)
                  })}
                </Tag>
              </td>
              <td><Tag minimal intent={statusIntent(draft.status)}>{i18n.status(draft.status)}</Tag></td>
              <td>{formatHistoryTimestamp(draft.updatedAt, i18n)}</td>
              <td>
                <Button
                  icon="changes"
                  minimal
                  small
                  text={i18n.t("reviewChanges.title")}
                  onClick={(event) => {
                    event.stopPropagation();
                    onOpenReviewDraft(draft.draftId);
                  }}
                />
              </td>
            </tr>
            );
          })}
        </tbody>
      </HTMLTable>
      {!drafts.length ? (
        <EmptyState
          title={i18n.t("ontology.unsaved.emptyTitle")}
          description={i18n.t("ontology.unsaved.emptyDescription")}
        />
      ) : null}
    </div>
  );
}
