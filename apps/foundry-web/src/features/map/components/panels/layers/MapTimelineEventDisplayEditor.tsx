import { Button, HTMLSelect, Icon, Switch } from "@blueprintjs/core";
import {
  ontologyPropertyTypeIsNumeric,
  ontologyPropertyTypeIsTemporal
} from "#shared/ontology";
import { useState } from "react";
import { useI18n } from "../../../../../i18n/context";
import { propertyDisplayName } from "../../../../../shared/foundry-model";
import type { MapResolvedTimelineEventDisplay } from "../../../model/displays/mapDisplays";
import type { MapLayerState, MapTimelineEventDisplay } from "../../../model/shared/mapTypes";
import {
  mapPropertyDomainKey,
  type MapPropertyDomainResolver,
  type MapPropertyDomains
} from "../../../runtime/hooks/useMapPropertyDomains";

export type MapTimelineEventDisplayEditorProps = {
  display: MapResolvedTimelineEventDisplay;
  layer: MapLayerState;
  propertyDomains: MapPropertyDomains;
  propertyDomainResolver: MapPropertyDomainResolver;
  propertyDomainsLoading: boolean;
  onChange: (patch: Partial<MapTimelineEventDisplay>) => void;
  onRemove: () => void;
  removable: boolean;
};

export function MapTimelineEventDisplayEditor({
  display,
  layer,
  propertyDomains,
  propertyDomainResolver,
  propertyDomainsLoading,
  onChange,
  onRemove,
  removable
}: MapTimelineEventDisplayEditorProps) {
  const i18n = useI18n();
  const timeProperties = (layer.objectType.properties ?? []).filter(
    (property) => ontologyPropertyTypeIsTemporal(property.type)
  );
  const firstPropertyId = timeProperties[0]?.id ?? "";
  const secondPropertyId = timeProperties[1]?.id ?? firstPropertyId;
  const color = display.color ?? { mode: "fixed" };
  const firstColorPropertyId = layer.objectType.properties?.[0]?.id ?? "";
  const numericProperties = (layer.objectType.properties ?? []).filter(
    (property) => ontologyPropertyTypeIsNumeric(property.type)
  );
  const firstNumericPropertyId = numericProperties[0]?.id ?? "";
  const [domainError, setDomainError] = useState(false);

  async function continuousColor(propertyId: string) {
    if (!propertyId) return;
    setDomainError(false);
    try {
      const domain = propertyDomains[mapPropertyDomainKey(layer.id, propertyId)]
        ?? await propertyDomainResolver(layer.id, propertyId);
      if (!domain) {
        setDomainError(true);
        return;
      }
      const [min, max] = domain;
      onChange({
        color: {
          mode: "continuous",
          propertyId,
          min,
          max,
          startColor: color.mode === "continuous" ? color.startColor : layer.color,
          endColor: color.mode === "continuous" ? color.endColor : "#f29d49"
        }
      });
    } catch {
      setDomainError(true);
    }
  }
  return (
    <section className="map-application__display-editor">
      <header>
        <Icon icon="timeline-events" />
        <span>
          <strong>{i18n.t("map.display.timeline-event")}</strong>
          <small>{display.id}</small>
        </span>
        <Switch
          aria-label={i18n.t("map.toggleDisplay")}
          checked={display.visible}
          onChange={(event) => onChange({
            visible: (event.currentTarget as HTMLInputElement).checked
          })}
        />
        <Button
          aria-label={i18n.t("map.removeDisplay")}
          disabled={!removable}
          icon="trash"
          minimal
          onClick={onRemove}
          small
        />
      </header>
      <label className="map-application__display-field">
        <span>{i18n.t("map.timelineShape")}</span>
        <HTMLSelect
          fill
          onChange={(event) => {
            const shape = event.currentTarget.value;
            if (shape === "bar") {
              onChange({
                shape,
                startPropertyId: display.shape === "diamond"
                  ? display.timePropertyId
                  : display.startPropertyId,
                endPropertyId: display.shape === "bar"
                  ? display.endPropertyId
                  : secondPropertyId
              });
              return;
            }
            onChange({
              shape: "diamond",
              timePropertyId: display.shape === "bar"
                ? display.startPropertyId
                : display.timePropertyId
            });
          }}
          value={display.shape}
        >
          <option value="diamond">{i18n.t("map.timelineShapeDiamond")}</option>
          <option value="bar">{i18n.t("map.timelineShapeBar")}</option>
        </HTMLSelect>
      </label>
      {display.shape === "diamond" ? (
        <label className="map-application__display-field">
          <span>{i18n.t("map.timelineTimeProperty")}</span>
          <HTMLSelect
            fill
            onChange={(event) => onChange({ timePropertyId: event.currentTarget.value })}
            value={display.timePropertyId}
          >
            {timeProperties.map((property) => (
              <option key={property.id} value={property.id}>
                {propertyDisplayName(property, i18n)}
              </option>
            ))}
          </HTMLSelect>
        </label>
      ) : (
        <>
          <label className="map-application__display-field">
            <span>{i18n.t("map.timelineStartProperty")}</span>
            <HTMLSelect
              fill
              onChange={(event) => onChange({ startPropertyId: event.currentTarget.value })}
              value={display.startPropertyId || firstPropertyId}
            >
              {timeProperties.map((property) => (
                <option key={property.id} value={property.id}>
                  {propertyDisplayName(property, i18n)}
                </option>
              ))}
            </HTMLSelect>
          </label>
          <label className="map-application__display-field">
            <span>{i18n.t("map.timelineEndProperty")}</span>
            <HTMLSelect
              fill
              onChange={(event) => onChange({ endPropertyId: event.currentTarget.value })}
              value={display.endPropertyId || secondPropertyId}
            >
              {timeProperties.map((property) => (
                <option key={property.id} value={property.id}>
                  {propertyDisplayName(property, i18n)}
                </option>
              ))}
            </HTMLSelect>
          </label>
        </>
      )}
      <label className="map-application__display-field">
        <span>{i18n.t("map.colorMode")}</span>
        <HTMLSelect
          fill
          onChange={(event) => {
            const mode = event.currentTarget.value;
            if (mode === "continuous") {
              void continuousColor(firstNumericPropertyId);
              return;
            }
            setDomainError(false);
            onChange({
              color: mode === "categorical" && firstColorPropertyId
                ? { mode: "categorical", propertyId: firstColorPropertyId }
                : { mode: "fixed" }
            });
          }}
          value={color.mode}
        >
          <option value="fixed">{i18n.t("map.fixedColor")}</option>
          <option disabled={!firstColorPropertyId} value="categorical">
            {i18n.t("map.categoricalColor")}
          </option>
          <option disabled={!firstNumericPropertyId} value="continuous">
            {i18n.t("map.continuousColor")}
          </option>
        </HTMLSelect>
      </label>
      {color.mode === "categorical" ? (
        <label className="map-application__display-field">
          <span>{i18n.t("map.colorProperty")}</span>
          <HTMLSelect
            fill
            onChange={(event) => onChange({
              color: { ...color, propertyId: event.currentTarget.value }
            })}
            value={color.propertyId}
          >
            {(layer.objectType.properties ?? []).map((property) => (
              <option key={property.id} value={property.id}>
                {propertyDisplayName(property, i18n)}
              </option>
            ))}
          </HTMLSelect>
        </label>
      ) : null}
      {color.mode === "continuous" ? (
        <>
          <label className="map-application__display-field">
            <span>{i18n.t("map.colorProperty")}</span>
            <HTMLSelect
              fill
              onChange={(event) => void continuousColor(event.currentTarget.value)}
              value={color.propertyId}
            >
              {numericProperties.map((property) => (
                <option key={property.id} value={property.id}>
                  {propertyDisplayName(property, i18n)}
                </option>
              ))}
            </HTMLSelect>
          </label>
          <div className="map-application__continuous-color-inputs">
            <label>
              <span>{i18n.t("map.inputMinimum")}</span>
              <input
                aria-label={i18n.t("map.inputMinimum")}
                onChange={(event) => {
                  const min = Number(event.currentTarget.value);
                  if (Number.isFinite(min) && min < color.max) {
                    onChange({ color: { ...color, min } });
                  }
                }}
                type="number"
                value={color.min}
              />
            </label>
            <label>
              <span>{i18n.t("map.inputMaximum")}</span>
              <input
                aria-label={i18n.t("map.inputMaximum")}
                onChange={(event) => {
                  const max = Number(event.currentTarget.value);
                  if (Number.isFinite(max) && max > color.min) {
                    onChange({ color: { ...color, max } });
                  }
                }}
                type="number"
                value={color.max}
              />
            </label>
            <input
              aria-label={i18n.t("map.startColor")}
              onChange={(event) => onChange({
                color: { ...color, startColor: event.currentTarget.value }
              })}
              type="color"
              value={color.startColor}
            />
            <input
              aria-label={i18n.t("map.endColor")}
              onChange={(event) => onChange({
                color: { ...color, endColor: event.currentTarget.value }
              })}
              type="color"
              value={color.endColor}
            />
          </div>
        </>
      ) : null}
      {propertyDomainsLoading && color.mode === "continuous" ? (
        <p className="map-application__display-help">{i18n.t("common.loading")}</p>
      ) : null}
      {domainError ? (
        <p className="map-application__time-range-error" role="alert">
          {i18n.t("map.timelineColorDomainUnavailable")}
        </p>
      ) : null}
      <p className="map-application__display-help">
        {i18n.t("map.timelineEventConfigurationDescription")}
      </p>
    </section>
  );
}
