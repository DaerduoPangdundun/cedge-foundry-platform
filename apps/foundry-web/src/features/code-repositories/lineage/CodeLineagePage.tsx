import { Button, Callout, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { FoundryCodeLineage } from "../../../shared/types";
import { LineageGraph } from "./LineageGraph";
import "./CodeLineage.css";

export type CodeLineagePageProps = {
  building: boolean;
  lineage: FoundryCodeLineage | null;
  onBuild: () => void;
  onOpenFile: (path: string) => void;
};

export function CodeLineagePage({ building, lineage, onBuild, onOpenFile }: CodeLineagePageProps) {
  const i18n = useI18n();
  return (
    <div className="code-tab-page code-lineage-page">
      <div className="code-tab-page-heading">
        <div>
          <h2>{i18n.t("code.lineage")}</h2>
          <p>{i18n.t("code.lineage.summary", { transforms: lineage?.transforms.length ?? 0, nodes: lineage?.nodes.length ?? 0, edges: lineage?.edges.length ?? 0 })}</p>
        </div>
        <Button icon="build" loading={building} onClick={onBuild}>{i18n.t("code.build")}</Button>
      </div>

      <LineageGraph lineage={lineage} onOpenTransform={onOpenFile} />

      <div className="code-lineage-detail-grid">
        <section>
          <h3>{i18n.t("code.lineage.transforms")}</h3>
          <div className="code-lineage-list compact">
            {(lineage?.transforms ?? []).map((transform) => (
              <button className="code-transform-row" key={transform.transformId} onClick={() => onOpenFile(transform.path)} type="button">
                <strong>{transform.name}</strong>
                <small>{transform.inputs.join(", ") || i18n.t("common.notAvailable")} {"->"} {transform.outputs.join(", ") || i18n.t("common.notAvailable")}</small>
                <small>{transform.path}</small>
              </button>
            ))}
          </div>
        </section>
        <section>
          <h3>{i18n.t("code.lineage.diagnostics")}</h3>
          <div className="code-lineage-diagnostics">
            {(lineage?.diagnostics ?? []).map((diagnostic, index) => (
              <Callout intent={diagnostic.severity === "error" ? "danger" : diagnostic.severity === "warning" ? "warning" : "primary"} key={`${diagnostic.message}-${index}`}>
                {diagnostic.path ? `${diagnostic.path}: ` : ""}{diagnostic.message}
              </Callout>
            ))}
            {!lineage?.diagnostics.length ? <Tag minimal intent="success">{i18n.t("code.lineage.noDiagnostics")}</Tag> : null}
          </div>
        </section>
      </div>
    </div>
  );
}
