import { useMemo } from "react";
import type { DataConnectionRegistryResponse } from "../../../../shared/types";
import type { I18nApi } from "../../../../i18n";
import { activeSourceDetailPanelData } from "../../domain/dataConnectionPreviewModel";
import type { Source } from "../../domain/dataConnectionModel";

export function useDataConnectionSourceDetailController({
  activeSource,
  dataConnection,
  i18n
}: {
  activeSource: Source | null;
  dataConnection: DataConnectionRegistryResponse | null;
  i18n: I18nApi;
}) {
  const activeSourceDetail = useMemo(() => activeSourceDetailPanelData(dataConnection, activeSource, {
    authMode: i18n.t("dataConnection.authMode"),
    endpoint: i18n.t("dataConnection.endpoint"),
    health: i18n.t("dataConnection.health"),
    lastCheckedAt: i18n.t("dataConnection.lastCheckedAt"),
    notAvailable: i18n.t("common.notAvailable"),
    owner: i18n.t("dataConnection.owner"),
    sourceId: i18n.t("dataConnection.sourceId"),
    runtime: i18n.t("dataConnection.runtime"),
    system: i18n.t("dataConnection.system"),
    configuredStatus: activeSource ? i18n.status(activeSource.health.configured) : ""
  }), [activeSource, dataConnection, i18n]);

  return {
    activeSourceDetail,
    activeSyncs: activeSourceDetail.syncs
  };
}

export type DataConnectionSourceDetailController = ReturnType<typeof useDataConnectionSourceDetailController>;
