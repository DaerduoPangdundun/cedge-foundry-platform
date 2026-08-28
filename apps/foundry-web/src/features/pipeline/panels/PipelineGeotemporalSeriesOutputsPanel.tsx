import { Button, Callout, FormGroup, HTMLSelect, Icon, InputGroup, NumericInput } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type { PipelineGeotemporalSeriesSyncOutputDefinition, PipelineLocalOutputRecord } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import {
  newPipelineGeotemporalSeriesOutput,
  pipelineGeotemporalSeriesOutputIssues
} from "../outputs/pipelineGeotemporalSeriesOutputModel";

export function PipelineGeotemporalSeriesOutputsPanel({
  definitions,
  i18n,
  onBack,
  onChange,
  onCollapsedChange,
  outputs,
  preferredSourceOutputId
}: {
  definitions: PipelineGeotemporalSeriesSyncOutputDefinition[];
  i18n: I18nApi;
  onBack: () => void;
  onChange: (definitions: PipelineGeotemporalSeriesSyncOutputDefinition[]) => void;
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

  const update = (next: PipelineGeotemporalSeriesSyncOutputDefinition) => {
    onChange(definitions.map((definition, index) => index === selectedIndex ? next : definition));
  };
  const add = () => {
    const definition = newPipelineGeotemporalSeriesOutput(outputs, preferredSourceOutputId);
    if (!definition) return;
    onChange([...definitions, definition]);
    setSelectedIndex(definitions.length);
  };
  const options = (value: string, optional = false) => (
    <>
      <option value="">{optional ? i18n.t("pipeline.geotemporal.none") : i18n.t("pipeline.geotemporal.selectColumn")}</option>
      {(source?.preview.columns ?? []).map((item) => <option key={item.key} value={item.key}>{item.label || item.key} · {item.type}</option>)}
      {value && !source?.preview.columns.some((item) => item.key === value) ? <option value={value}>{value}</option> : null}
    </>
  );
  const timestampType = source?.preview.columns.find((item) => item.key === selected?.timestampColumnKey)?.type.toLowerCase();
  const longTimestamp = Boolean(timestampType && ["integer", "int", "long", "short", "byte"].includes(timestampType));
  const keys = (value: string) => [...new Set(value.split(",").map((entry) => entry.trim()).filter(Boolean))];

  return (
    <aside className="pipeline-outputs-panel pipeline-output-config-panel">
      <header>
        <Button icon="arrow-left" minimal onClick={onBack} small />
        <Icon icon="globe-network" />
        <strong>{i18n.t("pipeline.geotemporal.title")}</strong>
        <Button aria-label={i18n.t("pipeline.output.collapse")} icon="chevron-right" minimal onClick={() => onCollapsedChange(true)} small />
      </header>
      <div className="pipeline-output-config-body">
        <Callout icon="info-sign">{i18n.t("pipeline.geotemporal.help")}</Callout>
        <div className="pipeline-output-list">
          {definitions.map((definition, index) => (
            <button className={index === selectedIndex ? "active" : ""} key={`${definition.syncId}:${index}`} onClick={() => setSelectedIndex(index)} type="button">
              <Icon icon="globe-network" />
              <span><strong>{definition.title || i18n.t("pipeline.geotemporal.untitled")}</strong><small>{definition.syncId || i18n.t("pipeline.geotemporal.incomplete")}</small></span>
            </button>
          ))}
        </div>
        <Button disabled={!outputs.length} icon="add" onClick={add} small>{i18n.t("pipeline.geotemporal.add")}</Button>
        {!outputs.length ? <Callout intent="warning">{i18n.t("pipeline.geotemporal.requiresOutput")}</Callout> : null}
        {selected ? (
          <section className="pipeline-output-settings-section">
            <FormGroup label={i18n.t("pipeline.geotemporal.id")}><InputGroup value={selected.syncId} onChange={(event) => update({ ...selected, syncId: event.currentTarget.value })} /></FormGroup>
            <FormGroup label={i18n.t("pipeline.geotemporal.name")}><InputGroup value={selected.title} onChange={(event) => update({ ...selected, title: event.currentTarget.value })} /></FormGroup>
            <FormGroup label={i18n.t("pipeline.geotemporal.sourceOutput")}>
              <HTMLSelect fill value={selected.sourceOutputId} onChange={(event) => update({ ...selected, sourceOutputId: event.currentTarget.value, seriesIdColumnKey: "", timestampColumnKey: "", positionColumnKey: "", altitudeColumnKey: undefined, timestampUnit: undefined, livePropertyColumnKeys: [], staticPropertyColumnKeys: [] })}>
                {outputs.map((output) => <option key={output.id} value={output.id}>{output.targetName}</option>)}
              </HTMLSelect>
            </FormGroup>
            <FormGroup label={i18n.t("pipeline.geotemporal.seriesId")}><HTMLSelect fill value={selected.seriesIdColumnKey} onChange={(event) => update({ ...selected, seriesIdColumnKey: event.currentTarget.value })}>{options(selected.seriesIdColumnKey)}</HTMLSelect></FormGroup>
            <FormGroup label={i18n.t("pipeline.geotemporal.timestamp")}><HTMLSelect fill value={selected.timestampColumnKey} onChange={(event) => update({ ...selected, timestampColumnKey: event.currentTarget.value, timestampUnit: undefined })}>{options(selected.timestampColumnKey)}</HTMLSelect></FormGroup>
            {longTimestamp ? <FormGroup label={i18n.t("pipeline.geotemporal.timestampUnit")}><HTMLSelect fill value={selected.timestampUnit ?? ""} onChange={(event) => update({ ...selected, timestampUnit: event.currentTarget.value as PipelineGeotemporalSeriesSyncOutputDefinition["timestampUnit"] })}><option value="">{i18n.t("pipeline.geotemporal.selectUnit")}</option>{(["seconds", "milliseconds", "microseconds", "nanoseconds"] as const).map((unit) => <option key={unit} value={unit}>{unit}</option>)}</HTMLSelect></FormGroup> : null}
            <FormGroup label={i18n.t("pipeline.geotemporal.position")}><HTMLSelect fill value={selected.positionColumnKey} onChange={(event) => update({ ...selected, positionColumnKey: event.currentTarget.value })}>{options(selected.positionColumnKey)}</HTMLSelect></FormGroup>
            <FormGroup label={i18n.t("pipeline.geotemporal.altitude")}><HTMLSelect fill value={selected.altitudeColumnKey ?? ""} onChange={(event) => update({ ...selected, altitudeColumnKey: event.currentTarget.value || undefined })}>{options(selected.altitudeColumnKey ?? "", true)}</HTMLSelect></FormGroup>
            <FormGroup helperText={i18n.t("pipeline.geotemporal.propertyHelp")} label={i18n.t("pipeline.geotemporal.liveProperties")}><InputGroup value={(selected.livePropertyColumnKeys ?? []).join(", ")} onChange={(event) => update({ ...selected, livePropertyColumnKeys: keys(event.currentTarget.value) })} /></FormGroup>
            <FormGroup helperText={i18n.t("pipeline.geotemporal.propertyHelp")} label={i18n.t("pipeline.geotemporal.staticProperties")}><InputGroup value={(selected.staticPropertyColumnKeys ?? []).join(", ")} onChange={(event) => update({ ...selected, staticPropertyColumnKeys: keys(event.currentTarget.value) })} /></FormGroup>
            <FormGroup label={i18n.t("pipeline.geotemporal.ttl")}><NumericInput allowNumericCharactersOnly fill min={1} placeholder={i18n.t("pipeline.geotemporal.noTtl")} value={selected.ttlSeconds ?? ""} onValueChange={(value, text) => update({ ...selected, ttlSeconds: text ? value : undefined })} /></FormGroup>
            {pipelineGeotemporalSeriesOutputIssues(selected, outputs).length ? <Callout intent="danger">{i18n.t("pipeline.geotemporal.incomplete")}</Callout> : <Callout intent="success">{i18n.t("pipeline.geotemporal.ready")}</Callout>}
            <Button icon="trash" intent="danger" minimal onClick={() => onChange(definitions.filter((_, index) => index !== selectedIndex))}>{i18n.t("pipeline.geotemporal.delete")}</Button>
          </section>
        ) : null}
      </div>
    </aside>
  );
}
