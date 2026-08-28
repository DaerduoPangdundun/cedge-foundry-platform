import type {
  PlatformProjectResourceFileRecord,
  PlatformProjectResourceRecord
} from "#shared/projects";
import type { PlatformSavedObjectSetRecord } from "#shared/objects";
import { ontologyPropertyTypeIsNumeric } from "#shared/ontology";
import {
  Button,
  Callout,
  Card,
  Checkbox,
  FormGroup,
  HTMLSelect,
  Icon,
  InputGroup,
  NumericInput,
  Spinner,
  Tag,
  TextArea
} from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../../../i18n/context";
import {
  objectTypeDisplayName,
  propertyDisplayName
} from "../../../../shared/foundry-model";
import type { ObjectType } from "../../../../shared/types";
import {
  defaultMapLayerDisplay,
  defaultMapLayerEditorDraft,
  mapLayerEditorDraftFromResource,
  mapLayerResourceMetadata,
  validateMapLayerEditorDraft,
  type MapLayerEditorBinding,
  type MapLayerEditorDisplayDraft,
  type MapLayerEditorDraft,
  type MapLayerEditorSourceType
} from "../../model/overlays/mapLayerEditorModel";
import type { MapOverlayDisplay } from "../../model/overlays/mapOverlays";
import {
  loadMapProjectFileResources,
  loadMapResource,
  loadMapResourceFiles,
  loadMapSavedObjectSets,
  updateMapResource
} from "../../runtime/services/mapResourceService";
import { loadMapOntologyCatalog } from "../../runtime/services/mapService";
import { MapLayerPreview } from "./MapLayerPreview";

export function MapLayerEditor({
  binding,
  onExit
}: {
  binding: MapLayerEditorBinding;
  onExit: () => void;
}) {
  const i18n = useI18n();
  const [resource, setResource] = useState<PlatformProjectResourceRecord | null>(null);
  const [name, setName] = useState("");
  const [draft, setDraft] = useState<MapLayerEditorDraft>(defaultMapLayerEditorDraft);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [objectTypes, setObjectTypes] = useState<ObjectType[]>([]);
  const [projectFileResources, setProjectFileResources] = useState<PlatformProjectResourceRecord[]>([]);
  const [projectFiles, setProjectFiles] = useState<PlatformProjectResourceFileRecord[]>([]);
  const [savedObjectSets, setSavedObjectSets] = useState<PlatformSavedObjectSetRecord[]>([]);
  const validation = useMemo(() => validateMapLayerEditorDraft(draft), [draft]);
  const spatialObjectTypes = useMemo(
    () => objectTypes.filter((objectType) => Boolean(
      objectType.spatial?.pointBindings.length
      || objectType.spatial?.shapeBindings?.length
    )),
    [objectTypes]
  );

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void loadMapResource(binding.projectId, binding.resourceId, controller.signal)
      .then((response) => {
        if (response.resource.resourceType !== "runtime-map-layer") {
          throw new Error(i18n.t("map.layerEditor.invalidResource"));
        }
        setResource(response.resource);
        setName(response.resource.name);
        setDraft(mapLayerEditorDraftFromResource(response.resource));
        setDirty(false);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : String(reason));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [binding.projectId, binding.resourceId, i18n]);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.allSettled([
      loadMapOntologyCatalog({ projectId: binding.projectId }, controller.signal),
      loadMapProjectFileResources(binding.projectId, controller.signal),
      loadMapSavedObjectSets(binding.projectId, controller.signal)
    ])
      .then(([catalog, resources, objectSets]) => {
        if (!controller.signal.aborted) {
          setObjectTypes(
            catalog.status === "fulfilled"
              ? catalog.value.canonicalObjectTypes
              : []
          );
          setProjectFileResources(
            resources.status === "fulfilled"
              ? resources.value.filter((candidate) => candidate.status !== "archived")
              : []
          );
          setSavedObjectSets(
            objectSets.status === "fulfilled" ? objectSets.value.objectSets : []
          );
        }
      });
    return () => controller.abort();
  }, [binding.projectId]);

  useEffect(() => {
    const controller = new AbortController();
    if (draft.sourceType !== "project-file" || !draft.projectFileResourceId) {
      setProjectFiles([]);
      return () => controller.abort();
    }
    void loadMapResourceFiles(
      binding.projectId,
      draft.projectFileResourceId,
      controller.signal
    )
      .then((response) => {
        if (!controller.signal.aborted) {
          setProjectFiles(response.items.filter((file) => /\.(geojson|json)$/i.test(file.fileName)));
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setProjectFiles([]);
      });
    return () => controller.abort();
  }, [binding.projectId, draft.projectFileResourceId, draft.sourceType]);

  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirty) return;
      event.preventDefault();
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [dirty]);

  function changeDraft(update: (current: MapLayerEditorDraft) => MapLayerEditorDraft) {
    setDraft(update);
    setDirty(true);
  }

  function changeSourceType(sourceType: MapLayerEditorSourceType) {
    changeDraft((current) => {
      const raster = sourceType === "raster";
      const displays = sourceType === "mapbox" || sourceType === "object-properties"
        ? []
        : raster
        ? [defaultMapLayerDisplay("raster", 0)]
        : current.displays.some((display) => display.type !== "raster")
          ? current.displays.filter((display) => display.type !== "raster")
          : [defaultMapLayerDisplay("circle", 0)];
      return { ...current, sourceType, displays };
    });
  }

  function selectObjectType(objectTypeId: string) {
    const objectType = spatialObjectTypes.find((candidate) => candidate.id === objectTypeId);
    const pointBinding = objectType?.spatial?.pointBindings[0];
    const shapeBinding = objectType?.spatial?.shapeBindings?.[0];
    changeDraft((current) => ({
      ...current,
      objectTypeId,
      objectBindingId: pointBinding?.bindingId ?? shapeBinding?.bindingId ?? "",
      objectGeometryType: pointBinding ? "point" : "shape"
    }));
  }

  function selectObjectPropertyType(objectTypeId: string) {
    changeDraft((current) => ({
      ...current,
      objectTypeId,
      longitudePropertyId: "",
      latitudePropertyId: "",
      labelPropertyId: "",
      colorPropertyId: "",
      sizePropertyId: "",
      heatmapPropertyId: "",
      directionPropertyId: ""
    }));
  }

  function selectSavedObjectSet(objectSetId: string) {
    const objectSet = savedObjectSets.find((candidate) => candidate.objectSetId === objectSetId);
    const objectTypeId = objectSet?.objectTypeId ?? objectSet?.query.objectTypeId ?? "";
    const objectType = spatialObjectTypes.find((candidate) => candidate.id === objectTypeId);
    const pointBinding = objectType?.spatial?.pointBindings[0];
    const shapeBinding = objectType?.spatial?.shapeBindings?.[0];
    changeDraft((current) => ({
      ...current,
      savedObjectSetId: objectSetId,
      objectTypeId,
      objectBindingId: pointBinding?.bindingId ?? shapeBinding?.bindingId ?? "",
      objectGeometryType: pointBinding ? "point" : "shape"
    }));
  }

  function selectProjectFileResource(resourceId: string) {
    changeDraft((current) => ({
      ...current,
      projectFileProjectId: binding.projectId,
      projectFileResourceId: resourceId,
      projectFileId: "",
      projectFileName: ""
    }));
  }

  function updateDisplay(index: number, update: Partial<MapLayerEditorDisplayDraft>) {
    changeDraft((current) => ({
      ...current,
      displays: current.displays.map((display, candidateIndex) => (
        candidateIndex === index ? { ...display, ...update } : display
      ))
    }));
  }

  function addDisplay(type: MapOverlayDisplay["type"]) {
    changeDraft((current) => ({
      ...current,
      displays: [...current.displays, defaultMapLayerDisplay(type, current.displays.length)]
    }));
  }

  async function save() {
    if (!resource || !name.trim() || !validation.configuration) return;
    setSaving(true);
    setError(null);
    try {
      const response = await updateMapResource(binding.projectId, binding.resourceId, {
        name: name.trim(),
        status: "active",
        tags: Array.from(new Set([...resource.tags, "map-layer"])),
        metadata: mapLayerResourceMetadata(resource, validation.configuration)
      });
      setResource(response.resource);
      setName(response.resource.name);
      setDirty(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <section className="map-layer-editor map-layer-editor--loading">
        <Spinner />
        <span>{i18n.t("map.layerEditor.loading")}</span>
      </section>
    );
  }
  if (!resource) {
    return (
      <section className="map-layer-editor map-layer-editor--loading">
        <Callout intent="danger">{error ?? i18n.t("map.layerEditor.invalidResource")}</Callout>
        <Button onClick={onExit} text={i18n.t("map.layerEditor.backToMap")} />
      </section>
    );
  }

  const validationMessage = validation.errors[0]
    ? i18n.t(`map.layerEditor.validation.${validation.errors[0]}`)
    : null;
  return (
    <section className="map-layer-editor">
      <header className="map-layer-editor__header">
        <Icon icon="layers" size={18} />
        <InputGroup
          aria-label={i18n.t("map.layerEditor.name")}
          onChange={(event) => {
            setName(event.currentTarget.value);
            setDirty(true);
          }}
          value={name}
        />
        <Tag intent={resource.status === "active" ? "success" : "warning"} minimal>
          {resource.status === "active"
            ? i18n.t("map.layerEditor.published")
            : i18n.t("map.layerEditor.draft")}
        </Tag>
        <Button icon="map" minimal onClick={onExit} text={i18n.t("map.layerEditor.backToMap")} />
        <Button
          disabled={!dirty || !name.trim() || !validation.configuration}
          intent="primary"
          loading={saving}
          onClick={() => void save()}
          text={i18n.t("map.layerEditor.save")}
        />
      </header>
      <div className="map-layer-editor__workspace">
        <aside className="map-layer-editor__configuration">
          <section>
            <h3>{i18n.t("map.layerEditor.dataSource")}</h3>
            <div className="map-layer-editor__source-types">
              {([
                "geojson",
                "project-file",
                "vector",
                "raster",
                "object",
                "object-properties",
                "saved-object-set",
                "mapbox"
              ] as const).map((sourceType) => (
                <Button
                  active={draft.sourceType === sourceType}
                  key={sourceType}
                  onClick={() => changeSourceType(sourceType)}
                  text={i18n.t(`map.layerEditor.source.${sourceType}`)}
                />
              ))}
            </div>
            {draft.sourceType === "mapbox" ? (
              <FormGroup label={i18n.t("map.layerEditor.mapboxDocument")}>
                <TextArea
                  aria-label={i18n.t("map.layerEditor.mapboxDocument")}
                  fill
                  onChange={(event) => changeDraft((current) => ({
                    ...current,
                    mapboxJson: event.currentTarget.value
                  }))}
                  rows={18}
                  value={draft.mapboxJson}
                />
              </FormGroup>
            ) : draft.sourceType === "project-file" ? (
              <>
                <FormGroup label={i18n.t("map.layerEditor.projectFileResource")}>
                  <HTMLSelect
                    fill
                    onChange={(event) => selectProjectFileResource(event.currentTarget.value)}
                    options={[
                      { label: i18n.t("map.layerEditor.chooseProjectFileResource"), value: "" },
                      ...projectFileResources.map((candidate) => ({
                        label: candidate.name,
                        value: candidate.resourceId
                      }))
                    ]}
                    value={draft.projectFileResourceId}
                  />
                </FormGroup>
                <FormGroup label={i18n.t("map.layerEditor.geoJsonFile")}>
                  <HTMLSelect
                    disabled={!draft.projectFileResourceId}
                    fill
                    onChange={(event) => {
                      const file = projectFiles.find(
                        (candidate) => candidate.fileId === event.currentTarget.value
                      );
                      changeDraft((current) => ({
                        ...current,
                        projectFileProjectId: binding.projectId,
                        projectFileId: file?.fileId ?? "",
                        projectFileName: file?.fileName ?? ""
                      }));
                    }}
                    options={[
                      { label: i18n.t("map.layerEditor.chooseGeoJsonFile"), value: "" },
                      ...projectFiles.map((file) => ({
                        label: file.fileName,
                        value: file.fileId
                      }))
                    ]}
                    value={draft.projectFileId}
                  />
                </FormGroup>
              </>
            ) : draft.sourceType === "object-properties" ? (
              <>
                <FormGroup label={i18n.t("map.layerEditor.objectType")}>
                  <HTMLSelect
                    fill
                    onChange={(event) => selectObjectPropertyType(event.currentTarget.value)}
                    options={[
                      { label: i18n.t("map.layerEditor.chooseObjectType"), value: "" },
                      ...objectTypes.map((objectType) => ({
                        label: objectTypeDisplayName(objectType, i18n),
                        value: objectType.id
                      }))
                    ]}
                    value={draft.objectTypeId}
                  />
                </FormGroup>
                <ObjectPropertySelect
                  label={i18n.t("map.layerEditor.longitudeProperty")}
                  objectType={objectTypes.find(
                    (candidate) => candidate.id === draft.objectTypeId
                  )}
                  onChange={(longitudePropertyId) => changeDraft((current) => ({
                    ...current,
                    longitudePropertyId
                  }))}
                  required
                  value={draft.longitudePropertyId}
                />
                <ObjectPropertySelect
                  label={i18n.t("map.layerEditor.latitudeProperty")}
                  objectType={objectTypes.find(
                    (candidate) => candidate.id === draft.objectTypeId
                  )}
                  onChange={(latitudePropertyId) => changeDraft((current) => ({
                    ...current,
                    latitudePropertyId
                  }))}
                  required
                  value={draft.latitudePropertyId}
                />
                <ObjectPropertySelect
                  label={i18n.t("map.layerEditor.labelProperty")}
                  numeric={false}
                  objectType={objectTypes.find(
                    (candidate) => candidate.id === draft.objectTypeId
                  )}
                  onChange={(labelPropertyId) => changeDraft((current) => ({
                    ...current,
                    labelPropertyId
                  }))}
                  value={draft.labelPropertyId}
                />
                <ObjectPropertySelect
                  label={i18n.t("map.layerEditor.colorProperty")}
                  objectType={objectTypes.find(
                    (candidate) => candidate.id === draft.objectTypeId
                  )}
                  onChange={(colorPropertyId) => changeDraft((current) => ({
                    ...current,
                    colorPropertyId
                  }))}
                  value={draft.colorPropertyId}
                />
                <ObjectPropertySelect
                  label={i18n.t("map.layerEditor.sizeProperty")}
                  objectType={objectTypes.find(
                    (candidate) => candidate.id === draft.objectTypeId
                  )}
                  onChange={(sizePropertyId) => changeDraft((current) => ({
                    ...current,
                    sizePropertyId
                  }))}
                  value={draft.sizePropertyId}
                />
                <ObjectPropertySelect
                  label={i18n.t("map.layerEditor.heatmapProperty")}
                  objectType={objectTypes.find(
                    (candidate) => candidate.id === draft.objectTypeId
                  )}
                  onChange={(heatmapPropertyId) => changeDraft((current) => ({
                    ...current,
                    heatmapPropertyId
                  }))}
                  value={draft.heatmapPropertyId}
                />
                <ObjectPropertySelect
                  label={i18n.t("map.layerEditor.directionProperty")}
                  objectType={objectTypes.find(
                    (candidate) => candidate.id === draft.objectTypeId
                  )}
                  onChange={(directionPropertyId) => changeDraft((current) => ({
                    ...current,
                    directionPropertyId
                  }))}
                  value={draft.directionPropertyId}
                />
                <FormGroup
                  helperText={i18n.t("map.layerEditor.objectPropertiesDescription")}
                  label={i18n.t("map.layerEditor.filterJson")}
                >
                  <TextArea
                    fill
                    onChange={(event) => changeDraft((current) => ({
                      ...current,
                      objectFilterJson: event.currentTarget.value
                    }))}
                    rows={5}
                    value={draft.objectFilterJson}
                  />
                </FormGroup>
              </>
            ) : draft.sourceType === "saved-object-set" ? (
              <>
                <FormGroup label={i18n.t("map.layerEditor.savedObjectSet")}>
                  <HTMLSelect
                    fill
                    onChange={(event) => selectSavedObjectSet(event.currentTarget.value)}
                    options={[
                      { label: i18n.t("map.layerEditor.chooseSavedObjectSet"), value: "" },
                      ...savedObjectSets.map((objectSet) => ({
                        label: `${objectSet.name} (${objectSet.total})`,
                        value: objectSet.objectSetId
                      }))
                    ]}
                    value={draft.savedObjectSetId}
                  />
                </FormGroup>
                <FormGroup label={i18n.t("map.layerEditor.geometryBinding")}>
                  <HTMLSelect
                    disabled={!draft.objectTypeId}
                    fill
                    onChange={(event) => {
                      const [geometryType, bindingId] = event.currentTarget.value.split(":", 2);
                      changeDraft((current) => ({
                        ...current,
                        objectGeometryType: geometryType === "shape" ? "shape" : "point",
                        objectBindingId: bindingId ?? ""
                      }));
                    }}
                    options={objectBindingOptions(
                      spatialObjectTypes.find((candidate) => candidate.id === draft.objectTypeId),
                      i18n.t("map.layerEditor.chooseGeometryBinding")
                    )}
                    value={draft.objectBindingId
                      ? `${draft.objectGeometryType}:${draft.objectBindingId}`
                      : ":"}
                  />
                </FormGroup>
              </>
            ) : draft.sourceType === "object" ? (
              <>
                <FormGroup label={i18n.t("map.layerEditor.objectType")}>
                  <HTMLSelect
                    fill
                    onChange={(event) => selectObjectType(event.currentTarget.value)}
                    options={[
                      { label: i18n.t("map.layerEditor.chooseObjectType"), value: "" },
                      ...spatialObjectTypes.map((objectType) => ({
                        label: objectTypeDisplayName(objectType, i18n),
                        value: objectType.id
                      }))
                    ]}
                    value={draft.objectTypeId}
                  />
                </FormGroup>
                <FormGroup label={i18n.t("map.layerEditor.geometryBinding")}>
                  <HTMLSelect
                    disabled={!draft.objectTypeId}
                    fill
                    onChange={(event) => {
                      const [geometryType, bindingId] = event.currentTarget.value.split(":", 2);
                      changeDraft((current) => ({
                        ...current,
                        objectGeometryType: geometryType === "shape" ? "shape" : "point",
                        objectBindingId: bindingId ?? ""
                      }));
                    }}
                    options={objectBindingOptions(
                      spatialObjectTypes.find((candidate) => candidate.id === draft.objectTypeId),
                      i18n.t("map.layerEditor.chooseGeometryBinding")
                    )}
                    value={draft.objectBindingId
                      ? `${draft.objectGeometryType}:${draft.objectBindingId}`
                      : ":"}
                  />
                </FormGroup>
                <FormGroup
                  helperText={i18n.t("map.layerEditor.filterDescription")}
                  label={i18n.t("map.layerEditor.filterJson")}
                >
                  <TextArea
                    fill
                    onChange={(event) => changeDraft((current) => ({
                      ...current,
                      objectFilterJson: event.currentTarget.value
                    }))}
                    placeholder='{"kind":"property","propertyId":"status","operator":"equals","value":"active"}'
                    rows={7}
                    value={draft.objectFilterJson}
                  />
                </FormGroup>
              </>
            ) : draft.sourceType === "geojson" ? (
              <>
                <Checkbox
                  checked={draft.useInlineGeoJson}
                  label={i18n.t("map.layerEditor.inlineGeoJson")}
                  onChange={(event) => changeDraft((current) => ({
                    ...current,
                    useInlineGeoJson: event.currentTarget.checked
                  }))}
                />
                {draft.useInlineGeoJson ? (
                  <TextArea
                    aria-label={i18n.t("map.layerEditor.geoJsonDocument")}
                    fill
                    onChange={(event) => changeDraft((current) => ({
                      ...current,
                      inlineGeoJson: event.currentTarget.value
                    }))}
                    rows={9}
                    value={draft.inlineGeoJson}
                  />
                ) : (
                  <FormGroup label={i18n.t("map.layerEditor.geoJsonUrl")}>
                    <InputGroup
                      onChange={(event) => changeDraft((current) => ({
                        ...current,
                        sourceUrl: event.currentTarget.value
                      }))}
                      placeholder="https://…/data.geojson"
                      value={draft.sourceUrl}
                    />
                  </FormGroup>
                )}
              </>
            ) : (
              <>
                <FormGroup label={i18n.t(
                  draft.sourceType === "vector"
                    ? "map.layerEditor.mvtUrl"
                    : "map.layerEditor.rasterUrl"
                )}>
                  <InputGroup
                    onChange={(event) => changeDraft((current) => ({
                      ...current,
                      sourceUrl: event.currentTarget.value
                    }))}
                    placeholder="https://…/{z}/{x}/{y}"
                    value={draft.sourceUrl}
                  />
                </FormGroup>
                <div className="map-layer-editor__number-row">
                  <FormGroup label={i18n.t("map.layerEditor.minZoom")}>
                    <NumericInput
                      max={24}
                      min={0}
                      onValueChange={(value) => changeDraft((current) => ({
                        ...current, minZoom: value
                      }))}
                      value={draft.minZoom}
                    />
                  </FormGroup>
                  <FormGroup label={i18n.t("map.layerEditor.maxZoom")}>
                    <NumericInput
                      max={24}
                      min={0}
                      onValueChange={(value) => changeDraft((current) => ({
                        ...current, maxZoom: value
                      }))}
                      value={draft.maxZoom}
                    />
                  </FormGroup>
                  {draft.sourceType === "raster" ? (
                    <FormGroup label={i18n.t("map.layerEditor.tileSize")}>
                      <HTMLSelect
                        onChange={(event) => changeDraft((current) => ({
                          ...current,
                          tileSize: event.currentTarget.value === "512" ? 512 : 256
                        }))}
                        options={["256", "512"]}
                        value={String(draft.tileSize)}
                      />
                    </FormGroup>
                  ) : null}
                </div>
              </>
            )}
          </section>
          <section>
            {draft.sourceType === "mapbox" || draft.sourceType === "object-properties"
              ? null
              : <header className="map-layer-editor__section-header">
              <h3>{i18n.t("map.layerEditor.displays")}</h3>
              {draft.sourceType === "raster" ? null : (
                <HTMLSelect
                  onChange={(event) => addDisplay(event.currentTarget.value as "circle" | "line" | "fill")}
                  options={[
                    { label: i18n.t("map.layerEditor.addDisplay"), value: "" },
                    { label: i18n.t("map.layerEditor.display.circle"), value: "circle" },
                    { label: i18n.t("map.layerEditor.display.line"), value: "line" },
                    { label: i18n.t("map.layerEditor.display.fill"), value: "fill" }
                  ]}
                  value=""
                />
              )}
            </header>}
            {draft.sourceType === "mapbox" || draft.sourceType === "object-properties" ? (
              <Callout icon="code">
                {i18n.t(
                  draft.sourceType === "mapbox"
                    ? "map.layerEditor.mapboxDisplaysDescription"
                    : "map.layerEditor.objectPropertiesDisplaysDescription"
                )}
              </Callout>
            ) : <div className="map-layer-editor__displays">
              {draft.displays.map((display, index) => (
                <Card compact key={`${display.id}-${index}`}>
                  <header>
                    <strong>{i18n.t(`map.layerEditor.display.${display.type}`)}</strong>
                    {draft.displays.length > 1 ? (
                      <Button
                        aria-label={i18n.t("map.layerEditor.removeDisplay")}
                        icon="trash"
                        minimal
                        onClick={() => changeDraft((current) => ({
                          ...current,
                          displays: current.displays.filter((_, candidate) => candidate !== index)
                        }))}
                      />
                    ) : null}
                  </header>
                  {draft.sourceType === "vector" ? (
                    <FormGroup label={i18n.t("map.layerEditor.sourceLayer")}>
                      <InputGroup
                        onChange={(event) => updateDisplay(index, {
                          sourceLayer: event.currentTarget.value
                        })}
                        value={display.sourceLayer}
                      />
                    </FormGroup>
                  ) : null}
                  {display.type === "raster" ? (
                    <FormGroup label={i18n.t("map.layerEditor.sampling")}>
                      <HTMLSelect
                        onChange={(event) => updateDisplay(index, {
                          sampling: event.currentTarget.value === "nearest" ? "nearest" : "linear"
                        })}
                        options={[
                          { label: i18n.t("map.layerEditor.sampling.linear"), value: "linear" },
                          { label: i18n.t("map.layerEditor.sampling.nearest"), value: "nearest" }
                        ]}
                        value={display.sampling}
                      />
                    </FormGroup>
                  ) : (
                    <FormGroup label={i18n.t("map.layerEditor.color")}>
                      <input
                        onChange={(event) => updateDisplay(index, { color: event.currentTarget.value })}
                        type="color"
                        value={display.color}
                      />
                    </FormGroup>
                  )}
                  <FormGroup label={i18n.t("map.opacity")}>
                    <input
                      max="1"
                      min="0"
                      onChange={(event) => updateDisplay(index, {
                        opacity: Number(event.currentTarget.value)
                      })}
                      step="0.05"
                      type="range"
                      value={display.opacity}
                    />
                  </FormGroup>
                </Card>
              ))}
            </div>}
          </section>
          {error ? <Callout intent="danger">{error}</Callout> : null}
          {validationMessage ? <Callout intent="warning">{validationMessage}</Callout> : null}
        </aside>
        <main className="map-layer-editor__preview">
          <header>
            <div>
              <h3>{i18n.t("map.layerEditor.preview")}</h3>
              <span>{i18n.t("map.layerEditor.previewDescription")}</span>
            </div>
            <Tag icon={validation.configuration ? "tick-circle" : "warning-sign"} minimal>
              {validation.configuration
                ? i18n.t("map.layerEditor.previewReady")
                : i18n.t("map.layerEditor.previewWaiting")}
            </Tag>
          </header>
          <MapLayerPreview
            configuration={validation.configuration}
            name={name}
            projectId={binding.projectId}
            resourceId={binding.resourceId}
          />
        </main>
      </div>
    </section>
  );
}

function objectBindingOptions(
  objectType: ObjectType | undefined,
  placeholder: string
): Array<{ label: string; value: string }> {
  return [
    { label: placeholder, value: ":" },
    ...(objectType?.spatial?.pointBindings ?? []).map((binding) => ({
      label: binding.bindingId,
      value: `point:${binding.bindingId}`
    })),
    ...(objectType?.spatial?.shapeBindings ?? []).map((binding) => ({
      label: binding.bindingId,
      value: `shape:${binding.bindingId}`
    }))
  ];
}

function ObjectPropertySelect({
  label,
  numeric = true,
  objectType,
  onChange,
  required = false,
  value
}: {
  label: string;
  numeric?: boolean;
  objectType: ObjectType | undefined;
  onChange: (propertyId: string) => void;
  required?: boolean;
  value: string;
}) {
  const i18n = useI18n();
  const properties = (objectType?.properties ?? []).filter(
    (property) => !numeric || ontologyPropertyTypeIsNumeric(property.type)
  );
  return (
    <FormGroup label={label}>
      <HTMLSelect
        disabled={!objectType}
        fill
        onChange={(event) => onChange(event.currentTarget.value)}
        options={[
          {
            label: i18n.t(
              required
                ? "map.layerEditor.chooseProperty"
                : "map.layerEditor.noProperty"
            ),
            value: ""
          },
          ...properties.map((property) => ({
            label: propertyDisplayName(property, i18n),
            value: property.id
          }))
        ]}
        value={value}
      />
    </FormGroup>
  );
}
