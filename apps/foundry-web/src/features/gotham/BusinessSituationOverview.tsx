import { Button, Callout, Tag } from "@blueprintjs/core";
import { buildOperationalSituationAwareness, type PlatformOperationalApplicationSituationResponse, type PlatformOperationalApplicationSituationItem } from "#shared/applications";
import { useI18n } from "../../i18n/context";

/** Business facts are displayed before agent execution details. No action is inferred from an object status. */
export function BusinessSituationOverview({ situation, onFocusObject, canFocusObject }: {
  situation: PlatformOperationalApplicationSituationResponse;
  onFocusObject: (item: PlatformOperationalApplicationSituationItem) => void;
  canFocusObject: (item: PlatformOperationalApplicationSituationItem) => boolean;
}) {
  const { t } = useI18n();
  const awareness = situation.awareness ?? buildOperationalSituationAwareness({
    projectId: situation.scope.projectId, applicationId: situation.applicationId,
    historical: situation.projection.mode === "historical", projectionCoverage: situation.projection.coverage
  }, situation.sources);
  const items = situation.sources.filter(source => source.status === "available").flatMap(source => source.items);
  return <Callout icon="dashboard" title={t("gotham.awareness.title")} intent={awareness.coverage === "complete" ? "none" : "warning"}>
    <p>{t(awareness.mode === "historical" ? "gotham.awareness.replay" : "gotham.awareness.description")}</p>
    <div className="gotham-situation__controls">
      <Tag minimal intent="danger">{t("gotham.awareness.risks", { count: awareness.counts.risks })}</Tag>
      <Tag minimal intent="primary">{t("gotham.awareness.events", { count: awareness.counts.events })}</Tag>
      <Tag minimal>{t(`gotham.awareness.coverage.${awareness.coverage}`)}</Tag>
    </div>
    {awareness.gaps.length ? <p>{t("gotham.awareness.gaps", { count: awareness.gaps.length })}</p> : null}
    {awareness.observations.length ? <details>
      <summary>{t("gotham.awareness.assessment")}</summary>
      {awareness.observations.map(observation => {
        const item = items.find(value => value.record.objectTypeId === observation.objectTypeId
          && value.record.objectId === observation.objectId && value.operationalRole === observation.role);
        return <Button key={observation.id} minimal fill alignText="left" icon="locate"
          disabled={!item || !canFocusObject(item)} onClick={() => { if (item) onFocusObject(item); }}>
          {observation.title} · {t("gotham.awareness.inspect")}
        </Button>;
      })}
    </details> : null}
  </Callout>;
}
