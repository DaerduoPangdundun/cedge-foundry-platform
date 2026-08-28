import type {
  DeveloperApplicationRecord,
  DeveloperApplicationResourceSelection,
  PlatformSdkOperationId
} from "#shared/developer-applications";
import { Button, Callout, Card, Dialog, DialogBody, DialogFooter, Icon, Switch, Tag } from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../../i18n/context";
import { replaceDeveloperApplicationResources } from "../../developerConsoleClient";

const platformSdkOperationGroups: Array<{
  descriptionKey: string;
  icon: "cube" | "endorsed" | "function";
  id: "objects" | "actions" | "logic";
  labelKey: string;
  operations: PlatformSdkOperationId[];
}> = [
  {
    id: "objects",
    icon: "cube",
    labelKey: "developerConsole.platformSdk.objectsApi",
    descriptionKey: "developerConsole.platformSdk.objectsApiDescription",
    operations: ["objects.query", "objects.read", "objects.traverse"]
  },
  {
    id: "actions",
    icon: "endorsed",
    labelKey: "developerConsole.platformSdk.actionsApi",
    descriptionKey: "developerConsole.platformSdk.actionsApiDescription",
    operations: ["actions.validate", "actions.propose"]
  },
  {
    id: "logic",
    icon: "function",
    labelKey: "developerConsole.platformSdk.logicApi",
    descriptionKey: "developerConsole.platformSdk.logicApiDescription",
    operations: ["logic.run"]
  }
];

export function DeveloperApplicationPlatformSdkPanel({ application, projectName, onApplicationChanged }: {
  application: DeveloperApplicationRecord;
  projectName: string;
  onApplicationChanged: (application: DeveloperApplicationRecord) => void;
}) {
  const i18n = useI18n();
  const [introVisible, setIntroVisible] = useState(true);
  const [learnMoreOpen, setLearnMoreOpen] = useState(false);
  const [savingOperation, setSavingOperation] = useState<PlatformSdkOperationId | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const readOnly = application.status === "archived";
  const unrestricted = application.authorizationProfile.restrictionMode === "unrestricted";

  async function toggleOperation(operation: PlatformSdkOperationId, enabled: boolean) {
    setSavingOperation(operation);
    setSaveError(null);
    try {
      const updated = await replaceDeveloperApplicationResources(
        application,
        withPlatformSdkOperation(application.resourceSelection, operation, enabled)
      );
      onApplicationChanged(updated);
    } catch (reason) {
      setSaveError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSavingOperation(null);
    }
  }

  return (
    <section className="developer-console-platform-sdk" aria-labelledby="developer-console-platform-sdk-title">
      <header>
        <h1 id="developer-console-platform-sdk-title">{i18n.t("developerConsole.detail.platformSdk")}</h1>
        <Tag intent={unrestricted ? "warning" : "none"} minimal>{i18n.t(unrestricted ? "developerConsole.oauth.unscoped" : "developerConsole.scoped")}</Tag>
      </header>

      {readOnly ? <Callout icon="lock" intent="warning" title={i18n.t("developerConsole.readOnlyArchived")}>{i18n.t("developerConsole.readOnlyArchivedDescription")}</Callout> : null}
      {saveError ? <Callout icon="error" intent="danger" title={i18n.t("developerConsole.platformSdk.saveFailed")}>{saveError}</Callout> : null}
      {unrestricted ? (
        <Callout icon="warning-sign" intent="warning" title={i18n.t("developerConsole.platformSdk.unrestrictedTitle")}>
          {i18n.t("developerConsole.platformSdk.unrestrictedDescription")}
        </Callout>
      ) : null}

      {introVisible ? (
        <Card className="developer-console-platform-sdk__intro" elevation={0}>
          <div className="developer-console-platform-sdk__visual" aria-hidden="true">
            <Icon icon="database" />
            <Icon icon="people" />
            <Icon icon="cube" />
            <Icon icon="box" />
          </div>
          <div>
            <h2>{i18n.t("developerConsole.platformSdk.resourcesTitle")}</h2>
            <p>{i18n.t("developerConsole.platformSdk.resourcesDescription")}</p>
            {learnMoreOpen ? <p className="developer-console-platform-sdk__learn-more">{i18n.t("developerConsole.platformSdk.learnMoreDescription")}</p> : null}
            <span>
              <Button onClick={() => setLearnMoreOpen((open) => !open)} text={i18n.t("developerConsole.platformSdk.learnMore")} />
              <Button minimal onClick={() => setIntroVisible(false)} text={i18n.t("developerConsole.platformSdk.dismiss")} />
            </span>
          </div>
        </Card>
      ) : null}

      {!unrestricted ? <Card className="developer-console-platform-sdk__project-access" elevation={0}>
        <header>
          <div>
            <h2>{i18n.t("developerConsole.platformSdk.projectAccess")}</h2>
            <p>{i18n.t("developerConsole.platformSdk.projectAccessDescription")}</p>
          </div>
          <Button disabled icon="plus" minimal text={i18n.t("developerConsole.platformSdk.addProject")} title={i18n.t("developerConsole.platformSdk.projectScopeLocked")} />
        </header>
        <div className="developer-console-platform-sdk__project-row">
          <Icon icon="folder-close" />
          <span><strong>{projectName}</strong><small>{application.projectId}</small></span>
          <Tag minimal>{i18n.t("developerConsole.platformSdk.currentProject")}</Tag>
        </div>
      </Card> : null}

      {!unrestricted ? <Card className="developer-console-platform-sdk__operations" elevation={0}>
        <header>
          <h2>{i18n.t("developerConsole.platformSdk.clientAllowedOperations")}</h2>
          <p>{i18n.t("developerConsole.platformSdk.clientAllowedOperationsDescription")}</p>
        </header>
        <div className="developer-console-platform-sdk__operations-table" role="table" aria-label={i18n.t("developerConsole.platformSdk.clientAllowedOperations")}>
          <div className="developer-console-platform-sdk__operations-heading" role="row">
            <strong>{i18n.t("developerConsole.platformSdk.api")}</strong>
            <strong>{i18n.t("developerConsole.platformSdk.operations")}</strong>
          </div>
          {platformSdkOperationGroups.map((group) => (
            <div className="developer-console-platform-sdk__operation-group" key={group.id} role="row">
              <div className="developer-console-platform-sdk__api-cell" role="cell">
                <Icon icon={group.icon} />
                <span><strong>{i18n.t(group.labelKey as never)}</strong><small>{i18n.t(group.descriptionKey as never)}</small></span>
              </div>
              <div className="developer-console-platform-sdk__operation-list" role="cell">
                {group.operations.map((operation) => (
                  <Switch
                    checked={application.resourceSelection.platformOperations.includes(operation)}
                    className="developer-console-platform-sdk__operation"
                    disabled={readOnly || savingOperation !== null}
                    key={operation}
                    labelElement={(
                      <span>
                        <strong>{i18n.t(`developerConsole.resource.operation.${operation.replace(".", "_")}` as never)}</strong>
                        <small>{i18n.t("developerConsole.platformSdk.operationDescription", { operation })}</small>
                      </span>
                    )}
                    onChange={(event) => void toggleOperation(operation, event.currentTarget.checked)}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      </Card> : null}
    </section>
  );
}


export function withPlatformSdkOperation(
  selection: DeveloperApplicationResourceSelection,
  operation: PlatformSdkOperationId,
  enabled: boolean
): DeveloperApplicationResourceSelection {
  const operations = new Set(selection.platformOperations);
  if (enabled) operations.add(operation);
  else operations.delete(operation);
  return { ...selection, platformOperations: [...operations] };
}
