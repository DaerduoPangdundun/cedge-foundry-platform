import type { MarketplaceProductAuthoringOptionsResponse } from "../../../shared/types";
import { useI18n } from "../../../i18n/context";

export function MarketplaceWorkshopApplicationSelector({
  applications,
  selectedApplicationIds,
  onToggle
}: {
  applications: MarketplaceProductAuthoringOptionsResponse["applications"];
  selectedApplicationIds: string[];
  onToggle: (appId: string, checked: boolean) => void;
}) {
  const i18n = useI18n();
  return (
    <fieldset className="marketplace-authoring-applications">
      <legend>{i18n.t("marketplace.authoring.publishedWorkshopApplications")}</legend>
      <div className="marketplace-preview-list">
        {applications.map((application) => (
          <label key={application.appId}>
            <input
              checked={selectedApplicationIds.includes(application.appId)}
              onChange={(event) => onToggle(application.appId, event.currentTarget.checked)}
              type="checkbox"
            />
            <span>{application.title} v{application.version}</span>
          </label>
        ))}
        {!applications.length ? (
          <div className="marketplace-authoring-applications__warning" role="status">
            {i18n.t("marketplace.authoring.noPublishedWorkshopApplications")}
          </div>
        ) : null}
      </div>
    </fieldset>
  );
}
