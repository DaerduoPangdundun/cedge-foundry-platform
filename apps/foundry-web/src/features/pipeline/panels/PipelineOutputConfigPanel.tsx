import { useMemo, useState } from "react";
import { Button, Icon, InputGroup } from "@blueprintjs/core";
import type {
  PipelineEventReplaySourceDeclaration,
  PipelineEventReplaySourceGovernanceItem,
  PipelineEventReplaySourceLifecycleAction,
  PipelineDatasetOutputSettings,
  PipelineOntologyOutputDefinition,
  PipelinePreviewResponse,
  PipelinePreviewColumn
} from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import type { PipelineLocalOutputRecord, PipelineNode } from "../core/pipelineTypes";
import { pipelineDatasetOutputSchemaStatus } from "../outputs/pipelineDatasetOutputSettingsModel";
import { PipelineEventReplaySourcePanel } from "./PipelineEventReplaySourcePanel";
import { PipelineDatasetOutputSettingsPanel } from "./PipelineDatasetOutputSettingsPanel";
import { PipelineObjectTypeOutputSettingsPanel } from "./PipelineObjectTypeOutputSettingsPanel";
import "./styles/PipelineOutputConfigPanel.css";

function outputColumnTypeBadge(type: string): string {
  const normalized = type.toLowerCase();
  if (normalized === "string") return "''";
  if (normalized === "integer" || normalized === "long") return "123";
  if (normalized === "double" || normalized === "float" || normalized === "decimal") return "1.0";
  if (normalized === "boolean") return "T/F";
  if (normalized === "timestamp" || normalized === "date") return "time";
  return "abc";
}

export function pipelineOutputConfigVisibleColumns(
  columns: PipelinePreviewColumn[],
  query: string
): PipelinePreviewColumn[] {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return columns;
  return columns.filter((column) => [
    column.key,
    column.label,
    column.type,
    column.origin,
    column.sourceId,
    column.sourceField,
    column.ontologyDataSourceId
  ].some((value) => value?.toLowerCase().includes(normalizedQuery)));
}

/** Resolve the declared object type; a pipeline resource itself is not a lineage node. */
export function pipelineOutputObjectTypeId(
  activeOutputNode: PipelineNode | null | undefined,
  activeOutputRecord: PipelineLocalOutputRecord | null | undefined
): string | null {
  const payload = activeOutputNode?.payload as {
    ontologyOutput?: PipelineOntologyOutputDefinition;
  } | undefined;
  const objectTypeId = activeOutputRecord?.ontologyOutput?.objectTypeId
    ?? payload?.ontologyOutput?.objectTypeId;
  const normalized = objectTypeId?.trim();
  return normalized ? normalized : null;
}

export function PipelineOutputConfigPanel({
  projectId,
  activeOutputNode,
  activeOutputRecord,
  activeOutputPreview,
  i18n,
  onApplyEventReplayLifecycle,
  onBackToOutputs,
  onOpenObjectType,
  onOpenWorkflowLineage,
  onOutputNameChange,
  onOntologyOutputChange,
  onRequestEventReplayApproval,
  onReviewEventReplayGovernance,
  settings,
  onSettingsChange
}: {
  projectId?: string;
  activeOutputNode: PipelineNode;
  activeOutputRecord: PipelineLocalOutputRecord | null;
  activeOutputPreview?: PipelinePreviewResponse | null;
  i18n: I18nApi;
  onApplyEventReplayLifecycle: (
    outputId: string,
    action: PipelineEventReplaySourceLifecycleAction,
    declaration: PipelineEventReplaySourceDeclaration,
    approvalId: string
  ) => Promise<void>;
  onBackToOutputs: () => void;
  onOpenObjectType: () => boolean;
  onOpenWorkflowLineage?: (objectTypeId: string) => void;
  onOutputNameChange: (outputId: string, targetName: string) => void;
  onOntologyOutputChange: (outputId: string, definition: PipelineOntologyOutputDefinition) => void;
  onRequestEventReplayApproval: (
    outputId: string,
    action: PipelineEventReplaySourceLifecycleAction,
    declaration: PipelineEventReplaySourceDeclaration
  ) => Promise<string>;
  onReviewEventReplayGovernance: (
    outputId: string,
    signal?: AbortSignal
  ) => Promise<PipelineEventReplaySourceGovernanceItem | null>;
  settings?: PipelineDatasetOutputSettings;
  onSettingsChange: (settings: PipelineDatasetOutputSettings) => void;
}) {
  const columns = activeOutputNode.localPreview?.columns ?? activeOutputPreview?.columns ?? [];
  const [columnQuery, setColumnQuery] = useState("");
  const visibleColumns = useMemo(
    () => pipelineOutputConfigVisibleColumns(columns, columnQuery),
    [columns, columnQuery]
  );
  const objectTypeId = pipelineOutputObjectTypeId(activeOutputNode, activeOutputRecord);
  const canOpenObjectType = Boolean(objectTypeId);
  const schemaStatus = pipelineDatasetOutputSchemaStatus(settings, columns);

  return (
    <aside className="pipeline-outputs-panel output-config-panel">
      <header>
        <Button icon="arrow-left" minimal onClick={onBackToOutputs} small />
        <strong>{i18n.t("pipeline.outputConfig.back")}</strong>
        <Button disabled={!canOpenObjectType} icon="document-open" onClick={onOpenObjectType} small>
          {i18n.t("pipeline.outputConfig.openObjectType")}
        </Button>
        {onOpenWorkflowLineage ? (
          <Button
            aria-label={i18n.t("workshop.menu.openInWorkflowLineage" as never)}
            disabled={!objectTypeId}
            icon="layout-hierarchy"
            onClick={() => {
              if (objectTypeId) onOpenWorkflowLineage(objectTypeId);
            }}
            small
            title={i18n.t("workshop.menu.openInWorkflowLineage" as never)}
          />
        ) : null}
      </header>
      <div className="pipeline-output-config-body">
        <label className="pipeline-output-name">
          <Icon icon="panel-table" />
          <InputGroup value={activeOutputNode.label} onChange={(event) => onOutputNameChange(activeOutputNode.id, event.currentTarget.value)} />
        </label>
        <small>{i18n.t("pipeline.outputConfig.createAfterBuild")}</small>
        <p className="pipeline-output-mapped">
          <Icon icon="tick" />
          {i18n.t("pipeline.outputConfig.columnsMapped", {
            mapped: i18n.number(schemaStatus.mapped),
            total: i18n.number(schemaStatus.total)
          })}
          {schemaStatus.dropped ? ` · ${i18n.t("pipeline.outputConfig.columnsDropped", {
            count: i18n.number(schemaStatus.dropped)
          })}` : ""}
        </p>
        {activeOutputRecord?.ontologyOutput ? (
          <PipelineObjectTypeOutputSettingsPanel
            columns={columns}
            definition={activeOutputRecord.ontologyOutput}
            i18n={i18n}
            onChange={(definition) => onOntologyOutputChange(activeOutputRecord.id, definition)}
          />
        ) : null}
        <PipelineDatasetOutputSettingsPanel
          columns={columns}
          i18n={i18n}
          objectPrimaryKeyColumnKey={activeOutputRecord?.ontologyOutput?.primaryKeyColumnKey}
          onChange={onSettingsChange}
          projectId={projectId}
          settings={settings}
        />
        {activeOutputRecord ? (
          <PipelineEventReplaySourcePanel
            i18n={i18n}
            output={activeOutputRecord}
            onApplyLifecycle={onApplyEventReplayLifecycle}
            onRequestApproval={onRequestEventReplayApproval}
            onReviewGovernance={onReviewEventReplayGovernance}
          />
        ) : null}
        <div className="pipeline-output-column-toolbar">
          <InputGroup
            leftIcon="search"
            onChange={(event) => setColumnQuery(event.currentTarget.value)}
            placeholder={i18n.t("pipeline.outputConfig.searchColumns")}
            value={columnQuery}
          />
        </div>
        <div className="pipeline-output-column-list">
          {visibleColumns.map((column) => (
            <div className="pipeline-output-column-row" key={column.key}>
              <span className="type">{outputColumnTypeBadge(column.type)}</span>
              <span className="name">{column.key}</span>
              <Icon icon="tick-circle" />
            </div>
          ))}
        </div>
      </div>
    </aside>
  );
}
