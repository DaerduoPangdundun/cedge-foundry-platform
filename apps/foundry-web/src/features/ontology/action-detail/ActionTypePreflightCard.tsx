import { Button, Callout, Icon, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type { ActionTypePreflightResponse } from "#shared/actions";
import { EmptyState } from "../../../components/common";
import { useI18n } from "../../../i18n/context";
import type { MessageKey } from "../../../i18n";
import type { ActionType } from "../../../shared/types";
import { statusIntent } from "../../../shared/utils";
import { actionTypePreflightPath, loadActionTypePreflight, type ActionPreflightTarget } from "./actionPreflightClient";

type ActionPreflightResult =
  | { status: "ready"; response: ActionTypePreflightResponse }
  | { status: "error"; message: string };

export function ActionTypePreflightCard({
  actionType,
  branchId,
  projectId,
  target,
}: {
  actionType: ActionType;
  branchId?: string;
  projectId: string | null;
  target: ActionPreflightTarget | null;
}) {
  const i18n = useI18n();
  const matchingTarget = target?.objectTypeId === actionType.ontology.primaryObjectType ? target : null;
  const path = actionTypePreflightPath(actionType, matchingTarget, { branchId, projectId });
  const [revision, setRevision] = useState(0);
  const [checked, setChecked] = useState<{ path: string; revision: number; result: ActionPreflightResult } | null>(null);
  const result = path && checked?.path === path && checked.revision === revision ? checked.result : null;
  const loading = Boolean(path && !result);

  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    void loadActionTypePreflight(path, controller.signal).then((response) => {
      if (!controller.signal.aborted) setChecked({ path, revision, result: { status: "ready", response } });
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      const message = error instanceof Error ? error.message : String(error);
      setChecked({ path, revision, result: { status: "error", message } });
    });
    return () => controller.abort();
  }, [path, revision]);

  if (!actionType.preflight || (matchingTarget && !path)) return null;
  const preflight = result?.status === "ready" ? result.response : null;
  const readyGates = preflight?.gates.filter((gate) => gate.status === "ready").length ?? 0;
  const authorizationReady = Boolean(
    preflight?.authorization.roleMatched
    && !preflight.authorization.missingActorMarkings.length
  );

  return (
    <section className="object-resource-card action-type-preflight-card">
      <header>
        <span className="action-type-preflight-card__title">
          <Icon icon="shield" />
          <h4>{i18n.t("actionDetail.preflight.title")}</h4>
        </span>
        <Tag icon="eye-open" intent="primary" minimal>{i18n.t("actionDetail.preflight.readOnly")}</Tag>
        {preflight ? (
          <Tag intent={statusIntent(preflight.status)} minimal>{actionPreflightStatusLabel(preflight.status, i18n)}</Tag>
        ) : null}
        <Button
          aria-label={i18n.t("common.refresh")}
          disabled={!path || loading}
          icon="refresh"
          loading={loading}
          minimal
          small
          onClick={() => setRevision((current) => current + 1)}
        />
      </header>
      <p className="action-type-preflight-card__description">{i18n.t("actionDetail.preflight.description")}</p>

      {!matchingTarget ? (
        <EmptyState
          title={i18n.t("actionDetail.preflight.noTargetTitle")}
          description={i18n.t("actionDetail.preflight.noTargetDescription")}
        />
      ) : null}

      {loading ? (
        <div className="action-type-preflight-card__loading" role="status">
          <Spinner size={22} />
          <span>{i18n.t("actionDetail.preflight.loading")}</span>
        </div>
      ) : null}

      {result?.status === "error" ? (
        <Callout intent="danger" title={i18n.t("actionDetail.preflight.errorTitle")}>
          {result.message}
        </Callout>
      ) : null}

      {preflight ? (
        <div className="action-type-preflight-card__body">
          <div className="action-type-preflight-card__summary">
            <article>
              <Icon icon="cube" />
              <span>
                <small>{i18n.t("actionDetail.preflight.targetSnapshot")}</small>
                <strong>{preflight.target.displayName ?? preflight.target.objectId}</strong>
                <code>{preflight.target.objectTypeId} / {preflight.target.objectId}</code>
              </span>
            </article>
            <article>
              <Icon icon="database" />
              <span>
                <small>{i18n.t("actionDetail.preflight.evidenceSnapshot")}</small>
                <strong>{i18n.number(preflight.target.evidencePropertyIds.length - preflight.target.missingEvidencePropertyIds.length)} / {i18n.number(preflight.target.evidencePropertyIds.length)}</strong>
                <code>sha256:{preflight.target.snapshotDigest}</code>
              </span>
            </article>
            <article>
              <Icon icon="learning" />
              <span>
                <small>{i18n.t("actionDetail.preflight.modelBinding")}</small>
                <strong>{preflight.model.bound ? i18n.t("actionDetail.preflight.modelBound") : i18n.t("actionDetail.preflight.modelUnbound")}</strong>
                <code>
                  {preflight.model.modelVersion ?? preflight.model.resultObjectTypeId ?? i18n.t("common.notAvailable")}
                  {` · ${preflight.model.registryStatus}`}
                </code>
              </span>
            </article>
            {preflight.model.trainingReadiness ? (
              <article>
                <Icon icon="lab-test" />
                <span>
                  <small>{i18n.t("actionDetail.preflight.trainingReadiness")}</small>
                  <strong>{preflight.model.trainingReadiness.eligible
                    ? i18n.t("actionDetail.preflight.trainingEligible")
                    : i18n.t("actionDetail.preflight.trainingBlocked")}</strong>
                  <code>
                    {i18n.t("actionDetail.preflight.trainingLabels", {
                      labeled: preflight.model.trainingReadiness.labeledRecords,
                      total: preflight.model.trainingReadiness.cohortRecords
                    })}
                    {` · ${preflight.model.trainingReadiness.executionMode}`}
                  </code>
                  <code>
                    {i18n.t("actionDetail.preflight.trainingLabelContract", {
                      objectType: preflight.model.trainingReadiness.labelObjectTypeId,
                      invalid: preflight.model.trainingReadiness.invalidLabelRecords,
                      conflicts: preflight.model.trainingReadiness.conflictingLabelRecords
                    })}
                  </code>
                </span>
              </article>
            ) : null}
            <article>
              <Icon icon="person" />
              <span>
                <small>{i18n.t("actionDetail.preflight.authorization")}</small>
                <strong>{authorizationReady ? i18n.t("actionDetail.preflight.authorizationReady") : i18n.t("actionDetail.preflight.authorizationBlocked")}</strong>
                <code>{preflight.authorization.principalId ?? i18n.t("common.notAvailable")}</code>
              </span>
            </article>
          </div>

          <div className="action-type-preflight-card__gates">
            <header>
              <strong>{i18n.t("actionDetail.preflight.gateSummary")}</strong>
              <Tag minimal>{i18n.number(readyGates)} / {i18n.number(preflight.gates.length)}</Tag>
            </header>
            <div>
              {preflight.gates.map((gate) => (
                <article className={`is-${gate.status}`} key={gate.id}>
                  <Icon icon={gate.status === "ready" ? "tick-circle" : gate.status === "warning" ? "warning-sign" : "disable"} />
                  <span>
                    <strong>{actionPreflightCategoryLabel(gate.category, i18n)}</strong>
                    <small>{gate.message}</small>
                    {gate.missing.length ? <code>{gate.missing.join(" · ")}</code> : null}
                  </span>
                  <Tag intent={statusIntent(gate.status)} minimal>{i18n.status(gate.status)}</Tag>
                </article>
              ))}
            </div>
          </div>

          {preflight.blockers.length ? (
            <Callout intent="danger" title={i18n.t("actionDetail.preflight.blockers", { count: preflight.blockers.length })}>
              <ul>
                {preflight.blockers.map((blocker) => <li key={blocker}>{blocker}</li>)}
              </ul>
            </Callout>
          ) : null}

          <div className="action-type-preflight-card__boundary">
            <span className="action-type-preflight-card__boundary-evidence">
              <small>{i18n.t("actionDetail.preflight.idempotencyBoundary")}</small>
              <code>{preflight.requestContract.idempotencyKey}</code>
            </span>
            <div className="action-type-preflight-card__boundary-tags">
              <Tag icon="lock" intent="warning" minimal>{i18n.t("actionDetail.preflight.nonExecutable")}</Tag>
              <Tag minimal>{i18n.t("actionDetail.preflight.remainingInputs", { count: preflight.requestContract.missingParameterIds.length })}</Tag>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function actionPreflightStatusLabel(
  status: ActionTypePreflightResponse["status"],
  i18n: ReturnType<typeof useI18n>
): string {
  const key: Record<ActionTypePreflightResponse["status"], MessageKey> = {
    blocked: "actionDetail.preflight.status.blocked",
    ready_for_input: "actionDetail.preflight.status.readyForInput",
    ready_for_review: "actionDetail.preflight.status.readyForReview"
  };
  return i18n.t(key[status]);
}

function actionPreflightCategoryLabel(
  category: ActionTypePreflightResponse["gates"][number]["category"],
  i18n: ReturnType<typeof useI18n>
): string {
  const key: Record<ActionTypePreflightResponse["gates"][number]["category"], MessageKey> = {
    definition: "actionDetail.preflight.category.definition",
    target: "actionDetail.preflight.category.target",
    evidence: "actionDetail.preflight.category.evidence",
    model: "actionDetail.preflight.category.model",
    authorization: "actionDetail.preflight.category.authorization",
    execution: "actionDetail.preflight.category.execution"
  };
  return i18n.t(key[category]);
}
