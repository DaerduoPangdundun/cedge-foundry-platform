import {
  type WorkshopMapGeometryDisplay,
  type WorkshopMapGeometryKind,
  type WorkshopMapLineStrokeStyle,
  type WorkshopVariable
} from "#shared/workshop";
import {
  Button,
  ButtonGroup,
  Card,
  FormGroup,
  HTMLSelect,
  InputGroup,
  NumericInput,
  Switch
} from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";
import type { ObjectType } from "../../../../shared/types";
import type { MapFunctionStyleCandidate } from "../../../map/model/functions/mapFunctionStyle";
import type { MapRelatedLink } from "../../../map/model/data/mapData";
import { WorkshopMapChoroplethConfiguration } from "./WorkshopMapChoroplethConfiguration";
import {
  defaultWorkshopMapLabel,
  WorkshopMapLabelConfiguration
} from "./WorkshopMapLabelConfiguration";
import { WorkshopMapPointDisplayConfiguration } from "./WorkshopMapPointDisplayConfiguration";
import { WorkshopMapPointGeometryConfiguration } from "./WorkshopMapPointGeometryConfiguration";
import { WorkshopMapTrackConfiguration } from "./WorkshopMapTrackConfiguration";
import { WorkshopMapLineWidthConfiguration } from "./WorkshopMapLineWidthConfiguration";
import { WorkshopMapLoadingMethodConfiguration } from "./WorkshopMapLoadingMethodConfiguration";
import {
  MapBindingSelect,
  MapPropertySelect,
  mapH3BindingOptions,
  mapPointBindingOptions,
  mapShapeBindingOptions,
  mapTrackBindingOptions
} from "./WorkshopMapConfigurationControls";
export function WorkshopMapGeometryDisplayEditor({
  display,
  index,
  objectType,
  objectTypes,
  relatedLinks,
  customTooltipEnabled,
  timeOpacityEnabled,
  variables,
  functionCandidates,
  removable,
  onChange,
  onMove,
  onRemove
}: {
  display: WorkshopMapGeometryDisplay;
  index: number;
  objectType?: ObjectType;
  objectTypes: readonly ObjectType[];
  relatedLinks: readonly MapRelatedLink[];
  customTooltipEnabled: boolean;
  timeOpacityEnabled: boolean;
  variables: readonly WorkshopVariable[];
  functionCandidates: readonly MapFunctionStyleCandidate[];
  removable: boolean;
  onChange: (updates: Partial<WorkshopMapGeometryDisplay>) => void;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
}) {
  const i18n = useI18n();
  const pointBindings = mapPointBindingOptions(objectType);
  const shapeBindings = mapShapeBindingOptions(objectType);
  const trackBindings = mapTrackBindingOptions(objectType);
  const h3Bindings = mapH3BindingOptions(objectType);
  const regionTypes = objectTypes.filter((candidate) => (
    (candidate.properties ?? []).length > 0
    && (candidate.spatial?.shapeBindings ?? []).length > 0
  ));
  return <Card className="workshop-canonical__map-display" compact>
    <div className="workshop-canonical__map-display-header">
      <strong>{displayLabel(display.kind, i18n)}</strong>
      <ButtonGroup minimal>
        <Button aria-label={i18n.t("workshop.map.geometryDisplay.moveUp")} disabled={index === 0} icon="arrow-up" onClick={() => onMove(-1)} />
        <Button aria-label={i18n.t("workshop.map.geometryDisplay.moveDown")} icon="arrow-down" onClick={() => onMove(1)} />
        <Button aria-label={i18n.t("workshop.map.geometryDisplay.remove")} disabled={!removable} icon="trash" intent="danger" onClick={onRemove} />
      </ButtonGroup>
    </div>
    <div className="workshop-canonical__map-display-toggles">
      <Switch checked={display.visible !== false} label={i18n.t("workshop.map.visible")} onChange={(event) => onChange({ visible: event.currentTarget.checked })} />
      <Switch checked={display.legendVisible !== false} label={i18n.t("workshop.map.showInLegend")} onChange={(event) => onChange({ legendVisible: event.currentTarget.checked })} />
    </div>
    <FormGroup label={i18n.t("workshop.map.geometryDisplay.displayType")}>
      <HTMLSelect
        fill
        value={display.kind}
        onChange={(event) => onChange(defaultDisplayForKind(
          event.currentTarget.value as WorkshopMapGeometryKind,
          objectType,
          objectTypes
        ))}
      >
        <option disabled={!pointBindings.length && !trackBindings.length} value="point">{i18n.t("workshop.map.geometryKind.point")}</option>
        <option disabled={!pointBindings.length && !trackBindings.length} value="heatmap">{i18n.t("map.display.heatmap")}</option>
        <option disabled={pointBindings.length < 2} value="line-segment">{i18n.t("map.display.line-segment")}</option>
        <option disabled={!shapeBindings.length} value="geoshape">{i18n.t("workshop.map.geometryKind.geoshape")}</option>
        <option disabled={!h3Bindings.length} value="h3-hexagon">{i18n.t("map.display.h3-hexagon")}</option>
        <option disabled={!regionTypes.length || !(objectType?.properties ?? []).length} value="choropleth">{i18n.t("map.display.choropleth")}</option>
        <option disabled={!trackBindings.length} value="track-line">{i18n.t("workshop.map.geometryKind.trackLine" as Parameters<typeof i18n.t>[0])}</option>
        <option disabled={!trackBindings.length} value="track-breadcrumb">{i18n.t("workshop.map.geometryKind.trackBreadcrumb" as Parameters<typeof i18n.t>[0])}</option>
      </HTMLSelect>
    </FormGroup>
    {display.kind === "point" || display.kind === "heatmap" ? <WorkshopMapPointGeometryConfiguration
      display={display}
      pointBindings={pointBindings}
      trackBindings={trackBindings}
      onChange={onChange}
    /> : null}
    {display.kind === "geoshape" ? <MapBindingSelect
      label={i18n.t("map.geometrySource")}
      options={shapeBindings}
      value={display.geometrySource?.type === "geoshape" ? display.geometrySource.bindingId : ""}
      onChange={(bindingId) => {
        const binding = objectType?.spatial?.shapeBindings?.find((candidate) => candidate.bindingId === bindingId);
        onChange({
          geometrySource: { type: "geoshape", bindingId },
          geoshapePropertyId: binding?.propertyId
        });
      }}
    /> : null}
    {display.kind === "track-line" || display.kind === "track-breadcrumb" ? <MapBindingSelect
      label={i18n.t("workshop.map.geometryDisplay.trackBinding")}
      options={trackBindings}
      value={display.geometrySource?.type === "track" ? display.geometrySource.bindingId : ""}
      onChange={(bindingId) => onChange({
        geometrySource: { type: "track", bindingId },
        interpolationMode: display.interpolationMode ?? "linear",
        maxTimeGapSeconds: display.maxTimeGapSeconds ?? 3_600,
        loadingMethod: "object"
      })}
    /> : null}
    {(display.kind === "track-line" || display.kind === "track-breadcrumb") ? <WorkshopMapTrackConfiguration display={display} onChange={onChange} /> : null}
    {display.kind === "line-segment" ? <>
      <MapBindingSelect
        label={i18n.t("map.lineSourceBinding")}
        options={pointBindings.map((option) => ({ ...option, disabled: option.id === display.targetBindingId }))}
        value={display.sourceBindingId ?? ""}
        onChange={(sourceBindingId) => onChange({ sourceBindingId, loadingMethod: "object" })}
      />
      <MapBindingSelect
        label={i18n.t("map.lineTargetBinding")}
        options={pointBindings.map((option) => ({ ...option, disabled: option.id === display.sourceBindingId }))}
        value={display.targetBindingId ?? ""}
        onChange={(targetBindingId) => onChange({ targetBindingId, loadingMethod: "object" })}
      />
      <Switch checked={display.arrows === true} label={i18n.t("map.lineArrows")} onChange={(event) => onChange({ arrows: event.currentTarget.checked })} />
    </> : null}
    {display.kind === "h3-hexagon" ? <>
      <MapBindingSelect
        label={i18n.t("map.h3Binding")}
        options={h3Bindings}
        value={display.h3BindingId ?? ""}
        onChange={(h3BindingId) => onChange({ h3BindingId, loadingMethod: "object" })}
      />
      <Switch checked={display.fill !== false} label={i18n.t("map.fillPolygons")} onChange={(event) => onChange({ fill: event.currentTarget.checked })} />
    </> : null}
    {display.kind === "choropleth" ? <WorkshopMapChoroplethConfiguration
      display={display}
      factObjectType={objectType}
      objectTypes={objectTypes}
      onChange={onChange}
    /> : null}
    {display.kind !== "heatmap" && display.kind !== "choropleth" ? <FormGroup label={i18n.t("workshop.map.color")}>
      <InputGroup type="color" value={display.color ?? "#137cbd"} onChange={(event) => onChange({ color: event.currentTarget.value })} />
    </FormGroup> : null}
    {display.kind === "point" ? <WorkshopMapPointDisplayConfiguration
      display={display}
      functionCandidates={functionCandidates}
      objectType={objectType}
      variables={variables}
      onChange={onChange}
    /> : null}
    {display.kind === "point" ? <WorkshopMapLabelConfiguration
      functionCandidates={functionCandidates}
      label={display.label ?? defaultWorkshopMapLabel(display.labelPropertyId)}
      objectType={objectType}
      relatedLinks={relatedLinks}
      onChange={(label) => onChange({ label, labelPropertyId: undefined })}
      variables={variables}
    /> : null}
    {["geoshape", "track-line", "track-breadcrumb"].includes(display.kind) ? <MapPropertySelect
      label={i18n.t("workshop.map.labelProperty")}
      objectType={objectType}
      value={display.labelPropertyId ?? ""}
      onChange={(labelPropertyId) => onChange({ labelPropertyId: labelPropertyId || undefined })}
    /> : null}
    {display.kind === "heatmap" ? <>
      <MapPropertySelect label={i18n.t("map.heatmapWeight")} numericOnly objectType={objectType} value={display.heatmap?.weightPropertyId ?? ""} onChange={(weightPropertyId) => onChange({ heatmap: { ...display.heatmap, weightPropertyId: weightPropertyId || undefined } })} />
      <NumberField label={i18n.t("map.heatmapIntensity")} max={5} min={0.1} step={0.1} value={display.heatmap?.intensity ?? 1} onChange={(intensity) => onChange({ heatmap: { ...display.heatmap, intensity } })} />
      <NumberField label={i18n.t("map.heatmapRadius")} max={100} min={1} value={display.heatmap?.radius ?? 24} onChange={(radius) => onChange({ heatmap: { ...display.heatmap, radius } })} />
    </> : null}
    {display.kind === "line-segment" || display.kind === "geoshape" || display.kind === "h3-hexagon" ? <>
      <WorkshopMapLineWidthConfiguration
        fixedWidth={display.width ?? display.size ?? 2}
        functionCandidates={functionCandidates}
        objectType={objectType}
        onFixedWidthChange={(width) => onChange({ width, size: width })}
        onStyleChange={(widthStyle) => onChange({ widthStyle })}
        style={display.widthStyle}
        variables={variables}
      />
      <FormGroup label={i18n.t("map.strokeStyle")}>
        <HTMLSelect fill value={display.strokeStyle ?? "solid"} onChange={(event) => onChange({ strokeStyle: event.currentTarget.value as WorkshopMapLineStrokeStyle })}>
          <option value="solid">{i18n.t("map.strokeStyle.solid")}</option>
          <option value="dashed">{i18n.t("map.strokeStyle.dashed")}</option>
          <option value="dotted">{i18n.t("map.strokeStyle.dotted")}</option>
        </HTMLSelect>
      </FormGroup>
    </> : null}
    {display.kind === "choropleth" ? <NumberField label={i18n.t("map.lineWidth")} max={20} min={1} value={display.width ?? 1} onChange={(width) => onChange({ width })} /> : null}
    <div className="workshop-canonical__map-zoom-range">
      <NumberField label={i18n.t("workshop.map.geometryDisplay.minimumZoom")} max={24} min={0} value={display.zoom?.min ?? 0} onChange={(min) => onChange({ zoom: { min, max: display.zoom?.max ?? 24 } })} />
      <NumberField label={i18n.t("workshop.map.geometryDisplay.maximumZoom")} max={24} min={0} value={display.zoom?.max ?? 24} onChange={(max) => onChange({ zoom: { min: display.zoom?.min ?? 0, max } })} />
    </div>
    <WorkshopMapLoadingMethodConfiguration
      customTooltipEnabled={customTooltipEnabled}
      display={display}
      timeOpacityEnabled={timeOpacityEnabled}
      onChange={onChange}
    />
  </Card>;
}
function NumberField({ label, max, min, step = 1, value, onChange }: { label: string; max: number; min: number; step?: number; value: number; onChange: (value: number) => void }) {
  return <FormGroup label={label}><NumericInput fill max={max} min={min} stepSize={step} value={value} onValueChange={(next) => Number.isFinite(next) && onChange(Math.max(min, Math.min(max, next)))} /></FormGroup>;
}
export function defaultDisplayForKind(
  kind: WorkshopMapGeometryKind,
  objectType: ObjectType | undefined,
  objectTypes: readonly ObjectType[],
  id = `display-${kind}`
): WorkshopMapGeometryDisplay {
  const point = objectType?.spatial?.pointBindings?.[0];
  const secondPoint = objectType?.spatial?.pointBindings?.[1];
  const shape = objectType?.spatial?.shapeBindings?.[0];
  const track = objectType?.spatial?.trackBindings?.[0];
  const h3 = objectType?.spatial?.h3Bindings?.[0];
  const regionCandidates = objectTypes.filter((candidate) => (
    (candidate.properties ?? []).length > 0
    && (candidate.spatial?.shapeBindings ?? []).length > 0
  ));
  const region = regionCandidates.find((candidate) => candidate.id !== objectType?.id)
    ?? regionCandidates[0];
  const common = { id, kind, visible: true, legendVisible: true, zoom: { min: 0, max: 24 } };
  if (kind === "point" || kind === "heatmap") return {
    ...common,
    geometrySource: point
      ? { type: "geopoint", bindingId: point.bindingId }
      : track ? { type: "track", bindingId: track.bindingId } : undefined,
    ...(!point && track ? { interpolationMode: "linear" as const, maxTimeGapSeconds: 3_600 } : {}),
    ...(kind === "point" ? { color: "#137cbd", size: 18, markerShape: "pin" as const, loadingMethod: "auto" as const } : { heatmap: { intensity: 1, radius: 24 }, loadingMethod: "object" as const })
  };
  if (kind === "geoshape") return { ...common, geometrySource: shape ? { type: "geoshape", bindingId: shape.bindingId } : undefined, geoshapePropertyId: shape?.propertyId, color: "#137cbd", size: 2, loadingMethod: "auto" };
  if (kind === "track-line" || kind === "track-breadcrumb") return {
    ...common,
    geometrySource: track ? { type: "track", bindingId: track.bindingId } : undefined,
    color: "#137cbd",
    size: kind === "track-line" ? 3 : 10,
    interpolationMode: "linear",
    maxTimeGapSeconds: 3_600,
    loadingMethod: "object"
  };
  if (kind === "line-segment") return { ...common, sourceBindingId: point?.bindingId, targetBindingId: secondPoint?.bindingId, color: "#137cbd", width: 2, strokeStyle: "solid", arrows: false, loadingMethod: "object" };
  if (kind === "h3-hexagon") return { ...common, h3BindingId: h3?.bindingId, color: "#137cbd", width: 2, strokeStyle: "solid", fill: true, loadingMethod: "object" };
  const identity = region?.properties?.[0];
  const regionShape = region?.spatial?.shapeBindings?.[0];
  return { ...common, regionPropertyId: objectType?.properties?.[0]?.id, regionObjectTypeId: region?.id, regionIdentityPropertyId: identity?.id, regionShapeBindingId: regionShape?.bindingId, value: { kind: "standard", metric: { operation: "count" } }, startColor: "#d6e4ff", endColor: "#0f4c81", noDataColor: "#d8e1e8", strokeColor: "#ffffff", width: 1, loadingMethod: "object" };
}
function displayLabel(kind: WorkshopMapGeometryKind, i18n: ReturnType<typeof useI18n>) {
  if (kind === "point") return i18n.t("workshop.map.geometryKind.point");
  if (kind === "geoshape") return i18n.t("workshop.map.geometryKind.geoshape");
  if (kind === "track-line") return i18n.t("workshop.map.geometryKind.trackLine" as Parameters<typeof i18n.t>[0]);
  if (kind === "track-breadcrumb") return i18n.t("workshop.map.geometryKind.trackBreadcrumb" as Parameters<typeof i18n.t>[0]);
  return i18n.t(`map.display.${kind}` as Parameters<typeof i18n.t>[0]);
}
