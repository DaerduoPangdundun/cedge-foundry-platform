import { Button } from "@blueprintjs/core";
import type { I18nApi } from "../../../../i18n";
import type { Source } from "../domain/sourceCreationModel";

export function SourceWizardSummaryStep({
  i18n,
  onOpenLiveSource,
  source
}: {
  i18n: I18nApi;
  onOpenLiveSource: (source: Source, tab?: "overview" | "exploreSource") => void;
  source?: Source;
}) {
  const primaryTitle = i18n.t("dataConnection.exploreImportFoundryDatasetTitle");
  const primaryDescription = i18n.t("dataConnection.exploreImportFoundryDatasetDescription");
  const primaryAction = i18n.t("dataConnection.explore");
  const sourcePageTitle = i18n.t("dataConnection.goToSourcePage");
  const sourcePageAction = i18n.t("dataConnection.openSource");
  const stepLabel = i18n.t("dataConnection.whatToDoNext");
  return (
    <section className="dc-source-wizard-panel dc-source-summary-panel">
      <header>
        <strong>{stepLabel}</strong>
      </header>
      <div className="dc-source-summary-next">
        <article>
          <strong>{primaryTitle}</strong>
          <p>{primaryDescription}</p>
          <Button
            disabled={!source}
            fill
            intent="primary"
            onClick={() => {
              if (source) onOpenLiveSource(source, "exploreSource");
            }}
            rightIcon="arrow-right"
            text={primaryAction}
          />
        </article>
        <article>
          <strong>{sourcePageTitle}</strong>
          <p>{i18n.t("dataConnection.goToSourcePageDescription")}</p>
          <Button
            disabled={!source}
            fill
            onClick={() => {
              if (source) onOpenLiveSource(source, "overview");
            }}
            rightIcon="arrow-right"
            text={sourcePageAction}
          />
        </article>
      </div>
    </section>
  );
}
