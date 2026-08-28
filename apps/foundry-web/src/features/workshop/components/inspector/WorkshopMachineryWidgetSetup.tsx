import { Callout, HTMLSelect, Spinner, Switch } from "@blueprintjs/core";
import { MACHINERY_RESOURCE_TYPE } from "#shared/machinery";
import type {
  PlatformProjectResourceListResponse,
  PlatformProjectResourceRecord,
} from "#shared/projects";
import { useEffect, useState } from "react";
import { apiGet } from "../../../../shared/api";
import type {
  ObjectSetVariable,
  PlacedWidget,
  WorkshopMachineryWidgetConfiguration,
} from "../../workshopTypes";
import { isWorkshopSavedObjectSetVariable } from "../../workshopScope";
import {
  machineryWidgetSettingsFromUnknown,
  patchMachineryWidgetSettings,
} from "../../model/machineryWidgetSettingsModel";
import {
  ObjectSetVariableSelect,
  objectSetVariableDisplayName,
} from "./WorkshopObjectSetVariableControls";
import { useI18n } from "../../../../i18n/context";
import type { ObjectType } from "../../../../shared/types";

export function WorkshopMachineryWidgetSetup({
  objectTypes,
  objectVariables,
  projectId,
  selectedWidget,
  widgetVariable,
  onChange,
  onWidgetVariableChange,
}: {
  objectTypes: ObjectType[];
  objectVariables: ObjectSetVariable[];
  projectId?: string;
  selectedWidget: PlacedWidget;
  widgetVariable: ObjectSetVariable | null;
  onChange: (updates: Partial<WorkshopMachineryWidgetConfiguration>) => void;
  onWidgetVariableChange: (variableId: string) => void;
}) {
  const i18n = useI18n();
  const [resources, setResources] = useState<PlatformProjectResourceRecord[]>(
    [],
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!projectId) {
      setResources([]);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void apiGet<PlatformProjectResourceListResponse>(
      `/api/projects/${encodeURIComponent(projectId)}/resources?limit=100&resourceType=${MACHINERY_RESOURCE_TYPE}`,
      { signal: controller.signal },
    )
      .then((response) => {
        const active = response.items.filter(
          (resource) => resource.status !== "archived",
        );
        setResources(active);
        if (!selectedWidget.machineryResourceId && active.length === 1) {
          onChange({ machineryResourceId: active[0]!.resourceId });
        }
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted)
          setError(
            reason instanceof Error
              ? reason.message
              : "Unable to load Machinery resources.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [projectId, selectedWidget.machineryResourceId]);
  const inputVariables = objectVariables.filter(
    isWorkshopSavedObjectSetVariable,
  );
  const outputVariable = objectVariables.find(
    (variable) => variable.id === selectedWidget.outputVariableId,
  );
  const machinerySettings = machineryWidgetSettingsFromUnknown(
    selectedWidget.machinerySettings,
  );
  return (
    <section className="workshop-config-section">
      <h3>Machinery Overview setup</h3>
      <label>
        <span>Machinery resource</span>
        {loading ? (
          <Spinner size={18} />
        ) : (
          <HTMLSelect
            fill
            value={selectedWidget.machineryResourceId ?? ""}
            onChange={(event) =>
              onChange({
                machineryResourceId: event.currentTarget.value || undefined,
              })
            }
          >
            <option value="">Select a Machinery process</option>
            {resources.map((resource) => (
              <option key={resource.resourceId} value={resource.resourceId}>
                {resource.name}
              </option>
            ))}
          </HTMLSelect>
        )}
      </label>
      {error ? <Callout intent="danger">{error}</Callout> : null}
      {!loading && !error && !resources.length ? (
        <Callout icon="info-sign">
          No Machinery resource is published in this project.
        </Callout>
      ) : null}
      <label>
        <span>Root-process ObjectSet input</span>
        <ObjectSetVariableSelect
          objectTypes={objectTypes}
          objectVariables={inputVariables}
          value={widgetVariable?.id ?? ""}
          onChange={onWidgetVariableChange}
        />
      </label>
      <label>
        <span>Dynamic ObjectSet output</span>
        <div className="workshop-config-muted">
          {outputVariable
            ? objectSetVariableDisplayName(
                outputVariable,
                objectVariables,
                i18n,
              )
            : "No output"}
        </div>
      </label>
      <label>
        <span>Default metric view</span>
        <HTMLSelect
          fill
          value={machinerySettings.activeMetricViewId}
          onChange={(event) =>
            onChange({
              machinerySettings: patchMachineryWidgetSettings(
                machinerySettings,
                { activeMetricViewId: event.currentTarget.value },
              ),
            })
          }
        >
          {machinerySettings.metricViews.map((view) => (
            <option key={view.id} value={view.id}>
              {view.label}
            </option>
          ))}
        </HTMLSelect>
      </label>
      <Switch
        checked={machinerySettings.analysisPanel !== "hidden"}
        label="Show path explorer and duration distribution"
        onChange={(event) =>
          onChange({
            machinerySettings: patchMachineryWidgetSettings(
              machinerySettings,
              { analysisPanel: event.currentTarget.checked ? "paths" : "hidden" },
            ),
          })
        }
      />
    </section>
  );
}
