import { Button, Icon, InputGroup, Tag } from "@blueprintjs/core";
import type { WorkflowLineageBranchResource } from "#shared/workflow-lineage";
import type { I18nApi } from "../../../i18n";
import { statusIntent } from "../../../shared/utils";
import { branchResourceNodeId, formatTime, statusLabels } from "../domain/WorkflowLineageModel";

interface ResourceListProps {
  i18n: I18nApi;
  onSelectResource: (resource: WorkflowLineageBranchResource) => void;
  resources: readonly WorkflowLineageBranchResource[];
}

interface BranchResourcesPanelProps extends ResourceListProps {
  hiddenNodeIds: ReadonlySet<string>;
  hiddenResourceNodeIds: string[];
  onClose: () => void;
  onQueryChange: (query: string) => void;
  onRestoreNodes: (nodeIds: string[]) => void;
  query: string;
}

export function WorkflowLineageBranchResourcesPanel({
  hiddenNodeIds,
  hiddenResourceNodeIds,
  i18n,
  onClose,
  onQueryChange,
  onRestoreNodes,
  onSelectResource,
  query,
  resources
}: BranchResourcesPanelProps) {
  const searchLabel = i18n.t("workflowLineage.branchSearch.placeholder");
  const closeLabel = i18n.t("workflowLineage.collapseResources");
  return (
    <aside className="workflow-lineage-branch-panel workflow-lineage-floating-ui">
      <header>
        <div>
          <strong>{i18n.t("workflowLineage.resourcesOnBranch")}</strong>
          <span>{i18n.t("workflowLineage.resourcesOnBranchSubtitle")}</span>
        </div>
        <Button aria-label={closeLabel} icon="cross" minimal onClick={onClose} small title={closeLabel} />
      </header>
      <div className="workflow-lineage-branch-search-controls">
        <InputGroup
          aria-label={searchLabel}
          leftIcon="search"
          onChange={(event) => onQueryChange(event.currentTarget.value)}
          placeholder={searchLabel}
          small
          value={query}
        />
        {hiddenResourceNodeIds.length ? (
          <Button icon="plus" intent="primary" onClick={() => onRestoreNodes(hiddenResourceNodeIds)} outlined small>
            {i18n.t("workflowLineage.branchSearch.addAllModified", { count: i18n.number(hiddenResourceNodeIds.length) })}
          </Button>
        ) : null}
      </div>
      <div className="workflow-lineage-resource-list">
        {resources.map((resource) => {
          const nodeId = branchResourceNodeId(resource.id);
          const hidden = hiddenNodeIds.has(nodeId);
          const openResource = () => hidden ? onRestoreNodes([nodeId]) : onSelectResource(resource);
          return (
            <article className={`workflow-lineage-branch-search-result ${resource.status}`} key={resource.id}>
              <Button
                alignText="left"
                className="workflow-lineage-resource-card"
                minimal
                onClick={openResource}
                title={resource.name}
                type="button"
              >
                <span className="workflow-lineage-resource-title"><Icon icon="git-branch" /><strong>{resource.name}</strong></span>
                <small>{resource.kind} - {resource.change}</small>
                <span className="workflow-lineage-resource-summary">{resource.summary}</span>
              </Button>
              <Button icon={hidden ? "plus" : "locate"} onClick={openResource} outlined small>
                {i18n.t(hidden ? "workflowLineage.branchSearch.addToGraph" : "workflowLineage.branchSearch.viewOnGraph")}
              </Button>
            </article>
          );
        })}
        {!resources.length ? <EmptyResourceList compact i18n={i18n} /> : null}
      </div>
    </aside>
  );
}

export function WorkflowLineageResourcesTable({ i18n, onSelectResource, resources }: ResourceListProps) {
  return (
    <div className="workflow-lineage-resources-table">
      {resources.map((resource) => (
        <Button
          alignText="left"
          className="workflow-lineage-resource-row"
          key={resource.id}
          minimal
          onClick={() => onSelectResource(resource)}
          title={resource.name}
          type="button"
        >
          <span className="workflow-lineage-resource-title"><Icon icon="document" /><strong>{resource.name}</strong></span>
          <small>{resource.kind}</small>
          <Tag minimal intent={statusIntent(resource.status)} className={resource.status}>{i18n.t(statusLabels[resource.status])}</Tag>
          <em>{resource.change}</em>
          <time>{formatTime(resource.updatedAt, i18n)}</time>
        </Button>
      ))}
      {!resources.length ? <EmptyResourceList i18n={i18n} /> : null}
    </div>
  );
}

function EmptyResourceList({ compact = false, i18n }: { compact?: boolean; i18n: I18nApi }) {
  return (
    <div className={compact ? "workflow-lineage-empty compact" : "workflow-lineage-empty"}>
      <Icon icon="search" />
      <strong>{i18n.t("workflowLineage.noResources")}</strong>
    </div>
  );
}
