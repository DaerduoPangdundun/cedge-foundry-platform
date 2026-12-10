import {
  normalizeWorkshopMapEditedObjectLayer,
  workshopMapLayerHasCustomTooltip,
  type WorkshopMapGeometryDisplay,
  type WorkshopMapObjectLayer,
  type WorkshopVariable
} from "#shared/workshop";
import {
  Button,
  ButtonGroup,
  Card,
  FormGroup,
  HTMLSelect,
  InputGroup,
  Switch
} from "@blueprintjs/core";
import type { ObjectType, OntologyCatalogResponse } from "../../../../shared/types";
import { mapRelatedLinks } from "../../../map/model/data/mapData";
import type { MapFunctionStyleCandidate } from "../../../map/model/functions/mapFunctionStyle";
import {
  availableWorkshopMapDisplayKinds,
  moveWorkshopMapItem,
  nextWorkshopMapId,
  type WorkshopObjectSetVariable
} from "./WorkshopMapConfigurationModel";
import { WorkshopMapGeometryDisplayEditor, defaultDisplayForKind } from "./WorkshopMapGeometryDisplayEditor";
import { WorkshopMapSharedStyleEditor } from "./WorkshopMapSharedStyleEditor";
import { useI18n } from "../../../../i18n/context";

export function WorkshopMapObjectLayerEditor({
  layer,
  layerIndex,
  objectSetVariables,
  variables,
  objectTypes,
  catalog,
  functionCandidates,
  onChange,
  onMove,
  onRemove
}: {
  layer: WorkshopMapObjectLayer;
  layerIndex: number;
  objectSetVariables: WorkshopObjectSetVariable[];
  variables: WorkshopVariable[];
  objectTypes: readonly ObjectType[];
  catalog: OntologyCatalogResponse | null;
  functionCandidates: readonly MapFunctionStyleCandidate[];
  onChange: (layer: WorkshopMapObjectLayer) => void;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
}) {
  const i18n = useI18n();
  const variable = objectSetVariables.find((candidate) => candidate.id === layer.inputObjectSetVariableId);
  const objectTypeIds = variable?.type.objectTypeIds ?? [];
  const objectType = objectTypes.find((candidate) => objectTypeIds.includes(candidate.id));
  const relatedLinks = mapRelatedLinks(catalog, objectType?.id ?? "");
  const displays = layer.displays?.length
    ? layer.displays
    : [defaultDisplayForKind("point", objectType, objectTypes, `${layer.id}-point`)];
  const compatibleOutputVariables = objectSetVariables.filter((candidate) => (
    objectTypeIds.some((objectTypeId) => candidate.type.objectTypeIds.includes(objectTypeId))
  ));
  const booleanVariables = variables.filter((candidate) => candidate.type.kind === "boolean");
  const commitLayer = (next: WorkshopMapObjectLayer) => onChange(
    normalizeWorkshopMapEditedObjectLayer(next)
  );
  const updateLayer = (updates: Partial<WorkshopMapObjectLayer>) => commitLayer({
    ...layer,
    ...updates
  });
  const updateDisplays = (next: WorkshopMapGeometryDisplay[]) => updateLayer({ displays: next });
  const addDisplay = () => {
    const availableKinds = availableWorkshopMapDisplayKinds(objectType, objectTypes);
    const preferred = availableKinds.find((kind) => !displays.some((display) => display.kind === kind))
      ?? availableKinds[0]
      ?? "point";
    updateDisplays([...displays, defaultDisplayForKind(
      preferred,
      objectType,
      objectTypes,
      nextWorkshopMapId(preferred, displays.map((display) => display.id))
    )]);
  };
  return <Card className="workshop-canonical__map-layer" compact>
    <div className="workshop-canonical__map-layer-header">
      <strong>{layer.name?.trim() || i18n.t("workshop.map.objectLayer.defaultName", { number: layerIndex + 1 })}</strong>
      <ButtonGroup minimal>
        <Button aria-label={i18n.t("workshop.map.objectLayer.moveUp")} disabled={layerIndex === 0} icon="arrow-up" onClick={() => onMove(-1)} />
        <Button aria-label={i18n.t("workshop.map.objectLayer.moveDown")} icon="arrow-down" onClick={() => onMove(1)} />
        <Button aria-label={i18n.t("workshop.map.objectLayer.remove")} icon="trash" intent="danger" onClick={onRemove} />
      </ButtonGroup>
    </div>
    <div className="workshop-canonical__map-subsection"><strong>{i18n.t("workshop.map.objectLayer.input")}</strong></div>
    <FormGroup label={i18n.t("workshop.map.objectLayer.label")}>
      <InputGroup value={layer.name ?? ""} onChange={(event) => updateLayer({ name: event.currentTarget.value })} />
    </FormGroup>
    <FormGroup label={i18n.t("workshop.map.objectLayer.inputObjectSet")}>
      <HTMLSelect fill value={layer.inputObjectSetVariableId} onChange={(event) => updateLayer({
        inputObjectSetVariableId: event.currentTarget.value,
        selectedObjectsVariableId: undefined,
        visibleObjectsVariableId: undefined
      })}>
        {objectSetVariables.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
      </HTMLSelect>
    </FormGroup>
    <VariableSelect label={i18n.t("workshop.map.objectLayer.selectedObjects")} variables={compatibleOutputVariables} value={layer.selectedObjectsVariableId ?? ""} onChange={(selectedObjectsVariableId) => updateLayer({ selectedObjectsVariableId: selectedObjectsVariableId || undefined })} />
    <VariableSelect label={i18n.t("workshop.map.objectLayer.allVisibleObjects")} variables={compatibleOutputVariables} value={layer.visibleObjectsVariableId ?? ""} onChange={(visibleObjectsVariableId) => updateLayer({ visibleObjectsVariableId: visibleObjectsVariableId || undefined })} />
    <VariableSelect label={i18n.t("workshop.map.objectLayer.visibilityVariable")} variables={booleanVariables} value={layer.visibilityBinding ?? ""} onChange={(visibilityBinding) => updateLayer({ visibilityBinding: visibilityBinding || undefined })} />
    <Switch checked={layer.visible !== false} label={i18n.t("workshop.map.objectLayer.initiallyVisible")} onChange={(event) => updateLayer({ visible: event.currentTarget.checked })} />
    <Switch checked={layer.locked === true} label={i18n.t("workshop.map.objectLayer.lockLayer")} onChange={(event) => updateLayer({ locked: event.currentTarget.checked })} />
    <div className="workshop-canonical__map-subsection"><strong>{i18n.t("workshop.map.objectLayer.sharedStyle")}</strong></div>
    <WorkshopMapSharedStyleEditor
      functionCandidates={functionCandidates}
      layer={layer}
      objectType={objectType}
      relatedLinks={relatedLinks}
      variables={variables}
      onChange={updateLayer}
    />
    <div className="workshop-canonical__map-subsection"><strong>{i18n.t("workshop.map.objectLayer.geometry")}</strong></div>
    {displays.map((display, displayIndex) => <WorkshopMapGeometryDisplayEditor
      key={display.id}
      display={display}
      index={displayIndex}
      objectType={objectType}
        objectTypes={objectTypes}
      relatedLinks={relatedLinks}
      customTooltipEnabled={workshopMapLayerHasCustomTooltip(layer)}
      timeOpacityEnabled={layer.opacityStyle?.mode === "time"}
      functionCandidates={functionCandidates}
      variables={variables}
      removable={displays.length > 1}
      onChange={(updates) => updateDisplays(displays.map((candidate) => candidate.id === display.id ? { ...candidate, ...updates } : candidate))}
      onMove={(direction) => updateDisplays(moveWorkshopMapItem(displays, displayIndex, direction))}
      onRemove={() => updateDisplays(displays.filter((candidate) => candidate.id !== display.id))}
    />)}
    <Button icon="add" onClick={addDisplay} text={i18n.t("workshop.map.objectLayer.addGeometry")} />
    <div className="workshop-canonical__map-subsection"><strong>{i18n.t("workshop.map.objectLayer.legend")}</strong></div>
    <Switch checked={layer.legendVisible !== false} label={i18n.t("workshop.map.objectLayer.showInLegend")} onChange={(event) => updateLayer({ legendVisible: event.currentTarget.checked })} />
  </Card>;
}

function VariableSelect({
  label,
  variables,
  value,
  onChange
}: {
  label: string;
  variables: WorkshopVariable[];
  value: string;
  onChange: (value: string) => void;
}) {
  const i18n = useI18n();
  return <FormGroup label={label}>
    <HTMLSelect fill value={value} onChange={(event) => onChange(event.currentTarget.value)}>
      <option value="">{i18n.t("workshop.map.objectLayer.unbound")}</option>
      {variables.map((variable) => <option key={variable.id} value={variable.id}>{variable.name}</option>)}
    </HTMLSelect>
  </FormGroup>;
}
