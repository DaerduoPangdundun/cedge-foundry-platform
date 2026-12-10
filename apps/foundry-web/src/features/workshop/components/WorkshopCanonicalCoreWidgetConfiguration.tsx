import { Button, Callout, FormGroup, HTMLSelect, InputGroup, NumericInput, Switch } from "@blueprintjs/core";
import type { WorkshopWidgetInstance } from "#shared/workshop";
import type { ActionType } from "../../../shared/types";
import { useI18n } from "../../../i18n/context";

const CORE_WIDGET_KINDS = new Set([
  "metricCard",
  "objectTable",
  "objectList",
  "objectDetail",
  "relationshipGraph",
  "textInput",
  "filterList",
  "vegaChart",
  "pdfViewer",
  "chartXY",
  "functionObservability",
  "actionLogTimeline",
  "vertexGraph",
  "documentSearch",
  "actionForm",
  "buttonGroup",
]);

export function WorkshopCanonicalCoreWidgetConfiguration({ actionTypes, onChange, widget }: {
  actionTypes: ActionType[];
  onChange: (widget: WorkshopWidgetInstance) => void;
  widget: WorkshopWidgetInstance;
}): JSX.Element | null {
  const i18n = useI18n();
  if (!CORE_WIDGET_KINDS.has(widget.kind)) return null;
  const configuration = widget.configuration;
  const update = (patch: Record<string, unknown>) => onChange({
    ...widget,
    configuration: compactConfiguration({ ...configuration, ...patch }),
  });

  return <div className="workshop-canonical__core-widget-configuration">
    <div className="workshop-canonical__section-heading">{i18n.t("workshop.displayConfiguration")}</div>
    {widget.kind === "metricCard" ? <>
      <FormGroup label={i18n.t("workshop.metricLabel")} helperText={i18n.t("workshop.metricLabelHelp")}>
        <InputGroup value={stringValue(configuration.label)} onChange={(event) => update({ label: event.target.value || undefined })} />
      </FormGroup>
      <div className="workshop-canonical__configuration-columns">
        <FormGroup label={i18n.t("workshop.prefix")}><InputGroup value={stringValue(configuration.prefix)} onChange={(event) => update({ prefix: event.target.value || undefined })} /></FormGroup>
        <FormGroup label={i18n.t("workshop.suffix")}><InputGroup value={stringValue(configuration.suffix)} onChange={(event) => update({ suffix: event.target.value || undefined })} /></FormGroup>
      </div>
      <FormGroup label={i18n.t("workshop.decimalPlaces")} helperText={i18n.t("workshop.numericOnlyHelp")}>
        <NumericInput
          allowNumericCharactersOnly
          fill
          max={12}
          min={0}
          placeholder={i18n.t("workshop.automatic")}
          value={finiteNumber(configuration.precision) ?? ""}
          onValueChange={(value, text) => update({ precision: text === "" ? undefined : clamp(Math.trunc(value), 0, 12) })}
        />
      </FormGroup>
    </> : null}
    {widget.kind === "objectTable" || widget.kind === "objectList" ? <>
      <FormGroup label={i18n.t("workshop.rowsPerPage")}>
        <NumericInput
          fill
          max={100}
          min={1}
          value={finiteNumber(configuration.pageSize) ?? 12}
          onValueChange={(value) => update({ pageSize: clamp(Math.trunc(value), 1, 100) })}
        />
      </FormGroup>
      <PropertyKeysInput configuration={configuration} update={update} />
      <EmptyMessageInput configuration={configuration} update={update} />
    </> : null}
    {widget.kind === "objectDetail" ? <>
      <PropertyKeysInput configuration={configuration} update={update} />
      <EmptyMessageInput configuration={configuration} update={update} />
    </> : null}
    {widget.kind === "relationshipGraph" ? <>
      <FormGroup label={i18n.t("workshop.maximumVisibleNodes")}>
        <NumericInput
          fill
          max={50}
          min={1}
          value={finiteNumber(configuration.maxNodes) ?? 6}
          onValueChange={(value) => update({ maxNodes: clamp(Math.trunc(value), 1, 50) })}
        />
      </FormGroup>
      <EmptyMessageInput configuration={configuration} update={update} />
    </> : null}
    {widget.kind === "textInput" ? <>
      <FormGroup label={i18n.t("workshop.placeholder")}><InputGroup value={stringValue(configuration.placeholder)} onChange={(event) => update({ placeholder: event.target.value || undefined })} /></FormGroup>
      <Switch checked={configuration.multiline === true} label={i18n.t("workshop.multilineInput")} onChange={(event) => update({ multiline: event.currentTarget.checked || undefined })} />
      <Switch checked={configuration.submitOnEnter !== false} label={i18n.t("workshop.submitOnEnter")} onChange={(event) => update({ submitOnEnter: event.currentTarget.checked })} />
    </> : null}
    {widget.kind === "filterList" ? <><PropertyKeysInput configuration={configuration} update={update} /><EmptyMessageInput configuration={configuration} update={update} /></> : null}
    {widget.kind === "vegaChart" || widget.kind === "chartXY" ? <>
      <FormGroup label={i18n.t("workshop.numericValueProperty")} helperText={i18n.t("workshop.numericValuePropertyHelp")}><InputGroup value={stringValue(configuration.valueProperty)} onChange={(event) => update({ valueProperty: event.target.value || undefined })} /></FormGroup>
      <FormGroup label={i18n.t("workshop.maximumValues")}><NumericInput fill min={1} max={50} value={finiteNumber(configuration.maxBars) ?? 12} onValueChange={(value) => update({ maxBars: clamp(Math.trunc(value), 1, 50) })} /></FormGroup>
      <EmptyMessageInput configuration={configuration} update={update} />
    </> : null}
    {widget.kind === "pdfViewer" ? <>
      <FormGroup label={i18n.t("workshop.mediaProperty")} helperText={i18n.t("workshop.mediaPropertyHelp")}><InputGroup value={stringValue(configuration.mediaProperty)} onChange={(event) => update({ mediaProperty: event.target.value || undefined })} /></FormGroup>
      <FormGroup label={i18n.t("workshop.initialPage")}><NumericInput fill min={1} max={10_000} value={finiteNumber(configuration.initialPage) ?? 1} onValueChange={(value) => update({ initialPage: clamp(Math.trunc(value), 1, 10_000) })} /></FormGroup>
      <EmptyMessageInput configuration={configuration} update={update} />
    </> : null}
    {widget.kind === "functionObservability" ? <>
      <FormGroup label={i18n.t("workshop.functionId")}><InputGroup value={stringValue(configuration.functionId)} onChange={(event) => update({ functionId: event.target.value || undefined })} /></FormGroup>
      <FormGroup label={i18n.t("workshop.monitoringWindowDays")}><NumericInput fill min={1} max={365} value={finiteNumber(configuration.windowDays) ?? 30} onValueChange={(value) => update({ windowDays: clamp(Math.trunc(value), 1, 365) })} /></FormGroup>
    </> : null}
    {widget.kind === "actionLogTimeline" ? <>
      <FormGroup label={i18n.t("workshop.titleProperty")}><InputGroup value={stringValue(configuration.titleProperty)} onChange={(event) => update({ titleProperty: event.target.value || undefined })} /></FormGroup>
      <FormGroup label={i18n.t("workshop.timestampProperty")}><InputGroup value={stringValue(configuration.timestampProperty)} onChange={(event) => update({ timestampProperty: event.target.value || undefined })} /></FormGroup>
      <FormGroup label={i18n.t("workshop.maximumEvents")}><NumericInput fill min={1} max={100} value={finiteNumber(configuration.maxItems) ?? 12} onValueChange={(value) => update({ maxItems: clamp(Math.trunc(value), 1, 100) })} /></FormGroup>
      <EmptyMessageInput configuration={configuration} update={update} />
    </> : null}
    {widget.kind === "vertexGraph" ? <>
      <FormGroup label={i18n.t("workshop.maximumVisibleNodes")}><NumericInput fill min={1} max={50} value={finiteNumber(configuration.maxNodes) ?? 12} onValueChange={(value) => update({ maxNodes: clamp(Math.trunc(value), 1, 50) })} /></FormGroup>
      <EmptyMessageInput configuration={configuration} update={update} />
    </> : null}
    {widget.kind === "documentSearch" ? <>
      <FormGroup label={i18n.t("workshop.defaultQuery")}><InputGroup value={stringValue(configuration.defaultQuery)} onChange={(event) => update({ defaultQuery: event.target.value || undefined })} /></FormGroup>
      <FormGroup label={i18n.t("workshop.datasetId")}><InputGroup value={stringValue(configuration.datasetId)} onChange={(event) => update({ datasetId: event.target.value || undefined })} /></FormGroup>
      <FormGroup label={i18n.t("workshop.vectorIndexId")}><InputGroup value={stringValue(configuration.indexId)} onChange={(event) => update({ indexId: event.target.value || undefined })} /></FormGroup>
      <FormGroup label={i18n.t("workshop.maximumResults")}><NumericInput fill min={1} max={100} value={finiteNumber(configuration.limit) ?? 10} onValueChange={(value) => update({ limit: clamp(Math.trunc(value), 1, 100) })} /></FormGroup>
    </> : null}
    {widget.kind === "actionForm" || widget.kind === "buttonGroup" ? <>
      <FormGroup label={i18n.t("workshop.governedActionType")}>
        <HTMLSelect fill value={stringValue(configuration.actionTypeId)} onChange={(event) => update({ actionTypeId: event.target.value || undefined })}>
          <option value="">{i18n.t("workshop.selectActionType")}</option>
          {actionTypes.map((action) => <option key={action.id} value={action.id}>{action.title}</option>)}
        </HTMLSelect>
      </FormGroup>
      <FormGroup label={i18n.t("workshop.submitLabel")}><InputGroup value={stringValue(configuration.submitLabel)} onChange={(event) => update({ submitLabel: event.target.value || undefined })} /></FormGroup>
      {widget.kind === "actionForm" ? <>
        <FormGroup label={i18n.t("workshop.layout")}><HTMLSelect fill value={configuration.layout === "table" ? "table" : "form"} onChange={(event) => update({ layout: event.target.value })}><option value="form">{i18n.t("workshop.form")}</option><option value="table">{i18n.t("workshop.table")}</option></HTMLSelect></FormGroup>
        <Switch checked={configuration.hideHeader === true} label={i18n.t("workshop.hideFormHeader")} onChange={(event) => update({ hideHeader: event.currentTarget.checked || undefined })} />
      </> : null}
    </> : null}
    <Callout icon="data-lineage">{i18n.t("workshop.canonicalWidgetHelp")}</Callout>
  </div>;
}

function PropertyKeysInput({ configuration, update }: ConfigurationFieldProps): JSX.Element {
  const i18n = useI18n();
  const keys = stringArray(configuration.propertyKeys);
  const move = (from: number, to: number) => {
    if (to < 0 || to >= keys.length) return;
    const ordered = [...keys];
    const [key] = ordered.splice(from, 1); ordered.splice(to, 0, key!);
    update({ propertyKeys: ordered });
  };
  return <FormGroup label={i18n.t("workshop.visibleProperties")} helperText={i18n.t("workshop.visiblePropertiesHelp")}>
    <InputGroup
      value={stringArray(configuration.propertyKeys).join(", ")}
      onChange={(event) => update({ propertyKeys: parsePropertyKeys(event.target.value) })}
    />
    {keys.map((key, index) => <div key={key} draggable
      onDragStart={event => { event.stopPropagation(); event.dataTransfer.setData("application/x-workshop-property", String(index)); }}
      onDragOver={event => { if (event.dataTransfer.types.includes("application/x-workshop-property")) event.preventDefault(); }}
      onDrop={event => { const raw = event.dataTransfer.getData("application/x-workshop-property"); if (!raw) return; event.preventDefault(); event.stopPropagation(); const from = Number(raw); if (Number.isInteger(from) && from >= 0 && from < keys.length) move(from, index); }}
      style={{ display: "flex", alignItems: "center", gap: 4, padding: "3px 0", cursor: "grab" }}>
      <span aria-hidden="true">⠿</span><span style={{ flex: 1, minWidth: 0 }}>{key}</span>
      <Button minimal small icon="chevron-up" aria-label={`${key} ↑`} disabled={index === 0} onClick={() => move(index, index - 1)} />
      <Button minimal small icon="chevron-down" aria-label={`${key} ↓`} disabled={index === keys.length - 1} onClick={() => move(index, index + 1)} />
    </div>)}
  </FormGroup>;
}

function EmptyMessageInput({ configuration, update }: ConfigurationFieldProps): JSX.Element {
  const i18n = useI18n();
  return <FormGroup label={i18n.t("workshop.emptyStateMessage")}>
    <InputGroup value={stringValue(configuration.emptyMessage)} onChange={(event) => update({ emptyMessage: event.target.value || undefined })} />
  </FormGroup>;
}

interface ConfigurationFieldProps {
  configuration: Record<string, unknown>;
  update: (patch: Record<string, unknown>) => void;
}

function parsePropertyKeys(value: string): string[] | undefined {
  const keys = [...new Set(value.split(",").map((entry) => entry.trim()).filter(Boolean))];
  return keys.length ? keys : undefined;
}

function compactConfiguration(configuration: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(configuration).filter(([, value]) => value !== undefined && value !== ""));
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, Number.isFinite(value) ? value : minimum));
}
