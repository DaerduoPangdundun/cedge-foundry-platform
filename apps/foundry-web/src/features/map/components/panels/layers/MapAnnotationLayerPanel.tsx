import {
  Button,
  HTMLSelect,
  NumericInput,
  Switch
} from "@blueprintjs/core";
import { useI18n } from "../../../../../i18n/context";
import type {
  MapAnnotationLayer,
  MapAnnotationShape,
  MapAnnotationStyle
} from "../../../model/annotations/mapAnnotations";
import "./MapAnnotationLayerPanel.css";

export function MapAnnotationLayerPanel({
  layers,
  onEdit,
  onStyleChange
}: {
  layers: readonly MapAnnotationLayer[];
  onEdit: (shape: MapAnnotationShape) => void;
  onStyleChange: (shape: MapAnnotationShape, patch: Partial<MapAnnotationStyle>) => void;
}) {
  const i18n = useI18n();
  if (!layers.length) return null;
  return (
    <section className="map-application__annotation-layers">
      {layers.map((layer) => (
        <article key={layer.shape}>
          <input
            aria-label={i18n.t("map.annotationColor")}
            className="map-application__layer-color"
            onChange={(event) => onStyleChange(layer.shape, {
              color: event.currentTarget.value
            })}
            type="color"
            value={layer.style.color}
          />
          <span>
            <strong>{i18n.t(`map.annotation.${layer.shape}`)}</strong>
            <small>{i18n.t("map.annotationCount", { count: layer.count })}</small>
          </span>
          <Button
            aria-label={i18n.t("map.layerStyle")}
            icon="style"
            minimal
            onClick={() => onEdit(layer.shape)}
            small
          />
          <Button
            aria-label={i18n.t("map.toggleLayer")}
            icon={layer.style.visible ? "eye-open" : "eye-off"}
            minimal
            onClick={() => onStyleChange(layer.shape, {
              visible: !layer.style.visible
            })}
            small
          />
        </article>
      ))}
    </section>
  );
}

export function MapAnnotationLayerStylePanel({
  layer,
  onBack,
  onStyleChange
}: {
  layer: MapAnnotationLayer;
  onBack: () => void;
  onStyleChange: (patch: Partial<MapAnnotationStyle>) => void;
}) {
  const i18n = useI18n();
  const { shape, style } = layer;
  return (
    <section className="map-application__annotation-layer-style">
      <header>
        <Button
          aria-label={i18n.t("map.backToLayers")}
          icon="arrow-left"
          minimal
          onClick={onBack}
          small
        />
        <span>
          <strong>{i18n.t(`map.annotation.${shape}`)}</strong>
          <small>{i18n.t("map.annotationLayerStyle")}</small>
        </span>
        <Switch
          checked={style.visible}
          label={i18n.t("map.visible")}
          onChange={(event) => onStyleChange({ visible: event.currentTarget.checked })}
        />
      </header>
      <label>
        <span>{i18n.t("map.annotationColor")}</span>
        <input
          onChange={(event) => onStyleChange({ color: event.currentTarget.value })}
          type="color"
          value={style.color}
        />
      </label>
      {shape === "text" ? (
        <>
          <label>
            <span>{i18n.t("map.annotationTextSize")}</span>
            <NumericInput
              max={72}
              min={8}
              onValueChange={(value) => onStyleChange({ textSize: value })}
              value={style.textSize}
            />
          </label>
          <label>
            <span>{i18n.t("map.annotationTextValue")}</span>
            <HTMLSelect
              fill
              onChange={(event) => onStyleChange({
                textValue: event.currentTarget.value === "title-and-notes"
                  ? "title-and-notes"
                  : "title"
              })}
              value={style.textValue}
            >
              <option value="title">{i18n.t("map.annotationTitleOnly")}</option>
              <option value="title-and-notes">{i18n.t("map.annotationTitleAndNotes")}</option>
            </HTMLSelect>
          </label>
          <label>
            <span>{i18n.t("map.annotationTextOutlineColor")}</span>
            <input
              onChange={(event) => onStyleChange({
                textOutlineColor: event.currentTarget.value
              })}
              type="color"
              value={style.textOutlineColor}
            />
          </label>
          <Switch
            checked={style.showLocationDot}
            label={i18n.t("map.annotationLocationDot")}
            onChange={(event) => onStyleChange({
              showLocationDot: event.currentTarget.checked
            })}
          />
        </>
      ) : (
        <>
          {shape !== "line" ? (
            <>
              <Switch
                checked={style.fillPolygons}
                label={i18n.t("map.annotationFillPolygons")}
                onChange={(event) => onStyleChange({
                  fillPolygons: event.currentTarget.checked
                })}
              />
              <label>
                <span>{i18n.t("map.annotationFillOpacity")}</span>
                <NumericInput
                  disabled={!style.fillPolygons}
                  max={1}
                  min={0}
                  minorStepSize={0.05}
                  onValueChange={(value) => onStyleChange({ fillOpacity: value })}
                  stepSize={0.1}
                  value={style.fillOpacity}
                />
              </label>
            </>
          ) : null}
          <label>
            <span>{i18n.t("map.annotationLineWidth")}</span>
            <NumericInput
              max={20}
              min={1}
              onValueChange={(value) => onStyleChange({ lineWidth: value })}
              value={style.lineWidth}
            />
          </label>
          <label>
            <span>{i18n.t("map.annotationLineStyle")}</span>
            <HTMLSelect
              fill
              onChange={(event) => onStyleChange({
                lineDash: event.currentTarget.value === "dashed" ? "dashed" : "solid"
              })}
              value={style.lineDash}
            >
              <option value="solid">{i18n.t("map.annotationSolid")}</option>
              <option value="dashed">{i18n.t("map.annotationDashed")}</option>
            </HTMLSelect>
          </label>
          <strong>{i18n.t("map.annotationMeasurements")}</strong>
          {shape === "line" ? (
            <label>
              <span>{i18n.t("map.annotationLineLength")}</span>
              <HTMLSelect
                fill
                onChange={(event) => onStyleChange({
                  lineMeasurement: event.currentTarget.value === "segments"
                    ? "segments"
                    : event.currentTarget.value === "total" ? "total" : "none"
                })}
                value={style.lineMeasurement}
              >
                <option value="none">{i18n.t("map.annotationNoMeasurement")}</option>
                <option value="segments">{i18n.t("map.annotationPerSegment")}</option>
                <option value="total">{i18n.t("map.annotationTotal")}</option>
              </HTMLSelect>
            </label>
          ) : (
            <>
              <label>
                <span>{i18n.t("map.annotationPolygonPerimeter")}</span>
                <HTMLSelect
                  fill
                  onChange={(event) => onStyleChange({
                    polygonPerimeterMeasurement: event.currentTarget.value === "segments"
                      ? "segments"
                      : event.currentTarget.value === "total" ? "total" : "none"
                  })}
                  value={style.polygonPerimeterMeasurement}
                >
                  <option value="none">{i18n.t("map.annotationNoMeasurement")}</option>
                  {shape !== "circle" ? (
                    <option value="segments">{i18n.t("map.annotationPerSegment")}</option>
                  ) : null}
                  <option value="total">{i18n.t("map.annotationTotal")}</option>
                </HTMLSelect>
              </label>
              <Switch
                checked={style.polygonAreaMeasurement}
                label={i18n.t("map.annotationPolygonArea")}
                onChange={(event) => onStyleChange({
                  polygonAreaMeasurement: event.currentTarget.checked
                })}
              />
            </>
          )}
        </>
      )}
      <Switch
        checked={style.showTooltips}
        label={i18n.t("map.annotationShowTooltips")}
        onChange={(event) => onStyleChange({
          showTooltips: event.currentTarget.checked
        })}
      />
    </section>
  );
}
