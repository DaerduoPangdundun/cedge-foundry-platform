import { Button, Callout, Card, FileInput, FormGroup, HTMLTable, InputGroup, Tag } from "@blueprintjs/core";
import { useEffect, useId, useRef, useState, type ChangeEvent } from "react";
import "../../../styles/vendor/blueprint-file-input.scss";
import type {
  FoundryConfigOntologyOverlayApprovalRecord,
  FoundryConfigOntologyOverlayApprovalResponse,
  FoundryConfigOntologyOverlayApprovalsResponse,
  FoundryConfigOntologyOverlayBundle,
  FoundryConfigOntologyOverlayImportPreview,
  FoundryConfigOntologyOverlayImportResult
} from "#shared/foundry-config";
import { apiGet, apiPost } from "../../../shared/api";
import { useI18n } from "../../../i18n/context";

const OVERLAY_PATH = "/api/foundry-config/ontology-overlays";
const emptyApprovalFields = { changeTicket: "", sourceRuntimeId: "", targetRuntimeId: "", environment: "" };

export function OntologyOverlayTransferCard({ actorId, onImported }: {
  actorId: string;
  onImported: () => void;
}) {
  const i18n = useI18n();
  const fieldId = useId();
  const [bundle, setBundle] = useState<FoundryConfigOntologyOverlayBundle | null>(null);
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<FoundryConfigOntologyOverlayImportPreview | null>(null);
  const [approvals, setApprovals] = useState<FoundryConfigOntologyOverlayApprovalRecord[] | null>(null);
  const [approvalFields, setApprovalFields] = useState(emptyApprovalFields);
  const [imported, setImported] = useState<Extract<FoundryConfigOntologyOverlayImportResult, { ok: true }> | null>(null);
  const [unsignedExport, setUnsignedExport] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [operation, setOperation] = useState<"export" | "preview" | "approvals" | "approve" | "import" | null>(null);
  const request = useRef<AbortController | null>(null);
  const policy = preview?.approvalPolicy;
  const now = Date.now();
  const activeApprovals = (approvals ?? []).filter((approval) => approval.status === "approved"
    && approval.artifact.digestVerified && approval.artifact.signatureVerified
    && (!approval.expiresAt || Date.parse(approval.expiresAt) > now));
  const usableApproval = activeApprovals.find((approval) =>
    !(policy?.requireSeparateImporter || approval.policy?.requireSeparateImporter) || approval.approvedBy !== actorId
  );
  const approvalReceipt = usableApproval ?? activeApprovals[0] ?? approvals?.[0];
  const needsDifferentImporter = activeApprovals.length > 0 && !usableApproval;
  const requiredFields = [
    ...(policy?.requireChangeTicket ? [{ key: "changeTicket" as const, label: "ontology.configuration.changeTicket" as const }] : []),
    ...(policy?.requireRuntimeBinding ? [
      { key: "sourceRuntimeId" as const, label: "ontology.configuration.sourceRuntime" as const },
      { key: "targetRuntimeId" as const, label: "ontology.configuration.targetRuntime" as const },
      { key: "environment" as const, label: "ontology.configuration.environment" as const }
    ] : [])
  ];
  const canApprove = preview?.ok && approvals !== null && !activeApprovals.length
    && requiredFields.every(({ key }) => approvalFields[key].trim());

  useEffect(() => () => request.current?.abort(), []);

  async function run(next: NonNullable<typeof operation>, work: (signal: AbortSignal) => Promise<void>) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setOperation(next);
    setError(null);
    try {
      await work(controller.signal);
    } catch (operationError) {
      if (!controller.signal.aborted) {
        setError(operationError instanceof Error ? operationError.message : i18n.t("ontology.configuration.operationFailed"));
      }
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setOperation(null);
    }
  }

  async function readApprovals(artifact: FoundryConfigOntologyOverlayImportPreview["artifact"], signal: AbortSignal) {
    const query = new URLSearchParams({ artifactDigest: artifact.digest });
    const result = await apiGet<FoundryConfigOntologyOverlayApprovalsResponse>(`${OVERLAY_PATH}/approvals?${query}`, { signal });
    if (signal.aborted) return;
    setApprovals(result.approvals.filter((approval) => approval.artifact.artifactId === artifact.artifactId
      && approval.artifact.digest === artifact.digest));
  }

  function exportBundle() {
    void run("export", async (signal) => {
      setUnsignedExport(false);
      const exported = await apiGet<FoundryConfigOntologyOverlayBundle>(`${OVERLAY_PATH}/export`, { signal });
      if (signal.aborted) return;
      const content = new Blob([JSON.stringify(exported, null, 2)], { type: "application/json" });
      const href = URL.createObjectURL(content);
      const anchor = document.createElement("a");
      anchor.href = href;
      anchor.download = `ontology-working-state-${exported.generatedAt.slice(0, 10)}.json`;
      anchor.click();
      URL.revokeObjectURL(href);
      setUnsignedExport(!exported.promotion.signature);
    });
  }

  function loadBundle(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    void run("preview", async (signal) => {
      setBundle(null);
      setFileName(file.name);
      setPreview(null);
      setApprovals(null);
      setApprovalFields(emptyApprovalFields);
      setImported(null);
      setUnsignedExport(false);
      const nextBundle = JSON.parse(await file.text()) as FoundryConfigOntologyOverlayBundle;
      if (signal.aborted) return;
      const result = await apiPost<FoundryConfigOntologyOverlayImportPreview>(`${OVERLAY_PATH}/preview`, {
        bundle: nextBundle, requireSignature: true
      }, { signal });
      if (signal.aborted) return;
      setBundle(nextBundle);
      setPreview(result);
      setApprovalFields({
        changeTicket: "",
        sourceRuntimeId: result.approvalPolicy?.sourceRuntimeId
          ?? (result.approvalPolicy?.requireRuntimeBinding ? nextBundle.namespace : "") ?? "",
        targetRuntimeId: result.approvalPolicy?.targetRuntimeId ?? "",
        environment: result.approvalPolicy?.environment ?? ""
      });
      if (result.ok) await readApprovals(result.artifact, signal);
    });
  }

  function approve() {
    if (!bundle || !canApprove) return;
    void run("approve", async (signal) => {
      const fields = Object.fromEntries(Object.entries(approvalFields).flatMap(([key, value]) => {
        const text = value.trim();
        return text ? [[key, text]] : [];
      }));
      const result = await apiPost<FoundryConfigOntologyOverlayApprovalResponse>(`${OVERLAY_PATH}/approve`, {
        bundle, requireSignature: true, ...fields,
        notes: ["Approved from Ontology Manager Advanced settings"]
      }, { signal });
      if (signal.aborted) return;
      setPreview(result.preview);
      if (result.approval) setApprovals([result.approval, ...(approvals ?? [])]);
      if (!result.ok) setError(result.errors.join(" | ") || i18n.t("ontology.configuration.approvalFailed"));
    });
  }

  function importBundle() {
    if (!bundle || !preview?.ok || !usableApproval) return;
    void run("import", async (signal) => {
      const result = await apiPost<FoundryConfigOntologyOverlayImportResult>(`${OVERLAY_PATH}/import`, {
        bundle,
        requireSignature: true,
        requireApproval: true,
        approvalId: usableApproval.approvalId,
        changeTicket: usableApproval.changeTicket,
        sourceRuntimeId: usableApproval.policy?.sourceRuntimeId,
        targetRuntimeId: usableApproval.policy?.targetRuntimeId,
        environment: usableApproval.policy?.environment,
        notes: ["Imported from Ontology Manager Advanced settings"]
      }, { signal });
      if (signal.aborted) return;
      if (!result.ok) {
        setError(result.errors.join(" | ") || i18n.t("ontology.configuration.importFailed"));
        return;
      }
      setImported(result);
      setBundle(null);
      setFileName("");
      setPreview(null);
      setApprovals(null);
      onImported();
    });
  }

  const summary = preview?.diff.summary;
  return (
    <>
      <Card className="ontology-configuration-transfer" elevation={0}>
        <h3>{i18n.t("ontology.configuration.transferTitle")}</h3>
        <p>{i18n.t("ontology.configuration.transferDescription")}</p>
        <Callout intent="warning">{i18n.t("ontology.configuration.tenantScopeWarning")}</Callout>
        <div className="row-actions">
          <Button disabled={operation !== null} icon="download" loading={operation === "export"}
            text={i18n.t("ontology.configuration.exportWorkingState")} onClick={exportBundle} />
          <FileInput
            buttonText={i18n.t("ontology.configuration.chooseBundle")}
            disabled={operation !== null}
            inputProps={{ accept: ".json,application/json", "aria-label": i18n.t("ontology.configuration.importWorkingState") }}
            text={fileName || i18n.t("ontology.configuration.importWorkingState")}
            onInputChange={loadBundle}
          />
        </div>
        {unsignedExport ? <Callout intent="warning">{i18n.t("ontology.configuration.unsignedExport")}</Callout> : null}
        {error ? <Callout intent="danger" role="alert">{error}</Callout> : null}
        {imported ? (
          <Callout intent={imported.warnings.length ? "warning" : "success"} role="status" title={i18n.t("ontology.configuration.transferImported", {
            imported: i18n.number(imported.imported), skipped: i18n.number(imported.skipped)
          })}>
            {imported.warnings.map((warning) => <div key={warning}>{warning}</div>)}
          </Callout>
        ) : null}
      </Card>
      {preview ? (
        <Card className="ontology-configuration-transfer" elevation={0}>
          <h3>{i18n.t("ontology.configuration.importPreview")}</h3>
          <div className="tag-row">
            <Tag intent={preview.ok ? "success" : "danger"}>{i18n.t(preview.ok ? "ontology.configuration.valid" : "ontology.configuration.blocked")}</Tag>
            <Tag minimal>{i18n.t("ontology.configuration.errorCount", { count: i18n.number(preview.errors.length) })}</Tag>
            <Tag minimal>{i18n.t("ontology.configuration.warningCount", { count: i18n.number(preview.warnings.length) })}</Tag>
          </div>
          {preview.errors.length ? (
            <Callout intent="danger" role="alert"><ul>{preview.errors.map((entry) => <li key={entry}>{entry}</li>)}</ul></Callout>
          ) : null}
          {preview.warnings.length ? (
            <Callout intent="warning"><ul>{preview.warnings.map((entry) => <li key={entry}>{entry}</li>)}</ul></Callout>
          ) : null}
          {summary ? (
            <HTMLTable compact>
              <thead><tr>
                <th>{i18n.t("ontology.configuration.added")}</th>
                <th>{i18n.t("ontology.configuration.updated")}</th>
                <th>{i18n.t("ontology.configuration.deleted")}</th>
                <th>{i18n.t("ontology.configuration.unchanged")}</th>
              </tr></thead>
              <tbody><tr><td>{summary.added}</td><td>{summary.updated}</td><td>{summary.deleted}</td><td>{summary.unchanged}</td></tr></tbody>
            </HTMLTable>
          ) : null}
          {preview.ok && !activeApprovals.length && requiredFields.length ? (
            <div className="ontology-transfer-approval-fields">
              {requiredFields.map(({ key, label }) => (
                <FormGroup key={key} label={i18n.t(label)} labelFor={`${fieldId}-${key}`}>
                  <InputGroup id={`${fieldId}-${key}`} disabled={operation !== null} value={approvalFields[key]}
                    onChange={(event) => setApprovalFields({ ...approvalFields, [key]: event.currentTarget.value })} />
                </FormGroup>
              ))}
            </div>
          ) : null}
          {approvalReceipt ? (
            <Callout intent={approvalReceipt.status === "approved" ? "primary" : "success"}>
              {i18n.t("ontology.configuration.approvalReceipt", { id: approvalReceipt.approvalId })}
              {approvalReceipt.changeTicket ? <div>{i18n.t("ontology.configuration.changeTicket")} {approvalReceipt.changeTicket}</div> : null}
              {needsDifferentImporter ? <div>{i18n.t("ontology.configuration.separateImporter")}</div> : null}
            </Callout>
          ) : null}
          <div className="row-actions">
            <Button disabled={!canApprove || operation !== null} loading={operation === "approve"}
              text={i18n.t("ontology.configuration.approveImport")} onClick={approve} />
            <Button disabled={!preview.ok || !usableApproval || operation !== null} intent="danger" loading={operation === "import"}
              text={i18n.t("ontology.configuration.importIntoWorkingState")} onClick={importBundle} />
            {preview.ok ? (
              <Button disabled={operation !== null} minimal icon="refresh" loading={operation === "approvals"}
                text={i18n.t("ontology.configuration.refreshApprovals")}
                onClick={() => void run("approvals", (signal) => readApprovals(preview.artifact, signal))} />
            ) : null}
          </div>
        </Card>
      ) : null}
    </>
  );
}
