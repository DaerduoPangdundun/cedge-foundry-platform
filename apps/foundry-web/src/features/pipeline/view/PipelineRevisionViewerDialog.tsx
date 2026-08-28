import { Button, Dialog, DialogBody, DialogFooter, NonIdealState, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type {
  PipelineGraphResponse,
  PipelineRevisionRecord,
  PipelineWorkspaceState
} from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import type { ScopedPipelineUrl } from "../clients/pipelineApiClient";
import { loadPipelineGraph } from "../clients/pipelineGraphClient";
import { pipelineGraphRequest } from "../controllers/usePipelineGraphController";
import "./PipelineRevisionViewerDialog.css";

export function PipelineRevisionViewerDialog({
  i18n,
  isOpen,
  mode,
  previousRevision,
  revision,
  scopedPipelineUrl,
  onClose
}: {
  i18n: I18nApi;
  isOpen: boolean;
  mode: "details" | "changes";
  previousRevision: PipelineRevisionRecord | null;
  revision: PipelineRevisionRecord | null;
  scopedPipelineUrl: ScopedPipelineUrl;
  onClose: () => void;
}) {
  const [currentGraph, setCurrentGraph] = useState<PipelineGraphResponse | null>(null);
  const [previousGraph, setPreviousGraph] = useState<PipelineGraphResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !revision) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    const current = loadRevisionGraph(scopedPipelineUrl, revision.workspace);
    const previous = mode === "changes" && previousRevision
      ? loadRevisionGraph(scopedPipelineUrl, previousRevision.workspace)
      : Promise.resolve(null);
    Promise.all([current, previous])
      .then(([nextCurrent, nextPrevious]) => {
        if (cancelled) return;
        setCurrentGraph(nextCurrent);
        setPreviousGraph(nextPrevious);
      })
      .catch((cause) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, mode, previousRevision, revision, scopedPipelineUrl]);

  const changedNodeIds = useMemo(() => {
    if (!currentGraph || !previousGraph) return new Set<string>();
    const previousById = new Map(previousGraph.nodes.map((node) => [node.id, JSON.stringify(node)]));
    return new Set(currentGraph.nodes
      .filter((node) => previousById.get(node.id) !== JSON.stringify(node))
      .map((node) => node.id));
  }, [currentGraph, previousGraph]);

  return (
    <Dialog
      className="pipeline-revision-viewer"
      isOpen={isOpen}
      onClose={onClose}
      title={i18n.t(mode === "details"
        ? "pipeline.history.viewDetailsTitle"
        : "pipeline.history.viewChangesTitle")}
    >
      <DialogBody>
        {revision ? (
          <header className="pipeline-revision-viewer__metadata">
            <div>
              <strong>{revision.branchName}</strong>
              <code>{revision.revisionId}</code>
            </div>
            <Tag icon="eye-open" minimal>{i18n.t("pipeline.history.readOnly")}</Tag>
          </header>
        ) : null}
        {loading ? (
          <div className="pipeline-revision-viewer__loading"><Spinner size={32} /></div>
        ) : error ? (
          <NonIdealState icon="error" title={i18n.t("pipeline.history.graphUnavailable")} description={error} />
        ) : currentGraph ? (
          mode === "changes" && previousGraph ? (
            <div className="pipeline-revision-viewer__split">
              <RevisionGraphSnapshot
                graph={previousGraph}
                i18n={i18n}
                label={i18n.t("pipeline.history.before")}
              />
              <RevisionGraphSnapshot
                changedNodeIds={changedNodeIds}
                graph={currentGraph}
                i18n={i18n}
                label={i18n.t("pipeline.history.after")}
              />
            </div>
          ) : (
            <RevisionGraphSnapshot graph={currentGraph} i18n={i18n} />
          )
        ) : null}
      </DialogBody>
      <DialogFooter actions={<Button onClick={onClose}>{i18n.t("common.close")}</Button>} />
    </Dialog>
  );
}

async function loadRevisionGraph(
  scopedPipelineUrl: ScopedPipelineUrl,
  workspace: PipelineWorkspaceState
): Promise<PipelineGraphResponse> {
  return loadPipelineGraph(
    scopedPipelineUrl,
    pipelineGraphRequest("", workspace.localJoins, workspace.dataConnectionInputs ?? [])
  );
}

function RevisionGraphSnapshot({
  changedNodeIds = new Set<string>(),
  graph,
  i18n,
  label
}: {
  changedNodeIds?: Set<string>;
  graph: PipelineGraphResponse;
  i18n: I18nApi;
  label?: string;
}) {
  const positions = graphPositions(graph);
  return (
    <section className="pipeline-revision-viewer__graph">
      {label ? <h3>{label}</h3> : null}
      <div className="pipeline-revision-viewer__summary">
        <Tag minimal>{i18n.t("pipeline.history.nodeCount", { count: graph.nodes.length })}</Tag>
        <Tag minimal>{i18n.t("pipeline.history.edgeCount", { count: graph.edges.length })}</Tag>
      </div>
      <svg role="img" aria-label={label ?? i18n.t("pipeline.history.readOnlyGraph")} viewBox="0 0 720 360">
        {graph.edges.map((edge) => {
          const from = positions.get(edge.from);
          const to = positions.get(edge.to);
          return from && to ? (
            <line
              key={edge.id}
              x1={from.x}
              y1={from.y}
              x2={to.x}
              y2={to.y}
            />
          ) : null;
        })}
        {graph.nodes.map((node) => {
          const point = positions.get(node.id) ?? { x: 80, y: 80 };
          const changed = changedNodeIds.has(node.id);
          return (
            <g className={changed ? "is-changed" : ""} key={node.id} transform={`translate(${point.x - 70} ${point.y - 24})`}>
              <rect height="48" rx="4" width="140" />
              <text x="10" y="21">{truncate(node.label, 20)}</text>
              <text className="pipeline-revision-viewer__node-kind" x="10" y="38">{node.kind}</text>
            </g>
          );
        })}
      </svg>
    </section>
  );
}

function graphPositions(graph: PipelineGraphResponse): Map<string, { x: number; y: number }> {
  if (!graph.nodes.length) return new Map();
  const xs = graph.nodes.map((node) => node.x);
  const ys = graph.nodes.map((node) => node.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return new Map(graph.nodes.map((node, index) => [
    node.id,
    {
      x: maxX === minX ? 100 + (index % 4) * 170 : 80 + ((node.x - minX) / (maxX - minX)) * 560,
      y: maxY === minY ? 70 + Math.floor(index / 4) * 90 : 60 + ((node.y - minY) / (maxY - minY)) * 240
    }
  ]));
}

function truncate(value: string, limit: number): string {
  return value.length > limit ? `${value.slice(0, limit - 1)}…` : value;
}
