import type { MarketplaceProductAuthoringOptionsResponse } from "../../shared/types";

export function MarketplaceWorkshopApplicationSelector({
  applications,
  selectedApplicationIds,
  onToggle
}: {
  applications: MarketplaceProductAuthoringOptionsResponse["applications"];
  selectedApplicationIds: string[];
  onToggle: (appId: string, checked: boolean) => void;
}) {
  return (
    <fieldset className="marketplace-authoring-applications">
      <legend>Published Workshop applications</legend>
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
            No published Workshop applications are available in this project.
          </div>
        ) : null}
      </div>
    </fieldset>
  );
}
