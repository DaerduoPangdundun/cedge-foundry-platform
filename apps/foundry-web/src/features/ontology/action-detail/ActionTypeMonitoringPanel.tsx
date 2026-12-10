import type {
  ActionMonitoringRuleDefinition,
  WriteExecutionOutboxListResponse,
  WriteExecutionOutboxRecord
} from "#shared/actions";
import {
  Button,
  Callout,
  FormGroup,
  HTMLSelect,
  InputGroup,
  Switch,
  Tag
} from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../../i18n/context";
import { apiGet } from "../../../shared/api";
import type { ActionType } from "../../../shared/types";
import { actionTypeMonitoringRevisionPayload } from "./ActionTypeRevisionModel";
import {
  actionMonitoringRuleIssues,
  evaluateActionMonitoringRule,
  newActionMonitoringRule
} from "./ActionTypeMonitoringModel";

export function ActionTypeMonitoringPanel({
  actionType,
  canEdit = true,
  onCreateActionTypeDraft
}: {
  actionType: ActionType;
  canEdit?: boolean;
  onCreateActionTypeDraft: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const i18n = useI18n();
  const [rules, setRules] = useState<ActionMonitoringRuleDefinition[]>(actionType.monitoring?.rules ?? []);
  const [newKind, setNewKind] = useState<ActionMonitoringRuleDefinition["kind"]>("duration_p95");
  const [outboxes, setOutboxes] = useState<WriteExecutionOutboxRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editsDisabled = saving || !canEdit;
  const issues = useMemo(() => actionMonitoringRuleIssues(rules), [rules]);
  const evaluations = useMemo(
    () => rules.map((rule) => evaluateActionMonitoringRule(rule, outboxes)),
    [outboxes, rules]
  );

  useEffect(() => {
    setRules(actionType.monitoring?.rules ?? []);
  }, [actionType.id, actionType.version, actionType.monitoring]);

  useEffect(() => {
    const projectId = actionType.projectId ?? actionType.projectBinding?.projectId;
    if (!projectId) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ projectId, limit: "500" });
    if (actionType.resourceId) query.set("resourceId", actionType.resourceId);
    if (actionType.resourceType) query.set("resourceType", actionType.resourceType);
    setLoading(true);
    setError(null);
    void apiGet<WriteExecutionOutboxListResponse>(`/api/proposals/execution-outbox?${query}`, {
      signal: controller.signal
    }).then((response) => {
      setOutboxes(response.outbox.filter((outbox) => outbox.actionTypeId === actionType.id));
    }).catch((loadError: unknown) => {
      if (!controller.signal.aborted) {
        setError(loadError instanceof Error ? loadError.message : String(loadError));
      }
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [
    actionType.id,
    actionType.projectBinding?.projectId,
    actionType.projectId,
    actionType.resourceId,
    actionType.resourceType
  ]);

  function replaceRule(index: number, next: ActionMonitoringRuleDefinition) {
    setRules((current) => current.map((rule, candidateIndex) => candidateIndex === index ? next : rule));
  }

  async function save() {
    if (issues.length) return;
    setSaving(true);
    setError(null);
    try {
      await onCreateActionTypeDraft(actionTypeMonitoringRevisionPayload(actionType, { rules }));
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : String(saveError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="object-resource-card action-type-monitoring">
      <header>
        <div>
          <h4>{i18n.t("actionDetail.monitoring.title")}</h4>
          <p>{i18n.t("actionDetail.monitoring.description")}</p>
        </div>
        <Tag minimal>{i18n.number(rules.length)}</Tag>
      </header>

      <Callout icon="info-sign">
        {i18n.t("actionDetail.monitoring.scope")}
      </Callout>

      <div className="action-type-monitoring__rules">
        {rules.map((rule, index) => {
          const evaluation = evaluations[index];
          return (
            <article className="action-type-monitoring__rule" key={`${rule.id}:${index}`}>
              <div className="action-type-monitoring__rule-heading">
                <InputGroup
                  disabled={editsDisabled}
                  aria-label={i18n.t("actionDetail.monitoring.ruleId")}
                  value={rule.id}
                  onChange={(event) => replaceRule(index, { ...rule, id: event.currentTarget.value })}
                />
                <Tag
                  intent={evaluation?.triggered ? severityIntent(rule.severity) : "success"}
                  minimal
                >
                  {evaluation?.triggered
                    ? i18n.t("actionDetail.monitoring.triggered")
                    : i18n.t("actionDetail.monitoring.healthy")}
                </Tag>
                <Switch
                  disabled={editsDisabled}
                  checked={rule.enabled}
                  label={i18n.t("actionDetail.monitoring.enabled")}
                  onChange={(event) => replaceRule(index, { ...rule, enabled: event.currentTarget.checked })}
                />
                {canEdit ? <Button
                  disabled={saving}
                  icon="trash"
                  minimal
                  small
                  onClick={() => setRules((current) => current.filter((_, candidateIndex) => candidateIndex !== index))}
                /> : null}
              </div>
              <div className="action-type-monitoring__rule-fields">
                <FormGroup label={i18n.t("actionDetail.monitoring.kind")}>
                  <InputGroup
                    disabled
                    value={i18n.t(rule.kind === "duration_p95"
                      ? "actionDetail.monitoring.durationP95"
                      : "actionDetail.monitoring.failures")}
                  />
                </FormGroup>
                <FormGroup label={i18n.t("actionDetail.monitoring.windowMinutes")}>
                  <InputGroup
                    disabled={editsDisabled}
                    min={1}
                    type="number"
                    value={String(rule.windowMinutes)}
                    onChange={(event) => replaceRule(index, {
                      ...rule,
                      windowMinutes: numberValue(event.currentTarget.value)
                    })}
                  />
                </FormGroup>
                <FormGroup label={i18n.t(rule.kind === "duration_p95"
                  ? "actionDetail.monitoring.thresholdMs"
                  : "actionDetail.monitoring.thresholdCount")}>
                  <InputGroup
                    disabled={editsDisabled}
                    min={1}
                    type="number"
                    value={String(rule.kind === "duration_p95" ? rule.thresholdMs : rule.thresholdCount)}
                    onChange={(event) => replaceRule(index, rule.kind === "duration_p95"
                      ? { ...rule, thresholdMs: numberValue(event.currentTarget.value) }
                      : { ...rule, thresholdCount: numberValue(event.currentTarget.value) })}
                  />
                </FormGroup>
                <FormGroup label={i18n.t("actionDetail.monitoring.severity")}>
                  <HTMLSelect
                    disabled={editsDisabled}
                    fill
                    value={rule.severity}
                    onChange={(event) => replaceRule(index, {
                      ...rule,
                      severity: event.currentTarget.value as ActionMonitoringRuleDefinition["severity"]
                    })}
                  >
                    <option value="info">{i18n.t("actionDetail.monitoring.severityInfo")}</option>
                    <option value="warning">{i18n.t("actionDetail.monitoring.severityWarning")}</option>
                    <option value="critical">{i18n.t("actionDetail.monitoring.severityCritical")}</option>
                  </HTMLSelect>
                </FormGroup>
              </div>
              <small>
                {rule.kind === "duration_p95"
                  ? i18n.t("actionDetail.monitoring.currentDuration", {
                      value: evaluation?.snapshot.durationP95Ms === undefined
                        ? i18n.t("common.notAvailable")
                        : `${i18n.number(evaluation.snapshot.durationP95Ms)} ms`,
                      count: i18n.number(evaluation?.snapshot.completedRuns ?? 0)
                    })
                  : i18n.t("actionDetail.monitoring.currentFailures", {
                      value: i18n.number(evaluation?.snapshot.failures ?? 0)
                    })}
              </small>
            </article>
          );
        })}
      </div>

      {!rules.length ? (
        <Callout icon="pulse">{i18n.t("actionDetail.monitoring.empty")}</Callout>
      ) : null}
      {issues.length ? <Callout intent="danger">{issues.join(" ")}</Callout> : null}
      {error ? <Callout intent="danger">{error}</Callout> : null}

      {canEdit ? <footer className="action-type-monitoring__footer">
        <HTMLSelect
          disabled={saving}
          value={newKind}
          onChange={(event) => setNewKind(event.currentTarget.value as typeof newKind)}
        >
          <option value="duration_p95">{i18n.t("actionDetail.monitoring.durationP95")}</option>
          <option value="failures">{i18n.t("actionDetail.monitoring.failures")}</option>
        </HTMLSelect>
        <Button
          disabled={saving}
          icon="add"
          text={i18n.t("actionDetail.monitoring.add")}
          onClick={() => setRules((current) => [...current, newActionMonitoringRule(newKind, current)])}
        />
        <Button
          disabled={Boolean(issues.length) || loading || saving}
          intent="primary"
          loading={saving}
          text={i18n.t("actionDetail.monitoring.saveDraft")}
          onClick={() => void save()}
        />
      </footer> : null}
    </section>
  );
}

function numberValue(value: string): number {
  return Number.isFinite(Number(value)) ? Number(value) : 0;
}

function severityIntent(severity: ActionMonitoringRuleDefinition["severity"]): "primary" | "warning" | "danger" {
  if (severity === "critical") return "danger";
  if (severity === "warning") return "warning";
  return "primary";
}
