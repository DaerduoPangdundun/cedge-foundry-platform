import type { DeveloperApplicationRecord } from "#shared/developer-applications";
import type { PlatformProjectRecord } from "#shared/projects";
import {
  AnchorButton,
  Button,
  Card,
  Icon,
  type IconName,
  NonIdealState,
  Tag,
} from "@blueprintjs/core";
import type { CSSProperties } from "react";
import { useI18n } from "../../../i18n/context";
import {
  developerApplicationArtifactPath,
  type DeveloperApplicationOperations,
} from "../developerConsoleClient";
import {
  copyToClipboard,
  developerApplicationRid,
} from "../DeveloperConsoleModel";

type DeveloperApplicationOverviewProps = {
  application: DeveloperApplicationRecord;
  operations: DeveloperApplicationOperations;
  project?: PlatformProjectRecord;
  onOpenAuthorization: () => void;
  onOpenDocumentation: () => void;
  onOpenHosting: () => void;
  onOpenResources: () => void;
  onOpenSettings: () => void;
  onOpenVersions: () => void;
};

export function DeveloperApplicationOverview({
  application,
  operations,
  project,
  onOpenAuthorization,
  onOpenDocumentation,
  onOpenHosting,
  onOpenResources,
  onOpenSettings,
  onOpenVersions,
}: DeveloperApplicationOverviewProps) {
  const i18n = useI18n();
  const latestVersion = operations.versions[0];
  const activeClients = operations.clients.filter(
    (client) => client.status === "active",
  );
  const visibleClients = activeClients.length
    ? activeClients
    : operations.clients.slice(0, 1);
  const applicationRid = developerApplicationRid(application);
  const productionAsset = operations.hostingAssets.find(
    (asset) => asset.assetId === application.hosting?.productionAssetId,
  );
  const resourceCounts = [
    {
      icon: "cube" as const,
      label: i18n.t("developerConsole.resource.objectTypes"),
      value: application.resourceSelection.objectTypeIds.length,
    },
    {
      icon: "exchange" as const,
      label: i18n.t("developerConsole.resource.linkTypes"),
      value: application.resourceSelection.linkTypeIds.length,
    },
    {
      icon: "endorsed" as const,
      label: i18n.t("developerConsole.resource.actionTypes"),
      value: application.resourceSelection.actionTypeIds.length,
    },
    {
      icon: "diagram-tree" as const,
      label: i18n.t("developerConsole.resource.interfaceTypes"),
      value: application.resourceSelection.interfaceTypeIds.length,
    },
    {
      icon: "function" as const,
      label: i18n.t("developerConsole.resource.functions"),
      value: application.resourceSelection.logicFunctionIds.length,
    },
  ];

  return (
    <div className="developer-console-overview">
      <header className="developer-console-overview__identity">
        <span
          className="developer-console__application-icon"
          style={
            {
              "--developer-console-icon-color":
                application.iconColor ?? "#4c90d9",
            } as CSSProperties
          }
        >
          <Icon icon={(application.icon ?? "media") as IconName} size={24} />
        </span>
        <div>
          <h1>{application.displayName}</h1>
          <p>
            <Icon icon="folder-close" />
            {project?.name ?? application.projectId}
          </p>
          <span>
            {application.description ||
              i18n.t("developerConsole.noDescription")}
          </span>
        </div>
        <Button
          icon="edit"
          onClick={onOpenSettings}
          text={i18n.t("developerConsole.editDisplayInfo")}
        />
      </header>
      {application.applicationType === "client" ? (
        <Card className="developer-console-overview__section" elevation={0}>
          <header>
            <h2>{i18n.t("developerConsole.overview.website")}</h2>
            <Button
              minimal
              onClick={onOpenHosting}
              text={i18n.t("developerConsole.overview.editWebsiteSettings")}
            />
          </header>
          <div className="developer-console-overview__website">
            <dl>
              <div>
                <dt>{i18n.t("developerConsole.overview.domain")}</dt>
                <dd>
                  {application.hosting?.hostname ??
                    i18n.t("developerConsole.overview.domainNotConfigured")}
                </dd>
              </div>
              <div>
                <dt>{i18n.t("developerConsole.overview.status")}</dt>
                <dd>
                  <Tag
                    intent={
                      application.hosting?.status === "ready"
                        ? "success"
                        : "none"
                    }
                    minimal
                    round
                  >
                    {application.hosting?.status === "ready"
                      ? i18n.t("developerConsole.overview.domainLive")
                      : i18n.t("developerConsole.overview.domainPending")}
                  </Tag>
                </dd>
              </div>
              <div>
                <dt>{i18n.t("developerConsole.overview.deployedVersion")}</dt>
                <dd>
                  {productionAsset
                    ? String(productionAsset.version)
                    : i18n.t("developerConsole.overview.notDeployed")}
                </dd>
              </div>
            </dl>
            <AnchorButton
              disabled={
                !application.hosting ||
                application.hosting.status !== "ready" ||
                !productionAsset
              }
              href={application.hosting?.url}
              icon="share"
              minimal
              target="_blank"
              text={i18n.t("developerConsole.overview.visitSite")}
            />
          </div>
        </Card>
      ) : null}

      <Card className="developer-console-overview__section" elevation={0}>
        <header>
          <h2>
            {i18n.t("developerConsole.applicationMetadata")}{" "}
            {visibleClients.map((client) => (
              <Tag key={client.clientId} minimal>
                {client.clientType === "confidential"
                  ? i18n.t("developerConsole.confidentialClient")
                  : i18n.t("developerConsole.publicClientShort")}
              </Tag>
            ))}
          </h2>
          <Button
            minimal
            onClick={onOpenAuthorization}
            text={i18n.t("developerConsole.viewOAuthSettings")}
          />
        </header>
        <dl className="developer-console-overview__metadata">
          <div>
            <dt>{i18n.t("developerConsole.applicationRid")}</dt>
            <dd>
              <code>{applicationRid}</code>
              <Button
                aria-label={i18n.t("developerConsole.copyApplicationRid")}
                icon="clipboard"
                minimal
                onClick={() => void copyToClipboard(applicationRid)}
              />
            </dd>
          </div>
          {visibleClients.length ? (
            visibleClients.map((client) => (
              <div key={client.clientId}>
                <dt>
                  {i18n.t("developerConsole.clientId")} · {client.clientType}
                </dt>
                <dd>
                  <code>{client.clientId}</code>
                  <Button
                    aria-label={i18n.t("developerConsole.copyClientId")}
                    icon="clipboard"
                    minimal
                    onClick={() => void copyToClipboard(client.clientId)}
                  />
                </dd>
              </div>
            ))
          ) : (
            <div>
              <dt>{i18n.t("developerConsole.clientId")}</dt>
              <dd>
                <code>{i18n.t("developerConsole.notAvailable")}</code>
              </dd>
            </div>
          )}
        </dl>
      </Card>

      <Card className="developer-console-overview__section" elevation={0}>
        <header>
          <h2>{i18n.t("developerConsole.overview.generatedSdks")}</h2>
          <Button
            minimal
            onClick={onOpenVersions}
            text={i18n.t("developerConsole.overview.viewPastVersions")}
          />
        </header>
        {latestVersion ? (
          <div
            className="developer-console-overview__sdk-table"
            role="table"
            aria-label={i18n.t("developerConsole.overview.generatedSdks")}
          >
            <div className="developer-console-overview__sdk-header" role="row">
              <span>{i18n.t("developerConsole.overview.ecosystem")}</span>
              <span>{i18n.t("developerConsole.overview.latestVersion")}</span>
              <span>{i18n.t("developerConsole.overview.package")}</span>
              <span />
            </div>
            {(["typescript", "python", "java"] as const).map((language) => (
              <div
                className="developer-console-overview__sdk-row"
                key={language}
                role="row"
              >
                <span>
                  <Tag
                    minimal
                    intent={
                      language === "typescript"
                        ? "primary"
                        : language === "python"
                          ? "warning"
                          : "danger"
                    }
                  >
                    {language === "typescript"
                      ? "TS"
                      : language === "python"
                        ? "PY"
                        : "JAVA"}
                  </Tag>
                  {language === "typescript"
                    ? "NPM"
                    : language === "python"
                      ? "PyPI"
                      : "Maven"}
                </span>
                <strong>{latestVersion.semver}</strong>
                <code>{latestVersion.packageName}</code>
                <AnchorButton
                  disabled={latestVersion.status === "revoked"}
                  href={developerApplicationArtifactPath(
                    application,
                    latestVersion.semver,
                    language,
                  )}
                  icon="download"
                  minimal
                  text={i18n.t("developerConsole.overview.download")}
                />
              </div>
            ))}
          </div>
        ) : (
          <NonIdealState
            action={
              <Button
                intent="primary"
                onClick={onOpenResources}
                text={i18n.t("developerConsole.addOntologySdk")}
              />
            }
            icon="cube"
            title={i18n.t("developerConsole.noSdkVersions")}
            description={i18n.t("developerConsole.noSdkVersionsDescription")}
          />
        )}
      </Card>

      <Card
        className="developer-console-overview__section developer-console-overview__resources"
        elevation={0}
      >
        <header>
          <h2>{i18n.t("developerConsole.overview.sdkResources")}</h2>
          <Button
            minimal
            onClick={onOpenResources}
            text={i18n.t("developerConsole.overview.addResources")}
          />
        </header>
        <p>{i18n.t("developerConsole.overview.sdkResourcesDescription")}</p>
        <div className="developer-console-overview__resource-grid">
          {resourceCounts.map((item) => (
            <article key={item.label}>
              <Icon icon={item.icon} />
              <strong>{item.value}</strong>
              <span>{item.label}</span>
            </article>
          ))}
        </div>
        <footer>
          <span>
            <Icon icon="lightbulb" />
            {i18n.t("developerConsole.overview.resourcesHelp")}
          </span>
          <Button
            minimal
            onClick={onOpenDocumentation}
            rightIcon="arrow-right"
            text={i18n.t("developerConsole.overview.viewDocumentation")}
          />
        </footer>
      </Card>

      <Button
        alignText="left"
        className="developer-console-overview__danger"
        fill
        minimal
        onClick={onOpenSettings}
        rightIcon="chevron-down"
        text={i18n.t("developerConsole.settings.dangerZone")}
      />
    </div>
  );
}
