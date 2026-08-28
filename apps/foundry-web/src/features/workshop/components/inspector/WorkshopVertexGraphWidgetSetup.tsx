import type { PlatformProjectResourceRecord } from "#shared/projects";
import { Callout, FormGroup, HTMLSelect, InputGroup, Intent, Spinner, Switch } from "@blueprintjs/core";
import { useEffect, useState } from "react";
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
          setError(cause instanceof Error ? cause.message : "Vertex graphs could not be loaded.");
        }
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [projectId, sourceMode]);

  function outputSelect(
    label: string,
    value: string | undefined,
    key: "vertexSelectedObjectsVariableId" | "vertexVisibleObjectsVariableId"
  ) {
    return (
      <FormGroup label={label}>
        <HTMLSelect fill value={value ?? ""} onChange={(event) => onChange({ [key]: event.currentTarget.value || undefined })}>
          <option value="">No output</option>
          {objectVariables.map((variable) => <option key={variable.id} value={variable.id}>{variable.name} ({variable.objectTypeId})</option>)}
        </HTMLSelect>
      </FormGroup>
    );
  }

  return (
    <>
      <section className="workshop-config-section">
        <h3>Vertex Graph input</h3>
        <Callout icon="shield" intent={Intent.PRIMARY}>
          The embedded graph is loaded by resource ID under the current user and project ACL. Workshop does not copy graph data or elevate access.
        </Callout>
        <FormGroup label="Input mode">
          <HTMLSelect fill value={sourceMode} onChange={(event) => {
            const next = event.currentTarget.value === "variable" ? "variable" : "static";
            onChange({
              vertexSourceMode: next,
              ...(next === "static" ? { vertexResourceBinding: undefined } : { vertexResourceId: undefined })
            });
          }}>
            <option value="static">Static graph resource</option>
            <option value="variable">Graph RID from variable</option>
          </HTMLSelect>
        </FormGroup>
        {sourceMode === "static" ? (
          <FormGroup label="Vertex graph" helperText={loading ? "Loading governed project resources..." : undefined}>
            <HTMLSelect fill disabled={!projectId || loading} value={selectedWidgetInstance.vertexResourceId ?? ""} onChange={(event) => onChange({
              vertexProjectId: projectId,
              vertexResourceId: event.currentTarget.value || undefined
            })}>
              <option value="">Select a graph</option>
              {graphs.map((graph) => <option key={graph.resourceId} value={graph.resourceId}>{graph.name}</option>)}
            </HTMLSelect>
            {loading ? <Spinner size={16} /> : null}
          </FormGroup>
        ) : (
          <FormGroup label="Graph RID binding" helperText="Bind a Text Input containing a governed Vertex graph RID.">
            <HTMLSelect fill value={selectedWidgetInstance.vertexResourceBinding ?? ""} onChange={(event) => onChange({ vertexResourceBinding: event.currentTarget.value || undefined })}>
              <option value="">Select a Text Input</option>
              {textWidgets.map((widget) => <option key={widget.id} value={workshopTextWidgetBinding(widget.id)}>{widget.textInputValueName ?? widget.textInputLabel ?? widget.id}</option>)}
            </HTMLSelect>
          </FormGroup>
        )}
        {error ? <Callout intent={Intent.DANGER} icon="error">{error}</Callout> : null}
        <FormGroup label="Incomplete inputs message">
          <InputGroup value={selectedWidgetInstance.vertexIncompleteInputsMessage ?? ""} placeholder="Select a governed Vertex graph resource." onChange={(event) => onChange({ vertexIncompleteInputsMessage: event.currentTarget.value || undefined })} />
        </FormGroup>
      </section>

      <section className="workshop-config-section">
        <h3>Outputs</h3>
        {outputSelect("Selected objects", selectedWidgetInstance.vertexSelectedObjectsVariableId, "vertexSelectedObjectsVariableId")}
        {outputSelect("Visible objects", selectedWidgetInstance.vertexVisibleObjectsVariableId, "vertexVisibleObjectsVariableId")}
        {selectedWidgetInstance.vertexSelectedObjectsVariableId && selectedWidgetInstance.vertexSelectedObjectsVariableId === selectedWidgetInstance.vertexVisibleObjectsVariableId ? (
          <Callout intent={Intent.WARNING} icon="warning-sign">Selected and visible outputs must use different ObjectSet variables.</Callout>
        ) : null}
      </section>

      <section className="workshop-config-section">
        <h3>Interaction and interface</h3>
        <Switch checked={selectedWidgetInstance.vertexReadOnly ?? true} label="Read-only graph" onChange={(event) => onChange({ vertexReadOnly: event.currentTarget.checked })} />
        <Switch checked={selectedWidgetInstance.vertexEnableTransition ?? true} label="Allow transition to Vertex" onChange={(event) => onChange({ vertexEnableTransition: event.currentTarget.checked })} />
        <Switch checked={selectedWidgetInstance.vertexEnablePngExport ?? false} label="Allow PNG export" onChange={(event) => onChange({ vertexEnablePngExport: event.currentTarget.checked })} />
        <Switch checked={selectedWidgetInstance.vertexShowLegendPanel ?? true} label="Show legend" onChange={(event) => onChange({ vertexShowLegendPanel: event.currentTarget.checked })} />
        <Switch checked={selectedWidgetInstance.vertexShowTimeSelection ?? true} label="Show time selection" onChange={(event) => onChange({ vertexShowTimeSelection: event.currentTarget.checked })} />
        <Switch checked={selectedWidgetInstance.vertexEnableTimeline ?? true} label="Enable event timeline" onChange={(event) => onChange({ vertexEnableTimeline: event.currentTarget.checked })} />
        <Switch disabled={selectedWidgetInstance.vertexEnableTimeline === false} checked={selectedWidgetInstance.vertexTimelineOpen ?? true} label="Open timeline by default" onChange={(event) => onChange({ vertexTimelineOpen: event.currentTarget.checked })} />
        <Switch checked={selectedWidgetInstance.vertexShowInfoPanel ?? true} label="Show selection information" onChange={(event) => onChange({ vertexShowInfoPanel: event.currentTarget.checked })} />
        <Switch disabled={selectedWidgetInstance.vertexReadOnly ?? true} checked={selectedWidgetInstance.vertexEnableAddObject ?? false} label="Allow adding objects" onChange={(event) => onChange({ vertexEnableAddObject: event.currentTarget.checked })} />
      </section>
    </>
  );
}
