import { Button, Callout, Card, FileInput, HTMLTable, Tag } from "@blueprintjs/core";
import { useCallback, useEffect, useState, type ChangeEvent } from "react";
import "../../../styles/vendor/blueprint-file-input.scss";
import type {
  FoundryConfigOntologyOverlayApprovalResponse,
  FoundryConfigOntologyOverlayBundle,
  FoundryConfigOntologyOverlayImportPreview,
  FoundryConfigOntologyOverlayImportResult
} from "#shared/foundry-config";
import type {
  OntologyConfigurationRouteResponse,
  OntologyMetadataBackfillPreviewResponse
} from "#shared/ontology";
import type { FoundryConfigDraftRecord, LinkType } from "../../../shared/types";
import { Panel } from "../../../components/common";
import { useI18n } from "../../../i18n/context";
import { apiGet, apiPost } from "../../../shared/api";
import { localizedText } from "../../../shared/localized-text";
import {
  configurationModeLabel,
  configurationWarningLabel,
  linkTypeIdForConfigurationWarning,
  pendingLinkDraftForConfigurationWarning
} from "./OntologyConfigurationModel";
import "./OntologyAdvancedSettings.css";

type OntologyMetadataBackfillDraftResponse = {
  kind: "ontology_metadata_backfill_draft";
  draft: { draftId: string };
};

export function OntologyAdvancedSettings({
  canEdit,
  drafts,
  links,
  projectId,
  onOpenLink,
  onOpenReviewDraft,
  onRefresh
}: {
  canEdit: boolean;
  drafts: FoundryConfigDraftRecord[];
  links: LinkType[];
  projectId: string | null;
  onOpenLink: (link: LinkType) => void;
  onOpenReviewDraft: (draftId: string) => void;
  onRefresh: () => void;
}) {
  const i18n = useI18n();
  const [configuration, setConfiguration] = useState<OntologyConfigurationRouteResponse | null>(null);
  const [configurationError, setConfigurationError] = useState<string | null>(null);
  const [configurationLoading, setConfigurationLoading] = useState(false);
  const [bundle, setBundle] = useState<FoundryConfigOntologyOverlayBundle | null>(null);
  const [preview, setPreview] = useState<FoundryConfigOntologyOverlayImportPreview | null>(null);
  const [approvalId, setApprovalId] = useState<string | null>(null);
  const [showAllFiles, setShowAllFiles] = useState(false);
  const [showAllWarnings, setShowAllWarnings] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [metadataBackfill, setMetadataBackfill] = useState<OntologyMetadataBackfillPreviewResponse | null>(null);
  const [metadataBackfillLoading, setMetadataBackfillLoading] = useState(false);
  const [metadataBackfillBusy, setMetadataBackfillBusy] = useState(false);
  const [metadataBackfillError, setMetadataBackfillError] = useState<string | null>(null);

  const loadConfiguration = useCallback(async () => {
    setConfigurationLoading(true);
    setConfigurationError(null);
    try {
      setConfiguration(await apiGet<OntologyConfigurationRouteResponse>("/api/ontology/config"));
    } catch (loadError) {
      setConfiguration(null);
      setConfigurationError(message(
        loadError,
        i18n.t("ontology.configuration.operationFailed")
      ));
    } finally {
      setConfigurationLoading(false);
    }
  }, [i18n]);

  useEffect(() => {
    void loadConfiguration();
  }, [loadConfiguration]);

  const loadMetadataBackfill = useCallback(async () => {
    if (!projectId) {
      setMetadataBackfill(null);
      setMetadataBackfillError(null);
      return;
    }
    setMetadataBackfillLoading(true);
    setMetadataBackfillError(null);
    try {
      setMetadataBackfill(await apiGet<OntologyMetadataBackfillPreviewResponse>(
        `/api/ontology/metadata-backfill?projectId=${encodeURIComponent(projectId)}`
      ));
    } catch (loadError) {
      setMetadataBackfill(null);
      setMetadataBackfillError(message(
        loadError,
        i18n.t("ontology.configuration.metadataBackfillOperationFailed")
      ));
    } finally {
      setMetadataBackfillLoading(false);
    }
  }, [i18n, projectId]);

  useEffect(() => {
    void loadMetadataBackfill();
  }, [loadMetadataBackfill]);

  async function stageMetadataBackfill() {
    if (!canEdit || !projectId || !metadataBackfill?.publishable) return;
    setMetadataBackfillBusy(true);
    setMetadataBackfillError(null);
    try {
      const result = await apiPost<OntologyMetadataBackfillDraftResponse>(
        `/api/ontology/metadata-backfill?projectId=${encodeURIComponent(projectId)}`,
        {}
      );
      onRefresh();
      await loadMetadataBackfill();
      onOpenReviewDraft(result.draft.draftId);
    } catch (stageError) {
      setMetadataBackfillError(message(
        stageError,
        i18n.t("ontology.configuration.metadataBackfillOperationFailed")
      ));
    } finally {
      setMetadataBackfillBusy(false);
    }
  }

  async function exportWorkingState() {
    setBusy(true);
    setError(null);
    try {
      const exported = await apiGet<FoundryConfigOntologyOverlayBundle>(
        "/api/foundry-config/ontology-overlays/export"
      );
      const blob = new Blob([JSON.stringify(exported, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `ontology-working-state-${new Date().toISOString().slice(0, 10)}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (exportError) {
      setError(message(exportError, i18n.t("ontology.configuration.operationFailed")));
    } finally {
      setBusy(false);
    }
  }

  async function loadBundle(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setBusy(true);
    setError(null);
    setApprovalId(null);
    try {
      const nextBundle = JSON.parse(await file.text()) as FoundryConfigOntologyOverlayBundle;
      const nextPreview = await apiPost<FoundryConfigOntologyOverlayImportPreview>(
        "/api/foundry-config/ontology-overlays/preview",
        { bundle: nextBundle, requireSignature: true }
      );
      setBundle(nextBundle);
      setPreview(nextPreview);
    } catch (loadError) {
      setBundle(null);
      setPreview(null);
      setError(message(loadError, i18n.t("ontology.configuration.operationFailed")));
    } finally {
      setBusy(false);
    }
  }

  async function approve() {
    if (!bundle) return;
    setBusy(true);
    setError(null);
    try {
      const result = await apiPost<FoundryConfigOntologyOverlayApprovalResponse>(
        "/api/foundry-config/ontology-overlays/approve",
        {
          bundle,
          requireSignature: true,
          notes: ["Approved from Ontology Manager Advanced settings"]
        }
      );
      setPreview(result.preview);
      setApprovalId(result.approval?.approvalId ?? null);
      if (!result.ok) setError(
        result.errors.join(" | ") || i18n.t("ontology.configuration.approvalFailed")
      );
    } catch (approvalError) {
      setError(message(approvalError, i18n.t("ontology.configuration.approvalFailed")));
    } finally {
      setBusy(false);
    }
  }

  async function importWorkingState() {
    if (!bundle || !approvalId) return;
    setBusy(true);
    setError(null);
    try {
      const result = await apiPost<FoundryConfigOntologyOverlayImportResult>(
        "/api/foundry-config/ontology-overlays/import",
        {
          bundle,
          requireSignature: true,
          requireApproval: true,
          approvalId,
          notes: ["Imported from Ontology Manager Advanced settings"]
        }
      );
      if (!result.ok) {
        setError(result.errors.join(" | ") || i18n.t("ontology.configuration.importFailed"));
        return;
      }
      onRefresh();
      setBundle(null);
      setPreview(null);
      setApprovalId(null);
    } catch (importError) {
      setError(message(importError, i18n.t("ontology.configuration.importFailed")));
    } finally {
      setBusy(false);
    }
  }

  const summary = preview?.diff.summary;
  const configurationFiles = configuration?.configuration.files ?? [];
  const validationWarnings = configuration?.configuration.validation.warnings ?? [];
  const visibleFiles = showAllFiles ? configurationFiles : configurationFiles.slice(0, 8);
  const visibleWarnings = showAllWarnings ? validationWarnings : validationWarnings.slice(0, 4);
  const linksById = new Map(links.map((link) => [link.id, link]));
  return (
    <div className="detail-body">
      <Panel
        icon="cog"
        title={i18n.t("managerNav.ontologyConfiguration")}
        headingDescription={i18n.t("ontology.configuration.subtitle")}
      >
        {null}
      </Panel>
      {configurationError ? (
        <Callout intent="danger">
          <p>{configurationError}</p>
          <Button
            disabled={configurationLoading || busy}
            icon="refresh"
            loading={configurationLoading}
            small
            text={i18n.t("ontology.configuration.retry")}
            onClick={() => void loadConfiguration()}
          />
        </Callout>
      ) : null}
      {configuration ? (
        <Card className="ontology-configuration-state" elevation={0}>
          <div className="ontology-configuration-state__heading">
            <div>
              <h3>{i18n.t("ontology.configuration.stateTitle")}</h3>
              <p>{i18n.t("ontology.configuration.stateDescription")}</p>
            </div>
            <div className="tag-row">
              <Tag intent={configuration.configuration.configured ? "success" : "warning"}>
                {i18n.t(configuration.configuration.configured
                  ? "ontology.configuration.configured"
                  : "ontology.configuration.notConfigured")}
              </Tag>
              <Tag intent={configuration.configuration.validation.ok ? "success" : "danger"}>
                {i18n.t(configuration.configuration.validation.ok
                  ? "ontology.configuration.valid"
                  : "ontology.configuration.blocked")}
              </Tag>
            </div>
          </div>
          <dl className="ontology-configuration-state__facts">
            <div>
              <dt>{i18n.t("ontology.configuration.mode")}</dt>
              <dd>{configurationModeLabel(configuration.configuration.mode, i18n)}</dd>
            </div>
            <div>
              <dt>{i18n.t("ontology.configuration.version")}</dt>
              <dd>{configuration.version}</dd>
            </div>
            <div>
              <dt>{i18n.t("ontology.configuration.root")}</dt>
              <dd>{configuration.configuration.root}</dd>
            </div>
            <div>
              <dt>{i18n.t("ontology.configuration.projectContext")}</dt>
              <dd>{projectId ?? i18n.t("ontology.configuration.noProjectContext")}</dd>
            </div>
          </dl>
          <div className="ontology-configuration-state__governance">
            <strong>{i18n.t("ontology.configuration.governance")}</strong>
            <Tag minimal>
              {i18n.t(configuration.governance.approvalRequiredForChanges
                ? "ontology.configuration.approvalRequired"
                : "ontology.configuration.approvalNotRequired")}
            </Tag>
            <Tag minimal>{i18n.t("ontology.configuration.fileCount", {
              count: i18n.number(configuration.configuration.files.length)
            })}</Tag>
          </div>
          {configuration.configuration.validation.errors.length ? (
            <Callout intent="danger">
              {configuration.configuration.validation.errors.join(" | ")}
            </Callout>
          ) : null}
          {configuration.configuration.validation.warnings.length ? (
            <Callout intent="warning">
              <ul className="ontology-configuration-diagnostics">
                {visibleWarnings.map((warning) => {
                  const link = linkForConfigurationWarning(warning, linksById);
                  const pendingDraft = pendingLinkDraftForConfigurationWarning(warning, drafts, projectId);
                  return (
                    <li key={warning}>
                      <span>{configurationWarningLabel(warning, i18n)}</span>
                      <span className="ontology-configuration-diagnostics__actions">
                        {pendingDraft ? (
                          <>
                            <Tag intent="primary" minimal>
                              {i18n.t("ontology.configuration.pendingFix")}
                            </Tag>
                            <Button
                              disabled={busy}
                              icon="changes"
                              minimal
                              small
                              text={i18n.t("ontology.configuration.reviewFix")}
                              onClick={() => onOpenReviewDraft(pendingDraft.draftId)}
                            />
                          </>
                        ) : null}
                        {link ? (
                          <Button
                            disabled={busy}
                            minimal
                            rightIcon="chevron-right"
                            small
                            text={i18n.t("ontology.configuration.openLink")}
                            onClick={() => onOpenLink(link)}
                          />
                        ) : null}
                      </span>
                    </li>
                  );
                })}
              </ul>
              {validationWarnings.length > 4 ? (
                <Button
                  disabled={busy}
                  minimal
                  small
                  text={i18n.t(showAllWarnings
                    ? "ontology.configuration.showLess"
                    : "ontology.configuration.showAllWarnings", {
                    count: i18n.number(validationWarnings.length)
                  })}
                  onClick={() => setShowAllWarnings((value) => !value)}
                />
              ) : null}
            </Callout>
          ) : null}
          {configuration.configuration.files.length ? (
            <section className="ontology-configuration-files-section">
              <header>
                <strong>{i18n.t("ontology.configuration.filesTitle")}</strong>
                {configurationFiles.length > 8 ? (
                  <Button
                    disabled={busy}
                    minimal
                    small
                    text={i18n.t(showAllFiles
                      ? "ontology.configuration.showLess"
                      : "ontology.configuration.showAllFiles", {
                      count: i18n.number(configurationFiles.length)
                    })}
                    onClick={() => setShowAllFiles((value) => !value)}
                  />
                ) : null}
              </header>
              <HTMLTable className="ontology-configuration-files" compact>
                <thead>
                  <tr>
                    <th>{i18n.t("ontology.configuration.file")}</th>
                    <th>{i18n.t("ontology.configuration.fileStatus")}</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleFiles.map((file) => (
                    <tr key={file.path}>
                      <td><code>{file.path}</code></td>
                      <td>
                        <Tag intent={file.loaded ? "success" : "danger"} minimal>
                          {i18n.t(file.loaded
                            ? "ontology.configuration.fileLoaded"
                            : "ontology.configuration.fileFailed")}
                        </Tag>
                        {file.error ? <small>{file.error}</small> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </HTMLTable>
            </section>
          ) : null}
        </Card>
      ) : null}
      <Card className="ontology-configuration-metadata-backfill" elevation={0}>
        <div className="ontology-configuration-state__heading">
          <div>
            <h3>{i18n.t("ontology.configuration.metadataBackfillTitle")}</h3>
            <p>{i18n.t("ontology.configuration.metadataBackfillDescription")}</p>
          </div>
          <Tag intent={metadataBackfill?.publishable ? "success" : "warning"}>
            {metadataBackfillLoading
              ? i18n.t("status.loading")
              : metadataBackfill
                ? i18n.t(metadataBackfill.publishable
                  ? "ontology.configuration.metadataBackfillReady"
                  : "ontology.configuration.metadataBackfillBlocked")
                : i18n.t("ontology.configuration.metadataBackfillUnavailable")}
          </Tag>
        </div>
        {!projectId ? (
          <Callout intent="warning">
            {i18n.t("ontology.configuration.metadataBackfillProjectRequired")}
          </Callout>
        ) : metadataBackfill ? (
          <>
            <div className="ontology-configuration-metadata-backfill__summary">
              <Tag minimal>{i18n.t("ontology.configuration.metadataBackfillObjects", {
                count: i18n.number(metadataBackfill.summary.changedObjectTypes)
              })}</Tag>
              <Tag minimal>{i18n.t("ontology.configuration.metadataBackfillLinks", {
                count: i18n.number(metadataBackfill.summary.changedLinks)
              })}</Tag>
              <Tag intent={metadataBackfill.issues.length ? "warning" : "success"} minimal>
                {i18n.t("ontology.configuration.metadataBackfillIssues", {
                  count: i18n.number(metadataBackfill.issues.length)
                })}
              </Tag>
            </div>
            {metadataBackfill.issues.length ? (
              <Callout intent="warning">
                <ul className="ontology-configuration-diagnostics">
                  {metadataBackfill.issues.slice(0, 5).map((issue, index) => (
                    <li key={`${issue.linkId}-${issue.field}-${index}`}>
                      <span>{issue.detail}</span>
                    </li>
                  ))}
                </ul>
                {metadataBackfill.issues.length > 5 ? (
                  <small>{i18n.t("ontology.configuration.metadataBackfillMoreIssues", {
                    count: i18n.number(metadataBackfill.issues.length - 5)
                  })}</small>
                ) : null}
              </Callout>
            ) : null}
            {(metadataBackfill.objectPlans.length || metadataBackfill.linkPlans.length) ? (
              <HTMLTable className="ontology-configuration-metadata-backfill__table" compact>
                <thead>
                  <tr>
                    <th>{i18n.t("ontology.configuration.metadataBackfillResource")}</th>
                    <th>{i18n.t("ontology.configuration.metadataBackfillChanges")}</th>
                  </tr>
                </thead>
                <tbody>
                  {metadataBackfill.objectPlans.slice(0, 5).map((plan) => (
                    <tr key={`object-${plan.objectType.id}`}>
                      <td>{localizedText(plan.objectType.label, i18n.locale) ?? plan.objectType.id}</td>
                      <td>{plan.changedFields.join(", ")}</td>
                    </tr>
                  ))}
                  {metadataBackfill.linkPlans.slice(0, 5).map((plan) => (
                    <tr key={`link-${plan.link.id}`}>
                      <td>{localizedText(plan.link.label, i18n.locale) ?? plan.link.id}</td>
                      <td>{plan.changedFields.join(", ")}</td>
                    </tr>
                  ))}
                </tbody>
              </HTMLTable>
            ) : (
              <Callout intent="success">
                {i18n.t("ontology.configuration.metadataBackfillNoChanges")}
              </Callout>
            )}
            <div className="row-actions">
              {canEdit ? <Button
                disabled={metadataBackfillBusy || metadataBackfillLoading || !metadataBackfill.publishable
                  || (!metadataBackfill.objectPlans.length && !metadataBackfill.linkPlans.length)}
                icon="changes"
                loading={metadataBackfillBusy}
                text={i18n.t("ontology.configuration.metadataBackfillCreateDraft")}
                onClick={() => void stageMetadataBackfill()}
              /> : null}
              <Button
                disabled={metadataBackfillBusy || metadataBackfillLoading}
                icon="refresh"
                minimal
                text={i18n.t("ontology.configuration.metadataBackfillRefresh")}
                onClick={() => void loadMetadataBackfill()}
              />
            </div>
          </>
        ) : null}
        {metadataBackfillError ? <Callout intent="danger">{metadataBackfillError}</Callout> : null}
      </Card>
      {error ? <Callout intent="danger">{error}</Callout> : null}
      <Card className="ontology-configuration-transfer" elevation={0}>
        <h3>{i18n.t("ontology.configuration.transferTitle")}</h3>
        <p>{i18n.t("ontology.configuration.transferDescription")}</p>
        <Callout intent="warning">
          {i18n.t("ontology.configuration.tenantScopeWarning")}
        </Callout>
        <div className="row-actions">
          <Button
            disabled={busy}
            icon="download"
            loading={busy}
            text={i18n.t("ontology.configuration.exportWorkingState")}
            onClick={() => void exportWorkingState()}
          />
          <FileInput
            buttonText={i18n.t("ontology.configuration.chooseBundle")}
            disabled={busy}
            fill={false}
            text={bundle
              ? i18n.t("ontology.configuration.bundleLoaded")
              : i18n.t("ontology.configuration.importWorkingState")}
            onInputChange={(event) => void loadBundle(event)}
          />
        </div>
      </Card>
      {preview ? (
        <Card className="ontology-configuration-transfer" elevation={0}>
          <h3>{i18n.t("ontology.configuration.importPreview")}</h3>
          <div className="tag-row">
            <Tag intent={preview.ok ? "success" : "danger"}>
              {i18n.t(preview.ok
                ? "ontology.configuration.valid"
                : "ontology.configuration.blocked")}
            </Tag>
            <Tag minimal>{i18n.t("ontology.configuration.errorCount", {
              count: i18n.number(preview.errors.length)
            })}</Tag>
            <Tag minimal>{i18n.t("ontology.configuration.warningCount", {
              count: i18n.number(preview.warnings.length)
            })}</Tag>
          </div>
          {summary ? (
            <HTMLTable compact>
              <thead>
                <tr>
                  <th>{i18n.t("ontology.configuration.added")}</th>
                  <th>{i18n.t("ontology.configuration.updated")}</th>
                  <th>{i18n.t("ontology.configuration.deleted")}</th>
                  <th>{i18n.t("ontology.configuration.unchanged")}</th>
                </tr>
              </thead>
              <tbody><tr><td>{summary.added}</td><td>{summary.updated}</td><td>{summary.deleted}</td><td>{summary.unchanged}</td></tr></tbody>
            </HTMLTable>
          ) : null}
          <div className="row-actions">
            <Button
              disabled={!preview.ok || busy}
              text={i18n.t("ontology.configuration.approveImport")}
              onClick={() => void approve()}
            />
            <Button
              disabled={!approvalId || busy}
              intent="danger"
              text={i18n.t("ontology.configuration.importIntoWorkingState")}
              onClick={() => void importWorkingState()}
            />
          </div>
        </Card>
      ) : null}
    </div>
  );
}

function linkForConfigurationWarning(
  warning: string,
  linksById: ReadonlyMap<string, LinkType>
): LinkType | null {
  const linkTypeId = linkTypeIdForConfigurationWarning(warning);
  return linkTypeId ? linksById.get(linkTypeId) ?? null : null;
}

function message(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}
