import type {
  WorkshopMapDrawShape,
  WorkshopMapDrawingConfiguration,
  WorkshopMapLinearMeasurement,
  WorkshopMapShapeOutputType
} from "#shared/workshop";
import { Checkbox, FormGroup, HTMLSelect, InputGroup, NumericInput, Switch } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";

export function WorkshopMapDrawingConfigurationEditor({
  value,
  onChange
}: {
  value: WorkshopMapDrawingConfiguration | undefined;
  onChange: (value: WorkshopMapDrawingConfiguration) => void;
}) {
  const i18n = useI18n();
  const configuration = value ?? { enabled: false };
  const patch = (updates: Partial<WorkshopMapDrawingConfiguration>) => onChange({
    ...configuration,
    ...updates
  });
  const shapes = configuration.shapes ?? DEFAULT_SHAPES;
  return <>
    <Switch checked={configuration.enabled === true} label={i18n.t("workshop.map.drawing.enableToolbar")} onChange={(event) => patch({ enabled: event.currentTarget.checked })} />
    {configuration.enabled ? <>
      <FormGroup label={i18n.t("workshop.map.drawing.availableTools")}>
        <div className="workshop-canonical__map-tooltip-properties">
          {DEFAULT_SHAPES.map((shape) => <Checkbox
            checked={shapes.includes(shape)}
            key={shape}
            label={i18n.t(`workshop.map.drawShape.${shape}`)}
            onChange={(event) => patch({
              shapes: event.currentTarget.checked
                ? [...new Set([...shapes, shape])]
                : shapes.filter((candidate) => candidate !== shape)
            })}
          />)}
        </div>
      </FormGroup>
      <div className="workshop-canonical__map-style-range">
        <FormGroup label={i18n.t("workshop.map.drawing.shapeColor")}>
          <InputGroup type="color" value={configuration.color ?? "#2d72d2"} onChange={(event) => patch({ color: event.currentTarget.value })} />
        </FormGroup>
        <FormGroup label={i18n.t("workshop.map.drawing.shapeOpacity")}>
          <NumericInput fill max={1} min={0} minorStepSize={0.05} stepSize={0.1} value={configuration.opacity ?? 0.35} onValueChange={(opacity) => Number.isFinite(opacity) && patch({ opacity: Math.max(0, Math.min(1, opacity)) })} />
        </FormGroup>
      </div>
      <FormGroup label={i18n.t("workshop.map.drawing.outputType")}>
        <HTMLSelect fill value={configuration.outputType ?? "geojson_feature"} onChange={(event) => patch({
          outputType: event.currentTarget.value as WorkshopMapShapeOutputType
        })}>
          <option value="geojson_feature">{i18n.t("workshop.map.drawing.geoJsonFeature")}</option>
          <option value="geojson_geometry_collection">{i18n.t("workshop.map.drawing.geoJsonGeometryCollection")}</option>
        </HTMLSelect>
      </FormGroup>
      <Switch checked={configuration.singleDrawMode === true} label={i18n.t("workshop.map.drawing.singleDrawMode")} onChange={(event) => patch({ singleDrawMode: event.currentTarget.checked })} />
      <Switch checked={configuration.clearShapesAfterOperation === true} label={i18n.t("workshop.map.drawing.clearAfterOperation")} onChange={(event) => patch({ clearShapesAfterOperation: event.currentTarget.checked })} />
      <Switch checked={configuration.splitOnAntimeridian === true} label={i18n.t("workshop.map.drawing.splitAntimeridian")} onChange={(event) => patch({ splitOnAntimeridian: event.currentTarget.checked })} />
      <Switch checked={configuration.shapeBasedSelectionEnabled === true} label={i18n.t("workshop.map.drawing.shapeSelection")} onChange={(event) => patch({ shapeBasedSelectionEnabled: event.currentTarget.checked })} />
      <Switch checked={configuration.geospatialObjectSearchEnabled === true} label={i18n.t("workshop.map.drawing.geospatialSearch")} onChange={(event) => patch({ geospatialObjectSearchEnabled: event.currentTarget.checked })} />
      <Switch checked={configuration.trackSearchEnabled === true} label={i18n.t("workshop.map.drawing.trackSearch")} onChange={(event) => patch({ trackSearchEnabled: event.currentTarget.checked })} />
      <Switch checked={configuration.trackBreadcrumbFilterEnabled === true} label={i18n.t("workshop.map.drawing.breadcrumbFiltering")} onChange={(event) => patch({ trackBreadcrumbFilterEnabled: event.currentTarget.checked })} />
      <Switch checked={configuration.shapeEditingEnabled === true} label={i18n.t("workshop.map.drawing.shapeEditing")} onChange={(event) => patch({ shapeEditingEnabled: event.currentTarget.checked })} />
      <Switch checked={configuration.measurements?.enabled === true} label={i18n.t("workshop.map.drawing.measurements")} onChange={(event) => patch({ measurements: {
        ...configuration.measurements,
        enabled: event.currentTarget.checked
      } })} />
      {configuration.measurements?.enabled ? <div className="workshop-canonical__map-display-fields">
        <MeasurementSelect label={i18n.t("workshop.map.drawing.lineMeasurements")} value={configuration.measurements.line ?? "none"} onChange={(line) => patch({ measurements: { ...configuration.measurements, enabled: true, line } })} />
        <MeasurementSelect label={i18n.t("workshop.map.drawing.polygonPerimeter")} value={configuration.measurements.polygonPerimeter ?? "none"} onChange={(polygonPerimeter) => patch({ measurements: { ...configuration.measurements, enabled: true, polygonPerimeter } })} />
        <Switch checked={configuration.measurements.polygonArea === true} label={i18n.t("workshop.map.drawing.showPolygonArea")} onChange={(event) => patch({ measurements: { ...configuration.measurements, enabled: true, polygonArea: event.currentTarget.checked } })} />
      </div> : null}
    </> : null}
  </>;
}

function MeasurementSelect({ label, value, onChange }: { label: string; value: WorkshopMapLinearMeasurement; onChange: (value: WorkshopMapLinearMeasurement) => void }) {
  const i18n = useI18n();
  return <FormGroup label={label}><HTMLSelect fill value={value} onChange={(event) => onChange(event.currentTarget.value as WorkshopMapLinearMeasurement)}>
    <option value="none">{i18n.t("workshop.map.drawing.measurementNone")}</option>
    <option value="segments">{i18n.t("workshop.map.drawing.individualSegments")}</option>
    <option value="total">{i18n.t("workshop.map.drawing.total")}</option>
  </HTMLSelect></FormGroup>;
}

const DEFAULT_SHAPES: WorkshopMapDrawShape[] = ["point", "line", "polygon", "rectangle", "circle"];
