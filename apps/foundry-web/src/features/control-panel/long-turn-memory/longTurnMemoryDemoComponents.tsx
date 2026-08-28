import { Button, Card, Icon, Intent, Tag, type IconName } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import { compactDateTimeLabel } from "../shared/utils";
import { longTurnMemorySourceMediaUrl } from "./client";
import type {
  LogicActionBindingKey
} from "./longTurnMemoryLogicDemoModel";
import { DEMO_SOURCE_MEDIA_SCOPE } from "./longTurnMemoryRuntime";

function localLongTurnImageSourceUrl(sourceUri: string | undefined): string | undefined {
  if (!sourceUri || /^https?:\/\//i.test(sourceUri)) return undefined;
  if (!/\.(?:png|jpe?g|webp)$/i.test(sourceUri)) return undefined;
  return longTurnMemorySourceMediaUrl(DEMO_SOURCE_MEDIA_SCOPE, sourceUri);
}

export function LongTurnSourceImage({ sourceUri, title }: { sourceUri?: string; title: string }) {
  const imageUrl = localLongTurnImageSourceUrl(sourceUri);
  return imageUrl ? (
    <img
      alt={title}
      className="aip-control-long-turn-source-image"
      loading="lazy"
      src={imageUrl}
    />
  ) : null;
}

export function LogicOntologyEditPreviewCard({
  bindings,
  memoryText,
  memoryTitle,
  onReviewChanges,
  onSaveToOntology,
  savedAt
}: {
  bindings: Record<LogicActionBindingKey, string>;
  memoryText: string;
  memoryTitle: string;
  onReviewChanges?: () => void;
  onSaveToOntology?: () => void;
  savedAt?: string | null;
}) {
  const i18n = useI18n();
  const title = memoryTitle.trim() || "Untitled memory";
  const text = memoryText.trim() || i18n.t("aipControl.longTurnMemory.noValueSet");
  return (
    <article className="aip-control-long-turn-logic-ontology-edit-card">
      <header>
        <strong>{i18n.t("aipControl.longTurnMemory.logicProposedOntologyEdits")}</strong>
        <span>{i18n.t("aipControl.longTurnMemory.logicProposedOntologyEditsHint")}</span>
      </header>
      <section>
        <small>{i18n.t("aipControl.longTurnMemory.logicAdded")}</small>
        <Tag icon="cube" minimal>{title}</Tag>
      </section>
      <details>
        <summary>{i18n.t("aipControl.longTurnMemory.logicNewProperties")}</summary>
        <dl>
          <div>
            <dt>{i18n.t("aipControl.longTurnMemory.memoryText")}</dt>
            <dd>{text}</dd>
          </div>
          <div>
            <dt>{i18n.t("aipControl.longTurnMemory.embedding")}</dt>
            <dd>{bindings.embedding || i18n.t("aipControl.longTurnMemory.noValueSet")}</dd>
          </div>
          <div>
            <dt>{i18n.t("aipControl.longTurnMemory.memoryTitle")}</dt>
            <dd>{title}</dd>
          </div>
        </dl>
      </details>
      <footer className="aip-control-long-turn-logic-ontology-edit-actions">
        {savedAt ? (
          <Tag intent={Intent.SUCCESS} icon="tick-circle" minimal>
            {i18n.t("aipControl.longTurnMemory.ontologySavedAt", { time: compactDateTimeLabel(savedAt) })}
          </Tag>
        ) : (
          <Tag icon="changes" minimal>{i18n.t("aipControl.longTurnMemory.reviewRequired")}</Tag>
        )}
        <div>
          <Button icon="changes" minimal small onClick={onReviewChanges}>
            {i18n.t("aipControl.longTurnMemory.reviewChanges")}
          </Button>
          <Button icon="floppy-disk" intent={Intent.SUCCESS} small onClick={onSaveToOntology}>
            {i18n.t("aipControl.longTurnMemory.saveToOntology")}
          </Button>
        </div>
      </footer>
    </article>
  );
}

export function MetricCard({
  icon,
  intent = Intent.NONE,
  label,
  value
}: {
  icon: IconName;
  intent?: Intent;
  label: string;
  value: number;
}) {
  return (
    <Card className="aip-control-runtime-health-card">
      <span>{label}</span>
      <strong>{value}</strong>
      <Tag minimal intent={intent}><Icon icon={icon} /> {value}</Tag>
    </Card>
  );
}
