import type { DeveloperApplicationRecord } from "#shared/developer-applications";
import { AnchorButton, Button, Callout, Card, Icon, Spinner, Tag } from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../../i18n/context";
import {
  exportDeveloperApplicationMarketplacePackage,
  type DeveloperApplicationOperations
} from "../../developerConsoleClient";

export function DeveloperApplicationMarketplacePanel({ application, operations }: {
  application: DeveloperApplicationRecord;
  operations: DeveloperApplicationOperations;
}) {
  const i18n = useI18n();
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const activeClients = operations.clients.filter((client) => client.status === "active");
  const selectedAsset = application.hosting?.productionAssetId
    ? operations.hostingAssets.find((asset) => asset.assetId === application.hosting?.productionAssetId)
    : operations.hostingAssets[0];

  async function downloadPackage() {
    setExporting(true);
    setError(null);
    try {
      const packageValue = await exportDeveloperApplicationMarketplacePackage(application);
      const blob = new Blob([JSON.stringify(packageValue, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${application.slug}-marketplace-package.json`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="developer-application-marketplace">
      <header className="developer-application-marketplace__header">
        <div>
          <span className="developer-console__eyebrow">{i18n.t("developerConsole.marketplace.eyebrow")}</span>
          <h2>{i18n.t("developerConsole.marketplace.title")}</h2>
          <p>{i18n.t("developerConsole.marketplace.description")}</p>
        </div>
        <div>
          <Button icon="download" loading={exporting} onClick={() => void downloadPackage()}>{i18n.t("developerConsole.marketplace.download")}</Button>
          <AnchorButton
            href={`?section=marketplace&projectId=${encodeURIComponent(application.projectId)}&marketplaceDeveloperApplicationId=${encodeURIComponent(application.applicationId)}`}
            icon="git-new-branch"
            intent="primary"
          >
            {i18n.t("developerConsole.marketplace.openMarketplace")}
          </AnchorButton>
        </div>
      </header>

      {error ? <Callout icon="error" intent="danger" title={i18n.t("developerConsole.marketplace.exportFailed")}>{error}</Callout> : null}
      {exporting ? <div className="developer-application-marketplace__progress"><Spinner size={20} />{i18n.t("developerConsole.marketplace.exporting")}</div> : null}

      <section className="developer-application-marketplace__grid">
        <PackageCard icon="application" label={i18n.t("developerConsole.marketplace.applicationMetadata")} value={application.displayName} />
        <PackageCard icon="key" label={i18n.t("developerConsole.marketplace.oauthClients")} value={String(activeClients.length)} />
        <PackageCard icon="cube" label={i18n.t("developerConsole.marketplace.resources")} value={String(resourceCount(application))} />
        <PackageCard icon="cloud" label={i18n.t("developerConsole.marketplace.websiteAsset")} value={selectedAsset ? `v${selectedAsset.version}` : i18n.t("developerConsole.notAvailable")} />
      </section>

      <Card className="developer-application-marketplace__contents" elevation={0}>
        <h3>{i18n.t("developerConsole.marketplace.packageContents")}</h3>
        <ul>
          <li>{i18n.t("developerConsole.marketplace.contentsMetadata")}</li>
          <li>{i18n.t("developerConsole.marketplace.contentsOAuth")}</li>
          <li>{i18n.t("developerConsole.marketplace.contentsResources")}</li>
          <li>{i18n.t("developerConsole.marketplace.contentsWebsite")}</li>
        </ul>
        <Tag icon="shield">{i18n.t("developerConsole.marketplace.noSecrets")}</Tag>
      </Card>

      <Callout icon="warning-sign" intent="warning" title={i18n.t("developerConsole.marketplace.installRequirements") }>
        {i18n.t("developerConsole.marketplace.installRequirementsDescription")}
      </Callout>
      <Callout icon="code" title={i18n.t("developerConsole.marketplace.sourceCodeTitle") }>
        {i18n.t("developerConsole.marketplace.sourceCodeDescription")}
      </Callout>
    </div>
  );
}

function PackageCard({ icon, label, value }: { icon: "application" | "key" | "cube" | "cloud"; label: string; value: string }) {
  return (
    <Card className="developer-application-marketplace__card" elevation={0}>
      <Icon icon={icon} />
      <span>{label}</span>
      <strong>{value}</strong>
    </Card>
  );
}

function resourceCount(application: DeveloperApplicationRecord) {
  const selection = application.resourceSelection;
  return selection.objectTypeIds.length
    + selection.interfaceTypeIds.length
    + selection.linkTypeIds.length
    + selection.actionTypeIds.length
    + selection.logicFunctionIds.length;
}
