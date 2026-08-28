import {
  Button,
  Callout,
  Checkbox,
  Dialog,
  HTMLSelect,
  InputGroup,
  Switch
} from "@blueprintjs/core";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useI18n } from "../../../../i18n/context";
import { linkDisplayName, objectTypeDisplayName } from "../../../../shared/foundry-model";
import type { OntologyCatalogResponse } from "../../../../shared/types";
import { mapRelatedLinks } from "../../model/data/mapData";
import type { MapLayerState } from "../../model/shared/mapTypes";
import type {
  MapTemplateFunctionSearchAround,
  MapTemplateInterfaceConfiguration,
  MapTemplateLayerMode,
  MapTemplateParameter,
  MapTemplateSearchAround
} from "../../model/templates/mapTemplate";
import {
  mapSearchAroundFunctionCandidates,
  type MapSearchAroundFunctionCandidate
} from "../../model/templates/mapSearchAroundFunction";
import { loadMapLogicRegistry } from "../../runtime/services/mapFunctionService";
import { MapTemplateFunctionSearchArounds } from "./MapTemplateFunctionSearchArounds";

export type MapTemplateSaveConfiguration = {
  layerModes: Map<string, MapTemplateLayerMode>;
  interfaceConfiguration: MapTemplateInterfaceConfiguration;
  parameters: MapTemplateParameter[];
  searchArounds: MapTemplateSearchAround[];
};

export type MapTemplateSaveDialogProps = {
  catalog: OntologyCatalogResponse | null;
  error: string | null;
  isOpen: boolean;
  layers: MapLayerState[];
  name: string;
  projectId?: string;
  saving: boolean;
  timelineOpen: boolean;
  onClose: () => void;
  onNameChange: (name: string) => void;
  onSave: (configuration: MapTemplateSaveConfiguration) => void;
};

export function MapTemplateSaveDialog({
  catalog,
  error,
  isOpen,
  layers,
  name,
  projectId,
  saving,
  timelineOpen,
  onClose,
  onNameChange,
  onSave
}: MapTemplateSaveDialogProps) {
  const i18n = useI18n();
  const [layerModes, setLayerModes] = useState<Record<string, MapTemplateLayerMode>>({});
  const [parameterLayers, setParameterLayers] = useState<Record<string, boolean>>({});
  const [selectedSearchArounds, setSelectedSearchArounds] = useState<Record<string, boolean>>({});
  const [flyToObjects, setFlyToObjects] = useState(true);
  const [openTimeline, setOpenTimeline] = useState(timelineOpen);
  const [functionCandidates, setFunctionCandidates] = useState<
    MapSearchAroundFunctionCandidate[]
  >([]);
  const [functionLoadError, setFunctionLoadError] = useState<string | null>(null);
  const [functionConfiguration, setFunctionConfiguration] = useState<{
    parameters: MapTemplateParameter[];
    searchArounds: MapTemplateFunctionSearchAround[];
    valid: boolean;
  }>({ parameters: [], searchArounds: [], valid: true });

  useEffect(() => {
    if (!isOpen) return;
    setLayerModes(Object.fromEntries(layers.map((layer) => [layer.id, "constant"])));
    setParameterLayers({});
    setSelectedSearchArounds({});
    setFlyToObjects(true);
    setOpenTimeline(timelineOpen);
    setFunctionConfiguration({ parameters: [], searchArounds: [], valid: true });
  }, [isOpen, layers, timelineOpen]);

  useEffect(() => {
    if (!isOpen || !projectId) {
      setFunctionCandidates([]);
      setFunctionLoadError(null);
      return undefined;
    }
    const controller = new AbortController();
    setFunctionLoadError(null);
    void loadMapLogicRegistry({ projectId }, controller.signal)
      .then((registry) => setFunctionCandidates(
        mapSearchAroundFunctionCandidates(registry.functions, projectId)
      ))
      .catch((loadError: unknown) => {
        if (controller.signal.aborted) return;
        setFunctionCandidates([]);
        setFunctionLoadError(
          loadError instanceof Error ? loadError.message : i18n.t("map.templateFunctionLoadFailed")
        );
      });
    return () => controller.abort();
  }, [i18n, isOpen, projectId]);

  const relatedByLayer = useMemo(() => new Map(
    layers.map((layer) => [layer.id, mapRelatedLinks(catalog, layer.objectType.id)])
  ), [catalog, layers]);
  const objectParameters = useMemo(() => layers.flatMap<
    Extract<MapTemplateParameter, { type: "object" }>
  >((layer) => (
    parameterLayers[layer.id]
      ? [{
          id: parameterId(layer.id),
          name: layer.name,
          type: "object",
          objectTypeId: layer.objectType.id,
          layerId: layer.id,
          required: true
        }]
      : []
  )), [layers, parameterLayers]);
  const updateFunctionConfiguration = useCallback((
    configuration: typeof functionConfiguration
  ) => setFunctionConfiguration(configuration), []);

  function toggleParameter(layerId: string, enabled: boolean) {
    setParameterLayers((current) => ({ ...current, [layerId]: enabled }));
    if (enabled) {
      setLayerModes((current) => ({ ...current, [layerId]: "styling" }));
    } else {
      const prefix = `${layerId}:`;
      setSelectedSearchArounds((current) => Object.fromEntries(
        Object.entries(current).filter(([key]) => !key.startsWith(prefix))
      ));
    }
  }

  function updateLayerMode(layerId: string, mode: MapTemplateLayerMode) {
    setLayerModes((current) => ({ ...current, [layerId]: mode }));
    if (mode === "excluded") toggleParameter(layerId, false);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const parameters = [...objectParameters, ...functionConfiguration.parameters];
    const searchArounds = layers.flatMap<MapTemplateSearchAround>((layer) => (
      (relatedByLayer.get(layer.id) ?? []).flatMap((related) => {
        const selectionKey = searchAroundKey(
          layer.id,
          related.link.id,
          related.direction,
          related.targetObjectType.id
        );
        return parameterLayers[layer.id] && selectedSearchArounds[selectionKey]
          ? [{
              id: `search-around-${selectionKey}`,
              parameterId: parameterId(layer.id),
              linkTypeId: related.link.id,
              direction: related.direction,
              targetObjectTypeId: related.targetObjectType.id
            }]
          : [];
      })
    ));
    onSave({
      layerModes: new Map(layers.map((layer) => [
        layer.id,
        layerModes[layer.id] ?? "constant"
      ])),
      interfaceConfiguration: { flyToObjects, timelineOpen: openTimeline },
      parameters,
      searchArounds: [...searchArounds, ...functionConfiguration.searchArounds]
    });
  }

  return (
    <Dialog
      className="map-application__template-dialog"
      isOpen={isOpen}
      onClose={() => !saving && onClose()}
      title={i18n.t("map.saveAsTemplate")}
    >
      <form className="map-application__template-form" onSubmit={submit}>
        <InputGroup
          autoFocus
          disabled={saving}
          onChange={(event) => onNameChange(event.currentTarget.value)}
          placeholder={i18n.t("map.templateName")}
          value={name}
        />
        <section>
          <h4>{i18n.t("map.templateLayers")}</h4>
          {layers.length ? layers.map((layer) => (
            <div className="map-application__template-layer" key={layer.id}>
              <div>
                <strong>{layer.name}</strong>
                <small>{objectTypeDisplayName(layer.objectType, i18n)}</small>
              </div>
              <HTMLSelect
                aria-label={`${layer.name} ${i18n.t("map.templateLayerMode")}`}
                disabled={saving}
                onChange={(event) => updateLayerMode(
                  layer.id,
                  event.currentTarget.value as MapTemplateLayerMode
                )}
                options={[
                  { label: i18n.t("map.templateLayerConstant"), value: "constant" },
                  { label: i18n.t("map.templateLayerStyling"), value: "styling" },
                  { label: i18n.t("map.templateLayerExcluded"), value: "excluded" }
                ]}
                value={layerModes[layer.id] ?? "constant"}
              />
              <Checkbox
                checked={parameterLayers[layer.id] === true}
                disabled={saving || layerModes[layer.id] === "excluded"}
                label={i18n.t("map.templateUseAsParameter")}
                onChange={(event) => toggleParameter(layer.id, event.currentTarget.checked)}
              />
              {parameterLayers[layer.id] ? (
                <div className="map-application__template-search-arounds">
                  <small>{i18n.t("map.templateSearchArounds")}</small>
                  {(relatedByLayer.get(layer.id) ?? []).length
                    ? (relatedByLayer.get(layer.id) ?? []).map((related) => {
                        const key = searchAroundKey(
                          layer.id,
                          related.link.id,
                          related.direction,
                          related.targetObjectType.id
                        );
                        return (
                          <Checkbox
                            checked={selectedSearchArounds[key] === true}
                            key={key}
                            label={`${linkDisplayName(related.link, i18n)} → ${
                              objectTypeDisplayName(related.targetObjectType, i18n)
                            }`}
                            onChange={(event) => setSelectedSearchArounds((current) => ({
                              ...current,
                              [key]: event.currentTarget.checked
                            }))}
                          />
                        );
                      })
                    : <em>{i18n.t("map.templateNoSearchArounds")}</em>}
                </div>
              ) : null}
            </div>
          )) : <Callout>{i18n.t("map.templateNoObjectLayers")}</Callout>}
        </section>
        {functionLoadError ? <Callout intent="warning">{functionLoadError}</Callout> : null}
        <MapTemplateFunctionSearchArounds
          candidates={functionCandidates}
          disabled={saving}
          objectParameters={objectParameters}
          onChange={updateFunctionConfiguration}
        />
        <section>
          <h4>{i18n.t("map.templateInterface")}</h4>
          <Switch
            checked={flyToObjects}
            label={i18n.t("map.templateFlyToObjects")}
            onChange={(event) => setFlyToObjects(event.currentTarget.checked)}
          />
          <Switch
            checked={openTimeline}
            label={i18n.t("map.templateOpenTimeline")}
            onChange={(event) => setOpenTimeline(event.currentTarget.checked)}
          />
        </section>
        {error ? <Callout intent="danger">{error}</Callout> : null}
        <div className="map-application__dialog-actions">
          <Button disabled={saving} onClick={onClose} text={i18n.t("common.cancel")} />
          <Button
            disabled={!name.trim() || !functionConfiguration.valid}
            intent="primary"
            loading={saving}
            text={i18n.t("map.saveTemplate")}
            type="submit"
          />
        </div>
      </form>
    </Dialog>
  );
}

function parameterId(layerId: string): string {
  return `object-${layerId}`;
}

function searchAroundKey(
  layerId: string,
  linkTypeId: string,
  direction: string,
  targetObjectTypeId: string
): string {
  return `${layerId}:${linkTypeId}:${direction}:${targetObjectTypeId}`;
}
