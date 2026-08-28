import { Button, Icon, InputGroup } from "@blueprintjs/core";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import type { I18nApi } from "../../../i18n";
import { workflowLineageAvailableResourceResults } from "../domain/WorkflowLineageModel";

export function WorkflowLineageResourceSearchPopover({
  i18n,
  matchingNodes,
  onClose,
  onQueryChange,
  onRestoreNodes,
  query,
  showAvailableResources
}: {
  i18n: I18nApi;
  matchingNodes: WorkflowLineageNode[];
  onClose: () => void;
  onQueryChange: (query: string) => void;
  onRestoreNodes: (nodeIds: string[]) => void;
  query: string;
  showAvailableResources: boolean;
}) {
  const search = workflowLineageAvailableResourceResults(matchingNodes, query);

  return (
    <div className="workflow-lineage-toolbar-search-popover workflow-lineage-floating-ui">
      <InputGroup
        autoFocus
        className="workflow-lineage-toolbar-search"
        leftIcon="search"
        onChange={(event) => onQueryChange(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") onClose();
        }}
        placeholder={i18n.t("workflowLineage.searchPlaceholder")}
        rightElement={query
          ? (
            <Button
              aria-label={i18n.t("common.clearSearch")}
              icon="cross"
              minimal
              onClick={() => {
                onQueryChange("");
                onClose();
              }}
              small
            />
          )
          : undefined}
        small
        value={query}
      />

      {showAvailableResources ? <section className="workflow-lineage-removed-search-results">
        <header>
          <span>
            <strong>{i18n.t("workflowLineage.removedNodes.title")}</strong>
            <small>{i18n.t("workflowLineage.removedNodes.subtitle", { count: i18n.number(search.total) })}</small>
          </span>
          <Button
            disabled={search.requiresQuery || !search.total}
            icon="plus"
            minimal
            onClick={() => onRestoreNodes(matchingNodes.map((node) => node.id))}
            small
          >
            {i18n.t("workflowLineage.removedNodes.addAll")}
          </Button>
        </header>
        <div>
          {search.items.map((node) => (
            <button key={node.id} onClick={() => onRestoreNodes([node.id])} type="button">
              <span>
                <Icon icon={node.icon as never} />
                <strong>{node.label}</strong>
                <small>{node.subtitle}</small>
              </span>
              <Icon icon="plus" />
            </button>
          ))}
          {search.requiresQuery ? (
            <small className="workflow-lineage-removed-search-empty">
              {i18n.t("workflowLineage.removedNodes.searchHint")}
            </small>
          ) : null}
          {!search.requiresQuery && !search.total ? (
            <small className="workflow-lineage-removed-search-empty">
              {i18n.t("workflowLineage.removedNodes.noMatches")}
            </small>
          ) : null}
          {search.truncated ? (
            <small className="workflow-lineage-removed-search-empty">
              {i18n.t("workflowLineage.removedNodes.refineSearch", {
                count: i18n.number(search.total),
                shown: i18n.number(search.items.length)
              })}
            </small>
          ) : null}
        </div>
      </section> : null}
    </div>
  );
}
