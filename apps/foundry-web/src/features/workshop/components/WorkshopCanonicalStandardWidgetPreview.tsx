import { Button, Callout, Checkbox, HTMLSelect, HTMLTable, Icon, InputGroup, Spinner, Tag, TextArea } from "@blueprintjs/core";
import type { LogicFunctionMonitoringResponse } from "#shared/logic";
import type { WorkshopDocumentSearchResponse, WorkshopWidgetInstance } from "#shared/workshop";
import { useEffect, useMemo, useState } from "react";
import { apiGet } from "../../../shared/api";
import { searchWorkshopDocuments } from "../clients/workshopClient";
import { useI18n } from "../../../i18n/context";
import type { WorkshopResourceBinding } from "../model";
import type { WorkshopRuntimeObject } from "../workshopTypes";

const STANDARD_WIDGET_KINDS = new Set([
  "textInput",
  "filterList",
  "vegaChart",
  "pdfViewer",
  "chartXY",
  "functionObservability",
  "actionLogTimeline",
  "vertexGraph",
  "documentSearch",
]);

export function isCanonicalStandardWidget(kind: string): boolean {
  return STANDARD_WIDGET_KINDS.has(kind);
}

export function WorkshopCanonicalStandardWidgetPreview({
  inputValue,
  binding,
  onEvent,
  onObjectOutput,
  onValueOutput,
  projectId,
  records,
  widget,
}: {
  inputValue: unknown;
  binding: WorkshopResourceBinding | null;
  onEvent: (eventId: string) => void;
  onObjectOutput: (portId: string, records: WorkshopRuntimeObject[]) => void;
  onValueOutput: (portId: string, value: unknown) => void;
  projectId: string;
  records: WorkshopRuntimeObject[];
  widget: WorkshopWidgetInstance;
}): JSX.Element | null {
  if (widget.kind === "textInput") return <CanonicalTextInput inputValue={inputValue} onEvent={onEvent} onValueOutput={onValueOutput} widget={widget} />;
  if (widget.kind === "filterList") return <CanonicalFilterList onEvent={onEvent} onValueOutput={onValueOutput} records={records} widget={widget} />;
  if (widget.kind === "vegaChart" || widget.kind === "chartXY") return <CanonicalChart records={records} widget={widget} />;
  if (widget.kind === "pdfViewer") return <CanonicalPdfViewer records={records} widget={widget} />;
  if (widget.kind === "functionObservability") return <CanonicalFunctionObservability projectId={projectId} widget={widget} />;
  if (widget.kind === "actionLogTimeline") return <CanonicalActionTimeline records={records} widget={widget} />;
  if (widget.kind === "vertexGraph") return <CanonicalVertexGraph onEvent={onEvent} onObjectOutput={onObjectOutput} records={records} widget={widget} />;
  if (widget.kind === "documentSearch") return <CanonicalDocumentSearch binding={binding} inputValue={inputValue} onEvent={onEvent} onObjectOutput={onObjectOutput} widget={widget} />;
  return null;
}

function CanonicalDocumentSearch({ binding, inputValue, onEvent, onObjectOutput, widget }: {
  binding: WorkshopResourceBinding | null;
  inputValue: unknown;
  onEvent: (eventId: string) => void;
  onObjectOutput: (portId: string, records: WorkshopRuntimeObject[]) => void;
  widget: WorkshopWidgetInstance;
}): JSX.Element {
  const i18n = useI18n();
  const defaultQuery = scalarText(inputValue) || configurationString(widget.configuration.defaultQuery) || "";
  const [query, setQuery] = useState(defaultQuery);
  const [response, setResponse] = useState<WorkshopDocumentSearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setQuery(defaultQuery), [defaultQuery]);
  const runSearch = async () => {
    onEvent("submit");
    if (!binding) { setError(i18n.t("workshop.action.noBinding")); return; }
    setLoading(true); setError(null);
    try {
      const result = await searchWorkshopDocuments({
        binding,
        request: {
          ensureIndex: true,
          query,
          limit: configurationNumber(widget.configuration.limit, 1, 100) ?? 10,
          datasetId: configurationString(widget.configuration.datasetId),
          indexId: configurationString(widget.configuration.indexId) ?? "workshop-document-search",
        },
      });
      setResponse(result);
      const output = result.results.map((record): WorkshopRuntimeObject => ({
        id: record.id,
        objectTypeId: "WorkshopDocumentSearchResult",
        title: record.heading,
        createdAt: result.generatedAt,
        properties: {
          pageNumber: String(record.pageNumber),
          score: String(record.score),
          sourceId: record.sourceId,
          sourceTitle: record.source.title,
          text: record.text,
          ...(record.source.pdfUrl ? { pdfUrl: record.source.pdfUrl } : {}),
        },
      }));
      onObjectOutput("results", output);
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  };
  const select = (result: NonNullable<WorkshopDocumentSearchResponse>["results"][number]) => {
    onEvent("result_select");
    if (result.source.pdfUrl) window.open(result.source.pdfUrl, "_blank", "noopener,noreferrer");
  };
  return <div className="workshop-canonical__standard-widget workshop-document-search-widget">
    <section className="workshop-document-search-left">
      <div className="workshop-canonical__widget-heading"><strong>{widget.name}</strong><Tag minimal>{response?.retrieval ?? i18n.t("workshop.preview.ready")}</Tag></div>
      <TextArea fill placeholder={i18n.t("workshop.preview.searchDocuments")} value={query} onChange={(event) => setQuery(event.currentTarget.value)} />
      <Button icon="search" intent="primary" loading={loading} text={i18n.t("workshop.preview.search")} onClick={() => void runSearch()} />
      {error ? <Callout intent="danger">{error}</Callout> : null}
      <div className="workshop-document-search-results">{response?.results.map((result) => <button key={result.id} type="button" onClick={() => select(result)}><span><strong>{result.heading}</strong><small>{result.text}</small><em>{result.source.fileName} · {i18n.t("workshop.preview.page", { number: result.pageNumber })}</em></span><Tag minimal>{result.score.toFixed(2)}</Tag></button>)}</div>
      {response && !response.results.length ? <CanonicalEmpty icon="document" message={i18n.t("workshop.preview.noDocumentMatches")} /> : null}
    </section>
  </div>;
}

function CanonicalTextInput({ inputValue, onEvent, onValueOutput, widget }: {
  inputValue: unknown;
  onEvent: (eventId: string) => void;
  onValueOutput: (portId: string, value: unknown) => void;
  widget: WorkshopWidgetInstance;
}): JSX.Element {
  const i18n = useI18n();
  const [value, setValue] = useState(() => scalarText(inputValue));
  useEffect(() => setValue(scalarText(inputValue)), [inputValue]);
  const commit = (nextValue: string) => {
    setValue(nextValue);
    onValueOutput("value", nextValue);
    onEvent("change");
  };
  const placeholder = configurationString(widget.configuration.placeholder) ?? i18n.t("workshop.preview.enterValue");
  const submit = () => {
    onValueOutput("value", value);
    onEvent("submit");
  };
  return <div className="workshop-canonical__standard-widget workshop-canonical__text-widget">
    <div className="workshop-canonical__widget-heading"><strong>{widget.name}</strong><Tag minimal>{i18n.t("workshop.preview.string")}</Tag></div>
    {widget.configuration.multiline === true ? (
      <TextArea fill placeholder={placeholder} value={value} onChange={(event) => commit(event.currentTarget.value)} />
    ) : (
      <InputGroup
        fill
        placeholder={placeholder}
        rightElement={<Button icon="arrow-right" minimal aria-label={i18n.t("workshop.preview.submitText")} onClick={submit} />}
        value={value}
        onChange={(event) => commit(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && widget.configuration.submitOnEnter !== false) submit();
        }}
      />
    )}
  </div>;
}

function CanonicalFilterList({ onEvent, onValueOutput, records, widget }: {
  onEvent: (eventId: string) => void;
  onValueOutput: (portId: string, value: unknown) => void;
  records: WorkshopRuntimeObject[];
  widget: WorkshopWidgetInstance;
}): JSX.Element {
  const i18n = useI18n();
  const properties = configuredProperties(widget, records, 6);
  const [selected, setSelected] = useState<string[]>(properties);
  const [values, setValues] = useState<Record<string, string>>({});
  useEffect(() => setSelected((current) => current.filter((property) => properties.includes(property))), [properties.join("|")]);
  const toggle = (property: string, checked: boolean) => {
    const next = checked ? [...new Set([...selected, property])] : selected.filter((candidate) => candidate !== property);
    setSelected(next);
    onValueOutput("filter", { kind: "property_presence", propertyIds: next });
    onEvent("filter_change");
  };
  if (widget.configuration.filterMode === "values") return <div className="workshop-canonical__standard-widget">
    <strong>{widget.name}</strong>
    <div className="workshop-filter-list-preview">{properties.map(property => <label key={property} className="workshop-filter-list-item">
      <span>{propertyLabel(property)}</span>
      <HTMLSelect value={values[property] ?? ""} onChange={event => {
        const next = { ...values, [property]: event.target.value };
        setValues(next);
        onValueOutput("filter", { predicates: Object.entries(next).filter(([, value]) => value !== "").map(([propertyId, value]) => ({ propertyId, operator: "equals", value })) });
        onEvent("filter_change");
      }}>
        <option value="">{i18n.t("workshop.home.all")}</option>
        {[...new Set(records.map(record => record.properties[property]).filter(value => value !== undefined && value !== ""))].sort().map(value => <option key={String(value)} value={String(value)}>{String(value)}</option>)}
      </HTMLSelect>
    </label>)}</div>
  </div>;
  return <div className="workshop-canonical__standard-widget">
    <div className="workshop-canonical__widget-heading"><strong>{widget.name}</strong><Tag minimal>{i18n.t("workshop.preview.activeCount", { count: selected.length })}</Tag></div>
    {properties.length ? <div className="workshop-filter-list-preview">
      {properties.map((property) => <div className="workshop-filter-list-item" key={property}>
        <Checkbox checked={selected.includes(property)} label={propertyLabel(property)} onChange={(event) => toggle(property, event.currentTarget.checked)} />
        <i aria-hidden="true" />
      </div>)}
    </div> : <CanonicalEmpty icon="filter-list" message={emptyMessage(widget, i18n.t("workshop.preview.noFilterableProperties"))} />}
  </div>;
}

function CanonicalChart({ records, widget }: { records: WorkshopRuntimeObject[]; widget: WorkshopWidgetInstance }): JSX.Element {
  const i18n = useI18n();
  const property = configurationString(widget.configuration.valueProperty);
  const valueLabel = configurationString(widget.configuration.valueLabel);
  const maxBars = configurationNumber(widget.configuration.maxBars, 1, 50) ?? 12;
  const values = records.flatMap((record) => {
    if (property) return [Number(record.properties[property])];
    return Object.values(record.properties).map(Number);
  }).filter(Number.isFinite).slice(0, maxBars);
  const maximum = Math.max(1, ...values.map((value) => Math.abs(value)));
  return <div className="workshop-canonical__standard-widget">
    <div className="workshop-canonical__widget-heading"><strong>{widget.name}</strong><Tag minimal>{valueLabel ?? property ?? i18n.t("workshop.preview.automatic")}</Tag></div>
    {values.length ? <div className={widget.kind === "vegaChart" ? "workshop-vega-chart-preview" : "workshop-chart-preview"}>
      {values.map((value, index) => <span key={index} title={String(value)} style={{ height: Math.max(4, Math.round((Math.abs(value) / maximum) * 88)) }} />)}
  </div> : <CanonicalEmpty icon="chart" message={emptyMessage(widget, i18n.t("workshop.preview.noNumericValues"))} />}
  </div>;
}

function CanonicalPdfViewer({ records, widget }: { records: WorkshopRuntimeObject[]; widget: WorkshopWidgetInstance }): JSX.Element {
  const i18n = useI18n();
  const record = records[0];
  const configuredProperty = configurationString(widget.configuration.mediaProperty);
  const property = configuredProperty ?? (record ? Object.keys(record.properties).find((key) => /pdf|media|document|url/i.test(key)) : undefined);
  const url = property && record ? record.properties[property] : undefined;
  const pdfUrl = typeof url === "string" ? url : "";
  const initialPage = configurationNumber(widget.configuration.initialPage, 1, 10_000) ?? 1;
  return <div className="workshop-canonical__standard-widget workshop-pdf-viewer-preview is-loaded">
    <header><strong>{widget.name}</strong><Tag minimal>{i18n.t("workshop.preview.pdf")}</Tag></header>
    {pdfUrl ? <object aria-label={widget.name} className="workshop-pdf-viewer-document" data={`${pdfUrl}#page=${initialPage}&toolbar=0&navpanes=0`} type="application/pdf">
      <Callout icon="document">{i18n.t("workshop.preview.pdfUnavailable")}</Callout>
    </object> : <CanonicalEmpty icon="document" message={emptyMessage(widget, property ? i18n.t("workshop.preview.noPdfValue") : i18n.t("workshop.preview.configureMediaProperty"))} />}
  </div>;
}

function CanonicalFunctionObservability({ projectId, widget }: { projectId: string; widget: WorkshopWidgetInstance }): JSX.Element {
  const i18n = useI18n();
  const functionId = configurationString(widget.configuration.functionId) ?? "";
  const windowDays = configurationNumber(widget.configuration.windowDays, 1, 365) ?? 30;
  const [response, setResponse] = useState<LogicFunctionMonitoringResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!functionId) { setResponse(null); setError(null); return; }
    const controller = new AbortController();
    const to = new Date();
    const from = new Date(to.getTime() - windowDays * 86_400_000);
    const query = new URLSearchParams({ from: from.toISOString(), to: to.toISOString(), projectId });
    setResponse(null); setError(null);
    void apiGet<LogicFunctionMonitoringResponse>(`/api/logic/functions/${encodeURIComponent(functionId)}/monitoring?${query}`, { signal: controller.signal })
      .then(setResponse).catch((cause: unknown) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause)); });
    return () => controller.abort();
  }, [functionId, projectId, windowDays]);
  if (!functionId) return <CanonicalEmpty icon="function" message={i18n.t("workshop.preview.configureFunctionId")} />;
  if (error) return <Callout intent="danger">{error}</Callout>;
  if (!response) return <Spinner size={22} />;
  const monitoring = response.monitoring;
  return <div className="workshop-canonical__standard-widget workshop-function-observability">
    <header><strong>{widget.name}</strong><Tag minimal>{windowDays}d</Tag></header>
    <div className="definition-grid"><span><strong>{monitoring.runs}</strong><small>{i18n.t("workshop.preview.runs")}</small></span><span><strong>{monitoring.failures}</strong><small>{i18n.t("workshop.preview.failures")}</small></span><span><strong>{monitoring.durationP95Ms ?? "-"}</strong><small>{i18n.t("workshop.preview.p95")}</small></span></div>
    <HTMLTable compact striped><thead><tr><th>{i18n.t("workshop.preview.version")}</th><th>{i18n.t("workshop.preview.runs")}</th><th>{i18n.t("workshop.preview.failures")}</th></tr></thead><tbody>{monitoring.versions.slice(0, 7).map((version) => <tr key={version.version}><td>{version.version}</td><td>{version.runs}</td><td>{version.failures}</td></tr>)}</tbody></HTMLTable>
  </div>;
}

function CanonicalActionTimeline({ records, widget }: { records: WorkshopRuntimeObject[]; widget: WorkshopWidgetInstance }): JSX.Element {
  const i18n = useI18n();
  const timestampProperty = configurationString(widget.configuration.timestampProperty);
  const titleProperty = configurationString(widget.configuration.titleProperty);
  const maxItems = configurationNumber(widget.configuration.maxItems, 1, 100) ?? 12;
  const sorted = [...records].sort((left, right) => timestampValue(right, timestampProperty) - timestampValue(left, timestampProperty)).slice(0, maxItems);
  return <div className="workshop-canonical__standard-widget">
    <div className="workshop-canonical__widget-heading"><strong>{widget.name}</strong><Tag minimal>{i18n.t("workshop.preview.events", { count: sorted.length })}</Tag></div>
    {sorted.length ? <ol className="workshop-canonical__timeline">{sorted.map((record) => <li key={`${record.objectTypeId}:${record.id}`}><span /><div><strong>{titleProperty ? scalarText(record.properties[titleProperty]) || record.title : record.title}</strong><small>{timestampLabel(record, timestampProperty, i18n)}</small></div></li>)}</ol> : <CanonicalEmpty icon="history" message={emptyMessage(widget, i18n.t("workshop.preview.noActionEvents"))} />}
  </div>;
}

function CanonicalVertexGraph({ onEvent, onObjectOutput, records, widget }: {
  onEvent: (eventId: string) => void;
  onObjectOutput: (portId: string, records: WorkshopRuntimeObject[]) => void;
  records: WorkshopRuntimeObject[];
  widget: WorkshopWidgetInstance;
}): JSX.Element {
  const i18n = useI18n();
  const maxNodes = configurationNumber(widget.configuration.maxNodes, 1, 50) ?? 12;
  const visible = records.slice(0, maxNodes);
  const select = (record: WorkshopRuntimeObject) => {
    onObjectOutput("selected_objects", [record]);
    onEvent("selection_change");
  };
  return <div className="workshop-canonical__standard-widget">
    <div className="workshop-canonical__widget-heading"><strong>{widget.name}</strong><Tag minimal>{i18n.t("workshop.preview.objects", { count: records.length })}</Tag></div>
    {visible.length ? <div className="workshop-graph-preview">{visible.map((record, index) => <button className={index === 0 ? "workshop-graph-node primary" : "workshop-graph-node"} key={`${record.objectTypeId}:${record.id}`} onClick={() => select(record)} type="button">{record.title}</button>)}</div> : <CanonicalEmpty icon="graph" message={emptyMessage(widget, i18n.t("workshop.preview.noGraphObjects"))} />}
  </div>;
}

function CanonicalEmpty({ icon, message }: { icon: "chart" | "document" | "filter-list" | "function" | "graph" | "history"; message: string }): JSX.Element {
  return <div className="workshop-canonical__empty-state"><Icon icon={icon} /><span>{message}</span></div>;
}

function configuredProperties(widget: WorkshopWidgetInstance, records: WorkshopRuntimeObject[], limit: number): string[] {
  const configured = configurationStringArray(widget.configuration.propertyKeys);
  if (configured.length) return configured;
  return [...new Set(records.flatMap((record) => Object.keys(record.properties)))]
    .filter((property) => records.some((record) => isScalar(record.properties[property])))
    .slice(0, limit);
}

function emptyMessage(widget: WorkshopWidgetInstance, fallback: string): string {
  return configurationString(widget.configuration.emptyMessage) ?? fallback;
}

function timestampValue(record: WorkshopRuntimeObject, property?: string): number {
  const candidate = property ? record.properties[property] : Object.entries(record.properties).find(([key]) => /time|date|created|updated/i.test(key))?.[1];
  const value = typeof candidate === "number" ? candidate : Date.parse(String(candidate ?? ""));
  return Number.isFinite(value) ? value : 0;
}

function timestampLabel(record: WorkshopRuntimeObject, property: string | undefined, i18n: ReturnType<typeof useI18n>): string {
  const value = timestampValue(record, property);
  return value ? i18n.dateTime(value) : record.objectTypeId;
}

function propertyLabel(value: string): string {
  const spaced = value.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replaceAll("_", " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function configurationString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function configurationStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0) : [];
}

function configurationNumber(value: unknown, minimum: number, maximum: number): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(maximum, Math.max(minimum, Math.trunc(value))) : undefined;
}

function scalarText(value: unknown): string {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? String(value) : "";
}

function isScalar(value: unknown): boolean {
  return value == null || ["string", "number", "boolean"].includes(typeof value);
}
