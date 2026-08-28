import { Button, Callout, FormGroup, HTMLSelect, InputGroup, Tag } from "@blueprintjs/core";
import { pipelineVirtualTableEligibleSources } from "#shared";
import type {
  PipelineDatasetOutputSettings,
  PipelineLocalOutputRecord,
  PipelineVirtualTableOutputDefinition
} from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import type { DataConnectionRegistryResponse } from "../../../shared/types";
import { pipelineVirtualTableOutputIssues } from "../outputs/pipelineVirtualTableOutputModel";
import { PipelineDatasetOutputExpectationsPanel } from "./PipelineDatasetOutputExpectationsPanel";

export function PipelineVirtualTableOutputPanel({
  dataConnection,
  i18n,
  output,
  onBack,
  onChange,
  onCollapsedChange,
  onSettingsChange,
  settings
}: {
  dataConnection: DataConnectionRegistryResponse;
  i18n: I18nApi;
  output: PipelineLocalOutputRecord;
  onBack: () => void;
  onChange: (outputId: string, definition: PipelineVirtualTableOutputDefinition) => void;
  onCollapsedChange: (collapsed: boolean) => void;
  onSettingsChange?: (settings: PipelineDatasetOutputSettings) => void;
  settings?: PipelineDatasetOutputSettings;
}) {
  const definition = output.virtualTableOutput;
  if (!definition) return null;
  const sources = pipelineVirtualTableEligibleSources(dataConnection);
  const update = (patch: Partial<PipelineVirtualTableOutputDefinition>) => onChange(output.id, { ...definition, ...patch });
  const path = definition.locator.kind === "object_storage" ? definition.locator.path : "";
  const ready = sources.some((source) => source.sourceId === definition.sourceId)
    && pipelineVirtualTableOutputIssues(definition, output).length === 0;
  return (
    <section className="pipeline-output-config-panel">
      <header className="pipeline-output-config-header">
        <Button icon="arrow-left" minimal onClick={onBack}>{i18n.t("common.back")}</Button>
        <strong>{i18n.t("pipeline.virtualTable.title")}</strong>
        <Button icon="chevron-right" minimal onClick={() => onCollapsedChange(true)} />
      </header>
      <div className="pipeline-output-config-body">
        <Callout icon="cloud-upload" intent="primary">{i18n.t("pipeline.virtualTable.externalCallout")}</Callout>
        <FormGroup label={i18n.t("pipeline.virtualTable.name")}>
          <InputGroup value={definition.title} onChange={(event) => update({ title: event.currentTarget.value })} />
        </FormGroup>
        <FormGroup label={i18n.t("pipeline.virtualTable.id")}>
          <InputGroup value={definition.virtualTableId} onChange={(event) => update({ virtualTableId: event.currentTarget.value })} />
        </FormGroup>
        <FormGroup label={i18n.t("pipeline.virtualTable.source")} helperText={i18n.t("pipeline.virtualTable.sourceHelp")}>
          <HTMLSelect fill value={definition.sourceId} onChange={(event) => update({ sourceId: event.currentTarget.value })}>
            {!sources.some((source) => source.sourceId === definition.sourceId) ? <option value="">{i18n.t("pipeline.virtualTable.selectSource")}</option> : null}
            {sources.map((source) => <option key={source.sourceId} value={source.sourceId}>{source.sourceName}</option>)}
          </HTMLSelect>
        </FormGroup>
        <FormGroup label={i18n.t("pipeline.virtualTable.path")} helperText={i18n.t("pipeline.virtualTable.pathHelp")}>
          <InputGroup value={path} onChange={(event) => update({ locator: { kind: "object_storage", path: event.currentTarget.value, format: "parquet" } })} />
        </FormGroup>
        <FormGroup label={i18n.t("pipeline.virtualTable.format")}>
          <HTMLSelect fill disabled value="parquet"><option value="parquet">Parquet</option></HTMLSelect>
        </FormGroup>
        <PipelineDatasetOutputExpectationsPanel
          columns={output.preview.columns}
          externalOnly
          i18n={i18n}
          onChange={(next) => onSettingsChange?.(next)}
          settings={settings}
        />
        <div className="pipeline-output-config-summary">
          <span>{i18n.t("pipeline.virtualTable.snapshotOnly")}</span>
          <Tag intent={ready ? "success" : "warning"}>{i18n.t(ready ? "pipeline.virtualTable.ready" : "pipeline.virtualTable.incomplete")}</Tag>
        </div>
      </div>
    </section>
  );
}
