import { Icon, Tag } from "@blueprintjs/core";
import type { PipelinePreviewColumn } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import { columnLabel, type TransformDraft } from "./pipelineTransformDraftModel";

export function TransformAggregateGroupRows({
  activeColumns,
  draft,
  i18n,
  onRemoveGroupColumn,
  onSortByLabel
}: {
  activeColumns: PipelinePreviewColumn[];
  draft: TransformDraft | null;
  i18n: I18nApi;
  onRemoveGroupColumn: (columnKey: string) => void;
  onSortByLabel: () => void;
}) {
  if (!draft || draft.kind !== "aggregate" || draft.aggregateGroupOpen || !draft.aggregateGroupColumnKeys.length) return null;
  return (
    <div className="pipeline-transform-aggregate-group-list">
      <header>
        <span>{i18n.t("pipeline.transform.dragToReorder")}</span>
        <button type="button" onClick={onSortByLabel}>
          <Icon icon="sort-alphabetical" />
          {i18n.t("pipeline.transform.sortAlphabetically")}
        </button>
      </header>
      <section>
        {draft.aggregateGroupColumnKeys.map((columnKey) => {
          const column = activeColumns.find((candidate) => candidate.key === columnKey);
          return (
            <div className="pipeline-transform-aggregate-group-list-row" key={columnKey}>
              <Icon icon="drag-handle-vertical" />
              <span>{columnLabel(activeColumns, columnKey)}</span>
              <Tag minimal>{column?.type ?? "String"}</Tag>
              <button aria-label={i18n.t("common.remove")} type="button" onClick={() => onRemoveGroupColumn(columnKey)}>
                <Icon icon="cross" />
              </button>
            </div>
          );
        })}
      </section>
    </div>
  );
}
