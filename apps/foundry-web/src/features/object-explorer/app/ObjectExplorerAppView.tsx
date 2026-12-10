import type { PlatformObjectRecord } from "#shared/objects";
import { Button, Callout, Icon, InputGroup, Spinner, Tag } from "@blueprintjs/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { FileExplorerRecord, ObjectType, OntologyRegistryResponse } from "../../../shared/types";
import "../styles/ObjectExplorer.css";
import { objectExplorerCopy } from "../presentation/objectExplorerCopy";
import { filterObjectTypeGroups, objectTypeGroups, OBJECT_EXPLORER_DEFAULT_COLUMN_LIMIT, recordColumns, type ObjectExplorerView } from "../domain/objectExplorerModel";
import { ObjectRecordPanel } from "../records/ObjectRecordPanel";
import { ObjectResultsTable } from "../records/ObjectResultsTable";
import { ObjectExplorerColumnPicker } from "../records/ObjectExplorerColumnPicker";
import { ObjectExplorerSearchResults } from "../search/ObjectExplorerSearchResults";
import { ObjectExplorerSearchHelp } from "../search/ObjectExplorerSearchHelp";
import { ObjectExplorerFilterBuilder } from "../filters/ObjectExplorerFilterBuilder";
import { ObjectExplorerFilterExpressionPills } from "../filters/ObjectExplorerFilterExpressionPills";
import { ObjectExplorerExplorePerspective } from "../explore/ObjectExplorerExplorePerspective";
import { ObjectExplorerSearchSidebar } from "../search/ObjectExplorerSearchSidebar";
import { objectExplorerSearchCounts } from "../domain/objectExplorerSearchModel";
import {
  objectExplorerReadBinding,
  objectExplorerSelectionKey,
  objectExplorerTargetForType,
  objectExplorerTypeForRecord,
  objectExplorerTypeForTarget,
  type ObjectExplorerObjectTypeTarget
} from "../domain/objectExplorerSelection";
import {
  objectExplorerEmptyFilterGroup,
  objectExplorerApiFilterExpression,
  objectExplorerFilterTermCount,
  objectExplorerRemoveFilterNode,
  objectExplorerSetFilterGroupOperator,
  objectExplorerAddFilterNode,
  type ObjectExplorerFilterGroup,
  type ObjectExplorerFilterNode
} from "../domain/objectExplorerFilterModel";
import {
  objectExplorerDefaultChartPropertyIds,
  type ObjectExplorerPerspective
} from "../domain/objectExplorerChartModel";
import { ObjectTypeCatalog } from "../catalog/ObjectTypeCatalog";
import { ObjectTypeDirectory } from "../catalog/ObjectTypeDirectory";
import { useObjectExplorerGlobalSearch } from "../controllers/useObjectExplorerGlobalSearch";
import {
  useObjectExplorerQuery,
  useObjectExplorerRecord
} from "../controllers/useObjectExplorerQuery";
import {
  clearObjectExplorerTargetParams,
  objectExplorerObjectTypeTarget,
  objectExplorerRecordTarget
} from "../routing/objectExplorerRoute";
import {
  readObjectExplorerExplorationSession,
  writeObjectExplorerExplorationSession,
  type ObjectExplorerExplorationSession
} from "../persistence/objectExplorerExplorationSession";

type ObjectExplorerAppProps = {
  ontology: OntologyRegistryResponse | null;
  projectContext: FileExplorerRecord | null;
  routeSearch?: string;
};

function storedObjectTypeTarget(session: ObjectExplorerExplorationSession): ObjectExplorerObjectTypeTarget | null {
  return session.selectedObjectTypeId
    ? { objectTypeId: session.selectedObjectTypeId, ...session.selectedObjectTypeBinding }
    : null;
}

export function ObjectExplorerAppView({
  ontology,
  projectContext,
  routeSearch = ""
}: ObjectExplorerAppProps) {
  const i18n = useI18n();
  const copy = objectExplorerCopy(i18n.locale);
  const projectId = projectContext?.id;
  const recordTarget = useMemo(
    () => objectExplorerRecordTarget(routeSearch),
    [routeSearch]
  );
  const routeTarget = useMemo(
    () => objectExplorerObjectTypeTarget(routeSearch),
    [routeSearch]
  );
  const routeProjectId = useMemo(() => new URLSearchParams(routeSearch).get("projectId"), [routeSearch]);
  const [initialExploration] = useState(() => readObjectExplorerExplorationSession(projectId));
  const [activeGroupId, setActiveGroupId] = useState("all");
  const [typeQuery, setTypeQuery] = useState("");
  const [recordQuery, setRecordQuery] = useState(routeTarget ? "" : initialExploration.recordQuery);
  const [activeView, setActiveView] = useState<ObjectExplorerView>("overview");
  const [selectedTarget, setSelectedTarget] = useState(() => routeTarget ?? storedObjectTypeTarget(initialExploration));
  const [recordSelection, setRecordSelection] = useState<{ scope: string; record: PlatformObjectRecord } | null>(null);
  const [columnSelection, setColumnSelection] = useState<{ scope: string; columns: string[] } | null>(null);
  const [filterRoot, setFilterRoot] = useState<ObjectExplorerFilterGroup>(
    () => routeTarget ? objectExplorerEmptyFilterGroup() : initialExploration.filterRoot
  );
  const [explorationPerspective, setExplorationPerspective] = useState<ObjectExplorerPerspective>(
    routeTarget ? (recordTarget ? "results" : "explore") : initialExploration.perspective
  );
  const [chartPropertyIds, setChartPropertyIds] = useState<string[]>(() => {
    if (!routeTarget && initialExploration.chartPropertyIds.length) return initialExploration.chartPropertyIds;
    const initialType = objectExplorerTypeForTarget(ontology?.objectTypes ?? [], selectedTarget, projectId);
    return initialType ? objectExplorerDefaultChartPropertyIds(initialType) : [];
  });
  const chartLayoutScopeRef = useRef<string | null>(
    chartPropertyIds.length ? objectExplorerSelectionKey(projectId, selectedTarget) : null
  );
  const sessionProjectIdRef = useRef(projectContext?.id);
  const routeOpenedRef = useRef<string | null>(null);
  const groups = useMemo(
    () => objectTypeGroups(ontology?.objectTypes ?? [], ontology?.groups ?? [], i18n.locale),
    [i18n.locale, ontology?.groups, ontology?.objectTypes]
  );
  const queryMatchedGroups = useMemo(
    () => filterObjectTypeGroups(groups, typeQuery, "all"),
    [groups, typeQuery]
  );
  const visibleGroups = useMemo(
    () => filterObjectTypeGroups(groups, typeQuery, activeGroupId),
    [activeGroupId, groups, typeQuery]
  );
  const projectReady = sessionProjectIdRef.current === projectId && (!routeProjectId || routeProjectId === projectId);
  const selectedObjectType = useMemo(() => projectReady
    ? objectExplorerTypeForTarget(ontology?.objectTypes ?? [], selectedTarget, projectId)
    : undefined, [ontology?.objectTypes, projectId, projectReady, selectedTarget]);
  const activeTarget = useMemo(() => selectedObjectType && {
    ...objectExplorerTargetForType(selectedObjectType),
    ...(selectedTarget?.resourceId ? selectedTarget : {})
  }, [selectedObjectType, selectedTarget]);
  const actionBinding = activeTarget && ontology?.objectTypes?.some(type =>
    type.id === activeTarget.objectTypeId && type !== selectedObjectType) ? activeTarget : undefined;
  const readBinding = selectedObjectType && objectExplorerReadBinding(selectedObjectType, projectId);
  const columnScope = objectExplorerSelectionKey(projectId, activeTarget);
  const matchingRecordTarget = recordTarget && activeTarget
    && objectExplorerSelectionKey(projectId, recordTarget) === objectExplorerSelectionKey(projectId, selectedTarget)
    ? recordTarget : null;
  const selectedRecord = recordSelection?.scope === columnScope ? recordSelection.record : null;
  const selectRecord = useCallback((record: PlatformObjectRecord | null) => {
    setRecordSelection(record ? { scope: columnScope, record } : null);
  }, [columnScope]);
  const apiFilterExpression = useMemo(
    () => objectExplorerApiFilterExpression(filterRoot),
    [filterRoot]
  );
  const filterCount = objectExplorerFilterTermCount(filterRoot);
  const queryState = useObjectExplorerQuery({
    ...readBinding,
    objectTypeId: activeTarget?.objectTypeId ?? null,
    projectId,
    query: recordQuery,
    filterExpression: apiFilterExpression
  });
  const totalLabel = queryState.total === null ? null : `${copy.number(queryState.total)}${queryState.totalMode === "lower_bound" ? "+" : ""}`;
  const resultLabel = queryState.total === 1 && queryState.totalMode === "exact" ? copy.result : copy.results;
  const chartUnavailable = queryState.queryMode === "sql"
    ? copy.chartSqlUnavailable
    : recordQuery.trim() && !queryState.supportsTextAggregation ? copy.chartTextSearchUnavailable : undefined;
  const availableColumns = useMemo(
    () => selectedObjectType ? recordColumns(selectedObjectType, queryState.records, Infinity) : [],
    [queryState.records, selectedObjectType]
  );
  const tableColumns = columnSelection?.scope === columnScope
    ? availableColumns.filter((id) => columnSelection.columns.includes(id))
    : availableColumns.slice(0, OBJECT_EXPLORER_DEFAULT_COLUMN_LIMIT);
  const targetRecordState = useObjectExplorerRecord({
    ...readBinding,
    objectTypeId: matchingRecordTarget?.objectTypeId,
    objectId: matchingRecordTarget?.objectId,
    projectId
  });
  const globalSearch = useObjectExplorerGlobalSearch({
    projectId: projectContext?.id,
    query: typeQuery
  });
  const searchCounts = useMemo(() => objectExplorerSearchCounts({
    groups: visibleGroups,
    objectTotal: globalSearch.objectTotal,
    platformResults: globalSearch.platformResults
  }), [globalSearch.objectTotal, globalSearch.platformResults, visibleGroups]);
  const searching = Boolean(typeQuery.trim());

  useEffect(() => {
    if (!selectedObjectType || chartLayoutScopeRef.current === columnScope) return;
    chartLayoutScopeRef.current = columnScope;
    setChartPropertyIds(objectExplorerDefaultChartPropertyIds(selectedObjectType));
  }, [columnScope, selectedObjectType]);

  useEffect(() => {
    if (sessionProjectIdRef.current !== projectId) {
      sessionProjectIdRef.current = projectId;
      const next = readObjectExplorerExplorationSession(projectId);
      const target = storedObjectTypeTarget(next);
      chartLayoutScopeRef.current = objectExplorerSelectionKey(projectId, target);
      setSelectedTarget(target);
      setRecordQuery(next.recordQuery);
      setFilterRoot(next.filterRoot);
      setExplorationPerspective(next.perspective);
      setChartPropertyIds(next.chartPropertyIds);
      setRecordSelection(null);
      return;
    }
    if (!projectReady) return;
    writeObjectExplorerExplorationSession({
      projectId,
      selectedObjectTypeId: selectedTarget?.objectTypeId ?? null,
      selectedObjectTypeBinding: selectedTarget?.resourceId
        ? { resourceId: selectedTarget.resourceId, resourceType: selectedTarget.resourceType }
        : undefined,
      recordQuery,
      filterRoot,
      perspective: explorationPerspective,
      chartPropertyIds
    });
  }, [
    chartPropertyIds,
    explorationPerspective,
    filterRoot,
    projectId,
    projectReady,
    recordQuery,
    selectedTarget
  ]);

  useEffect(() => {
    if (!projectReady) return;
    const target = routeTarget ? JSON.stringify([objectExplorerSelectionKey(projectId, routeTarget), recordTarget?.objectId]) : null;
    if (routeOpenedRef.current === target) return;
    routeOpenedRef.current = target;
    if (!routeTarget) return;
    setSelectedTarget(routeTarget);
    setRecordQuery("");
    setRecordSelection(null);
    setFilterRoot(objectExplorerEmptyFilterGroup());
    setExplorationPerspective(recordTarget ? "results" : "explore");
    const objectType = objectExplorerTypeForTarget(ontology?.objectTypes ?? [], routeTarget, projectId);
    chartLayoutScopeRef.current = objectType ? objectExplorerSelectionKey(projectId, routeTarget) : null;
    setChartPropertyIds(
      objectType ? objectExplorerDefaultChartPropertyIds(objectType) : []
    );
  }, [ontology?.objectTypes, projectId, projectReady, recordTarget, routeTarget]);

  useEffect(() => {
    const record = targetRecordState.record;
    if (record && record.objectTypeId === matchingRecordTarget?.objectTypeId && record.objectId === matchingRecordTarget.objectId) {
      selectRecord(record);
    }
  }, [matchingRecordTarget, selectRecord, targetRecordState.record]);

  function refreshExploration() {
    queryState.retry();
    if (matchingRecordTarget) targetRecordState.retry();
  }

  function changeExploration(objectType?: ObjectType, record?: PlatformObjectRecord) {
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      const search = url.search;
      clearObjectExplorerTargetParams(url.searchParams);
      if (url.search !== search) window.history.replaceState(window.history.state, "", url);
    }
    const target = objectType ? objectExplorerTargetForType(objectType) : null;
    const scope = objectExplorerSelectionKey(projectId, target);
    chartLayoutScopeRef.current = target ? scope : null;
    setSelectedTarget(target);
    setRecordQuery("");
    setRecordSelection(record ? { scope, record } : null);
    setFilterRoot(objectExplorerEmptyFilterGroup());
    setExplorationPerspective(record ? "results" : "explore");
    setChartPropertyIds(objectType ? objectExplorerDefaultChartPropertyIds(objectType) : []);
  }

  function openRecord(record: PlatformObjectRecord) {
    const objectType = objectExplorerTypeForRecord(ontology?.objectTypes ?? [], record, projectId);
    if (objectType) changeExploration(objectType, record);
  }

  return (
    <main className="object-explorer">
      {selectedObjectType ? (
        <section className="object-explorer-exploration">
          <header className="object-explorer-exploration-header">
            <Button icon="arrow-left" minimal onClick={() => changeExploration()}>{copy.backToCatalog}</Button>
            <div>
              <span className="object-explorer-exploration-icon"><Icon icon={(selectedObjectType.icon || "cube") as never} /></span>
              <div>
                <h1>{typeof selectedObjectType.label === "string" ? selectedObjectType.label : selectedObjectType.label.default}</h1>
                {totalLabel !== null ? <p>{totalLabel} {resultLabel}</p> : null}
              </div>
            </div>
            <div className="object-explorer-exploration-actions">
              <ObjectExplorerFilterBuilder
                key={columnScope}
                copy={copy}
                filterRoot={filterRoot}
                links={ontology?.links ?? []}
                locale={i18n.locale}
                objectType={selectedObjectType}
                objectTypes={ontology?.objectTypes ?? []}
                projectId={projectContext?.id}
                onChange={setFilterRoot}
              />
              {explorationPerspective === "results" && availableColumns.length ? (
                <ObjectExplorerColumnPicker
                  available={availableColumns}
                  columns={tableColumns}
                  copy={copy}
                  locale={i18n.locale}
                  objectType={selectedObjectType}
                  onChange={(columns) => setColumnSelection({ scope: columnScope, columns })}
                />
              ) : null}
              <Button
                aria-label={i18n.t("common.refresh")}
                disabled={queryState.loading}
                icon="refresh"
                minimal
                title={i18n.t("common.refresh")}
                onClick={refreshExploration}
              />
            </div>
          </header>
          <div className="object-explorer-query-row">
            <InputGroup
              fill
              leftIcon="search"
              placeholder={copy.searchObjects}
              value={recordQuery}
              onChange={(event) => setRecordQuery(event.currentTarget.value)}
            />
            {totalLabel !== null ? <Tag minimal>{totalLabel}</Tag> : null}
          </div>
          {recordQuery.trim() || filterCount ? (
            <div className="object-explorer-filter-pills">
              {recordQuery.trim() ? (
                <Tag icon="search" minimal>{copy.keywords}: {recordQuery.trim()}</Tag>
              ) : null}
              {filterCount ? (
                <ObjectExplorerFilterExpressionPills
                  copy={copy}
                  group={filterRoot}
                  root
                  onRemove={(nodeId) => setFilterRoot((current) =>
                    objectExplorerRemoveFilterNode(current, nodeId)
                  )}
                  onToggle={(groupId, operator) => setFilterRoot((current) =>
                    objectExplorerSetFilterGroupOperator(current, groupId, operator === "and" ? "or" : "and")
                  )}
                />
              ) : null}
              {filterCount > 1 ? (
                <Button minimal small onClick={() => setFilterRoot(objectExplorerEmptyFilterGroup())}>{copy.clearFilters}</Button>
              ) : null}
            </div>
          ) : null}
          <nav className="object-explorer-perspective-bar">
            <Button
              active={explorationPerspective === "explore"}
              icon="chart"
              minimal
              onClick={() => setExplorationPerspective("explore")}
            >
              {copy.explorePerspective}
            </Button>
            <Button
              active={explorationPerspective === "results"}
              icon="th"
              minimal
              onClick={() => setExplorationPerspective("results")}
            >
              {copy.resultsPerspective}
            </Button>
          </nav>
          {queryState.error ? (
            <ObjectExplorerReadFailure detail={queryState.error} retryLabel={copy.retry} title={copy.loadFailed} onRetry={refreshExploration} />
          ) : null}
          {explorationPerspective === "explore" && queryState.loading ? (
            <div className="object-explorer-results-state" role="status"><Spinner size={28} />{copy.searching}</div>
          ) : null}
          {explorationPerspective === "explore" && totalLabel !== null ? (
            <ObjectExplorerExplorePerspective
              binding={readBinding}
              chartPropertyIds={chartPropertyIds}
              copy={copy}
              filterExpression={apiFilterExpression}
              locale={i18n.locale}
              objectType={selectedObjectType}
              projectId={projectContext?.id}
              query={recordQuery}
              chartUnavailable={chartUnavailable}
              records={queryState.records}
              totalLabel={totalLabel}
              onChartPropertyIdsChange={setChartPropertyIds}
              onFilter={(property, value) => setFilterRoot((current) =>
                objectExplorerAddFilterNode(current, current.id, {
                  id: globalThis.crypto.randomUUID(),
                  kind: "property",
                  label: typeof property.label === "string" ? property.label : property.label.default,
                  propertyId: property.id,
                  propertyType: property.type,
                  operator: "equals",
                  value: value as string | number | boolean
                })
              )}
              onOpenRecord={(record) => {
                selectRecord(record);
                setExplorationPerspective("results");
              }}
            />
          ) : null}
          {explorationPerspective === "results" ? (
            <>
              {matchingRecordTarget && !queryState.loading && targetRecordState.loading ? (
                <Callout icon="search">{copy.searching}</Callout>
              ) : null}
              {matchingRecordTarget && !queryState.error && targetRecordState.error ? (
                <ObjectExplorerReadFailure detail={targetRecordState.error} retryLabel={copy.retry} title={copy.recordLoadFailed} onRetry={targetRecordState.retry} />
              ) : null}
              <div className="object-explorer-results-layout">
                <ObjectResultsTable
                  key={columnScope}
                  actionBinding={actionBinding}
                  columns={tableColumns}
                  copy={copy}
                  loadFailed={Boolean(queryState.error)}
                  loading={queryState.loading}
                  locale={i18n.locale}
                  objectType={selectedObjectType}
                  projectId={projectContext?.id}
                  records={queryState.records}
                  selectedObjectId={selectedRecord?.objectId ?? null}
                  onSelect={selectRecord}
                />
                <ObjectRecordPanel
                  key={columnScope}
                  actionBinding={actionBinding}
                  copy={copy}
                  projectId={projectContext?.id}
                  record={totalLabel === null ? null : selectedRecord}
                  onClose={() => selectRecord(null)}
                />
              </div>
            </>
          ) : null}
        </section>
      ) : (
        <>
          {projectReady && selectedTarget && ontology ? <Callout intent="warning">{copy.unavailableTypeTarget}</Callout> : null}
          <section className="object-explorer-hero">
            <h1>{copy.title}</h1>
            <p>{copy.subtitle}</p>
            <div className="object-explorer-global-search">
              <Button minimal rightIcon="caret-down">{copy.all}</Button>
              <InputGroup
                fill
                leftIcon="search"
                placeholder={copy.searchTypes}
                value={typeQuery}
                onChange={(event) => setTypeQuery(event.currentTarget.value)}
              />
              <ObjectExplorerSearchHelp copy={copy} />
            </div>
            <div className="object-explorer-tabs-row">
              <nav className="object-explorer-tabs" aria-label={copy.viewsAria}>
                <button aria-current={activeView === "overview" ? "page" : undefined} className={activeView === "overview" ? "active" : ""} onClick={() => setActiveView("overview")} type="button">
                  {searching ? copy.all : copy.overview}{searching ? <Tag minimal>{searchCounts.all}</Tag> : null}
                </button>
                <button aria-current={activeView === "objects" ? "page" : undefined} className={activeView === "objects" ? "active" : ""} onClick={() => setActiveView("objects")} type="button">
                  {copy.objects}{searching ? <Tag minimal>{searchCounts.objects}</Tag> : null}
                </button>
                <button aria-current={activeView === "objectTypes" ? "page" : undefined} className={activeView === "objectTypes" ? "active" : ""} onClick={() => setActiveView("objectTypes")} type="button">
                  {copy.objectTypes}{searching ? <Tag minimal>{searchCounts.objectTypes}</Tag> : null}
                </button>
                <button aria-current={activeView === "artifacts" ? "page" : undefined} className={activeView === "artifacts" ? "active" : ""} onClick={() => setActiveView("artifacts")} type="button">
                  {copy.artifacts}{searching ? <Tag minimal>{searchCounts.artifacts}</Tag> : null}
                </button>
              </nav>
              <div className="object-explorer-tab-actions">
                <Button icon="search" minimal onClick={() => changeExploration()}>{copy.newExploration}</Button>
                <Button minimal rightIcon="caret-down">{copy.explorations}</Button>
                <Button minimal rightIcon="caret-down">{copy.lists}</Button>
              </div>
            </div>
          </section>
          <div className="object-explorer-catalog-layout">
            {searching ? (
              <ObjectExplorerSearchSidebar
                activeGroupId={activeGroupId}
                activeView={activeView}
                copy={copy}
                groups={queryMatchedGroups}
                search={globalSearch}
                onGroupChange={setActiveGroupId}
                onOpenObjectType={changeExploration}
                onViewChange={setActiveView}
              />
            ) : <aside className="object-explorer-group-nav">
              <button className={activeGroupId === "all" ? "active" : ""} onClick={() => setActiveGroupId("all")} type="button">
                <span>{copy.all}</span>
                <Tag minimal>{ontology?.objectTypes?.length ?? 0}</Tag>
              </button>
              <button disabled type="button"><span>{copy.favorites}</span><Tag minimal>0</Tag></button>
              <h2>{copy.groups}</h2>
              {groups.map((group) => (
                <button className={activeGroupId === group.id ? "active" : ""} key={group.id} onClick={() => setActiveGroupId(group.id)} type="button">
                  <span>{group.label}</span>
                  <Tag minimal>{group.objectTypes.length}</Tag>
                </button>
              ))}
            </aside>}
            <section className="object-explorer-catalog">
              {!ontology?.objectTypes?.length ? (
                <div className="object-explorer-empty">{copy.runtimeUnavailable}</div>
              ) : searching ? (
                <ObjectExplorerSearchResults
                  activeView={activeView}
                  copy={copy}
                  groups={visibleGroups}
                  query={typeQuery}
                  search={globalSearch}
                  onOpenObjectType={changeExploration}
                  onOpenRecord={openRecord}
                  onViewChange={setActiveView}
                />
              ) : activeView === "overview" ? (
                <ObjectTypeCatalog copy={copy} groups={visibleGroups} onOpen={changeExploration} />
              ) : activeView === "objects" || activeView === "objectTypes" ? (
                <ObjectTypeDirectory copy={copy} groups={visibleGroups} mode={activeView} onOpen={changeExploration} />
              ) : (
                <div className="object-explorer-artifacts-empty">
                  <Icon icon="folder-open" size={28} />
                  <h2>{copy.artifacts}</h2>
                  <p>{copy.artifactsDescription}</p>
                  <span>{copy.noArtifacts}</span>
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </main>
  );
}

function ObjectExplorerReadFailure({ detail, retryLabel, title, onRetry }: {
  detail: string;
  retryLabel: string;
  title: string;
  onRetry: () => void;
}) {
  return (
    <Callout className="object-explorer-read-failure" icon="error" intent="warning" role="alert" title={title}>
      <div>
        <span>{detail}</span>
        <Button icon="refresh" small text={retryLabel} onClick={onRetry} />
      </div>
    </Callout>
  );
}
