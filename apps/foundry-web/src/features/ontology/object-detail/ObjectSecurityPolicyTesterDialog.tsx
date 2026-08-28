import { Button, Callout, Dialog, DialogBody, DialogFooter, FormGroup, InputGroup, Tag } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type { PlatformObjectSecurityExplainResponse } from "#shared/objects";
import type { I18nApi } from "../../../i18n";
import { apiPost } from "../../../shared/api";

export function ObjectSecurityPolicyTesterDialog({
  i18n,
  isOpen,
  objectTypeId,
  projectId,
  onClose
}: {
  i18n: I18nApi;
  isOpen: boolean;
  objectTypeId: string;
  projectId?: string;
  onClose: () => void;
}) {
  const [objectId, setObjectId] = useState("");
  const [principalId, setPrincipalId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PlatformObjectSecurityExplainResponse | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setObjectId("");
    setPrincipalId("");
    setError(null);
    setResult(null);
  }, [isOpen, objectTypeId]);

  async function evaluate() {
    if (!objectId.trim()) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
      setResult(await apiPost<PlatformObjectSecurityExplainResponse>(
        `/api/objects/security/explain${query}`,
        {
          objectTypeId,
          objectId: objectId.trim(),
          ...(principalId.trim() ? { principalId: principalId.trim() } : {})
        }
      ));
    } catch (evaluationError) {
      setError(evaluationError instanceof Error ? evaluationError.message : String(evaluationError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      isOpen={isOpen}
      title={i18n.t("detail.securityTesterTitle")}
      onClose={busy ? undefined : onClose}
    >
      <DialogBody>
        <Callout icon="shield" intent="primary">
          {i18n.t("detail.securityTesterDescription")}
        </Callout>
        <FormGroup label={i18n.t("detail.securityTesterObjectId")} labelFor="security-test-object-id">
          <InputGroup
            autoFocus
            disabled={busy}
            id="security-test-object-id"
            value={objectId}
            onChange={(event) => setObjectId(event.currentTarget.value)}
          />
        </FormGroup>
        <FormGroup
          helperText={i18n.t("detail.securityTesterPrincipalHelp")}
          label={i18n.t("detail.securityTesterPrincipalId")}
          labelFor="security-test-principal-id"
        >
          <InputGroup
            disabled={busy}
            id="security-test-principal-id"
            value={principalId}
            onChange={(event) => setPrincipalId(event.currentTarget.value)}
          />
        </FormGroup>
        {error ? <Callout intent="danger" title={i18n.t("detail.securityTesterFailed")}>{error}</Callout> : null}
        {result ? (
          <Callout
            icon={result.decision.ok ? "tick-circle" : "blocked-person"}
            intent={result.decision.ok ? "success" : "danger"}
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
          <Button disabled={busy} text={i18n.t("common.cancel")} onClick={onClose} />
          <Button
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
