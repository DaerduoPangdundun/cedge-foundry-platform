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
              : i18n.t("workshop.machinerySetup.loadFailed"),
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [i18n, projectId, selectedWidget.machineryResourceId]);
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
      <h3>{i18n.t("workshop.machinerySetup.title")}</h3>
      <label>
        <span>{i18n.t("workshop.machinerySetup.resource")}</span>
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
            <option value="">{i18n.t("workshop.machinerySetup.selectProcess")}</option>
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
          {i18n.t("workshop.machinerySetup.noPublishedResource")}
        </Callout>
      ) : null}
      <label>
        <span>{i18n.t("workshop.machinerySetup.rootProcessInput")}</span>
        <ObjectSetVariableSelect
          objectTypes={objectTypes}
          objectVariables={inputVariables}
          value={widgetVariable?.id ?? ""}
          onChange={onWidgetVariableChange}
        />
      </label>
      <label>
        <span>{i18n.t("workshop.machinerySetup.dynamicOutput")}</span>
        <div className="workshop-config-muted">
          {outputVariable
            ? objectSetVariableDisplayName(
                outputVariable,
                objectVariables,
                i18n,
              )
            : i18n.t("workshop.machinerySetup.noOutput")}
        </div>
      </label>
      <label>
        <span>{i18n.t("workshop.machinerySetup.defaultMetricView")}</span>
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
        label={i18n.t("workshop.machinerySetup.showAnalysis")}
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
