import { Button, Callout, Card, HTMLTable, Tag } from "@blueprintjs/core";
import { useCallback, useEffect, useState } from "react";
import type { OntologyConfigurationRouteResponse } from "#shared/ontology";
import type { FoundryConfigDraftRecord, LinkType, PlatformAuthSessionResponse } from "../../../shared/types";
import { Panel } from "../../../components/common";
import { useI18n } from "../../../i18n/context";
import { apiGet } from "../../../shared/api";
import { sessionHasPlatformAdminAuthority } from "../../../shared/ontology-authorization-model";
import {
  configurationModeLabel,
  configurationWarningLabel,
  linkTypeIdForConfigurationWarning,
  pendingLinkDraftForConfigurationWarning
} from "./OntologyConfigurationModel";
import { OntologyMetadataBackfillCard } from "./OntologyMetadataBackfillCard";
import { OntologyOverlayTransferCard } from "./OntologyOverlayTransferCard";
import "./OntologyAdvancedSettings.css";

type OntologyAdvancedSettingsProps = {
  branchId: string;
  canEdit: boolean;
  drafts: FoundryConfigDraftRecord[];
  links: LinkType[];
  projectId: string | null;
  onOpenLink: (link: LinkType) => void;
  onOpenReviewDraft: (draftId: string) => void;
  onRefresh: () => void;
};

export function OntologyAdvancedSettings({ authSession, ...props }: OntologyAdvancedSettingsProps & {
  authSession: PlatformAuthSessionResponse | null;
}) {
  const actorId = authSession?.user?.userId ?? authSession?.principal?.id ?? "";
  const sessionScope = [
    authSession?.session?.organizationId ?? authSession?.user?.organizationId,
    authSession?.session?.spaceId ?? authSession?.user?.defaultSpaceId,
    actorId
  ].join(":");
  const administratorId = authSession?.authenticated && sessionHasPlatformAdminAuthority(authSession) ? actorId : "";
  return <OntologyAdvancedSettingsContent key={sessionScope} {...props} administratorId={administratorId} />;
}

function OntologyAdvancedSettingsContent({
  branchId,
  canEdit,
  drafts,
  links,
  projectId,
  administratorId,
  onOpenLink,
  onOpenReviewDraft,
  onRefresh
}: OntologyAdvancedSettingsProps & { administratorId: string }) {
  const i18n = useI18n();
  const [configuration, setConfiguration] = useState<OntologyConfigurationRouteResponse | null>(null);
  const [configurationError, setConfigurationError] = useState<string | null>(null);
  const [configurationLoading, setConfigurationLoading] = useState(false);
  const [showAllFiles, setShowAllFiles] = useState(false);
  const [showAllWarnings, setShowAllWarnings] = useState(false);
  const canManageTenant = Boolean(administratorId);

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
    if (canManageTenant) void loadConfiguration();
  }, [canManageTenant, loadConfiguration]);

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
        headingDescription={canManageTenant ? i18n.t("ontology.configuration.subtitle") : undefined}
      >
        {null}
      </Panel>
      {canManageTenant && configurationError ? (
        <Callout intent="danger">
          <p>{configurationError}</p>
          <Button
            disabled={configurationLoading}
            icon="refresh"
            loading={configurationLoading}
            small
            text={i18n.t("ontology.configuration.retry")}
            onClick={() => void loadConfiguration()}
          />
        </Callout>
      ) : null}
      {canManageTenant && configuration ? (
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
      <OntologyMetadataBackfillCard
        key={`${projectId ?? ""}:${branchId}`}
        branchId={branchId}
        canEdit={canEdit}
        projectId={projectId}
        onOpenReviewDraft={onOpenReviewDraft}
        onRefresh={onRefresh}
      />
      {administratorId ? (
        <OntologyOverlayTransferCard
          actorId={administratorId}
          onImported={() => {
            onRefresh();
            void loadConfiguration();
          }}
        />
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
