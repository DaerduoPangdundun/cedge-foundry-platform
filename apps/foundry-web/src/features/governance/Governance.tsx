import { Button, HTMLTable, Icon, Intent, Tag } from "@blueprintjs/core";
import type { ChangeEvent } from "react";
import { useEffect, useRef, useState } from "react";
import { apiGet, apiPost } from "../../shared/api";
import { EmptyState, Panel, StudioHeader } from "../../components/common";
import { useI18n } from "../../i18n/context";
import type { MessageKey } from "../../i18n";
import type {
  AiDesignResponse,
  FoundryConfigDraftAction,
  FoundryConfigDraftRecord,
  FoundryConfigOntologyOverlayApprovalRecord,
  FoundryConfigOntologyOverlayApprovalResponse,
  FoundryConfigOntologyOverlayBundle,
  FoundryConfigOntologyOverlayImportPreview,
  FoundryConfigOntologyOverlayImportResult,
  FoundryConfigWorkspaceResponse,
  Selection
} from "../../shared/types";
import { count, matchesQuery, statusIntent } from "../../shared/utils";
import "./Governance.css";

type FoundryConfigOntologyOverlayApprovalsResponse = {
  approvals: FoundryConfigOntologyOverlayApprovalRecord[];
};

export function Governance({
  data,
  foundryConfig,
  query,
  saving,
  onDraftAction,
  onFoundryConfigChanged,
  onSelect
}: {
  data: AiDesignResponse | null;
  foundryConfig: FoundryConfigWorkspaceResponse | null;
  query: string;
  saving: boolean;
  onDraftAction: (draft: FoundryConfigDraftRecord, action: FoundryConfigDraftAction) => void;
  onFoundryConfigChanged: () => Promise<void> | void;
  onSelect: (selection: Selection) => void;
}) {
  const i18n = useI18n();
  const gates = (data?.guardrails ?? []).filter((gate) => matchesQuery(query, gate));
  const metadata = data
    ? [
      `designVersion: ${data.designVersion}`,
      `generatedAt: ${data.generatedAt}`,
      `approvalGateConfigured: ${String(data.summary.approvalGateConfigured)}`,
      `realWritesEnabled: ${String(data.summary.realWritesEnabled)}`
    ].filter((item) => matchesQuery(query, item))
    : [];
  const gaps = data
    ? Array.from(new Set([
      ...data.nextBuildPriorities,
      ...data.scenarios.flatMap((scenario) => scenario.currentGaps)
    ])).filter((gap) => matchesQuery(query, gap))
    : [];
  const drafts = (foundryConfig?.drafts ?? []).filter((draft) => matchesQuery(query, draft));

  if (!data) {
    return <EmptyState title={i18n.t("governance.unavailable")} description={i18n.t("governance.unavailableDescription")} />;
  }

  return (
    <div className="section-stack">
      <StudioHeader
        title={i18n.t("governance.title")}
        subtitle={i18n.t("governance.subtitle")}
        meta={[i18n.t("common.gates", { count: gates.length }), i18n.t("common.auditFields", { count: metadata.length }), i18n.t("common.openGaps", { count: gaps.length })]}
      />

      <GovernancePipeline />

      <OntologyOverlayPromotionPanel foundryConfig={foundryConfig} saving={saving} onFoundryConfigChanged={onFoundryConfigChanged} />

      <Panel title={i18n.t("governance.foundryDrafts")} icon="changes">
        <HTMLTable compact interactive striped className="data-table">
          <thead>
            <tr>
              <th>{i18n.t("table.name")}</th>
              <th>{i18n.t("table.kind")}</th>
              <th>{i18n.t("table.status")}</th>
              <th>{i18n.t("table.updated")}</th>
              <th>{i18n.t("table.validation")}</th>
              <th>{i18n.t("table.operations")}</th>
            </tr>
          </thead>
          <tbody>
            {drafts.map((draft) => (
              <tr key={draft.draftId} onClick={() => onSelect({ type: "foundryConfigDraft", id: draft.draftId, payload: draft })}>
                <td>
                  <strong>{draft.title}</strong>
                  <small>{draft.draftId}</small>
                </td>
                <td>{draft.kind}</td>
                <td>
                  <Tag minimal intent={statusIntent(draft.status)}>
                    {i18n.status(draft.status)}
                  </Tag>
                </td>
                <td>{new Date(draft.updatedAt).toLocaleString(i18n.locale, { dateStyle: "short", timeStyle: "short" })}</td>
                <td>
                  <Tag minimal intent={draft.validation?.ok ? Intent.SUCCESS : draft.validation ? Intent.WARNING : Intent.NONE}>
                    {draft.validation ? (draft.validation.ok ? i18n.t("status.validated") : i18n.t("status.warning")) : i18n.t("status.unknown")}
                  </Tag>
                </td>
                <td>
                  <div className="row-actions">
                    <Button
                      icon="tick-circle"
                      minimal
                      small
                      disabled={saving || draft.status === "published" || draft.status === "rejected"}
                      onClick={(event) => {
                        event.stopPropagation();
                        onDraftAction(draft, "validate");
                      }}
                    >
                      {i18n.t("common.validate")}
                    </Button>
                    <Button
                      icon="comment"
                      minimal
                      small
                      disabled={saving || draft.status === "published" || draft.status === "rejected" || draft.validation?.ok === false}
                      onClick={(event) => {
                        event.stopPropagation();
                        onDraftAction(draft, "review");
                      }}
                    >
                      {i18n.t("common.requestReview")}
                    </Button>
                    <Button
                      icon="cloud-upload"
                      minimal
                      small
                      disabled={saving || draft.status !== "in_review"}
                      onClick={(event) => {
                        event.stopPropagation();
                        onDraftAction(draft, "publish");
                      }}
                    >
                      {i18n.t("common.publish")}
                    </Button>
                    <Button
                      icon="small-cross"
                      minimal
                      small
                      disabled={saving || draft.status === "published" || draft.status === "rejected"}
                      onClick={(event) => {
                        event.stopPropagation();
                        onDraftAction(draft, "reject");
                      }}
                    >
                      {i18n.t("reviewChanges.removeChange")}
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </HTMLTable>
        {!drafts.length ? <EmptyState title={i18n.t("governance.noDrafts")} description={i18n.t("governance.noDraftsDescription")} /> : null}
      </Panel>

      <div className="three-column">
        <Panel title={i18n.t("governance.writeExecutionGates")} icon="shield">
          <div className="stacked-list">
            {gates.map((gate) => (
              <div className="control-row" key={gate}>
                <Icon icon="lock" intent="success" />
                <span>{gate}</span>
              </div>
            ))}
          </div>
        </Panel>

        <Panel title={i18n.t("governance.auditMetadata")} icon="properties">
          <div className="stacked-list">
            {metadata.map((item) => (
              <div className="control-row" key={item}>
                <Icon icon="tag" />
                <span>{item}</span>
              </div>
            ))}
          </div>
        </Panel>

        <Panel title={i18n.t("governance.openGaps")} icon="warning-sign">
          <div className="stacked-list">
            {gaps.map((gap) => (
              <div className="control-row" key={gap}>
                <Icon icon="small-cross" intent="warning" />
                <span>{gap}</span>
              </div>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}

function OntologyOverlayPromotionPanel({
  foundryConfig,
  saving,
  onFoundryConfigChanged
}: {
  foundryConfig: FoundryConfigWorkspaceResponse | null;
  saving: boolean;
  onFoundryConfigChanged: () => Promise<void> | void;
}) {
  const i18n = useI18n();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [bundle, setBundle] = useState<FoundryConfigOntologyOverlayBundle | null>(null);
  const [preview, setPreview] = useState<FoundryConfigOntologyOverlayImportPreview | null>(null);
  const [approval, setApproval] = useState<FoundryConfigOntologyOverlayApprovalRecord | null>(null);
  const [approvals, setApprovals] = useState<FoundryConfigOntologyOverlayApprovalRecord[]>([]);
  const [approvalsError, setApprovalsError] = useState<string | null>(null);
  const [result, setResult] = useState<FoundryConfigOntologyOverlayImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const disabled = saving || busy || !foundryConfig;

  async function loadApprovalHistory() {
    if (!foundryConfig) return;
    try {
      const response = await apiGet<FoundryConfigOntologyOverlayApprovalsResponse>("/api/foundry-config/ontology-overlays/approvals?limit=12");
      setApprovals(response.approvals);
      setApprovalsError(null);
    } catch (err) {
      setApprovals([]);
      setApprovalsError(err instanceof Error ? err.message : String(err));
    }
  }

  useEffect(() => {
    void loadApprovalHistory();
  }, [foundryConfig]);

  async function previewBundle(nextBundle: FoundryConfigOntologyOverlayBundle) {
    const nextPreview = await apiPost<FoundryConfigOntologyOverlayImportPreview>("/api/foundry-config/ontology-overlays/preview", {
      bundle: nextBundle,
      requireSignature: true
    });
    setPreview(nextPreview);
    setApproval(null);
    setResult(null);
  }

  async function handleExportPreview() {
    setBusy(true);
    setError(null);
    try {
      const exported = await apiGet<FoundryConfigOntologyOverlayBundle>("/api/foundry-config/ontology-overlays/export");
      setBundle(exported);
      await previewBundle(exported);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleFileLoad(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const imported = JSON.parse(await file.text()) as FoundryConfigOntologyOverlayBundle;
      setBundle(imported);
      await previewBundle(imported);
    } catch (err) {
      setPreview(null);
      setBundle(null);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleApprove() {
    if (!bundle) return;
    setBusy(true);
    setError(null);
    try {
      const approved = await apiPost<FoundryConfigOntologyOverlayApprovalResponse>("/api/foundry-config/ontology-overlays/approve", {
        bundle,
        requireSignature: true,
        notes: ["Approved through Foundry web Governance Console"]
      });
      setPreview(approved.preview);
      setApproval(approved.approval ?? null);
      if (!approved.ok) {
        setError(approved.errors.join(" | ") || i18n.t("governance.approvalFailed"));
      }
      await loadApprovalHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleImport() {
    if (!bundle || !approval) return;
    setBusy(true);
    setError(null);
    try {
      const imported = await apiPost<FoundryConfigOntologyOverlayImportResult>("/api/foundry-config/ontology-overlays/import", {
        bundle,
        requireSignature: true,
        requireApproval: true,
        approvalId: approval.approvalId,
        notes: ["Imported through Foundry web Governance Console"]
      });
      setResult(imported);
      setApproval(imported.approval ?? approval);
      if (imported.ok) {
        await onFoundryConfigChanged();
      }
      await loadApprovalHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const artifact = preview?.artifact;
  const diff = preview?.diff.summary;
  const issueRows = [...(preview?.errors ?? []), ...(preview?.warnings ?? [])];

  return (
    <Panel title={i18n.t("governance.overlayPromotion")} icon="endorsed">
      <div className="row-actions">
        <Button icon="download" minimal small disabled={disabled} loading={busy} onClick={() => void handleExportPreview()}>
          {i18n.t("governance.exportCurrentBundle")}
        </Button>
        <Button icon="folder-open" minimal small disabled={disabled} onClick={() => fileInputRef.current?.click()}>
          {i18n.t("governance.loadBundle")}
        </Button>
        <Button icon="endorsed" minimal small disabled={disabled || !bundle || !preview?.ok || Boolean(approval)} onClick={() => void handleApprove()}>
          {i18n.t("governance.approveBundle")}
        </Button>
        <Button icon="import" minimal small intent="primary" disabled={disabled || !bundle || !preview?.ok || !approval || approval.status !== "approved"} onClick={() => void handleImport()}>
          {i18n.t("governance.importBundle")}
        </Button>
        <input ref={fileInputRef} type="file" accept="application/json" className="visually-hidden" onChange={(event) => void handleFileLoad(event)} />
      </div>

      {error ? (
        <div className="control-row">
          <Icon icon="error" intent="danger" />
          <span>{error}</span>
        </div>
      ) : null}

      {preview ? (
        <div className="stacked-list">
          <div className="tag-row">
            <Tag minimal intent={preview.ok ? Intent.SUCCESS : Intent.DANGER}>
              {preview.ok ? i18n.t("status.validated") : i18n.t("status.error")}
            </Tag>
            <Tag minimal intent={artifact?.signatureVerified ? Intent.SUCCESS : Intent.WARNING}>
              {artifact?.signatureVerified ? i18n.t("governance.signatureVerified") : i18n.t("governance.signatureMissing")}
            </Tag>
            <Tag minimal>{i18n.t("governance.overlayCount", { count: preview.overlays })}</Tag>
            {diff ? <Tag minimal>{i18n.t("governance.diffSummary", {
              added: diff.added,
              updated: diff.updated,
              deleted: diff.deleted ?? 0,
              unchanged: diff.unchanged
            })}</Tag> : null}
            {approval ? (
              <Tag minimal intent={approval.status === "approved" ? Intent.PRIMARY : Intent.SUCCESS}>
                {approval.status === "approved" ? i18n.t("governance.approved") : i18n.t("governance.imported")}
              </Tag>
            ) : null}
          </div>
          {artifact ? (
            <HTMLTable compact className="data-table">
              <tbody>
                <tr>
                  <th>{i18n.t("governance.artifact")}</th>
                  <td>{artifact.artifactId}</td>
                </tr>
                <tr>
                  <th>{i18n.t("governance.digest")}</th>
                  <td>{shortDigest(artifact.digest)}</td>
                </tr>
                <tr>
                  <th>{i18n.t("governance.signedBy")}</th>
                  <td>{artifact.signedBy ?? i18n.t("status.unknown")}</td>
                </tr>
              </tbody>
            </HTMLTable>
          ) : null}
          {issueRows.length ? (
            <div className="stacked-list">
              {issueRows.slice(0, 6).map((item) => (
                <div className="control-row" key={item}>
                  <Icon icon={preview.errors.includes(item) ? "error" : "warning-sign"} intent={preview.errors.includes(item) ? "danger" : "warning"} />
                  <span>{item}</span>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {result ? (
        <div className="tag-row">
          <Tag minimal intent={result.ok ? Intent.SUCCESS : Intent.DANGER}>
            {result.ok ? i18n.t("status.success") : i18n.t("status.failed")}
          </Tag>
          <Tag minimal>{i18n.t("governance.importedCount", { count: result.imported })}</Tag>
          <Tag minimal>{i18n.t("governance.skippedCount", { count: result.skipped })}</Tag>
        </div>
      ) : null}

      <div className="governance-approval-history">
        <div className="tag-row">
          <strong>{i18n.t("governance.approvalHistory")}</strong>
          <Tag minimal>{i18n.t("governance.approvalCount", { count: approvals.length })}</Tag>
          <Button minimal small icon="refresh" disabled={disabled} onClick={() => void loadApprovalHistory()}>
            {i18n.t("common.refresh")}
          </Button>
        </div>
        {approvalsError ? (
          <div className="control-row">
            <Icon icon="error" intent="danger" />
            <span>{approvalsError}</span>
          </div>
        ) : null}
        {approvals.length ? (
          <HTMLTable compact className="data-table">
            <thead>
              <tr>
                <th>{i18n.t("table.status")}</th>
                <th>{i18n.t("governance.approval")}</th>
                <th>{i18n.t("governance.approver")}</th>
                <th>{i18n.t("table.updated")}</th>
                <th>{i18n.t("governance.policy")}</th>
                <th>{i18n.t("governance.diff")}</th>
              </tr>
            </thead>
            <tbody>
              {approvals.map((item) => (
                <tr key={item.approvalId}>
                  <td>
                    <Tag minimal intent={item.status === "imported" ? Intent.SUCCESS : Intent.PRIMARY}>
                      {item.status === "imported" ? i18n.t("governance.imported") : i18n.t("governance.approved")}
                    </Tag>
                  </td>
                  <td>
                    <strong>{item.approvalId}</strong>
                    <small>{shortDigest(item.artifact.digest)}</small>
                  </td>
                  <td>
                    <strong>{item.approvedBy}</strong>
                    <small>{item.changeTicket ?? i18n.t("governance.noChangeTicket")}</small>
                  </td>
                  <td>
                    <strong>{new Date(item.updatedAt).toLocaleString(i18n.locale, { dateStyle: "short", timeStyle: "short" })}</strong>
                    <small>{item.expiresAt ? i18n.t("governance.expiresAt", { value: new Date(item.expiresAt).toLocaleString(i18n.locale, { dateStyle: "short", timeStyle: "short" }) }) : i18n.t("governance.noExpiration")}</small>
                  </td>
                  <td>
                    <div className="tag-row">
                      <Tag minimal intent={item.policy?.requireSignature ? Intent.SUCCESS : Intent.WARNING}>
                        {item.policy?.requireSignature ? i18n.t("governance.signatureRequired") : i18n.t("governance.signatureOptional")}
                      </Tag>
                      {item.policy?.environment ? <Tag minimal>{item.policy.environment}</Tag> : null}
                      {item.policy?.targetRuntimeId ? <Tag minimal>{item.policy.targetRuntimeId}</Tag> : null}
                    </div>
                  </td>
                  <td>
                    <span>{i18n.t("governance.diffSummary", { ...item.preview.diff, deleted: item.preview.diff.deleted ?? 0 })}</span>
                    <small>{i18n.t("governance.overlayCount", { count: item.preview.overlays })}</small>
                  </td>
                </tr>
              ))}
            </tbody>
          </HTMLTable>
        ) : (
          <div className="control-row">
            <Icon icon="history" />
            <span>{i18n.t("governance.noApprovalHistory")}</span>
          </div>
        )}
      </div>
    </Panel>
  );
}

function shortDigest(value: string): string {
  return value.length > 24 ? `${value.slice(0, 16)}...${value.slice(-8)}` : value;
}

function GovernancePipeline() {
  const i18n = useI18n();
  const steps = [
    { labelKey: "promotion.draft", icon: "document" },
    { labelKey: "promotion.validate", icon: "tick-circle" },
    { labelKey: "promotion.review", icon: "comment" },
    { labelKey: "promotion.approve", icon: "endorsed" },
    { labelKey: "promotion.publish", icon: "cloud-upload" },
    { labelKey: "promotion.audit", icon: "history" }
  ];

  return (
    <Panel title={i18n.t("governance.pipeline")} icon="git-merge">
      <div className="promotion-track">
        {steps.map((step, index) => (
          <div className="promotion-step" key={step.labelKey}>
            <div className="promotion-icon">
              <Icon icon={step.icon as never} />
            </div>
            <span>{String(index + 1).padStart(2, "0")}</span>
            <strong>{i18n.t(step.labelKey as MessageKey)}</strong>
          </div>
        ))}
      </div>
    </Panel>
  );
}
