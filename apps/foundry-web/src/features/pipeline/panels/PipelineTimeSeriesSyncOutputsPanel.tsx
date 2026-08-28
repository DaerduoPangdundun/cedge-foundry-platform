import { Button, Callout, Checkbox, FormGroup, HTMLSelect, Icon, InputGroup } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type { PipelineLocalOutputRecord, PipelineTimeSeriesSyncOutputDefinition } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import {
  newPipelineTimeSeriesSyncOutput,
  pipelineTimeSeriesSyncOutputIssues
} from "../outputs/pipelineTimeSeriesSyncOutputModel";

export function PipelineTimeSeriesSyncOutputsPanel({
  definitions,
  i18n,
  onBack,
  onChange,
  onCollapsedChange,
  outputs,
  preferredSourceOutputId
}: {
  definitions: PipelineTimeSeriesSyncOutputDefinition[];
  i18n: I18nApi;
  onBack: () => void;
  onChange: (definitions: PipelineTimeSeriesSyncOutputDefinition[]) => void;
  onCollapsedChange: (collapsed: boolean) => void;
  outputs: PipelineLocalOutputRecord[];
  preferredSourceOutputId?: string;
}) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const selected = definitions[selectedIndex] ?? null;
  const source = outputs.find((output) => output.id === selected?.sourceOutputId);
  useEffect(() => {
    if (selectedIndex >= definitions.length) setSelectedIndex(Math.max(0, definitions.length - 1));
  }, [definitions.length, selectedIndex]);

  function update(next: PipelineTimeSeriesSyncOutputDefinition) {
    onChange(definitions.map((definition, index) => index === selectedIndex ? next : definition));
  }

  function add() {
    const definition = newPipelineTimeSeriesSyncOutput(outputs, preferredSourceOutputId);
    if (!definition) return;
    onChange([...definitions, definition]);
    setSelectedIndex(definitions.length);
  }

  const columnOptions = (value: string) => (
    <>
      <option value="">{i18n.t("pipeline.timeSeriesSync.selectColumn")}</option>
      {(source?.preview.columns ?? []).map((column) => <option key={column.key} value={column.key}>{column.label || column.key} · {column.type}</option>)}
      {value && !source?.preview.columns.some((column) => column.key === value) ? <option value={value}>{value}</option> : null}
    </>
  );

  const timestampType = source?.preview.columns.find((column) => column.key === selected?.timestampColumnKey)?.type.toLowerCase();
  const longTimestamp = timestampType && ["integer", "int", "long", "short", "byte"].includes(timestampType);

  return (
    <aside className="pipeline-outputs-panel pipeline-output-config-panel">
      <header>
        <Button icon="arrow-left" minimal onClick={onBack} small />
        <Icon icon="timeline-line-chart" />
        <strong>{i18n.t("pipeline.timeSeriesSync.title")}</strong>
        <Button aria-label={i18n.t("pipeline.output.collapse")} icon="chevron-right" minimal onClick={() => onCollapsedChange(true)} small />
      </header>
      <div className="pipeline-output-config-body">
        <Callout icon="info-sign">{i18n.t("pipeline.timeSeriesSync.help")}</Callout>
        <div className="pipeline-output-list">
          {definitions.map((definition, index) => (
            <button className={index === selectedIndex ? "active" : ""} key={`${definition.syncId}:${index}`} onClick={() => setSelectedIndex(index)} type="button">
              <Icon icon="timeline-line-chart" />
              <span><strong>{definition.title || i18n.t("pipeline.timeSeriesSync.untitled")}</strong><small>{definition.syncId || i18n.t("pipeline.timeSeriesSync.incomplete")}</small></span>
            </button>
          ))}
        </div>
        <Button disabled={!outputs.length} icon="add" onClick={add} small>{i18n.t("pipeline.timeSeriesSync.add")}</Button>
        {!outputs.length ? <Callout intent="warning">{i18n.t("pipeline.timeSeriesSync.requiresOutput")}</Callout> : null}
        {selected ? (
          <section className="pipeline-output-settings-section">
            <FormGroup label={i18n.t("pipeline.timeSeriesSync.id")}><InputGroup value={selected.syncId} onChange={(event) => update({ ...selected, syncId: event.currentTarget.value })} /></FormGroup>
            <FormGroup label={i18n.t("pipeline.timeSeriesSync.name")}><InputGroup value={selected.title} onChange={(event) => update({ ...selected, title: event.currentTarget.value })} /></FormGroup>
            <FormGroup label={i18n.t("pipeline.timeSeriesSync.sourceOutput")}>
              <HTMLSelect fill value={selected.sourceOutputId} onChange={(event) => update({ ...selected, sourceOutputId: event.currentTarget.value, seriesIdColumnKey: "", timestampColumnKey: "", valueColumnKey: "", ingestionTimeColumnKey: undefined, timestampUnit: undefined })}>
                {outputs.map((output) => <option key={output.id} value={output.id}>{output.targetName}</option>)}
              </HTMLSelect>
            </FormGroup>
            <FormGroup label={i18n.t("pipeline.timeSeriesSync.seriesId")}><HTMLSelect fill value={selected.seriesIdColumnKey} onChange={(event) => update({ ...selected, seriesIdColumnKey: event.currentTarget.value })}>{columnOptions(selected.seriesIdColumnKey)}</HTMLSelect></FormGroup>
            <FormGroup label={i18n.t("pipeline.timeSeriesSync.timestamp")}><HTMLSelect fill value={selected.timestampColumnKey} onChange={(event) => update({ ...selected, timestampColumnKey: event.currentTarget.value, timestampUnit: undefined })}>{columnOptions(selected.timestampColumnKey)}</HTMLSelect></FormGroup>
            {longTimestamp ? (
              <FormGroup label={i18n.t("pipeline.timeSeriesSync.timestampUnit")}>
                <HTMLSelect fill value={selected.timestampUnit ?? ""} onChange={(event) => update({ ...selected, timestampUnit: event.currentTarget.value as PipelineTimeSeriesSyncOutputDefinition["timestampUnit"] })}>
                  <option value="">{i18n.t("pipeline.timeSeriesSync.selectUnit")}</option>
                  {(["seconds", "milliseconds", "microseconds", "nanoseconds"] as const).map((unit) => <option key={unit} value={unit}>{i18n.t(`pipeline.timeSeriesSync.unit.${unit}`)}</option>)}
                </HTMLSelect>
              </FormGroup>
            ) : null}
            <FormGroup label={i18n.t("pipeline.timeSeriesSync.value")}><HTMLSelect fill value={selected.valueColumnKey} onChange={(event) => update({ ...selected, valueColumnKey: event.currentTarget.value })}>{columnOptions(selected.valueColumnKey)}</HTMLSelect></FormGroup>
            <FormGroup label={i18n.t("pipeline.timeSeriesSync.ingestionTime")}><HTMLSelect fill value={selected.ingestionTimeColumnKey ?? ""} onChange={(event) => update({ ...selected, ingestionTimeColumnKey: event.currentTarget.value || undefined })}>{columnOptions(selected.ingestionTimeColumnKey ?? "")}</HTMLSelect></FormGroup>
            <Checkbox checked={selected.optimizedBuild !== false} label={i18n.t("pipeline.timeSeriesSync.optimizedBuild")} onChange={(event) => update({ ...selected, optimizedBuild: event.currentTarget.checked })} />
            {pipelineTimeSeriesSyncOutputIssues(selected, outputs).length
              ? <Callout intent="danger">{i18n.t("pipeline.timeSeriesSync.incomplete")}</Callout>
              : <Callout intent="success">{i18n.t("pipeline.timeSeriesSync.ready")}</Callout>}
            <Button icon="trash" intent="danger" minimal onClick={() => onChange(definitions.filter((_, index) => index !== selectedIndex))}>{i18n.t("pipeline.timeSeriesSync.delete")}</Button>
          </section>
        ) : null}
      </div>
    </aside>
  );
}
