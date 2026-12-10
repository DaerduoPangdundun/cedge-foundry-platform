import type { PlatformProjectResourceRecord } from "#shared/projects";
import { Callout, FormGroup, HTMLSelect, InputGroup, Intent, Spinner, Switch } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { useI18n } from "../../../../i18n/context";
import { listVertexGraphs } from "../../../vertex/client/vertexClient";
import { workshopTextWidgetBinding } from "../../model/mapTemplateRuntime";
import type {
  ObjectSetVariable,
  PlacedWidget,
  WorkshopVertexGraphWidgetConfiguration
} from "../../workshopTypes";

export function WorkshopVertexGraphWidgetSetup({
  objectVariables,
  placedWidgets,
  projectId,
  selectedWidgetInstance,
  onChange
}: {
  objectVariables: ObjectSetVariable[];
  placedWidgets: PlacedWidget[];
  projectId?: string;
  selectedWidgetInstance: PlacedWidget;
  onChange: (updates: Partial<WorkshopVertexGraphWidgetConfiguration>) => void;
}) {
  const i18n = useI18n();
  const [graphs, setGraphs] = useState<PlatformProjectResourceRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const sourceMode = selectedWidgetInstance.vertexSourceMode ?? "static";
  const textWidgets = placedWidgets.filter((widget) => widget.kind === "textInput");

  useEffect(() => {
    if (!projectId || sourceMode !== "static") {
      setGraphs([]);
      setError("");
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    void listVertexGraphs(projectId)
      .then((resources) => { if (!cancelled) setGraphs(resources); })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setGraphs([]);
          setError(cause instanceof Error ? cause.message : i18n.t("workshop.vertexSetup.loadFailed"));
        }
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [i18n, projectId, sourceMode]);

  function outputSelect(
    label: string,
    value: string | undefined,
    key: "vertexSelectedObjectsVariableId" | "vertexVisibleObjectsVariableId"
  ) {
    return (
      <FormGroup label={label}>
        <HTMLSelect fill value={value ?? ""} onChange={(event) => onChange({ [key]: event.currentTarget.value || undefined })}>
          <option value="">{i18n.t("workshop.vertexSetup.noOutput")}</option>
          {objectVariables.map((variable) => <option key={variable.id} value={variable.id}>{variable.name} ({variable.objectTypeId})</option>)}
        </HTMLSelect>
      </FormGroup>
    );
  }

  return (
    <>
      <section className="workshop-config-section">
        <h3>{i18n.t("workshop.vertexSetup.inputTitle")}</h3>
        <Callout icon="shield" intent={Intent.PRIMARY}>
          {i18n.t("workshop.vertexSetup.securityDescription")}
        </Callout>
        <FormGroup label={i18n.t("workshop.vertexSetup.inputMode")}>
          <HTMLSelect fill value={sourceMode} onChange={(event) => {
            const next = event.currentTarget.value === "variable" ? "variable" : "static";
            onChange({
              vertexSourceMode: next,
              ...(next === "static" ? { vertexResourceBinding: undefined } : { vertexResourceId: undefined })
            });
          }}>
            <option value="static">{i18n.t("workshop.vertexSetup.staticResource")}</option>
            <option value="variable">{i18n.t("workshop.vertexSetup.ridFromVariable")}</option>
          </HTMLSelect>
        </FormGroup>
        {sourceMode === "static" ? (
          <FormGroup label={i18n.t("workshop.vertexSetup.vertexGraph")} helperText={loading ? i18n.t("workshop.vertexSetup.loadingResources") : undefined}>
            <HTMLSelect fill disabled={!projectId || loading} value={selectedWidgetInstance.vertexResourceId ?? ""} onChange={(event) => onChange({
              vertexProjectId: projectId,
              vertexResourceId: event.currentTarget.value || undefined
            })}>
              <option value="">{i18n.t("workshop.vertexSetup.selectGraph")}</option>
              {graphs.map((graph) => <option key={graph.resourceId} value={graph.resourceId}>{graph.name}</option>)}
            </HTMLSelect>
            {loading ? <Spinner size={16} /> : null}
          </FormGroup>
        ) : (
          <FormGroup label={i18n.t("workshop.vertexSetup.ridBinding")} helperText={i18n.t("workshop.vertexSetup.ridBindingHelp")}>
            <HTMLSelect fill value={selectedWidgetInstance.vertexResourceBinding ?? ""} onChange={(event) => onChange({ vertexResourceBinding: event.currentTarget.value || undefined })}>
              <option value="">{i18n.t("workshop.vertexSetup.selectTextInput")}</option>
              {textWidgets.map((widget) => <option key={widget.id} value={workshopTextWidgetBinding(widget.id)}>{widget.textInputValueName ?? widget.textInputLabel ?? widget.id}</option>)}
            </HTMLSelect>
          </FormGroup>
        )}
        {error ? <Callout intent={Intent.DANGER} icon="error">{error}</Callout> : null}
        <FormGroup label={i18n.t("workshop.vertexSetup.incompleteMessage")}>
          <InputGroup value={selectedWidgetInstance.vertexIncompleteInputsMessage ?? ""} placeholder={i18n.t("workshop.vertexSetup.incompletePlaceholder")} onChange={(event) => onChange({ vertexIncompleteInputsMessage: event.currentTarget.value || undefined })} />
        </FormGroup>
      </section>

      <section className="workshop-config-section">
        <h3>{i18n.t("workshop.vertexSetup.outputs")}</h3>
        {outputSelect(i18n.t("workshop.vertexSetup.selectedObjects"), selectedWidgetInstance.vertexSelectedObjectsVariableId, "vertexSelectedObjectsVariableId")}
        {outputSelect(i18n.t("workshop.vertexSetup.visibleObjects"), selectedWidgetInstance.vertexVisibleObjectsVariableId, "vertexVisibleObjectsVariableId")}
        {selectedWidgetInstance.vertexSelectedObjectsVariableId && selectedWidgetInstance.vertexSelectedObjectsVariableId === selectedWidgetInstance.vertexVisibleObjectsVariableId ? (
          <Callout intent={Intent.WARNING} icon="warning-sign">{i18n.t("workshop.vertexSetup.distinctOutputs")}</Callout>
        ) : null}
      </section>

      <section className="workshop-config-section">
        <h3>{i18n.t("workshop.vertexSetup.interactionTitle")}</h3>
        <Switch checked={selectedWidgetInstance.vertexReadOnly ?? true} label={i18n.t("workshop.vertexSetup.readOnly")} onChange={(event) => onChange({ vertexReadOnly: event.currentTarget.checked })} />
        <Switch checked={selectedWidgetInstance.vertexEnableTransition ?? true} label={i18n.t("workshop.vertexSetup.allowTransition")} onChange={(event) => onChange({ vertexEnableTransition: event.currentTarget.checked })} />
        <Switch checked={selectedWidgetInstance.vertexEnablePngExport ?? false} label={i18n.t("workshop.vertexSetup.allowPngExport")} onChange={(event) => onChange({ vertexEnablePngExport: event.currentTarget.checked })} />
        <Switch checked={selectedWidgetInstance.vertexShowLegendPanel ?? true} label={i18n.t("workshop.vertexSetup.showLegend")} onChange={(event) => onChange({ vertexShowLegendPanel: event.currentTarget.checked })} />
        <Switch checked={selectedWidgetInstance.vertexShowTimeSelection ?? true} label={i18n.t("workshop.vertexSetup.showTimeSelection")} onChange={(event) => onChange({ vertexShowTimeSelection: event.currentTarget.checked })} />
        <Switch checked={selectedWidgetInstance.vertexEnableTimeline ?? true} label={i18n.t("workshop.vertexSetup.enableTimeline")} onChange={(event) => onChange({ vertexEnableTimeline: event.currentTarget.checked })} />
        <Switch disabled={selectedWidgetInstance.vertexEnableTimeline === false} checked={selectedWidgetInstance.vertexTimelineOpen ?? true} label={i18n.t("workshop.vertexSetup.openTimeline")} onChange={(event) => onChange({ vertexTimelineOpen: event.currentTarget.checked })} />
        <Switch checked={selectedWidgetInstance.vertexShowInfoPanel ?? true} label={i18n.t("workshop.vertexSetup.showSelectionInfo")} onChange={(event) => onChange({ vertexShowInfoPanel: event.currentTarget.checked })} />
        <Switch disabled={selectedWidgetInstance.vertexReadOnly ?? true} checked={selectedWidgetInstance.vertexEnableAddObject ?? false} label={i18n.t("workshop.vertexSetup.allowAddObjects")} onChange={(event) => onChange({ vertexEnableAddObject: event.currentTarget.checked })} />
      </section>
    </>
  );
}
