import type { PlatformObjectRecord } from "#shared/objects";
import { Button, Callout, Icon, InputGroup, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { FileExplorerRecord, OntologyRegistryResponse } from "../../../shared/types";
import "../styles/ObjectExplorer.css";
import { objectExplorerCopy } from "../presentation/objectExplorerCopy";
import { filterObjectTypeGroups, objectTypeGroups, type ObjectExplorerView } from "../domain/objectExplorerModel";
import { ObjectRecordPanel } from "../records/ObjectRecordPanel";
import { ObjectResultsTable } from "../records/ObjectResultsTable";
import { ObjectExplorerSearchResults } from "../search/ObjectExplorerSearchResults";
import { ObjectExplorerSearchHelp } from "../search/ObjectExplorerSearchHelp";
import { ObjectExplorerFilterBuilder } from "../filters/ObjectExplorerFilterBuilder";
import { ObjectExplorerFilterExpressionPills } from "../filters/ObjectExplorerFilterExpressionPills";
import { ObjectExplorerExplorePerspective } from "../explore/ObjectExplorerExplorePerspective";
import { ObjectExplorerSearchSidebar } from "../search/ObjectExplorerSearchSidebar";
import { objectExplorerSearchCounts } from "../domain/objectExplorerSearchModel";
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
  objectExplorerObjectTypeTarget,
  objectExplorerRecordTarget
} from "../routing/objectExplorerRoute";
import {
  readObjectExplorerExplorationSession,
  writeObjectExplorerExplorationSession
} from "../persistence/objectExplorerExplorationSession";

type ObjectExplorerAppProps = {
  ontology: OntologyRegistryResponse | null;
  projectContext: FileExplorerRecord | null;
  routeSearch?: string;
};

export function ObjectExplorerAppView({
  ontology,
  projectContext,
  routeSearch = ""
}: ObjectExplorerAppProps) {
  const i18n = useI18n();
  const copy = objectExplorerCopy(i18n.locale);
  const recordTarget = useMemo(
    () => objectExplorerRecordTarget(routeSearch),
    [routeSearch]
  );
  const routeObjectTypeId = useMemo(
    () => objectExplorerObjectTypeTarget(routeSearch),
    [routeSearch]
  );
  const [initialExploration] = useState(() => {
    const session = readObjectExplorerExplorationSession(projectContext?.id);
    return routeObjectTypeId ? {
      ...session,
      selectedObjectTypeId: routeObjectTypeId,
      perspective: recordTarget ? "results" as const : "explore" as const
    } : session;
  });
  const [activeGroupId, setActiveGroupId] = useState("all");
  const [typeQuery, setTypeQuery] = useState("");
  const [recordQuery, setRecordQuery] = useState(initialExploration.recordQuery);
  const [activeView, setActiveView] = useState<ObjectExplorerView>("overview");
  const [selectedObjectTypeId, setSelectedObjectTypeId] = useState<string | null>(
    initialExploration.selectedObjectTypeId
  );
  const [selectedRecord, setSelectedRecord] = useState<PlatformObjectRecord | null>(null);
  const [filterRoot, setFilterRoot] = useState<ObjectExplorerFilterGroup>(
    initialExploration.filterRoot
  );
  const [explorationPerspective, setExplorationPerspective] = useState<ObjectExplorerPerspective>(
    initialExploration.perspective
  );
  const [chartPropertyIds, setChartPropertyIds] = useState<string[]>(() => {
    if (initialExploration.chartPropertyIds.length) return initialExploration.chartPropertyIds;
    const initialType = ontology?.objectTypes?.find((objectType) =>
      objectType.id === initialExploration.selectedObjectTypeId
    );
    return initialType ? objectExplorerDefaultChartPropertyIds(initialType) : [];
  });
  const chartLayoutTypeIdRef = useRef<string | null>(
    chartPropertyIds.length ? initialExploration.selectedObjectTypeId : null
  );
  const sessionProjectIdRef = useRef(projectContext?.id);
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
  const selectedObjectType = useMemo(
    () => ontology?.objectTypes?.find((objectType) => objectType.id === selectedObjectTypeId) ?? null,
    [ontology?.objectTypes, selectedObjectTypeId]
  );
  const apiFilterExpression = useMemo(
    () => objectExplorerApiFilterExpression(filterRoot),
    [filterRoot]
  );
  const filterCount = objectExplorerFilterTermCount(filterRoot);
  const queryState = useObjectExplorerQuery({
    objectTypeId: selectedObjectTypeId,
    projectId: projectContext?.id,
    query: recordQuery,
    filterExpression: apiFilterExpression
  });
  const targetRecordState = useObjectExplorerRecord({
    objectTypeId: recordTarget?.objectTypeId,
    objectId: recordTarget?.objectId,
    projectId: projectContext?.id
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
    if (!selectedObjectType || chartLayoutTypeIdRef.current === selectedObjectType.id) return;
    chartLayoutTypeIdRef.current = selectedObjectType.id;
    setChartPropertyIds(objectExplorerDefaultChartPropertyIds(selectedObjectType));
  }, [selectedObjectType]);

  useEffect(() => {
    if (sessionProjectIdRef.current !== projectContext?.id) {
      sessionProjectIdRef.current = projectContext?.id;
      const next = readObjectExplorerExplorationSession(projectContext?.id);
      chartLayoutTypeIdRef.current = next.selectedObjectTypeId;
      setSelectedObjectTypeId(next.selectedObjectTypeId);
      setRecordQuery(next.recordQuery);
      setFilterRoot(next.filterRoot);
      setExplorationPerspective(next.perspective);
      setChartPropertyIds(next.chartPropertyIds);
      setSelectedRecord(null);
      return;
    }
    writeObjectExplorerExplorationSession({
      ...(projectContext?.id ? { projectId: projectContext.id } : {}),
      selectedObjectTypeId,
      recordQuery,
      filterRoot,
      perspective: explorationPerspective,
      chartPropertyIds
    });
  }, [
    chartPropertyIds,
    explorationPerspective,
    filterRoot,
    projectContext?.id,
    recordQuery,
    selectedObjectTypeId
  ]);

  useEffect(() => {
    if (!recordTarget) return;
    chartLayoutTypeIdRef.current = recordTarget.objectTypeId;
    setSelectedObjectTypeId(recordTarget.objectTypeId);
    setRecordQuery("");
    setFilterRoot(objectExplorerEmptyFilterGroup());
    setExplorationPerspective("results");
    const objectType = ontology?.objectTypes?.find(
      (item) => item.id === recordTarget.objectTypeId
    );
    setChartPropertyIds(
      objectType ? objectExplorerDefaultChartPropertyIds(objectType) : []
    );
    const record = targetRecordState.record;
    setSelectedRecord(
      record?.objectTypeId === recordTarget.objectTypeId
      && record.objectId === recordTarget.objectId
        ? record
        : null
    );
  }, [
    ontology?.objectTypes,
    recordTarget,
    targetRecordState.record
  ]);

  useEffect(() => {
    if (!routeObjectTypeId || recordTarget) return;
    chartLayoutTypeIdRef.current = routeObjectTypeId;
    setSelectedObjectTypeId(routeObjectTypeId);
    setRecordQuery("");
    setSelectedRecord(null);
    setFilterRoot(objectExplorerEmptyFilterGroup());
    setExplorationPerspective("explore");
    const objectType = ontology?.objectTypes?.find(
      (item) => item.id === routeObjectTypeId
    );
    setChartPropertyIds(
      objectType ? objectExplorerDefaultChartPropertyIds(objectType) : []
    );
  }, [ontology?.objectTypes, recordTarget, routeObjectTypeId]);

  function openObjectType(objectTypeId: string) {
    chartLayoutTypeIdRef.current = objectTypeId;
    setSelectedObjectTypeId(objectTypeId);
    setRecordQuery("");
    setSelectedRecord(null);
    setFilterRoot(objectExplorerEmptyFilterGroup());
    setExplorationPerspective("explore");
    const objectType = ontology?.objectTypes?.find((item) => item.id === objectTypeId);
    setChartPropertyIds(objectType ? objectExplorerDefaultChartPropertyIds(objectType) : []);
  }

  function closeExploration() {
    chartLayoutTypeIdRef.current = null;
    setSelectedObjectTypeId(null);
    setRecordQuery("");
    setSelectedRecord(null);
    setFilterRoot(objectExplorerEmptyFilterGroup());
    setExplorationPerspective("explore");
    setChartPropertyIds([]);
  }

  function openRecord(record: PlatformObjectRecord) {
    chartLayoutTypeIdRef.current = record.objectTypeId;
    setSelectedObjectTypeId(record.objectTypeId);
    setRecordQuery("");
    setSelectedRecord(record);
    setFilterRoot(objectExplorerEmptyFilterGroup());
    setExplorationPerspective("results");
    const objectType = ontology?.objectTypes?.find((item) => item.id === record.objectTypeId);
    setChartPropertyIds(objectType ? objectExplorerDefaultChartPropertyIds(objectType) : []);
  }

  return (
    <main className="object-explorer">
      {selectedObjectType ? (
        <section className="object-explorer-exploration">
          <header className="object-explorer-exploration-header">
            <Button icon="arrow-left" minimal onClick={closeExploration}>{copy.backToCatalog}</Button>
            <div>
              <span className="object-explorer-exploration-icon"><Icon icon={(selectedObjectType.icon || "cube") as never} /></span>
              <div>
                <h1>{typeof selectedObjectType.label === "string" ? selectedObjectType.label : selectedObjectType.label.default}</h1>
                <p>{queryState.total.toLocaleString()} {copy.results}</p>
              </div>
            </div>
            <div className="object-explorer-exploration-actions">
              <ObjectExplorerFilterBuilder
                copy={copy}
                filterRoot={filterRoot}
                links={ontology?.links ?? []}
                locale={i18n.locale}
                objectType={selectedObjectType}
                objectTypes={ontology?.objectTypes ?? []}
                projectId={projectContext?.id}
                onChange={setFilterRoot}
              />
              <Button icon="panel-table">{copy.columns}</Button>
              <Button icon="more" minimal />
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
            {queryState.hasMore ? <Tag minimal>100+</Tag> : <Tag minimal>{queryState.total.toLocaleString()}</Tag>}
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
          {explorationPerspective === "explore" ? (
            <ObjectExplorerExplorePerspective
              chartPropertyIds={chartPropertyIds}
              copy={copy}
              filterExpression={apiFilterExpression}
              locale={i18n.locale}
              objectType={selectedObjectType}
              projectId={projectContext?.id}
              records={queryState.records}
              total={queryState.total}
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
                setSelectedRecord(record);
                setExplorationPerspective("results");
              }}
            />
          ) : (
            <>
              {recordTarget && targetRecordState.loading ? (
                <Callout icon="search">{copy.searching}</Callout>
              ) : null}
              {recordTarget && targetRecordState.error ? (
                <Callout icon="error" intent="danger">{copy.loadFailed}</Callout>
              ) : null}
              <div className="object-explorer-results-layout">
                <ObjectResultsTable
                  copy={copy}
                  error={queryState.error}
                  loading={queryState.loading}
                  objectType={selectedObjectType}
                  projectId={projectContext?.id}
                  records={queryState.records}
                  selectedObjectId={selectedRecord?.objectId ?? null}
                  onSelect={setSelectedRecord}
                />
                <ObjectRecordPanel
                  copy={copy}
                  projectId={projectContext?.id}
                  record={selectedRecord}
                  onClose={() => setSelectedRecord(null)}
                />
              </div>
            </>
          )}
        </section>
      ) : (
        <>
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
              <nav className="object-explorer-tabs" aria-label="Object Explorer views">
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
                <Button icon="search" minimal onClick={closeExploration}>{copy.newExploration}</Button>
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
                onOpenObjectType={openObjectType}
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
                  onOpenObjectType={openObjectType}
                  onOpenRecord={openRecord}
                  onViewChange={setActiveView}
                />
              ) : activeView === "overview" ? (
                <ObjectTypeCatalog copy={copy} groups={visibleGroups} onOpen={openObjectType} />
              ) : activeView === "objects" || activeView === "objectTypes" ? (
                <ObjectTypeDirectory copy={copy} groups={visibleGroups} mode={activeView} onOpen={openObjectType} />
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
