import { Button, Icon } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";
import type { MapTimeExtent } from "../../model/time/mapTime";
import {
  mapTimeSeriesValueAt,
  type MapResolvedTimeSeries
} from "../../model/time/mapTimeSeries";

export type MapTimelineSeriesRowsProps = {
  extent: MapTimeExtent;
  selectedTime: number;
  series: readonly MapResolvedTimeSeries[];
  onRemove: (id: string) => void;
  onToggleVisibility: (id: string) => void;
};

export function MapTimelineSeriesRows({
  extent,
  selectedTime,
  series,
  onRemove,
  onToggleVisibility
}: MapTimelineSeriesRowsProps) {
  const i18n = useI18n();
  const duration = Math.max(1, extent.end - extent.start);
  return <>
    {series.map((item) => {
      const visibleSamples = item.samples.filter((sample) => {
        const timestamp = Date.parse(sample.timestamp);
        return timestamp >= extent.start && timestamp <= extent.end;
      });
      const values = visibleSamples.map((sample) => sample.value);
      const minimum = values.length ? Math.min(...values) : 0;
      const maximum = values.length ? Math.max(...values) : 0;
      const valueRange = Math.max(1, maximum - minimum);
      const points = visibleSamples.map((sample) => {
        const timestamp = Date.parse(sample.timestamp);
        return `${((timestamp - extent.start) / duration) * 1000},${
          43 - ((sample.value - minimum) / valueRange) * 36
        }`;
      }).join(" ");
      const current = mapTimeSeriesValueAt(item.samples, selectedTime);
      return (
        <div className="map-application__timeline-row map-application__timeline-series-row" key={item.id}>
          <div>
            <Icon icon="timeline-line-chart" style={{ color: item.color }} />
            <span>
              <strong>{item.label}</strong>
              <small>{item.objectLabel} · {current?.value
                ?? i18n.t("map.noValueAtSelectedTime")}</small>
            </span>
            <Button
              aria-label={i18n.t(item.visible ? "map.hideSeries" : "map.showSeries")}
              icon={item.visible ? "eye-open" : "eye-off"}
              minimal
              onClick={() => onToggleVisibility(item.id)}
              small
            />
            <Button
              aria-label={i18n.t("map.removeSeriesFromTimeline")}
              icon="cross"
              minimal
              onClick={() => onRemove(item.id)}
              small
            />
          </div>
          <div className="map-application__timeline-series-track">
            {item.visible && points ? (
              <svg aria-label={`${item.objectLabel} ${item.label}`} preserveAspectRatio="none" viewBox="0 0 1000 50">
                <polyline fill="none" points={points} stroke={item.color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
              </svg>
            ) : null}
            <span
              aria-hidden="true"
              className="map-application__timeline-cursor"
              style={{ left: `${((selectedTime - extent.start) / duration) * 100}%` }}
            />
          </div>
        </div>
      );
    })}
  </>;
}
