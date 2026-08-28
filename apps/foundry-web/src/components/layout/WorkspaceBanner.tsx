import { Button } from "@blueprintjs/core";
import { useI18n } from "../../i18n/context";

type WorkspaceBannerProps = {
  activeSection: {
    description: string;
    label: string;
  };
  goal?: string;
  saving: boolean;
  canOpenDesignJson: boolean;
  onOpenDesignJson: () => void;
  onReviewChanges: () => void;
};

export function WorkspaceBanner({
  activeSection,
  goal,
  saving,
  canOpenDesignJson,
  onOpenDesignJson,
  onReviewChanges
}: WorkspaceBannerProps) {
  const i18n = useI18n();

  return (
    <section className="workspace-banner">
      <div className="workspace-banner__copy">
        <div className="eyebrow">{i18n.t("workspace.breadcrumb", { section: activeSection.label })}</div>
        <h1>{activeSection.description}</h1>
        <p>{goal ?? i18n.t("workspace.defaultGoal")}</p>
      </div>
      <div className="banner-actions">
        <Button className="banner-action banner-action-design" disabled={!canOpenDesignJson} icon="manual" outlined onClick={onOpenDesignJson}>
          {i18n.t("common.designJson")}
        </Button>
        <Button className="banner-action banner-action-review" icon="git-merge" intent="primary" loading={saving} onClick={onReviewChanges}>
          {i18n.t("common.reviewChanges")}
        </Button>
      </div>
    </section>
  );
}
