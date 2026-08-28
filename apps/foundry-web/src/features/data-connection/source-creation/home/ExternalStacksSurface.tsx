import { Button, Icon, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";
import type { DataConnectionRegistryResponse } from "../../../../shared/types";
import { dataConnectionText } from "../../i18n/dataConnectionI18n";
import {
  externalStackCardModels,
  externalStackSummaryModel
} from "../domain/sourceCreationModel";


export function ExternalStacksSurface({
  registry,
  onOpenAgents,
  onOpenWebhooks,
  onOpenSyncs
}: {
  registry: DataConnectionRegistryResponse;
  onOpenAgents: () => void;
  onOpenWebhooks: () => void;
  onOpenSyncs: () => void;
}) {
  const i18n = useI18n();
  const summary = externalStackSummaryModel(registry);
  const cards = externalStackCardModels(registry);
  const openTarget = (target: "agents" | "syncs" | "webhooks") => target === "agents" ? onOpenAgents : target === "webhooks" ? onOpenWebhooks : onOpenSyncs;

  return (
    <main className="dc-external-surface">
      <section className="dc-home-heading">
        <div>
          <h1>{i18n.t("dataConnection.tabs.externalStacks")}</h1>
          <p>{i18n.t("dataConnection.externalStacksSubtitle")}</p>
        </div>
        <Tag minimal intent={summary.statusIntent}>{dataConnectionText(i18n, summary.statusKey)}</Tag>
      </section>
      <div className="dc-external-card-grid">
        {cards.map((card) => (
          <article className="dc-external-card" key={card.id}>
            <Icon icon={card.icon as never} />
            <div>
              <strong>{dataConnectionText(i18n, card.titleKey)}</strong>
              <p>{dataConnectionText(i18n, card.descriptionText)}</p>
            </div>
            <Tag minimal intent={card.statusIntent}>{dataConnectionText(i18n, card.statusKey)}</Tag>
            <Button icon="arrow-right" minimal onClick={openTarget(card.target)} text={dataConnectionText(i18n, card.actionKey)} />
          </article>
        ))}
      </div>
    </main>
  );
}
