import { Button, Icon, Intent, Tag } from "@blueprintjs/core";
import type { ReactNode } from "react";
import { useMemo } from "react";
import type { MessageKey } from "../../../../i18n";
import { useI18n } from "../../../../i18n/context";
import { isLogicPublicationSurface } from "../../../../shared/types";
import type { LogicFunctionDefinition, LogicPublicationSurface } from "../../../../shared/types";
import { formatDate, logicDisplayText } from "../../shared/logic-format";

export type LogicUsagePublication = {
  functionId: string;
  publishedAt: string;
  title: string;
  version: string;
};

export function LogicUsagePanel({
  definition,
  publication,
  onCreateAction,
  onPublish
}: {
  definition: LogicFunctionDefinition;
  publication: LogicUsagePublication | null;
  onCreateAction: () => void;
  onPublish: () => void;
}) {
  const i18n = useI18n();
  const title = publication?.title ?? logicDisplayText(definition.title, i18n, definition.id);
  const surfaces = useMemo(
    () => definition.publication?.surfaces ?? publicationSurfacesFromTags(definition.tags),
    [definition.publication?.surfaces, definition.tags]
  );
  const published = Boolean(publication);

  return (
    <>
      <header className="logic-builder-panel-heading logic-usage-heading">
        <div>
          <h2>{i18n.t("logic.usageTitle")}</h2>
          <p>{i18n.t("logic.usageDescription")}</p>
          <p>{i18n.t("logic.usageLearnMore")}</p>
        </div>
      </header>

      <section className="logic-usage-section">
        <div className={`logic-usage-state${published ? " is-published" : " is-unpublished"}`}>
          <Icon icon={published ? "tick-circle" : "info-sign"} />
          <div>
            <strong>{i18n.t(published ? "logic.usagePublishedFunctionTitle" : "logic.usageUnpublishedFunctionTitle")}</strong>
            <p>{i18n.t(published ? "logic.usagePublishedFunctionDescription" : "logic.usageUnpublishedFunctionDescription")}</p>
          </div>
        </div>

        {publication ? (
          <>
            <button className="logic-usage-function-card" type="button">
              <Icon icon="function" />
              <span>
                <strong>{title}</strong>
                <small>{i18n.t("logic.usageFunctionMeta", {
                  date: formatDate(publication.publishedAt),
                  version: publication.version
                })}</small>
              </span>
              <Icon icon="panel-table" />
              <Icon icon="arrow-top-right" />
            </button>
            {surfaces.length ? (
              <div className="logic-usage-surface-list" aria-label={i18n.t("logic.usageSurfaces")}>
                {surfaces.map((surface) => (
                  <Tag key={surface} minimal>{publicationSurfaceLabel(surface, i18n.t)}</Tag>
                ))}
              </div>
            ) : null}
          </>
        ) : (
          <div className="logic-usage-empty">
            <strong>{i18n.t("logic.usageNoPublishedFunction")}</strong>
            <small>{i18n.t("logic.usagePublishPrompt")}</small>
            <Button className="logic-usage-publish-button" icon="upload" intent={Intent.PRIMARY} onClick={onPublish}>
              {i18n.t("logic.publish")}
            </Button>
          </div>
        )}
      </section>

      <UsageActionSection
        description={published ? i18n.t("logic.usageCreateActionDescription") : i18n.t("logic.usageCreateActionDisabledDescription")}
        disabled={!published}
        title={i18n.t("logic.usageCreateActionTitle")}
      >
        <Button
          className="logic-usage-primary-action"
          disabled={!published}
          icon="clean"
          intent={Intent.PRIMARY}
          onClick={onCreateAction}
        >
          {i18n.t("logic.usageCreateActionButton")}
        </Button>
        {published ? <small>{i18n.t("logic.usageActionDelay")}</small> : null}
      </UsageActionSection>

      <UsageActionSection
        description={published ? i18n.t("logic.usageCreateDeploymentDescription") : i18n.t("logic.usageCreateDeploymentDisabledDescription")}
        disabled={!published}
        title={i18n.t("logic.usageCreateDeploymentTitle")}
      >
        {published ? (
          <div className="logic-usage-runtime-note" role="status">
            <Icon icon="info-sign" />
            <span>{i18n.t("logic.usageDeploymentUnavailable")}</span>
          </div>
        ) : null}
      </UsageActionSection>
    </>
  );
}

function UsageActionSection({
  children,
  description,
  disabled,
  title
}: {
  children: ReactNode;
  description: string;
  disabled: boolean;
  title: string;
}) {
  return (
    <section className={`logic-usage-section logic-usage-action-section${disabled ? " is-disabled" : ""}`}>
      <header>
        <div>
          <h3>{title}</h3>
          <p>{description}</p>
        </div>
      </header>
      <div className="logic-usage-action-body">
        {children}
      </div>
    </section>
  );
}

function publicationSurfacesFromTags(tags: readonly string[]): LogicPublicationSurface[] {
  return tags
    .filter((tag) => tag.startsWith("publish-surface:"))
    .map((tag) => tag.slice("publish-surface:".length) as LogicPublicationSurface)
    .filter(isLogicPublicationSurface);
}

function publicationSurfaceLabel(
  surface: LogicPublicationSurface,
  t: (key: MessageKey) => string
): string {
  const keyBySurface: Record<LogicPublicationSurface, MessageKey> = {
    object_action: "logic.publishSurfaceObjectAction",
    automate: "logic.publishSurfaceAutomate",
    workshop: "logic.publishSurfaceWorkshop",
    api: "logic.publishSurfaceApi",
    agent_tool: "logic.publishSurfaceAgentTool",
    mcp_server: "logic.publishSurfaceMcpServer"
  };
  return t(keyBySurface[surface]);
}
