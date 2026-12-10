import { Button, Callout, Dialog, DialogBody, DialogFooter, FormGroup, InputGroup, Tag } from "@blueprintjs/core";
import { useEffect, useRef, useState } from "react";
import type { PlatformObjectSecurityExplainResponse } from "#shared/objects";
import type { I18nApi } from "../../../i18n";
import { apiPost } from "../../../shared/api";
import { withProjectResourceQuery } from "../../../shared/project-query";

type Evaluation =
  | { status: "pending" }
  | { status: "ready"; result: PlatformObjectSecurityExplainResponse }
  | { status: "failed"; message: string };

export function ObjectSecurityPolicyTesterDialog({
  i18n,
  objectTypeId,
  projectId,
  resourceId,
  resourceType,
  onClose
}: {
  i18n: I18nApi;
  objectTypeId: string;
  projectId: string;
  resourceId?: string;
  resourceType?: string;
  onClose: () => void;
}) {
  const [objectId, setObjectId] = useState("");
  const [principalId, setPrincipalId] = useState("");
  const [evaluation, setEvaluation] = useState<Evaluation | null>(null);
  const request = useRef<AbortController | null>(null);
  const busy = evaluation?.status === "pending";
  const result = evaluation?.status === "ready" ? evaluation.result : null;

  useEffect(() => () => request.current?.abort(), []);

  function clearEvaluation() {
    request.current?.abort();
    request.current = null;
    setEvaluation(null);
  }

  async function evaluate() {
    if (!objectId.trim() || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setEvaluation({ status: "pending" });
    try {
      const result = await apiPost<PlatformObjectSecurityExplainResponse>(
        withProjectResourceQuery("/api/objects/security/explain", projectId, resourceId, resourceType),
        {
          objectTypeId,
          objectId: objectId.trim(),
          ...(principalId.trim() ? { principalId: principalId.trim() } : {})
        },
        { signal: controller.signal }
      );
      if (!controller.signal.aborted) setEvaluation({ status: "ready", result });
    } catch (cause) {
      if (!controller.signal.aborted) {
        setEvaluation({ status: "failed", message: cause instanceof Error ? cause.message : String(cause) });
      }
    } finally {
      if (request.current === controller) request.current = null;
    }
  }

  return (
    <Dialog
      isOpen
      title={i18n.t("detail.securityTesterTitle")}
      onClose={onClose}
    >
      <DialogBody>
        <Callout icon="shield" intent="primary">
          {i18n.t("detail.securityTesterDescription")}
        </Callout>
        <FormGroup label={i18n.t("detail.securityTesterObjectId")} labelFor="security-test-object-id">
          <InputGroup
            autoFocus
            id="security-test-object-id"
            value={objectId}
            onChange={(event) => {
              setObjectId(event.currentTarget.value);
              clearEvaluation();
            }}
          />
        </FormGroup>
        <FormGroup
          helperText={i18n.t("detail.securityTesterPrincipalHelp")}
          label={i18n.t("detail.securityTesterPrincipalId")}
          labelFor="security-test-principal-id"
        >
          <InputGroup
            id="security-test-principal-id"
            value={principalId}
            onChange={(event) => {
              setPrincipalId(event.currentTarget.value);
              clearEvaluation();
            }}
          />
        </FormGroup>
        {evaluation?.status === "failed" ? (
          <Callout intent="danger" role="alert" title={i18n.t("detail.securityTesterFailed")}>{evaluation.message}</Callout>
        ) : null}
        {result ? (
          <Callout
            icon={result.decision.ok ? "tick-circle" : "blocked-person"}
            intent={result.decision.ok ? "success" : "danger"}
            role="status"
            title={i18n.t(result.decision.ok ? "detail.securityTesterAllowed" : "detail.securityTesterDenied")}
          >
            <p>{result.decision.reason}</p>
            <p>{i18n.t("detail.securityTesterEvaluatedPrincipal", { principalId: result.principalId ?? "-" })}</p>
            <SecurityDecisionTags
              i18n={i18n}
              label="detail.objectSecurityPolicy"
              values={result.decision.objectPolicyIds}
            />
            <SecurityDecisionTags
              i18n={i18n}
              label="detail.propertySecurityPolicy"
              values={result.decision.propertyPolicyIds}
            />
            <SecurityDecisionTags
              i18n={i18n}
              label="detail.securityTesterRedactedProperties"
              values={result.decision.redactedPropertyIds}
            />
          </Callout>
        ) : null}
      </DialogBody>
      <DialogFooter actions={(
        <>
          <Button text={i18n.t("common.close")} onClick={onClose} />
          <Button
            aria-label={i18n.t("detail.testSecurityPolicies")}
            disabled={busy || !objectId.trim()}
            icon="lab-test"
            intent="primary"
            loading={busy}
            text={i18n.t("detail.testSecurityPolicies")}
            onClick={() => void evaluate()}
          />
        </>
      )} />
    </Dialog>
  );
}

function SecurityDecisionTags({
  i18n,
  label,
  values
}: {
  i18n: I18nApi;
  label: "detail.objectSecurityPolicy" | "detail.propertySecurityPolicy" | "detail.securityTesterRedactedProperties";
  values: string[];
}) {
  if (!values.length) return null;
  return (
    <p>
      <strong>{i18n.t(label)}: </strong>
      {values.map((value) => <Tag key={value} minimal>{value}</Tag>)}
    </p>
  );
}
