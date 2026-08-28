import {
  normalizeWorkshopMapOverlayLayers,
  type WorkshopMapDrawingConfiguration,
  type WorkshopVariable,
  type WorkshopWidgetInstance
} from "#shared/workshop";
import type { ActionType } from "../../../../shared/types";
import {
  Button,
  Callout,
  Card,
  Dialog,
  FormGroup,
  HTMLSelect,
  NumericInput,
  Switch
} from "@blueprintjs/core";
import { useEffect, useState, type ReactNode } from "react";
import { useI18n } from "../../../../i18n/context";
import { MapOverlayPicker } from "../../../map/components/dialogs/MapOverlayPicker";
import {
  mapOverlayFromResource,
  type MapOverlayDefinition
} from "../../../map/model/overlays/mapOverlays";
import { loadMapOverlayResources } from "../../../map/runtime/services/mapResourceService";
import { WorkshopMapDrawingConfigurationEditor } from "./WorkshopMapDrawingConfigurationEditor";
import { WorkshopMapInterfaceConfigurationEditor } from "./WorkshopMapInterfaceConfigurationEditor";
import { WorkshopMapLocalConfigurationEditor } from "./WorkshopMapLocalConfigurationEditor";
import { WorkshopMapTemplateConfigurationEditor } from "./WorkshopMapTemplateConfigurationEditor";

export function WorkshopMapConfigurationEditor({
  actionTypes,
  projectId,
  variables,
  widget,
  onChange,
  onOpenDataPanel
}: {
  actionTypes: ActionType[];
  projectId: string;
  variables: WorkshopVariable[];
  widget: WorkshopWidgetInstance;
  onChange: (widget: WorkshopWidgetInstance) => void;
  onOpenDataPanel?: () => void;
}) {
  const i18n = useI18n();
  const configuration = widget.configuration;
  const layerMode = configuration.mapLayerConfigurationMode === "template" ? "template" : "local";
  const patch = (next: Record<string, unknown>) => onChange({
    ...widget,
    configuration: { ...configuration, ...next }
  });
  return <>
    <WorkshopMapSettingsDisclosure label={i18n.t("workshop.map.layers")} defaultOpen>
      <Card compact>
        <FormGroup label={i18n.t("workshop.map.configurationSource")}>
          <HTMLSelect fill value={layerMode} onChange={(event) => patch({ mapLayerConfigurationMode: event.currentTarget.value })}>
            <option value="local">{i18n.t("workshop.map.localConfigurationRecommended")}</option>
            <option value="template">{i18n.t("workshop.map.importTemplate")}</option>
          </HTMLSelect>
        </FormGroup>
        {layerMode === "template" ? <WorkshopMapTemplateConfigurationEditor
          actionTypes={actionTypes}
          projectId={projectId}
          variables={variables}
          widget={widget}
          onChange={onChange}
        /> : null}
      </Card>
    </WorkshopMapSettingsDisclosure>
    {layerMode === "local" ? <WorkshopMapSettingsDisclosure label={i18n.t("workshop.map.localObjectLayers")} defaultOpen>
      <WorkshopMapLocalConfigurationEditor
        projectId={projectId}
        variables={variables}
        widget={widget}
        onChange={onChange}
        onOpenDataPanel={onOpenDataPanel}
        showHeading={false}
      />
    </WorkshopMapSettingsDisclosure> : null}
    <WorkshopMapSettingsDisclosure label={i18n.t("workshop.map.timeline")}>
      <WorkshopMapTimelineEditor configuration={configuration} onChange={patch} showHeading={false} />
    </WorkshopMapSettingsDisclosure>
    {layerMode === "local" ? <WorkshopMapSettingsDisclosure label={i18n.t("workshop.map.reusableOverlayLayers")}>
      <WorkshopMapOverlayEditor configuration={configuration} onChange={patch} projectId={projectId} showHeading={false} />
    </WorkshopMapSettingsDisclosure> : null}
    <WorkshopMapSettingsDisclosure label={i18n.t("workshop.map.drawing")}>
      <Card compact>
        <WorkshopMapDrawingConfigurationEditor
          value={typeof configuration.mapDrawing === "object" && configuration.mapDrawing !== null
            ? configuration.mapDrawing as WorkshopMapDrawingConfiguration
            : undefined}
          onChange={(mapDrawing) => patch({ mapDrawing })}
        />
      </Card>
    </WorkshopMapSettingsDisclosure>
    <WorkshopMapSettingsDisclosure label={i18n.t("workshop.map.interface")}>
      <Card compact>
        <WorkshopMapInterfaceConfigurationEditor
          configuration={configuration}
          objectSetVariables={variables.filter((variable) => variable.type.kind === "object_set")}
          onChange={patch}
        />
      </Card>
    </WorkshopMapSettingsDisclosure>
  </>;
}

function WorkshopMapSettingsDisclosure({ children, defaultOpen = false, label }: {
  children: ReactNode;
  defaultOpen?: boolean;
  label: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return <details
    className="workshop-canonical__map-settings-disclosure"
    onToggle={(event) => setOpen(event.currentTarget.open)}
    open={open}
  >
    <summary
      aria-expanded={open}
      className="workshop-canonical__map-settings-summary"
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        setOpen((current) => !current);
      }}
    >
      <span>{label}</span>
    </summary>
    <div className="workshop-canonical__map-settings-body">{children}</div>
  </details>;
}

function WorkshopMapTimelineEditor({
  configuration,
  onChange,
  showHeading = true
}: {
  configuration: Record<string, unknown>;
  onChange: (updates: Record<string, unknown>) => void;
  showHeading?: boolean;
}) {
  const i18n = useI18n();
  return <Card compact>
    {showHeading ? <div className="workshop-canonical__section-heading">{i18n.t("workshop.map.timeline")}</div> : null}
    <Switch checked={configuration.timelineEnabled === true} label={i18n.t("workshop.map.enableTimeline")} onChange={(event) => onChange({ timelineEnabled: event.currentTarget.checked })} />
    <Switch checked={configuration.openTimelineByDefault !== false} label={i18n.t("workshop.map.openTimelineByDefault")} onChange={(event) => onChange({ openTimelineByDefault: event.currentTarget.checked })} />
    <Switch checked={configuration.allowSelectedTimeChange !== false} label={i18n.t("workshop.map.allowSelectedTimeChange")} onChange={(event) => onChange({ allowSelectedTimeChange: event.currentTarget.checked })} />
    <Switch checked={configuration.allowLiveModeToggle !== false} label={i18n.t("workshop.map.allowLiveModeToggle")} onChange={(event) => onChange({ allowLiveModeToggle: event.currentTarget.checked })} />
    <FormGroup label={i18n.t("workshop.map.timeZone")}>
      <HTMLSelect fill value={configuration.timeZone === "utc" ? "utc" : "local"} onChange={(event) => onChange({ timeZone: event.target.value })}>
        <option value="local">{i18n.t("workshop.map.localTime")}</option>
        <option value="utc">UTC</option>
      </HTMLSelect>
    </FormGroup>
    <FormGroup label={i18n.t("workshop.map.timeFormat")}>
      <HTMLSelect fill value={typeof configuration.timeFormat === "string" ? configuration.timeFormat : "local"} onChange={(event) => onChange({ timeFormat: event.target.value })}>
        <option value="local">{i18n.t("workshop.map.localTime")}</option>
        <option value="12-hour">{i18n.t("workshop.map.twelveHour")}</option>
        <option value="24-hour">{i18n.t("workshop.map.twentyFourHour")}</option>
      </HTMLSelect>
    </FormGroup>
  </Card>;
}

export function WorkshopMapOverlayEditor({
  configuration,
  onChange,
  projectId,
  showHeading = true
}: {
  configuration: Record<string, unknown>;
  onChange: (updates: Record<string, unknown>) => void;
  projectId: string;
  showHeading?: boolean;
}) {
  const i18n = useI18n();
  const configuredOverlays = normalizeWorkshopMapOverlayLayers(configuration.mapOverlayLayers) ?? [];
  const [overlayPickerOpen, setOverlayPickerOpen] = useState(false);
  const [availableOverlays, setAvailableOverlays] = useState<MapOverlayDefinition[]>([]);
  const [overlayLoading, setOverlayLoading] = useState(false);
  const [overlayError, setOverlayError] = useState<string | null>(null);
  useEffect(() => {
    if (!projectId) {
      setAvailableOverlays([]);
      return undefined;
    }
    const controller = new AbortController();
    setOverlayLoading(true);
    setOverlayError(null);
    void loadMapOverlayResources(projectId, controller.signal)
      .then((resources) => setAvailableOverlays(resources.flatMap((resource) => {
        const overlay = mapOverlayFromResource(resource);
        return overlay ? [overlay] : [];
      })))
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setOverlayError(reason instanceof Error ? reason.message : String(reason));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setOverlayLoading(false);
      });
    return () => controller.abort();
  }, [projectId]);
  const replaceOverlays = (layers: typeof configuredOverlays) => onChange({ mapOverlayLayers: layers });
  return <Card compact>
    {showHeading ? <div className="workshop-canonical__section-heading">{i18n.t("workshop.map.reusableOverlayLayers")}</div> : null}
    {configuredOverlays.length ? configuredOverlays.map((layer, index) => {
      const definition = availableOverlays.find((overlay) => overlay.resourceId === layer.resourceId);
      return <Card compact key={layer.resourceId}>
        <FormGroup label={definition?.name ?? layer.resourceId} labelInfo={definition?.source.type}>
          <Switch checked={layer.visible !== false} label={i18n.t("workshop.map.visible")} onChange={(event) => replaceOverlays(configuredOverlays.map((candidate, candidateIndex) => (
            candidateIndex === index ? { ...candidate, visible: event.currentTarget.checked } : candidate
          )))} />
          <Switch checked={layer.legendVisible !== false} label={i18n.t("workshop.map.showInLayerLegend")} onChange={(event) => replaceOverlays(configuredOverlays.map((candidate, candidateIndex) => (
            candidateIndex === index ? { ...candidate, legendVisible: event.currentTarget.checked } : candidate
          )))} />
          <NumericInput
            fill
            max={1}
            min={0}
            minorStepSize={0.05}
            placeholder={i18n.t("workshop.map.opacity")}
            stepSize={0.1}
            value={layer.opacity ?? 1}
            onValueChange={(opacity) => Number.isFinite(opacity) && replaceOverlays(configuredOverlays.map((candidate, candidateIndex) => (
              candidateIndex === index ? { ...candidate, opacity } : candidate
            )))}
          />
        </FormGroup>
        <Button icon="trash" intent="danger" minimal onClick={() => replaceOverlays(configuredOverlays.filter((_, candidateIndex) => candidateIndex !== index))} text={i18n.t("workshop.map.removeOverlay")} />
      </Card>;
    }) : <Callout icon="layers">{i18n.t("workshop.map.noReusableOverlayLayers")}</Callout>}
    <Button disabled={!projectId} icon="add" onClick={() => setOverlayPickerOpen(true)} text={i18n.t("workshop.map.addMapLayer")} />
    <Dialog className="map-application__add-dialog" isOpen={overlayPickerOpen} onClose={() => setOverlayPickerOpen(false)} title={i18n.t("workshop.map.addReusableMapLayers")}>
      <MapOverlayPicker
        activeResourceIds={new Set(configuredOverlays.map((layer) => layer.resourceId))}
        available={availableOverlays}
        error={overlayError}
        loading={overlayLoading}
        onAdd={(resourceIds) => replaceOverlays([
          ...configuredOverlays,
          ...resourceIds
            .filter((resourceId) => !configuredOverlays.some((layer) => layer.resourceId === resourceId))
            .map((resourceId) => ({ resourceId }))
        ])}
        onClose={() => setOverlayPickerOpen(false)}
        projectId={projectId}
      />
    </Dialog>
  </Card>;
}
