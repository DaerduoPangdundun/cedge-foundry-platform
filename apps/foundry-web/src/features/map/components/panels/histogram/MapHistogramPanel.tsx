import { Button, Callout, HTMLSelect, Icon, InputGroup, Spinner } from "@blueprintjs/core";
import { useMemo, useState, type MouseEvent } from "react";
import { useI18n } from "../../../../../i18n/context";
import type {
  MapHistogramFilterMode,
  MapHistogramBinning,
  MapHistogramRow,
  MapHistogramSection
} from "../../../model/histogram/mapHistogram";
import { compareHistogramValue } from "../../../model/histogram/mapHistogram";

type HistogramSort =
  | "count-desc"
  | "count-asc"
  | "selected-count-desc"
  | "selected-count-asc"
  | "value-asc"
  | "value-desc";

export type MapHistogramPanelProps = {
  error: string | null;
  loading: boolean;
  query: string;
  sections: MapHistogramSection[];
  onFilter: (mode: MapHistogramFilterMode, rows: MapHistogramRow[]) => void;
  onBinningChange: (sectionId: string, binning: MapHistogramBinning) => void;
  onQueryChange: (query: string) => void;
  onRowsSelect: (rows: MapHistogramRow[], additive: boolean) => void;
};

export function MapHistogramPanel({
  error,
  loading,
  query,
  sections,
  onFilter,
  onBinningChange,
  onQueryChange,
  onRowsSelect
}: MapHistogramPanelProps) {
  const i18n = useI18n();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [limits, setLimits] = useState<Record<string, number>>({});
  const [sorts, setSorts] = useState<Record<string, HistogramSort>>({});
  const [anchor, setAnchor] = useState<{ sectionId: string; index: number } | null>(null);
  const [selectedHistogramRowIds, setSelectedHistogramRowIds] = useState<string[]>([]);
  const selectedHistogramRows = useMemo(
    () => {
      const selectedIds = new Set(selectedHistogramRowIds);
      return sections.flatMap((section) => section.rows)
        .filter((row) => selectedIds.has(row.id));
    },
    [sections, selectedHistogramRowIds]
  );

  function selectRow(
    section: MapHistogramSection,
    orderedRows: MapHistogramRow[],
    row: MapHistogramRow,
    index: number,
    event: MouseEvent<HTMLButtonElement>
  ) {
    const additive = event.ctrlKey || event.metaKey;
    let rows = [row];
    if (event.shiftKey && anchor?.sectionId === section.id) {
      const [start, end] = [anchor.index, index].sort((left, right) => left - right);
      rows = orderedRows.slice(start, end + 1);
    }
    onRowsSelect(rows, additive);
    setSelectedHistogramRowIds((current) => {
      if (!additive) return rows.map((candidate) => candidate.id);
      return [...new Set([...current, ...rows.map((candidate) => candidate.id)])];
    });
    setAnchor({ sectionId: section.id, index });
  }

  function applySelectedRowsFilter(mode: MapHistogramFilterMode) {
    onFilter(mode, selectedHistogramRows);
    setSelectedHistogramRowIds([]);
  }

  return (
    <div className="map-application__histogram">
      <InputGroup
        aria-label={i18n.t("map.filterProperties")}
        leftIcon="filter-list"
        onChange={(event) => onQueryChange(event.currentTarget.value)}
        placeholder={i18n.t("map.filterProperties")}
        small
        value={query}
      />
      <div className="map-application__histogram-actions">
        <Button
          disabled={!selectedHistogramRows.length}
          icon="filter-keep"
          onClick={() => applySelectedRowsFilter("include")}
          small
          text={i18n.t("map.filterTo")}
        />
        <Button
          disabled={!selectedHistogramRows.length}
          icon="filter-remove"
          onClick={() => applySelectedRowsFilter("exclude")}
          small
          text={i18n.t("map.filterOut")}
        />
      </div>
      {loading ? (
        <div
          aria-label={i18n.t("map.histogramLoading")}
          className="map-application__histogram-empty"
          role="status"
        >
          <Spinner size={24} />
          <strong>{i18n.t("map.histogramLoading")}</strong>
        </div>
      ) : error ? (
        <Callout intent="danger" role="alert">
          {i18n.t("map.histogramFailed")}
        </Callout>
      ) : sections.length ? sections.map((section) => {
        const isExpanded = expanded[section.id] ?? section.propertyId === "__objectType";
        const sort = sorts[section.id] ?? "count-desc";
        const sortedRows = sortHistogramRows(section.rows, sort);
        const limit = limits[section.id] ?? 5;
        return (
          <section className="map-application__histogram-section" key={section.id}>
            <button
              aria-expanded={isExpanded}
              className="map-application__histogram-heading"
              onClick={() => setExpanded((current) => ({
                ...current,
                [section.id]: !isExpanded
              }))}
              type="button"
            >
              <Icon icon={isExpanded ? "chevron-down" : "chevron-right"} />
              <span>
                <strong>{section.propertyLabel}</strong>
                {section.objectTypeLabel ? <small>{section.objectTypeLabel}</small> : null}
              </span>
              <small>{section.rows.reduce((count, row) => count + row.count, 0)}</small>
            </button>
            {isExpanded ? (
              <>
                <div className="map-application__histogram-columns">
                  <button
                    onClick={() => setSorts((current) => ({
                      ...current,
                      [section.id]: nextValueSort(sort)
                    }))}
                    type="button"
                  >
                    {i18n.t("map.histogramValue")}
                  </button>
                  <button
                    onClick={() => setSorts((current) => ({
                      ...current,
                      [section.id]: nextCountSort(sort)
                    }))}
                    type="button"
                  >
                    {i18n.t("map.histogramCount")}
                  </button>
                  <button
                    onClick={() => setSorts((current) => ({
                      ...current,
                      [section.id]: nextSelectedCountSort(sort)
                    }))}
                    type="button"
                  >
                    {i18n.t("map.histogramSelectedCount")}
                  </button>
                </div>
                {section.binningOptions?.length ? (
                  <label className="map-application__histogram-binning">
                    <span>{i18n.t("map.binning")}</span>
                    <HTMLSelect
                      aria-label={`${i18n.t("map.binning")}: ${section.propertyLabel}`}
                      fill
                      onChange={(event) => onBinningChange(
                        section.id,
                        event.currentTarget.value as MapHistogramBinning
                      )}
                      options={section.binningOptions.map((option) => ({
                        label: histogramBinningLabel(option, i18n),
                        value: option
                      }))}
                      value={section.binning}
                    />
                  </label>
                ) : null}
                <div className="map-application__histogram-rows">
                  {sortedRows.slice(0, limit).map((row) => {
                    const selected = row.selectedCount > 0;
                    const width = `${Math.max(8, row.count / Math.max(...section.rows.map(
                      (candidate) => candidate.count
                    )) * 100)}%`;
                    return (
                      <button
                        aria-pressed={selected}
                        className={selected ? "is-selected" : ""}
                        key={row.id}
                        onClick={(event) => selectRow(
                          section,
                          sortedRows,
                          row,
                          sortedRows.findIndex((candidate) => candidate.id === row.id),
                          event
                        )}
                        onDoubleClick={() => {
                          onFilter("include", [row]);
                          setSelectedHistogramRowIds([]);
                        }}
                        type="button"
                      >
                        <span><strong>{row.valueLabel}</strong></span>
                        <small>{row.count}</small>
                        <small>{row.selectedCount}</small>
                        <i style={{ width }} />
                      </button>
                    );
                  })}
                </div>
                {limit < sortedRows.length ? (
                  <Button
                    fill
                    minimal
                    onClick={() => setLimits((current) => ({
                      ...current,
                      [section.id]: limit + 5
                    }))}
                    small
                    text={i18n.t("map.showMore")}
                  />
                ) : null}
              </>
            ) : null}
          </section>
        );
      }) : (
        <div className="map-application__histogram-empty">
          <Icon icon="timeline-bar-chart" size={24} />
          <strong>{i18n.t("map.noHistogramData")}</strong>
        </div>
      )}
    </div>
  );
}

function sortHistogramRows(
  rows: MapHistogramRow[],
  sort: HistogramSort
): MapHistogramRow[] {
  return [...rows].sort((left, right) => {
    if (sort === "count-asc") {
      return left.count - right.count || compareHistogramValue(left, right);
    }
    if (sort === "value-asc") return compareHistogramValue(left, right);
    if (sort === "value-desc") return compareHistogramValue(right, left);
    if (sort === "selected-count-desc") {
      return right.selectedCount - left.selectedCount
        || right.count - left.count
        || compareHistogramValue(left, right);
    }
    if (sort === "selected-count-asc") {
      return left.selectedCount - right.selectedCount
        || right.count - left.count
        || compareHistogramValue(left, right);
    }
    return right.count - left.count || compareHistogramValue(left, right);
  });
}

function nextValueSort(current: HistogramSort): HistogramSort {
  return current === "value-asc" ? "value-desc" : "value-asc";
}

function nextCountSort(current: HistogramSort): HistogramSort {
  if (current === "count-desc") return "count-asc";
  if (current === "count-asc") return "selected-count-desc";
  if (current === "selected-count-desc") return "selected-count-asc";
  return "count-desc";
}

function nextSelectedCountSort(current: HistogramSort): HistogramSort {
  return current === "selected-count-desc" ? "selected-count-asc" : "selected-count-desc";
}

function histogramBinningLabel(
  binning: MapHistogramBinning,
  i18n: ReturnType<typeof useI18n>
): string {
  if (binning === "none") return i18n.t("map.binningNone");
  if (binning === "equal-size") return i18n.t("map.binningEqualSize");
  if (binning === "logarithmic") return i18n.t("map.binningLogarithmic");
  if (binning === "year") return i18n.t("map.binningYear");
  if (binning === "year-month") return i18n.t("map.binningYearMonth");
  if (binning === "quarter") return i18n.t("map.binningQuarter");
  if (binning === "month") return i18n.t("map.binningMonth");
  return i18n.t("map.binningDay");
}
