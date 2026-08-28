import { Icon, Tag } from "@blueprintjs/core";
import type { PipelineDeploymentArtifact } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";

export function PipelineDeployWriteReport({
  artifacts,
  i18n
}: {
  artifacts: PipelineDeploymentArtifact[];
  i18n: I18nApi;
}) {
  const outputs = artifacts.filter((artifact) => artifact.outputContract?.writeResult);
  const virtualTables = artifacts.filter((artifact) => artifact.virtualTablePublication);
  if (!outputs.length && !virtualTables.length) return null;
  return (
    <>
      {outputs.length ? (
        <section className="pipeline-deploy-write-report">
          <header>
            <strong>{i18n.t("pipeline.deployPanel.writeTransactions")}</strong>
            <Tag minimal>{i18n.number(outputs.length)}</Tag>
          </header>
          {outputs.map((artifact) => {
            const result = artifact.outputContract!.writeResult!;
            return (
              <div className="pipeline-deploy-write-item" key={artifact.targetId}>
                <Icon icon={result.transactionType === "APPEND" ? "add-to-artifact" : "refresh"} />
                <div>
                  <strong>{artifact.datasetName}</strong>
                  <small>{i18n.t("pipeline.deployPanel.writeRows", {
                    active: i18n.number(result.activeRowCount),
                    written: i18n.number(result.writtenRowCount)
                  })}</small>
                  {artifact.defaultWriteModeEvidence ? (
                    <small>{artifact.defaultWriteModeEvidence.reasons.join(" ")}</small>
                  ) : null}
                </div>
                <Tag intent={result.transactionType === "APPEND" ? "primary" : "none"} minimal>
                  {result.transactionType}
                </Tag>
              </div>
            );
          })}
        </section>
      ) : null}
      {virtualTables.length ? (
        <section className="pipeline-deploy-write-report">
          <header>
            <strong>{i18n.t("pipeline.deployPanel.externalPublications")}</strong>
            <Tag minimal>{i18n.number(virtualTables.length)}</Tag>
          </header>
          {virtualTables.map((artifact) => {
            const publication = artifact.virtualTablePublication!;
            return (
              <div className="pipeline-deploy-write-item" key={artifact.targetId}>
                <Icon icon="cloud-upload" />
                <div>
                  <strong>{artifact.datasetName}</strong>
                  <small>{i18n.t((publication.transactionType === "APPEND"
                    ? "pipeline.deployPanel.externalAppend"
                    : "pipeline.deployPanel.externalSnapshot") as never, {
                    location: publication.externalLocation
                  })}</small>
                  {artifact.defaultWriteModeEvidence ? (
                    <small>{artifact.defaultWriteModeEvidence.reasons.join(" ")}</small>
                  ) : null}
                </div>
                <Tag minimal>{publication.transactionType}</Tag>
              </div>
            );
          })}
        </section>
      ) : null}
    </>
  );
}
