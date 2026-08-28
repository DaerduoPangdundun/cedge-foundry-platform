import type { VertexGraphState, VertexGraphTimeComparison } from "#shared/vertex";
import { Button, ButtonGroup, HTMLSelect, Icon, InputGroup, Slider, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import "../../../styles/vendor/blueprint-slider.scss";
import { useI18n } from "../../../i18n/context";

function localInputValue(value: string | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function isoInputValue(value: string): string | undefined {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : undefined;
}

function windowBounds(graph: VertexGraphState): { from: number; to: number; cursor: number } {
  const now = Date.now();
  const from = Date.parse(graph.timeSelection.from ?? "") || now - 86_400_000;
  const to = Date.parse(graph.timeSelection.to ?? "") || now;
  const cursor = Math.min(to, Math.max(from, Date.parse(graph.timeSelection.cursor ?? "") || to));
  return { from, to: Math.max(from + 1_000, to), cursor };
}

export function VertexTimeSelectionBar({
  graph,
  canWrite,
  loading,
  activeAt,
  onChange
}: {
  graph: VertexGraphState;
  canWrite: boolean;
  loading: boolean;
  activeAt: string | null;
  onChange: (graph: VertexGraphState) => void;
}) {
  const i18n = useI18n();
  const [playing, setPlaying] = useState(false);
  const bounds = useMemo(() => windowBounds(graph), [graph]);
  const sliderValue = ((bounds.cursor - bounds.from) / (bounds.to - bounds.from)) * 100;

  useEffect(() => {
    if (!playing || !graph.timeSelection.enabled || !canWrite) return;
    const timer = window.setInterval(() => {
      const current = windowBounds(graph);
      const speed = graph.timeSelection.playbackSpeed ?? 1;
      const step = Math.max(1_000, (current.to - current.from) / 100) * speed;
      const next = current.cursor + step > current.to ? current.from : current.cursor + step;
      onChange({
        ...graph,
        timeSelection: { ...graph.timeSelection, cursor: new Date(next).toISOString() }
      });
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [canWrite, graph, onChange, playing]);

  if (!graph.timeSelection.enabled) return null;

  function updateTime(key: "from" | "to", value: string) {
    const iso = isoInputValue(value);
    if (!iso) return;
    const next = { ...graph.timeSelection, [key]: iso };
    const nextBounds = windowBounds({ ...graph, timeSelection: next });
    onChange({ ...graph, timeSelection: { ...next, cursor: new Date(nextBounds.cursor).toISOString() } });
  }

  function addComparison() {
    if (graph.timeSelection.comparisons.length >= 4) return;
    const comparison: VertexGraphTimeComparison = {
      id: `time-comparison-${Date.now().toString(36)}`,
      label: i18n.t("vertex.window", { number: graph.timeSelection.comparisons.length + 2 }),
      from: new Date(bounds.from).toISOString(),
      to: new Date(bounds.to).toISOString(),
      cursor: new Date(bounds.cursor).toISOString(),
      ...(graph.scenario?.runId ? { scenarioRunId: graph.scenario.runId } : {})
    };
    onChange({
      ...graph,
      timeSelection: { ...graph.timeSelection, comparisons: [...graph.timeSelection.comparisons, comparison] }
    });
  }

  return (
    <section className="vertex-time-bar" aria-label={i18n.t("vertex.timeSelectionAria")}>
      <div className="vertex-time-bar__heading">
        <Icon icon="time" />
        <strong>{i18n.t("vertex.timeSelection")}</strong>
        {loading ? <Spinner size={14} /> : <Tag minimal intent={activeAt ? "primary" : "none"}>{activeAt ? i18n.t("vertex.historicalFrame") : i18n.t("vertex.currentData")}</Tag>}
      </div>
      <InputGroup
        aria-label={i18n.t("vertex.timeWindowStart")}
        disabled={!canWrite}
        type="datetime-local"
        value={localInputValue(graph.timeSelection.from)}
        onChange={(event) => updateTime("from", event.currentTarget.value)}
      />
      <ButtonGroup minimal>
        <Button
          aria-label={playing ? i18n.t("vertex.pausePlayback") : i18n.t("vertex.playSelection")}
          disabled={!canWrite}
          icon={playing ? "pause" : "play"}
          onClick={() => setPlaying((value) => !value)}
        />
        <HTMLSelect
          aria-label={i18n.t("vertex.playbackSpeed")}
          disabled={!canWrite}
          value={graph.timeSelection.playbackSpeed ?? 1}
          onChange={(event) => onChange({
            ...graph,
            timeSelection: { ...graph.timeSelection, playbackSpeed: Number(event.currentTarget.value) }
          })}
        >
          {[1, 2, 5, 10, 100].map((speed) => <option key={speed} value={speed}>{speed}x</option>)}
        </HTMLSelect>
      </ButtonGroup>
      <div className="vertex-time-bar__slider">
        <Slider
          disabled={!canWrite}
          labelRenderer={false}
          min={0}
          max={100}
          stepSize={1}
          value={sliderValue}
          onChange={(value) => onChange({
            ...graph,
            timeSelection: {
              ...graph.timeSelection,
              cursor: new Date(bounds.from + ((bounds.to - bounds.from) * value) / 100).toISOString()
            }
          })}
        />
        <small>{new Date(bounds.cursor).toLocaleString(i18n.locale)}</small>
      </div>
      <InputGroup
        aria-label={i18n.t("vertex.timeWindowEnd")}
        disabled={!canWrite}
        type="datetime-local"
        value={localInputValue(graph.timeSelection.to)}
        onChange={(event) => updateTime("to", event.currentTarget.value)}
      />
      <Button small icon="comparison" disabled={!canWrite || graph.timeSelection.comparisons.length >= 4} onClick={addComparison}>{i18n.t("vertex.compare")}</Button>
      {graph.timeSelection.comparisons.map((comparison) => (
        <Tag
          key={comparison.id}
          onRemove={canWrite ? () => onChange({
            ...graph,
            timeSelection: {
              ...graph.timeSelection,
              comparisons: graph.timeSelection.comparisons.filter((item) => item.id !== comparison.id)
            }
          }) : undefined}
        >{comparison.label}</Tag>
      ))}
    </section>
  );
}
