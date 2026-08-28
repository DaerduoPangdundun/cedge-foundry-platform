import type {
  WorkshopMapDrawShape,
  WorkshopMapDrawingConfiguration,
  WorkshopMapLinearMeasurement,
  WorkshopMapShapeOutputType
} from "#shared/workshop";
import { Checkbox, FormGroup, HTMLSelect, InputGroup, NumericInput, Switch } from "@blueprintjs/core";

export function WorkshopMapDrawingConfigurationEditor({
  value,
  onChange
}: {
  value: WorkshopMapDrawingConfiguration | undefined;
  onChange: (value: WorkshopMapDrawingConfiguration) => void;
}) {
  const configuration = value ?? { enabled: false };
  const patch = (updates: Partial<WorkshopMapDrawingConfiguration>) => onChange({
    ...configuration,
    ...updates
  });
  const shapes = configuration.shapes ?? DEFAULT_SHAPES;
  return <>
    <Switch checked={configuration.enabled === true} label="Enable drawing toolbar" onChange={(event) => patch({ enabled: event.currentTarget.checked })} />
    {configuration.enabled ? <>
      <FormGroup label="Available draw tools">
        <div className="workshop-canonical__map-tooltip-properties">
          {DEFAULT_SHAPES.map((shape) => <Checkbox
            checked={shapes.includes(shape)}
            key={shape}
            label={shape}
            onChange={(event) => patch({
              shapes: event.currentTarget.checked
                ? [...new Set([...shapes, shape])]
                : shapes.filter((candidate) => candidate !== shape)
            })}
          />)}
        </div>
      </FormGroup>
      <div className="workshop-canonical__map-style-range">
        <FormGroup label="Drawn shape color">
          <InputGroup type="color" value={configuration.color ?? "#2d72d2"} onChange={(event) => patch({ color: event.currentTarget.value })} />
        </FormGroup>
        <FormGroup label="Drawn shape opacity">
          <NumericInput fill max={1} min={0} minorStepSize={0.05} stepSize={0.1} value={configuration.opacity ?? 0.35} onValueChange={(opacity) => Number.isFinite(opacity) && patch({ opacity: Math.max(0, Math.min(1, opacity)) })} />
        </FormGroup>
      </div>
      <FormGroup label="Shape output type">
        <HTMLSelect fill value={configuration.outputType ?? "geojson_feature"} onChange={(event) => patch({
          outputType: event.currentTarget.value as WorkshopMapShapeOutputType
        })}>
          <option value="geojson_feature">GeoJSON feature</option>
          <option value="geojson_geometry_collection">GeoJSON geometry collection</option>
        </HTMLSelect>
      </FormGroup>
      <Switch checked={configuration.singleDrawMode === true} label="Enable single draw mode" onChange={(event) => patch({ singleDrawMode: event.currentTarget.checked })} />
      <Switch checked={configuration.clearShapesAfterOperation === true} label="Clear shapes after operation" onChange={(event) => patch({ clearShapesAfterOperation: event.currentTarget.checked })} />
      <Switch checked={configuration.splitOnAntimeridian === true} label="Split shapes on the antimeridian" onChange={(event) => patch({ splitOnAntimeridian: event.currentTarget.checked })} />
      <Switch checked={configuration.shapeBasedSelectionEnabled === true} label="Enable shape-based selection" onChange={(event) => patch({ shapeBasedSelectionEnabled: event.currentTarget.checked })} />
      <Switch checked={configuration.geospatialObjectSearchEnabled === true} label="Enable geospatial object search" onChange={(event) => patch({ geospatialObjectSearchEnabled: event.currentTarget.checked })} />
      <Switch checked={configuration.trackSearchEnabled === true} label="Enable shape-based track search" onChange={(event) => patch({ trackSearchEnabled: event.currentTarget.checked })} />
      <Switch checked={configuration.trackBreadcrumbFilterEnabled === true} label="Enable breadcrumb filtering" onChange={(event) => patch({ trackBreadcrumbFilterEnabled: event.currentTarget.checked })} />
      <Switch checked={configuration.shapeEditingEnabled === true} label="Enable shape editing" onChange={(event) => patch({ shapeEditingEnabled: event.currentTarget.checked })} />
      <Switch checked={configuration.measurements?.enabled === true} label="Enable measurements" onChange={(event) => patch({ measurements: {
        ...configuration.measurements,
        enabled: event.currentTarget.checked
      } })} />
      {configuration.measurements?.enabled ? <div className="workshop-canonical__map-display-fields">
        <MeasurementSelect label="Line measurements" value={configuration.measurements.line ?? "none"} onChange={(line) => patch({ measurements: { ...configuration.measurements, enabled: true, line } })} />
        <MeasurementSelect label="Polygon perimeter" value={configuration.measurements.polygonPerimeter ?? "none"} onChange={(polygonPerimeter) => patch({ measurements: { ...configuration.measurements, enabled: true, polygonPerimeter } })} />
        <Switch checked={configuration.measurements.polygonArea === true} label="Show polygon area" onChange={(event) => patch({ measurements: { ...configuration.measurements, enabled: true, polygonArea: event.currentTarget.checked } })} />
      </div> : null}
    </> : null}
  </>;
}

function MeasurementSelect({ label, value, onChange }: { label: string; value: WorkshopMapLinearMeasurement; onChange: (value: WorkshopMapLinearMeasurement) => void }) {
  return <FormGroup label={label}><HTMLSelect fill value={value} onChange={(event) => onChange(event.currentTarget.value as WorkshopMapLinearMeasurement)}>
    <option value="none">None</option>
    <option value="segments">Individual segments</option>
    <option value="total">Total</option>
  </HTMLSelect></FormGroup>;
}

const DEFAULT_SHAPES: WorkshopMapDrawShape[] = ["point", "line", "polygon", "rectangle", "circle"];
