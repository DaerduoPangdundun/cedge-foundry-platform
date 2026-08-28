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

export type MapTimeRangeControlProps = {
  available: MapTimeExtent;
  range: MapTimeExtent;
  settings: MapTimeDisplaySettings;
  onInteractionStart: () => void;
  onRangeChange: (range: MapTimeExtent) => void;
};

export function MapTimeRangeControl({
  available,
  range,
  settings,
  onInteractionStart,
  onRangeChange
}: MapTimeRangeControlProps) {
  const i18n = useI18n();
  const [open, setOpen] = useState(false);
  const [startValue, setStartValue] = useState(mapTimestampInputValue(
    range.start,
    settings.timeZone
  ));
  const [endValue, setEndValue] = useState(mapTimestampInputValue(
    range.end,
    settings.timeZone
  ));
  const [invalid, setInvalid] = useState(false);

  useEffect(() => {
    if (open) return;
    setStartValue(mapTimestampInputValue(range.start, settings.timeZone));
    setEndValue(mapTimestampInputValue(range.end, settings.timeZone));
    setInvalid(false);
  }, [open, range.end, range.start, settings.timeZone]);

  function toggle() {
    setOpen((current) => {
      if (!current) {
        setStartValue(mapTimestampInputValue(range.start, settings.timeZone));
        setEndValue(mapTimestampInputValue(range.end, settings.timeZone));
        setInvalid(false);
      }
      return !current;
    });
  }

  function applyRange() {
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
    onRangeChange(next);
    setInvalid(false);
    setOpen(false);
  }

  const content = (
    <div
      aria-label={i18n.t("map.timeRange")}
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
        <Button
          minimal
          onClick={() => setOpen(false)}
          small
          text={i18n.t("map.cancelTimeRange")}
        />
        <Button
          intent="primary"
          onClick={applyRange}
          small
          text={i18n.t("map.applyTimeRange")}
        />
      </div>
    </div>
  );

  return (
    <Popover content={content} isOpen={open} placement="bottom-end">
      <Button
        aria-label={i18n.t("map.timeRange")}
        icon="calendar"
        minimal
        onClick={toggle}
        rightIcon="caret-down"
        small
        text={formatMapTimeRange(range, i18n.locale, settings)}
      />
    </Popover>
  );
}
