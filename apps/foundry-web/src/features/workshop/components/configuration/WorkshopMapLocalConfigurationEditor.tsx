import {
  normalizeWorkshopMapObjectLayers,
  type WorkshopMapObjectLayer,
  type WorkshopVariable,
  type WorkshopWidgetInstance
} from "#shared/workshop";
import { Button, Callout, Card } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { useI18n } from "../../../../i18n/context";
import type { OntologyCatalogResponse } from "../../../../shared/types";
import type { MapFunctionStyleCandidate } from "../../../map/model/functions/mapFunctionStyle";
import { loadMapLogicRegistry } from "../../../map/runtime/services/mapFunctionService";
import { loadMapOntologyCatalog } from "../../../map/runtime/services/mapService";
import { workshopMapFunctionStyleCandidates } from "../../model/workshopMapFunctionStyle";
import {
  isWorkshopObjectSetVariable,
  moveWorkshopMapItem,
  nextWorkshopMapId
} from "./WorkshopMapConfigurationModel";
import { defaultDisplayForKind } from "./WorkshopMapGeometryDisplayEditor";
import { WorkshopMapObjectLayerEditor } from "./WorkshopMapObjectLayerEditor";

export function WorkshopMapLocalConfigurationEditor({
  projectId,
  variables,
  widget,
  onChange,
  onOpenDataPanel,
  showHeading = true
}: {
  projectId: string;
  variables: WorkshopVariable[];
  widget: WorkshopWidgetInstance;
  onChange: (widget: WorkshopWidgetInstance) => void;
  onOpenDataPanel?: () => void;
  showHeading?: boolean;
}) {
  const i18n = useI18n();
  const [catalog, setCatalog] = useState<OntologyCatalogResponse | null>(null);
  const objectTypes = catalog?.canonicalObjectTypes ?? [];
  const [functionCandidates, setFunctionCandidates] = useState<MapFunctionStyleCandidate[]>([]);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const configuredLayers = normalizeWorkshopMapObjectLayers(widget.configuration.mapObjectLayers) ?? [];
  const objectSetVariables = variables.filter(isWorkshopObjectSetVariable);
  useEffect(() => {
    if (!projectId) return undefined;
    const controller = new AbortController();
    setCatalogError(null);
    void loadMapOntologyCatalog({ projectId }, controller.signal)
      .then((catalog) => !controller.signal.aborted && setCatalog(catalog))
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setCatalog(null);
          setCatalogError(reason instanceof Error ? reason.message : String(reason));
        }
      });
    return () => controller.abort();
  }, [projectId]);
  useEffect(() => {
    if (!projectId) return undefined;
    const controller = new AbortController();
    void loadMapLogicRegistry({ projectId }, controller.signal)
      .then((registry) => !controller.signal.aborted && setFunctionCandidates(
        workshopMapFunctionStyleCandidates(registry.functions, projectId)
      ))
      .catch(() => !controller.signal.aborted && setFunctionCandidates([]));
    return () => controller.abort();
  }, [projectId]);
  const replaceLayers = (layers: WorkshopMapObjectLayer[]) => onChange({
    ...widget,
    configuration: { ...widget.configuration, mapObjectLayers: layers }
  });
  const addLayer = () => {
    const variable = objectSetVariables.find((candidate) => (
      !configuredLayers.some((layer) => layer.inputObjectSetVariableId === candidate.id)
    )) ?? objectSetVariables[0];
    if (!variable) return;
    const objectType = objectTypes.find((candidate) => variable.type.objectTypeIds.includes(candidate.id));
    const id = nextWorkshopMapId("object-layer", configuredLayers.map((layer) => layer.id));
    replaceLayers([...configuredLayers, {
      id,
      name: variable.name,
      inputObjectSetVariableId: variable.id,
      visible: true,
      locked: false,
      legendVisible: true,
      opacity: 1,
      colorStyle: { mode: "fixed" },
      displays: [defaultDisplayForKind("point", objectType, objectTypes, `${id}-point`)]
    }]);
  };
  return <Card compact>
    {showHeading ? <div className="workshop-canonical__section-heading">{i18n.t("workshop.map.localObjectLayers")}</div> : null}
    <p className="workshop-canonical__map-help">
      {i18n.t("workshop.map.localObjectLayersHint")}
    </p>
    {catalogError ? <Callout intent="danger">{i18n.t("workshop.map.ontologyCatalogUnavailable", { error: catalogError })}</Callout> : null}
    {!configuredLayers.length ? <Callout icon="map">
      <div>{i18n.t("workshop.map.noLocalObjectLayers")}</div>
      {!objectSetVariables.length && onOpenDataPanel ? <Button
        className="workshop-map-empty-action"
        icon="database"
        minimal
        small
        text={i18n.t("workshop.addObjectSetVariable")}
        onClick={onOpenDataPanel}
      /> : null}
    </Callout> : null}
    {configuredLayers.map((layer, index) => <WorkshopMapObjectLayerEditor
      key={layer.id}
      layer={layer}
      layerIndex={index}
      objectSetVariables={objectSetVariables}
      variables={variables}
      objectTypes={objectTypes}
      catalog={catalog}
      functionCandidates={functionCandidates}
      onChange={(next) => replaceLayers(configuredLayers.map((candidate) => candidate.id === layer.id ? next : candidate))}
      onMove={(direction) => replaceLayers(moveWorkshopMapItem(configuredLayers, index, direction))}
      onRemove={() => replaceLayers(configuredLayers.filter((candidate) => candidate.id !== layer.id))}
    />)}
    <Button
      disabled={!objectSetVariables.length}
      icon="add"
      onClick={addLayer}
      text={i18n.t("workshop.map.addObjectLayer")}
      title={objectSetVariables.length ? i18n.t("workshop.map.addObjectLayer") : i18n.t("workshop.addObjectSetVariable")}
    />
  </Card>;
}
