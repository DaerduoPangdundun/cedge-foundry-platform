import { useMemo } from "react";
import { EmptyState } from "../../../components/common";
import { useI18n } from "../../../i18n/context";
import type { FoundryCodeLineage } from "../../../shared/types";
import { shortLabel } from "../domain/codeUtils";

export function LineageGraph({
  lineage,
  onOpenTransform
}: {
  lineage: FoundryCodeLineage | null;
  onOpenTransform: (path: string) => void;
}) {
  const i18n = useI18n();
  const graph = useMemo(() => {
    if (!lineage) return null;
    const inputIds = new Set(lineage.edges.filter((edge) => edge.label === "input").map((edge) => edge.from));
    const outputIds = new Set(lineage.edges.filter((edge) => edge.label === "output").map((edge) => edge.to));
    const columns = [
      lineage.nodes.filter((node) => inputIds.has(node.id)),
      lineage.nodes.filter((node) => node.kind === "transform"),
      lineage.nodes.filter((node) => outputIds.has(node.id))
    ];
    const positions = new Map<string, { x: number; y: number }>();
    const xPositions = [110, 385, 660];
    columns.forEach((column, columnIndex) => {
      const gap = Math.max(76, 260 / Math.max(column.length, 1));
      const startY = 80 + Math.max(0, 3 - column.length) * 18;
      column.forEach((node, nodeIndex) => {
        positions.set(node.id, { x: xPositions[columnIndex], y: startY + nodeIndex * gap });
      });
    });
    return { columns, positions };
  }, [lineage]);

  if (!lineage || !graph) {
    return <EmptyState title={i18n.t("code.lineage.emptyTitle")} description={i18n.t("code.lineage.emptyDescription")} />;
  }

  return (
    <div className="code-lineage-graph">
      <svg aria-label={i18n.t("code.lineage.graphAria")} role="img" viewBox="0 0 780 360">
        <defs>
          <marker id="lineage-arrow" markerHeight="8" markerWidth="8" orient="auto" refX="7" refY="4">
            <path d="M0,0 L8,4 L0,8 Z" fill="#5f6d7a" />
          </marker>
        </defs>
        {lineage.edges.map((edge) => {
          const from = graph.positions.get(edge.from);
          const to = graph.positions.get(edge.to);
          if (!from || !to) return null;
          return (
            <line
              key={edge.id}
              markerEnd="url(#lineage-arrow)"
              stroke="#8a95a1"
              strokeWidth="1.5"
              x1={from.x + 94}
              x2={to.x - 94}
              y1={from.y}
              y2={to.y}
            />
          );
        })}
        {lineage.nodes.map((node) => {
          const position = graph.positions.get(node.id);
          if (!position) return null;
          const transform = node.kind === "transform";
          return (
            <g
              className={transform ? "lineage-node transform" : "lineage-node dataset"}
              key={node.id}
              onClick={() => node.path ? onOpenTransform(node.path) : undefined}
              transform={`translate(${position.x - 92}, ${position.y - 28})`}
            >
              <rect height="56" rx="3" width="184" />
              <text className="lineage-node-title" x="12" y="23">{shortLabel(node.label)}</text>
              <text className="lineage-node-kind" x="12" y="42">{node.kind}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
