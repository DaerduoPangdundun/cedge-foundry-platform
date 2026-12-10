import type { PlatformObjectRecord } from "#shared/objects";
import { Button, Icon, Spinner, Tag } from "@blueprintjs/core";
import type { ReactNode } from "react";
import type { ObjectType } from "../../../shared/types";
import type { ObjectExplorerCopy } from "../presentation/objectExplorerCopy";
import type { ObjectExplorerView, ObjectTypeGroupModel } from "../domain/objectExplorerModel";
import { uniqueArtifactResults, uniqueObjectTypeCards } from "../domain/objectExplorerSearchModel";
import type { ObjectExplorerGlobalSearchState } from "../controllers/useObjectExplorerGlobalSearch";

export function ObjectExplorerSearchResults({
  activeView,
  copy,
  groups,
  query,
  search,
  onOpenObjectType,
  onOpenRecord,
  onViewChange
}: {
  activeView: ObjectExplorerView;
  copy: ObjectExplorerCopy;
  groups: ObjectTypeGroupModel[];
  query: string;
  search: ObjectExplorerGlobalSearchState;
  onOpenObjectType: (objectType: ObjectType) => void;
  onOpenRecord: (record: PlatformObjectRecord) => void;
  onViewChange: (view: ObjectExplorerView) => void;
}) {
  const typeCards = uniqueObjectTypeCards(groups);
  const artifacts = uniqueArtifactResults(search.platformResults);
  const preview = activeView === "overview";
  const objectRecords = preview ? search.objectRecords.slice(0, 5) : search.objectRecords;
  const visibleTypeCards = preview ? typeCards.slice(0, 6) : typeCards;
  const visibleArtifacts = preview ? artifacts.slice(0, 6) : artifacts;
  const showObjects = activeView === "overview" || activeView === "objects";
  const showTypes = activeView === "overview" || activeView === "objectTypes";
  const showArtifacts = activeView === "overview" || activeView === "artifacts";
  const visibleCount =
    (showObjects ? search.objectTotal : 0)
    + (showTypes ? typeCards.length : 0)
    + (showArtifacts ? artifacts.length : 0);

  return (
    <section className="object-explorer-search-results">
      <header>
        <div>
          <h2>{copy.searchResults}</h2>
          <p>“{query.trim()}”</p>
        </div>
        {search.loading ? <span><Spinner size={16} />{copy.searching}</span> : <Tag minimal>{visibleCount}</Tag>}
      </header>
      {search.syntaxError ? (
        <div className="object-explorer-search-error">
          <Icon icon="error" />
          <span><strong>{copy.invalidSearchSyntax}</strong><small>{search.syntaxError}</small></span>
        </div>
      ) : null}
      {search.errors.length ? <div className="object-explorer-search-warning"><Icon icon="warning-sign" />{copy.partialSearchFailure}</div> : null}
      {!search.loading && !visibleCount && !search.syntaxError ? <div className="object-explorer-empty">{copy.noSearchResults}</div> : null}

      {showObjects && search.objectRecords.length ? (
        <SearchSection copy={copy} count={search.objectTotal} title={copy.objectResults}>
          <div className="object-explorer-search-object-list">
            {objectRecords.map((record) => (
              <button key={`${record.objectTypeId}:${record.objectId}`} onClick={() => onOpenRecord(record)} type="button">
                <Icon icon="cube" />
                <span>
                  <strong>{record.displayName || record.objectId}</strong>
                  <small>{record.objectTypeId} · {record.objectId}</small>
                </span>
                <Icon icon="chevron-right" />
              </button>
            ))}
          </div>
          {preview && search.objectTotal > objectRecords.length ? <ViewAll copy={copy} onClick={() => onViewChange("objects")} /> : null}
        </SearchSection>
      ) : null}

      {showTypes && typeCards.length ? (
        <SearchSection copy={copy} count={typeCards.length} title={copy.objectTypeResults}>
          <div className="object-explorer-search-type-grid">
            {visibleTypeCards.map((card) => (
              <button key={card.key} onClick={() => onOpenObjectType(card.source)} type="button">
                <span className="object-explorer-type-icon" style={{ background: card.color }}>
                  <Icon icon={card.icon as never} />
                </span>
                <span><strong>{card.label}</strong><small>{card.description}</small></span>
                {card.count === undefined ? null : <Tag minimal>{copy.number(card.count)}</Tag>}
              </button>
            ))}
          </div>
          {preview && typeCards.length > visibleTypeCards.length ? <ViewAll copy={copy} onClick={() => onViewChange("objectTypes")} /> : null}
        </SearchSection>
      ) : null}

      {showArtifacts && artifacts.length ? (
        <SearchSection copy={copy} count={artifacts.length} title={copy.artifactResults}>
          <div className="object-explorer-search-artifact-grid">
            {visibleArtifacts.map((result) => (
              <article key={`${result.kind}:${result.id}`}>
                <Icon icon="document" />
                <span><strong>{result.title}</strong><small>{result.context || result.kind}</small></span>
                <Tag minimal>{result.kind.replaceAll("_", " ")}</Tag>
              </article>
            ))}
          </div>
          {preview && artifacts.length > visibleArtifacts.length ? <ViewAll copy={copy} onClick={() => onViewChange("artifacts")} /> : null}
        </SearchSection>
      ) : null}
    </section>
  );
}

function ViewAll({ copy, onClick }: { copy: ObjectExplorerCopy; onClick: () => void }) {
  return <Button className="object-explorer-view-all" minimal rightIcon="arrow-right" onClick={onClick}>{copy.viewAll}</Button>;
}

function SearchSection({
  children,
  copy,
  count,
  title
}: {
  children: ReactNode;
  copy: ObjectExplorerCopy;
  count: number;
  title: string;
}) {
  return (
    <section className="object-explorer-search-section">
      <header><h3>{title}</h3><Tag minimal>{copy.number(count)}</Tag></header>
      {children}
    </section>
  );
}
