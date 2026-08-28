import {
  Button,
  Card,
  FormGroup,
  HTMLSelect,
  InputGroup,
  NumericInput,
  Switch,
} from "@blueprintjs/core";
import type {
  MachineryMetricColorRule,
  MachineryMetricView,
  MachineryWidgetSettings,
} from "#shared/machinery";
import { useEffect, useState } from "react";
import type { WorkshopWidgetInstance } from "#shared/workshop";
import { useI18n } from "../../../i18n/context";
import {
  addMachineryMetricView,
  addMachineryColorRule,
  machineryWidgetSettingsFromUnknown,
  moveMachineryMetricView,
  moveMachineryColorRule,
  patchMachineryMetricView,
  patchMachineryColorRule,
  patchMachineryWidgetSettings,
  removeMachineryColorRule,
  removeMachineryMetricView,
} from "../model/machineryWidgetSettingsModel";

export function WorkshopMachinerySettingsEditor({
  showHeading = true,
  widget,
  onChange,
}: {
  showHeading?: boolean;
  widget: WorkshopWidgetInstance;
  onChange: (widget: WorkshopWidgetInstance) => void;
}) {
  const i18n = useI18n();
  const settings = machineryWidgetSettingsFromUnknown(
    widget.configuration.machinerySettings,
  );
  const [expandedMetricViewIds, setExpandedMetricViewIds] = useState<Set<string>>(
    () => new Set([settings.activeMetricViewId]),
  );
  const metricViewIdsKey = settings.metricViews.map((view) => view.id).join("|");

  // Keep disclosure state scoped to the selected Workshop widget. Without
  // this reset, switching between Machinery widgets can leave an expansion
  // state from the previous widget attached to the new metric list. The
  // active view is the only disclosure Palantir opens by default.
  useEffect(() => {
    setExpandedMetricViewIds(new Set([settings.activeMetricViewId]));
  }, [metricViewIdsKey, settings.activeMetricViewId, widget.id]);

  if (widget.kind !== "machineryOverview") return null;

  const update = (patch: Partial<MachineryWidgetSettings>) => {
    onChange({
      ...widget,
      configuration: {
        ...widget.configuration,
        machinerySettings: patchMachineryWidgetSettings(settings, patch),
      },
    });
  };
  const updateMetricView = (
    viewId: string,
    patch: Partial<MachineryMetricView>,
  ) => update({ metricViews: patchMachineryMetricView(settings, viewId, patch).metricViews });
  const toggleMetricView = (viewId: string, open: boolean) => {
    setExpandedMetricViewIds((current) => {
      const next = new Set(current);
      if (open) next.add(viewId);
      else next.delete(viewId);
      return next;
    });
  };

  return (
    <section className="workshop-canonical__machinery-settings">
       {showHeading ? <div className="workshop-canonical__section-heading">{i18n.t("machinery.inspector.viewSettings")}</div> : null}
       <FormGroup label={i18n.t("machinery.inspector.metricView")}>
        <HTMLSelect
          fill
          value={settings.activeMetricViewId}
          onChange={(event) => update({ activeMetricViewId: event.currentTarget.value })}
        >
          {settings.metricViews.map((view) => (
            <option key={view.id} value={view.id}>{view.label}</option>
          ))}
        </HTMLSelect>
      </FormGroup>
       <FormGroup label={i18n.t("machinery.inspector.analysisPanel")}>
        <HTMLSelect
          fill
          value={settings.analysisPanel}
          onChange={(event) => update({ analysisPanel: event.currentTarget.value as MachineryWidgetSettings["analysisPanel"] })}
        >
           <option value="paths">{i18n.t("machinery.analysis.pathExplorer")}</option>
           <option value="duration">{i18n.t("machinery.analysis.duration")}</option>
           <option value="hidden">{i18n.t("machinery.inspector.hidden")}</option>
        </HTMLSelect>
      </FormGroup>
      <div className="workshop-canonical__machinery-switches">
         <Switch checked={settings.conformanceFiltering} label={i18n.t("machinery.inspector.conformanceFiltering")} onChange={(event) => update({ conformanceFiltering: event.currentTarget.checked })} />
         <Switch checked={settings.showTransitionNodes} label={i18n.t("machinery.inspector.showTransitionNodes")} onChange={(event) => update({ showTransitionNodes: event.currentTarget.checked })} />
         <Switch checked={settings.showSubprocesses} label={i18n.t("machinery.inspector.showSubprocesses")} onChange={(event) => update({ showSubprocesses: event.currentTarget.checked })} />
         <Switch checked={settings.showDeviations} label={i18n.t("machinery.inspector.showDeviations")} onChange={(event) => update({ showDeviations: event.currentTarget.checked })} />
         <Switch checked={settings.includeDeviationsInOutput} label={i18n.t("machinery.inspector.includeDeviations")} onChange={(event) => update({ includeDeviationsInOutput: event.currentTarget.checked })} />
      </div>
      <div className="workshop-canonical__configuration-columns">
         <FormGroup label={i18n.t("machinery.inspector.nodeSelectionOutput")}>
          <HTMLSelect fill value={settings.nodeSelection} onChange={(event) => update({ nodeSelection: event.currentTarget.value as MachineryWidgetSettings["nodeSelection"] })}>
             <option value="current">{i18n.t("machinery.inspector.currentlySelectedStates")}</option>
             <option value="ever">{i18n.t("machinery.inspector.everSelectedStates")}</option>
          </HTMLSelect>
        </FormGroup>
         <FormGroup label={i18n.t("machinery.inspector.edgeSelectionOutput")}>
          <HTMLSelect fill value={settings.edgeSelection} onChange={(event) => update({ edgeSelection: event.currentTarget.value as MachineryWidgetSettings["edgeSelection"] })}>
             <option value="ever">{i18n.t("machinery.inspector.everThroughTransition")}</option>
             <option value="last">{i18n.t("machinery.inspector.lastTransition")}</option>
          </HTMLSelect>
        </FormGroup>
      </div>
      <div className="workshop-canonical__machinery-metric-list">
        <div className="workshop-canonical__event-effects-heading">
           <strong>{i18n.t("machinery.metricViews")}</strong>
           <Button icon="add" small onClick={() => onChange({
            ...widget,
            configuration: {
              ...widget.configuration,
              machinerySettings: addMachineryMetricView(settings),
            },
           })}>{i18n.t("machinery.inspector.addView")}</Button>
        </div>
        {settings.metricViews.map((view) => (
          <Card className="workshop-canonical__machinery-metric" key={view.id}>
            <details
              className="workshop-canonical__machinery-metric-disclosure"
              open={expandedMetricViewIds.has(view.id)}
              onToggle={(event) => toggleMetricView(view.id, event.currentTarget.open)}
            >
              <summary className="workshop-canonical__machinery-metric-summary">
                <strong title={view.id}>{view.label}</strong>
              </summary>
              <div className="workshop-canonical__machinery-metric-body">
                <div className="workshop-canonical__event-effects-heading">
                  <span className="workshop-config-muted">{i18n.t("machinery.inspector.metricView")}</span>
                  <div className="workshop-canonical__machinery-metric-actions">
                    <Button
                      aria-label={`${i18n.t("machinery.inspector.moveViewUp")}: ${view.label}`}
                      disabled={settings.metricViews[0]?.id === view.id}
                      icon="arrow-up"
                      minimal
                      title={`${i18n.t("machinery.inspector.moveViewUp")}: ${view.label}`}
                      onClick={() => onChange({
                        ...widget,
                        configuration: {
                          ...widget.configuration,
                          machinerySettings: moveMachineryMetricView(settings, view.id, -1),
                        },
                      })}
                    />
                    <Button
                      aria-label={`${i18n.t("machinery.inspector.moveViewDown")}: ${view.label}`}
                      disabled={settings.metricViews.at(-1)?.id === view.id}
                      icon="arrow-down"
                      minimal
                      title={`${i18n.t("machinery.inspector.moveViewDown")}: ${view.label}`}
                      onClick={() => onChange({
                        ...widget,
                        configuration: {
                          ...widget.configuration,
                          machinerySettings: moveMachineryMetricView(settings, view.id, 1),
                        },
                      })}
                    />
                    <Button
                      disabled={settings.metricViews.length <= 1}
                      icon="trash"
                      minimal
                      small
                      aria-label={`${i18n.t("machinery.inspector.deleteView")}: ${view.label}`}
                      title={`${i18n.t("machinery.inspector.deleteView")}: ${view.label}`}
                      onClick={() => onChange({
                        ...widget,
                        configuration: {
                          ...widget.configuration,
                          machinerySettings: removeMachineryMetricView(settings, view.id),
                        },
                      })}
                    />
                  </div>
                </div>
                <FormGroup label={i18n.t("machinery.inspector.viewLabel")}>
                  <InputGroup value={view.label} onChange={(event) => updateMetricView(view.id, { label: event.currentTarget.value })} />
                </FormGroup>
                <div className="workshop-canonical__configuration-columns">
               <FormGroup label={i18n.t("machinery.inspector.nodeMetric")}>
                <HTMLSelect fill value={view.nodeMetric} onChange={(event) => updateMetricView(view.id, { nodeMetric: event.currentTarget.value as MachineryMetricView["nodeMetric"] })}>
                   <option value="historical-count">{i18n.t("machinery.inspector.historicalCount")}</option>
                   <option value="current-count">{i18n.t("machinery.inspector.currentCount")}</option>
                   <option value="historical-duration">{i18n.t("machinery.inspector.historicalDuration")}</option>
                   <option value="current-duration">{i18n.t("machinery.inspector.currentDuration")}</option>
                </HTMLSelect>
              </FormGroup>
               <FormGroup label={i18n.t("machinery.inspector.edgeMetric")}>
                <HTMLSelect fill value={view.edgeMetric ?? ""} onChange={(event) => updateMetricView(view.id, { edgeMetric: event.currentTarget.value ? event.currentTarget.value as MachineryMetricView["edgeMetric"] : undefined })}>
                   <option value="">{i18n.t("machinery.inspector.noEdgeMetric")}</option>
                   <option value="transition-count">{i18n.t("machinery.inspector.transitionCount")}</option>
                   <option value="median-duration">{i18n.t("machinery.inspector.medianDuration")}</option>
                </HTMLSelect>
              </FormGroup>
                </div>
                <Switch checked={view.sankeyEdges === true} label={i18n.t("machinery.inspector.sankeyThickness")} onChange={(event) => updateMetricView(view.id, { sankeyEdges: event.currentTarget.checked || undefined })} />
                <div className="workshop-canonical__configuration-columns">
               <FormGroup label={i18n.t("machinery.inspector.numberFormat")}>
                <HTMLSelect
                  fill
                  value={view.format?.style ?? "automatic"}
                  onChange={(event) => updateMetricView(view.id, {
                    format: {
                      style: event.currentTarget.value as NonNullable<MachineryMetricView["format"]>["style"],
                      decimals: view.format?.decimals ?? 0,
                      compact: view.format?.compact,
                    },
                  })}
                >
                   <option value="automatic">{i18n.t("machinery.inspector.automatic")}</option>
                   <option value="number">{i18n.t("machinery.inspector.number")}</option>
                   <option value="duration">{i18n.t("machinery.inspector.duration")}</option>
                </HTMLSelect>
              </FormGroup>
               <FormGroup label={i18n.t("machinery.inspector.decimalPlaces")}>
                <NumericInput
                  fill
                  max={2}
                  min={0}
                  onValueChange={(value) => updateMetricView(view.id, {
                    format: {
                      style: view.format?.style ?? "automatic",
                      decimals: Math.max(0, Math.min(2, Math.round(value))) as 0 | 1 | 2,
                      compact: view.format?.compact,
                    },
                  })}
                  value={view.format?.decimals ?? 0}
                />
              </FormGroup>
                </div>
                <Switch
              checked={Boolean(view.format?.compact)}
               label={i18n.t("machinery.inspector.compactNumbers")}
              onChange={(event) => updateMetricView(view.id, {
                format: {
                  style: view.format?.style ?? "automatic",
                  decimals: view.format?.decimals ?? 0,
                  compact: event.currentTarget.checked,
                },
              })}
                />
                <div className="workshop-canonical__machinery-color-rules">
              <div className="workshop-canonical__event-effects-heading">
                 <strong>{i18n.t("machinery.inspector.conditionalColoring")}</strong>
                <Button icon="plus" minimal small onClick={() => onChange({
                  ...widget,
                  configuration: {
                    ...widget.configuration,
                    machinerySettings: addMachineryColorRule(settings, view.id),
                  },
                 })}>{i18n.t("machinery.inspector.addRule")}</Button>
              </div>
              {(view.conditionalColoring ?? []).map((rule) => (
                <div className="workshop-canonical__machinery-color-rule" key={rule.id}>
                  <HTMLSelect
                     aria-label={`${i18n.t("machinery.inspector.conditionalColoring")}: ${rule.id}`}
                    value={rule.operator}
                    onChange={(event) => updateColorRule(view.id, rule.id, {
                      operator: event.currentTarget.value as MachineryMetricColorRule["operator"],
                    })}
                  >
                    <option value="gt">&gt;</option>
                    <option value="gte">≥</option>
                    <option value="lt">&lt;</option>
                    <option value="lte">≤</option>
                    <option value="eq">=</option>
                  </HTMLSelect>
                  <NumericInput
                    aria-label={`Conditional threshold for ${rule.id}`}
                    fill
                    onValueChange={(value) => updateColorRule(view.id, rule.id, {
                      threshold: Number.isFinite(value) ? value : 0,
                    })}
                    value={rule.threshold}
                  />
                  <HTMLSelect
                    aria-label={`Conditional color for ${rule.id}`}
                    value={rule.color}
                    onChange={(event) => updateColorRule(view.id, rule.id, {
                      color: event.currentTarget.value as MachineryMetricColorRule["color"],
                    })}
                  >
                     <option value="blue">{i18n.t("machinery.inspector.colorBlue")}</option>
                     <option value="green">{i18n.t("machinery.inspector.colorGreen")}</option>
                     <option value="orange">{i18n.t("machinery.inspector.colorOrange")}</option>
                     <option value="red">{i18n.t("machinery.inspector.colorRed")}</option>
                     <option value="violet">{i18n.t("machinery.inspector.colorViolet")}</option>
                  </HTMLSelect>
                  <div className="workshop-canonical__machinery-color-rule-actions">
                    <Button
                       aria-label={`${i18n.t("machinery.inspector.moveRuleUp")}: ${rule.id}`}
                      disabled={view.conditionalColoring?.[0]?.id === rule.id}
                      icon="arrow-up"
                      minimal
                      title={`${i18n.t("machinery.inspector.moveRuleUp")}: ${rule.id}`}
                      onClick={() => updateColorRuleOrder(view.id, rule.id, -1)}
                    />
                    <Button
                       aria-label={`${i18n.t("machinery.inspector.moveRuleDown")}: ${rule.id}`}
                      disabled={view.conditionalColoring?.at(-1)?.id === rule.id}
                      icon="arrow-down"
                      minimal
                      title={`${i18n.t("machinery.inspector.moveRuleDown")}: ${rule.id}`}
                      onClick={() => updateColorRuleOrder(view.id, rule.id, 1)}
                    />
                    <Button
                       aria-label={`${i18n.t("machinery.inspector.deleteRule")}: ${rule.id}`}
                      icon="trash"
                      minimal
                      title={`${i18n.t("machinery.inspector.deleteRule")}: ${rule.id}`}
                      onClick={() => updateColorRuleDelete(view.id, rule.id)}
                    />
                  </div>
                </div>
              ))}
               {!view.conditionalColoring?.length ? <span className="workshop-canonical__machinery-empty-rules">{i18n.t("machinery.inspector.noColorRules")}</span> : null}
                </div>
              </div>
            </details>
          </Card>
        ))}
      </div>
    </section>
  );

  function updateColorRule(viewId: string, ruleId: string, patch: Partial<MachineryMetricColorRule>) {
    onChange({
      ...widget,
      configuration: {
        ...widget.configuration,
        machinerySettings: patchMachineryColorRule(settings, viewId, ruleId, patch),
      },
    });
  }

  function updateColorRuleOrder(viewId: string, ruleId: string, offset: -1 | 1) {
    onChange({
      ...widget,
      configuration: {
        ...widget.configuration,
        machinerySettings: moveMachineryColorRule(settings, viewId, ruleId, offset),
      },
    });
  }

  function updateColorRuleDelete(viewId: string, ruleId: string) {
    onChange({
      ...widget,
      configuration: {
        ...widget.configuration,
        machinerySettings: removeMachineryColorRule(settings, viewId, ruleId),
      },
    });
  }
}
