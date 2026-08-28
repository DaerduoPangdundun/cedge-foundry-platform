import { Button, Callout, Icon, Spinner, Tag } from "@blueprintjs/core";
import type { ActionTypePreflightResponse } from "#shared/actions";
import { EmptyState } from "../../../components/common";
import { useI18n } from "../../../i18n/context";
import type { MessageKey } from "../../../i18n";
import { statusIntent } from "../../../shared/utils";
import type { ActionPreflightTarget } from "./actionPreflightClient";

export type ActionPreflightLoadState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; response: ActionTypePreflightResponse }
  | { status: "error"; message: string };

export function ActionTypePreflightCard({
  state,
  target,
  onRefresh
}: {
  state: ActionPreflightLoadState;
  target: ActionPreflightTarget | null;
  onRefresh: () => void;
}) {
  const i18n = useI18n();
  const preflight = state.status === "ready" ? state.response : null;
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
          disabled={!target || state.status === "loading"}
          icon="refresh"
          loading={state.status === "loading"}
          minimal
          small
          onClick={onRefresh}
        />
      </header>
      <p className="action-type-preflight-card__description">{i18n.t("actionDetail.preflight.description")}</p>

      {!target ? (
        <EmptyState
          title={i18n.t("actionDetail.preflight.noTargetTitle")}
          description={i18n.t("actionDetail.preflight.noTargetDescription")}
        />
      ) : null}

      {state.status === "loading" ? (
        <div className="action-type-preflight-card__loading" role="status">
          <Spinner size={22} />
          <span>{i18n.t("actionDetail.preflight.loading")}</span>
        </div>
      ) : null}

      {state.status === "error" ? (
        <Callout intent="danger" title={i18n.t("actionDetail.preflight.errorTitle")}>
          {state.message}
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
            <span>
              <small>{i18n.t("actionDetail.preflight.idempotencyBoundary")}</small>
              <code>{preflight.requestContract.idempotencyKey}</code>
            </span>
            <Tag icon="lock" intent="warning" minimal>{i18n.t("actionDetail.preflight.nonExecutable")}</Tag>
            <Tag minimal>{i18n.t("actionDetail.preflight.remainingInputs", { count: preflight.requestContract.missingParameterIds.length })}</Tag>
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
