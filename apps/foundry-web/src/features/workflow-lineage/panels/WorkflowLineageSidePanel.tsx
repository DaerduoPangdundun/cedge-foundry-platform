import { Button, Icon, Tag } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type { WorkflowLineageBranchResource, WorkflowLineageEdge, WorkflowLineageNode, WorkflowLineageRelationshipHistoryItem } from "#shared/workflow-lineage";
import type { I18nApi, MessageKey } from "../../../i18n";
import { statusIntent } from "../../../shared/utils";
import { compact, formatTime, isRelationshipOverlayEdge, statusLabels, type RelationshipDraft } from "../domain/WorkflowLineageModel";
import { WorkflowLineageActionLog } from "./WorkflowLineageActionLog";
import { WorkflowLineageObjectLinks } from "./WorkflowLineageObjectLinks";
import { WorkflowLineageResourceDetails } from "./WorkflowLineageResourceDetails";
import { WorkflowLineageLogicLink } from "./WorkflowLineageLogicLink";
import { loadWorkflowLineageRelationshipHistory } from "../client/workflowLineageClient";

function relationshipHistoryTitle(item: WorkflowLineageRelationshipHistoryItem, i18n: I18nApi): string {
  return item.eventType === "workflow-lineage.relationship.deleted"
    ? i18n.t("workflowLineage.relationshipHistory.deleted")
    : i18n.t("workflowLineage.relationshipHistory.saved");
}

function RelationshipHistoryItem({
  i18n,
  item
}: {
  i18n: I18nApi;
  item: WorkflowLineageRelationshipHistoryItem;
}) {
  const relationship = item.relationship;
  const summary = relationship
    ? [
      `${relationship.from} -> ${relationship.to}`,
      relationship.relationType,
      relationship.label
    ].filter(Boolean).join(" | ")
    : item.relationshipId;
  return (
    <div
      className={`workflow-lineage-relationship-history-item ${item.state}`}
      data-event-type={item.eventType}
      data-testid="workflow-lineage-relationship-history-item"
    >
      <Icon icon={item.state === "deleted" ? "trash" : "floppy-disk"} />
      <div>
        <strong>{relationshipHistoryTitle(item, i18n)}</strong>
        <span>{summary}</span>
        <small>
          {item.updatedBy
            ? i18n.t("workflowLineage.relationshipHistory.byline", {
              actor: item.updatedBy,
              time: formatTime(item.createdAt, i18n)
            })
            : formatTime(item.createdAt, i18n)}
        </small>
      </div>
    </div>
  );
}

export function WorkflowLineageSidePanel({
  branchLabel,
  deletingRelationshipId,
  i18n,
  pinned,
  previewCollapsed,
  projectId,
  relationshipDraft,
  relationshipEditingEnabled,
  relationshipSaving,
  relatedEdges,
  resources,
  selectedNode,
  targetNodes,
  onCollapsedChange,
  onDeleteRelationship,
  onPinnedChange,
  onPreviewCollapsedChange,
  onRelationshipDraftChange,
  onResourceSelect,
  onSaveRelationship
}: {
  branchLabel: string;
  deletingRelationshipId: string | null;
  i18n: I18nApi;
  pinned: boolean;
  previewCollapsed: boolean;
  projectId: string | null;
  relationshipDraft: RelationshipDraft;
  relationshipEditingEnabled: boolean;
  relationshipSaving: boolean;
  relatedEdges: WorkflowLineageEdge[];
  resources: WorkflowLineageBranchResource[];
  selectedNode: WorkflowLineageNode | undefined;
  targetNodes: WorkflowLineageNode[];
  onCollapsedChange: (collapsed: boolean) => void;
  onDeleteRelationship: (edge: WorkflowLineageEdge) => Promise<void>;
  onPinnedChange: (pinned: boolean) => void;
  onPreviewCollapsedChange: (collapsed: boolean) => void;
  onRelationshipDraftChange: (draft: RelationshipDraft) => void;
  onResourceSelect: (resource: WorkflowLineageBranchResource) => void;
  onSaveRelationship: () => Promise<void>;
}) {
  const upstreamCount = relatedEdges.filter((edge) => edge.to === selectedNode?.id).length;
  const downstreamCount = relatedEdges.filter((edge) => edge.from === selectedNode?.id).length;
  const overlayEdges = relatedEdges
    .filter(isRelationshipOverlayEdge)
    .sort((left, right) => (right.updatedAt ?? "").localeCompare(left.updatedAt ?? "") || left.id.localeCompare(right.id));
  const visibleRelatedEdges = [
    ...overlayEdges,
    ...relatedEdges.filter((edge) => !isRelationshipOverlayEdge(edge))
  ];
  const [historyEdgeId, setHistoryEdgeId] = useState<string | null>(null);
  const [relationshipHistory, setRelationshipHistory] = useState<WorkflowLineageRelationshipHistoryItem[]>([]);
  const [relationshipHistoryLoading, setRelationshipHistoryLoading] = useState(false);
  const [relationshipHistoryError, setRelationshipHistoryError] = useState<string | null>(null);
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(() => new Set());
  const [relationshipEditorOpen, setRelationshipEditorOpen] = useState(false);
  const propertyProvenance = selectedNode?.provenance.properties ?? [];
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(null);
  const selectedProperty = propertyProvenance.find((property) => property.propertyId === selectedPropertyId)
    ?? propertyProvenance[0];
  const historyEdge = overlayEdges.find((edge) => edge.id === historyEdgeId) ?? overlayEdges[0];
  const headerIcon = (selectedNode?.status === "blocked" ? "warning-sign" : selectedNode?.icon ?? "flows") as never;
  const propertyRows = selectedNode
    ? [
      { icon: "tag", label: i18n.t("workflowLineage.detail.kind"), value: i18n.t(`workflowLineage.kind.${selectedNode.kind}` as MessageKey) },
      { icon: "git-branch", label: i18n.t("workflowLineage.detail.branch"), value: selectedNode.branchState === "live" ? i18n.t("common.mainBranch") : branchLabel },
      { icon: "arrow-left", label: i18n.t("workflowLineage.upstream"), value: i18n.number(upstreamCount) },
      { icon: "arrow-right", label: i18n.t("workflowLineage.downstream"), value: i18n.number(downstreamCount) },
      { icon: "document", label: i18n.t("workflowLineage.detail.resources"), value: i18n.number(resources.length) },
      { icon: "properties", label: i18n.t("workflowLineage.sourceContract"), value: selectedNode.provenance.sourceContract },
      { icon: "endorsed", label: i18n.t("workflowLineage.confidence"), value: selectedNode.provenance.confidence }
    ]
    : [];

  function sectionExpanded(sectionId: string): boolean {
    return !collapsedSections.has(sectionId);
  }

  function toggleSection(sectionId: string): void {
    setCollapsedSections((current) => {
      const next = new Set(current);
      if (next.has(sectionId)) next.delete(sectionId);
      else next.add(sectionId);
      return next;
    });
  }

  useEffect(() => {
    setSelectedPropertyId(propertyProvenance[0]?.propertyId ?? null);
    setRelationshipEditorOpen(false);
  }, [selectedNode?.id]);

  useEffect(() => {
    if (!overlayEdges.length) {
      setHistoryEdgeId(null);
      return;
    }
    if (!historyEdgeId || !overlayEdges.some((edge) => edge.id === historyEdgeId)) {
      setHistoryEdgeId(overlayEdges[0].id);
    }
  }, [historyEdgeId, overlayEdges]);

  useEffect(() => {
    if (!historyEdge?.id) {
      setRelationshipHistory([]);
      setRelationshipHistoryError(null);
      setRelationshipHistoryLoading(false);
      return;
    }
    let canceled = false;
    setRelationshipHistoryLoading(true);
    setRelationshipHistoryError(null);
    loadWorkflowLineageRelationshipHistory(projectId, historyEdge.id)
      .then((response) => {
        if (canceled) return;
        setRelationshipHistory(response.history);
      })
      .catch(() => {
        if (canceled) return;
        setRelationshipHistory([]);
        setRelationshipHistoryError(i18n.t("workflowLineage.relationshipHistoryLoadFailed"));
      })
      .finally(() => {
        if (!canceled) setRelationshipHistoryLoading(false);
      });
    return () => {
      canceled = true;
    };
  }, [historyEdge?.id, i18n, projectId]);

  return (
    <aside className="workflow-lineage-side-panel">
      <header className="workflow-lineage-side-header">
        <div className="workflow-lineage-side-title">
          <strong>{i18n.t("workflowLineage.selectionDetails")}</strong>
        </div>
        <div className="workflow-lineage-side-actions">
          <Button
            active={pinned}
            aria-label={i18n.t(pinned ? "workflowLineage.unpinSelection" : "workflowLineage.pinSelection")}
            icon="pin"
            minimal
            onClick={() => onPinnedChange(!pinned)}
            small
            title={i18n.t(pinned ? "workflowLineage.unpinSelection" : "workflowLineage.pinSelection")}
          />
          <Button
            aria-label={previewCollapsed ? i18n.t("workflowLineage.showPreview") : i18n.t("workflowLineage.hidePreview")}
            icon="panel-table"
            minimal
            onClick={() => onPreviewCollapsedChange(!previewCollapsed)}
            small
            title={previewCollapsed ? i18n.t("workflowLineage.showPreview") : i18n.t("workflowLineage.hidePreview")}
          />
          <Button
            aria-label={i18n.t("workflowLineage.collapseScope")}
            icon="double-chevron-right"
            minimal
            onClick={() => onCollapsedChange(true)}
            small
            title={i18n.t("workflowLineage.collapseScope")}
          />
        </div>
      </header>
      <div className="workflow-lineage-selected-node-summary">
        <Icon icon={headerIcon} />
        <strong>{selectedNode?.label ?? i18n.t("workflowLineage.noSelection")}</strong>
      </div>
      <div className="workflow-lineage-side-body">
        <WorkflowLineageLogicLink i18n={i18n} node={selectedNode} projectId={projectId} />
        <section className="workflow-lineage-side-section">
          <button
            aria-expanded={sectionExpanded("details")}
            className="workflow-lineage-side-section-title"
            onClick={() => toggleSection("details")}
            type="button"
          >
            <span>{i18n.t("workflowLineage.properties")}</span>
            <Tag minimal>{propertyRows.length}</Tag>
            <Icon icon={sectionExpanded("details") ? "chevron-down" : "chevron-right"} />
          </button>
          {sectionExpanded("details") ? <div className="workflow-lineage-property-list">
            {propertyRows.map((row) => (
              <div className="workflow-lineage-property-row" key={row.label}>
                <Icon icon={row.icon as never} />
                <span>{row.label}</span>
                <strong>{row.value}</strong>
              </div>
            ))}
          </div> : null}
        </section>
        <WorkflowLineageResourceDetails i18n={i18n} node={selectedNode} />
        <WorkflowLineageActionLog i18n={i18n} node={selectedNode} projectId={projectId} />
        {propertyProvenance.length ? (
          <section className="workflow-lineage-side-section workflow-lineage-property-provenance" data-testid="workflow-lineage-property-provenance">
            <button
              aria-expanded={sectionExpanded("property-provenance")}
              className="workflow-lineage-side-section-title"
              onClick={() => toggleSection("property-provenance")}
              type="button"
            >
              <span>{i18n.t("workflowLineage.propertyProvenance")}</span>
              <Tag minimal>{i18n.number(propertyProvenance.length)}</Tag>
              <Icon icon={sectionExpanded("property-provenance") ? "chevron-down" : "chevron-right"} />
            </button>
            {sectionExpanded("property-provenance") ? (
              <div className="workflow-lineage-property-provenance-body">
                <div className="workflow-lineage-property-provenance-list" role="listbox" aria-label={i18n.t("workflowLineage.propertyProvenance")}>
                  {propertyProvenance.map((property) => (
                    <button
                      aria-selected={property.propertyId === selectedProperty?.propertyId}
                      className={property.propertyId === selectedProperty?.propertyId ? "active" : ""}
                      data-property-id={property.propertyId}
                      key={property.propertyId}
                      onClick={() => setSelectedPropertyId(property.propertyId)}
                      role="option"
                      type="button"
                    >
                      <span>
                        <strong>{property.label}</strong>
                        <small>{property.propertyId} · {property.type}</small>
                      </span>
                      <Tag minimal>{i18n.t("workflowLineage.propertyUsageCount", { count: property.usageCount })}</Tag>
                    </button>
                  ))}
                </div>
                {selectedProperty ? (
                  <div className="workflow-lineage-property-provenance-detail" data-property-id={selectedProperty.propertyId}>
                    <dl>
                      <dt>{i18n.t("workflowLineage.propertySourceField")}</dt>
                      <dd>{selectedProperty.sourceField ?? i18n.t("workflowLineage.propertySourceFieldUnmapped")}</dd>
                      <dt>{i18n.t("workflowLineage.sourceContract")}</dt>
                      <dd>{selectedProperty.sourceContract}</dd>
                      <dt>{i18n.t("workflowLineage.propertySourceResources")}</dt>
                      <dd>{selectedProperty.sourceNodeIds.length
                        ? selectedProperty.sourceNodeIds.map((nodeId) => targetNodes.find((node) => node.id === nodeId)?.label ?? nodeId).join(", ")
                        : i18n.t("workflowLineage.propertyNoSourceResource")}</dd>
                    </dl>
                    <strong>{i18n.t("workflowLineage.propertyUsages")}</strong>
                    <div className="workflow-lineage-property-usage-list">
                      {selectedProperty.usages.map((usage) => (
                        <div key={`${usage.nodeId}:${usage.paths.join("|")}`}>
                          <Icon icon={usage.confidence === "declared" ? "endorsed" : "path-search"} />
                          <span>
                            <strong>{usage.nodeLabel}</strong>
                            <small>{usage.paths.join(", ")}</small>
                          </span>
                          <Tag minimal>{i18n.number(usage.count)}</Tag>
                        </div>
                      ))}
                      {!selectedProperty.usages.length ? (
                        <span className="workflow-lineage-muted">{i18n.t("workflowLineage.propertyNoUsages")}</span>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
          </section>
        ) : null}
        <section className="workflow-lineage-side-section">
          <button
            aria-expanded={sectionExpanded("related")}
            className="workflow-lineage-side-section-title"
            onClick={() => toggleSection("related")}
            type="button"
          >
            <span>{i18n.t("workflowLineage.links")}</span>
            <Tag minimal>{i18n.number(relatedEdges.length)}</Tag>
            <Icon icon={sectionExpanded("related") ? "chevron-down" : "chevron-right"} />
          </button>
          {sectionExpanded("related") ? <div className="workflow-lineage-side-links">
            {relationshipEditingEnabled ? (
              <Button
                aria-expanded={relationshipEditorOpen}
                className="workflow-lineage-add-link-button"
                data-testid="workflow-lineage-add-relationship-toggle"
                icon="add"
                minimal
                onClick={() => setRelationshipEditorOpen((current) => !current)}
                small
              >
                {i18n.t("workflowLineage.addRelationship")}
              </Button>
            ) : null}
            {relationshipEditorOpen ? (
              <div className="workflow-lineage-relationship-editor" data-testid="workflow-lineage-relationship-editor">
                <label>
                  <span>{i18n.t("workflowLineage.targetNode")}</span>
                  <select
                    aria-label={i18n.t("workflowLineage.targetNode")}
                    data-testid="workflow-lineage-relationship-target"
                    disabled={!selectedNode || relationshipSaving}
                    onChange={(event) => onRelationshipDraftChange({
                      ...relationshipDraft,
                      targetNodeId: event.currentTarget.value
                    })}
                    value={relationshipDraft.targetNodeId}
                  >
                    {targetNodes.map((node) => (
                      <option key={node.id} value={node.id}>
                        {node.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>{i18n.t("workflowLineage.relationType")}</span>
                  <input
                    aria-label={i18n.t("workflowLineage.relationType")}
                    data-testid="workflow-lineage-relationship-type"
                    disabled={!selectedNode || relationshipSaving}
                    maxLength={120}
                    onChange={(event) => onRelationshipDraftChange({
                      ...relationshipDraft,
                      relationType: event.currentTarget.value
                    })}
                    placeholder={i18n.t("workflowLineage.relationTypePlaceholder")}
                    value={relationshipDraft.relationType}
                  />
                </label>
                <label>
                  <span>{i18n.t("workflowLineage.relationLabel")}</span>
                  <input
                    aria-label={i18n.t("workflowLineage.relationLabel")}
                    data-testid="workflow-lineage-relationship-label"
                    disabled={!selectedNode || relationshipSaving}
                    maxLength={80}
                    onChange={(event) => onRelationshipDraftChange({
                      ...relationshipDraft,
                      label: event.currentTarget.value
                    })}
                    placeholder={i18n.t("workflowLineage.relationLabelPlaceholder")}
                    value={relationshipDraft.label}
                  />
                </label>
                <Button
                  data-testid="workflow-lineage-relationship-save"
                  disabled={!selectedNode || !relationshipDraft.targetNodeId || relationshipSaving}
                  icon="link"
                  loading={relationshipSaving}
                  onClick={() => { void onSaveRelationship(); }}
                  small
                >
                  {i18n.t("workflowLineage.addRelationship")}
                </Button>
              </div>
            ) : null}
            <WorkflowLineageObjectLinks
              edges={visibleRelatedEdges}
              i18n={i18n}
              selectedNode={selectedNode}
            />
            {visibleRelatedEdges.filter((edge) => !edge.objectLink).map((edge) => (
              <div
                className={`workflow-lineage-side-link-row${historyEdge?.id === edge.id ? " relationship-history-active" : ""}`}
                key={edge.id}
              >
                <Icon icon={edge.to === selectedNode?.id ? "arrow-left" : "arrow-right"} />
                <span>{edge.label ?? edge.relationType}</span>
                <small>{edge.provenance.confidence}</small>
                {isRelationshipOverlayEdge(edge) ? (
                  <>
                    <Button
                      data-testid="workflow-lineage-relationship-history"
                      data-edge-id={edge.id}
                      aria-label={i18n.t("workflowLineage.relationshipHistory")}
                      icon="history"
                      minimal
                      onClick={() => setHistoryEdgeId(edge.id)}
                      small
                      title={i18n.t("workflowLineage.relationshipHistory")}
                    />
                    <Button
                      data-testid="workflow-lineage-delete-relationship"
                      data-edge-id={edge.id}
                      aria-label={i18n.t("workflowLineage.deleteRelationship")}
                      disabled={deletingRelationshipId === edge.id}
                      icon="trash"
                      loading={deletingRelationshipId === edge.id}
                      minimal
                      onClick={() => { void onDeleteRelationship(edge); }}
                      small
                      title={i18n.t("workflowLineage.deleteRelationship")}
                    />
                  </>
                ) : null}
              </div>
            ))}
            {!relatedEdges.length ? <span className="workflow-lineage-muted">{i18n.t("workflowLineage.noRelatedEdges")}</span> : null}
          </div> : null}
        </section>
        {overlayEdges.length ? (
          <section className="workflow-lineage-side-section">
            <button
              aria-expanded={sectionExpanded("history")}
              className="workflow-lineage-side-section-title"
              onClick={() => toggleSection("history")}
              type="button"
            >
              <span>{i18n.t("workflowLineage.relationshipHistory")}</span>
              <Tag minimal>{relationshipHistoryLoading ? i18n.t("status.loading") : i18n.number(relationshipHistory.length)}</Tag>
              <Icon icon={sectionExpanded("history") ? "chevron-down" : "chevron-right"} />
            </button>
            {sectionExpanded("history") ? <div className="workflow-lineage-relationship-history" data-testid="workflow-lineage-relationship-history-panel">
              {historyEdge ? (
                <div className="workflow-lineage-history-target">
                  <Icon icon="git-merge" />
                  <span>{compact(historyEdge.label ?? historyEdge.relationType, 34)}</span>
                </div>
              ) : null}
              {relationshipHistoryLoading ? (
                <span className="workflow-lineage-muted">{i18n.t("status.loading")}</span>
              ) : null}
              {relationshipHistoryError ? (
                <span className="workflow-lineage-muted">{relationshipHistoryError}</span>
              ) : null}
              {!relationshipHistoryLoading && !relationshipHistoryError && !relationshipHistory.length ? (
                <span className="workflow-lineage-muted">{i18n.t("workflowLineage.noRelationshipHistory")}</span>
              ) : null}
              {!relationshipHistoryLoading && !relationshipHistoryError ? relationshipHistory.map((item) => (
                <RelationshipHistoryItem
                  i18n={i18n}
                  item={item}
                  key={item.eventId ?? `${item.eventType}:${item.createdAt}`}
                />
              )) : null}
            </div> : null}
          </section>
        ) : null}
        <section className="workflow-lineage-side-section">
          <button
            aria-expanded={sectionExpanded("resources")}
            className="workflow-lineage-side-section-title"
            onClick={() => toggleSection("resources")}
            type="button"
          >
            <span>{i18n.t("workflowLineage.dataSources")}</span>
            <Tag minimal>{i18n.number(resources.length)}</Tag>
            <Icon icon={sectionExpanded("resources") ? "chevron-down" : "chevron-right"} />
          </button>
          {sectionExpanded("resources") ? <div className="workflow-lineage-side-resources">
            {resources.slice(0, 5).map((resource) => (
              <button key={resource.id} type="button" onClick={() => onResourceSelect(resource)}>
                <Icon icon="document" />
                <span>{resource.name}</span>
                <Tag minimal intent={statusIntent(resource.status)}>{i18n.t(statusLabels[resource.status])}</Tag>
              </button>
            ))}
            {!resources.length ? <span className="workflow-lineage-muted">{i18n.t("workflowLineage.noNodeResources")}</span> : null}
          </div> : null}
        </section>
      </div>
    </aside>
  );
}
