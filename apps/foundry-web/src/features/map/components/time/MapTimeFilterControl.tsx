import { Button, Popover } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { useI18n } from "../../../../i18n/context";
import {
  mapTimeExtentFromInputValues,
  type MapTimeExtent
} from "../../model/time/mapTime";
import {
  formatMapTimeRange,
  mapTimestampInputValue,
  type MapTimeDisplaySettings
} from "../../model/time/mapTimeFormat";

export type MapTimeFilterControlProps = {
  available: MapTimeExtent;
  defaultRange: MapTimeExtent;
  filter: MapTimeExtent | null;
  settings: MapTimeDisplaySettings;
  onFilterChange: (filter: MapTimeExtent | null) => void;
  onInteractionStart: () => void;
};

export function MapTimeFilterControl({
  available,
  defaultRange,
  filter,
  settings,
  onFilterChange,
  onInteractionStart
}: MapTimeFilterControlProps) {
  const i18n = useI18n();
  const [open, setOpen] = useState(false);
  const [startValue, setStartValue] = useState("");
  const [endValue, setEndValue] = useState("");
  const [invalid, setInvalid] = useState(false);
  const editableRange = filter ?? defaultRange;

  useEffect(() => {
    if (open) return;
    setStartValue(mapTimestampInputValue(editableRange.start, settings.timeZone));
    setEndValue(mapTimestampInputValue(editableRange.end, settings.timeZone));
    setInvalid(false);
  }, [editableRange.end, editableRange.start, open, settings.timeZone]);

  function toggle() {
    setOpen((current) => {
      if (!current) {
        setStartValue(mapTimestampInputValue(editableRange.start, settings.timeZone));
        setEndValue(mapTimestampInputValue(editableRange.end, settings.timeZone));
        setInvalid(false);
      }
      return !current;
    });
  }

  function applyFilter() {
    const next = mapTimeExtentFromInputValues(
      startValue,
      endValue,
      available,
      settings.timeZone
    );
    if (!next) {
      setInvalid(true);
      return;
    }
    onInteractionStart();
    onFilterChange(next);
    setInvalid(false);
    setOpen(false);
  }

  const content = (
    <div
      aria-label={i18n.t("map.timeFilter")}
      className="map-application__time-range-popover"
      role="group"
    >
      <label>
        <span>{i18n.t("map.timeRangeStart")}</span>
        <input
          aria-label={i18n.t("map.timeRangeStart")}
          max={mapTimestampInputValue(available.end, settings.timeZone)}
          min={mapTimestampInputValue(available.start, settings.timeZone)}
          onChange={(event) => {
            setStartValue(event.currentTarget.value);
            setInvalid(false);
          }}
          step="1"
          type="datetime-local"
          value={startValue}
        />
      </label>
      <label>
        <span>{i18n.t("map.timeRangeEnd")}</span>
        <input
          aria-label={i18n.t("map.timeRangeEnd")}
          max={mapTimestampInputValue(available.end, settings.timeZone)}
          min={mapTimestampInputValue(available.start, settings.timeZone)}
          onChange={(event) => {
            setEndValue(event.currentTarget.value);
            setInvalid(false);
          }}
          step="1"
          type="datetime-local"
          value={endValue}
        />
      </label>
      {invalid ? (
        <span className="map-application__time-range-error" role="alert">
          {i18n.t("map.invalidTimeRange")}
        </span>
      ) : null}
      <div>
        {filter ? (
          <Button
            minimal
            onClick={() => {
              onInteractionStart();
              onFilterChange(null);
              setOpen(false);
            }}
            small
            text={i18n.t("map.clearTimeFilter")}
          />
        ) : null}
        <Button
          minimal
          onClick={() => setOpen(false)}
          small
          text={i18n.t("map.cancelTimeRange")}
        />
        <Button
          intent="primary"
          onClick={applyFilter}
          small
          text={i18n.t("map.applyTimeRange")}
        />
      </div>
    </div>
  );

  return (
    <Popover content={content} isOpen={open} placement="bottom-start">
      <Button
        active={filter !== null}
        aria-label={i18n.t("map.timeFilter")}
        icon="filter"
        minimal
        onClick={toggle}
        rightIcon="caret-down"
        small
        text={filter
          ? formatMapTimeRange(filter, i18n.locale, settings)
          : i18n.t("map.timeFilter")}
      />
    </Popover>
  );
}
