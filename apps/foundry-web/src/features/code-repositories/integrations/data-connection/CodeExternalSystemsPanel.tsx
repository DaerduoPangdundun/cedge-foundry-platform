import { Button, Icon, Spinner, Tag } from "@blueprintjs/core";
import type { DataConnectionSource } from "#shared/data-connection";
import type { I18nApi } from "../../../../i18n";
import { statusIntent } from "../../../../shared/utils";

export function CodeExternalSystemsPanel({
  i18n,
  loading,
  onSelectSource,
  selectedSourceId,
  sources
}: {
  i18n: I18nApi;
  loading: boolean;
  onSelectSource: (source: DataConnectionSource | null) => void;
  selectedSourceId: string | null;
  sources: DataConnectionSource[];
}) {
  const selectedSource = sources.find((source) => source.id === selectedSourceId) ?? null;
  return (
    <aside className="code-side-panel code-external-systems-panel">
      <header><h2>{i18n.t("code.externalSystems.title")}</h2></header>
      {loading && !sources.length ? (
        <div className="code-external-systems-loading"><Spinner size={16} /><span>{i18n.status("loading")}</span></div>
      ) : sources.length ? (
        <div className="code-external-source-list">
          {sources.map((source) => (
            <button
              className={source.id === selectedSource?.id ? "active" : ""}
              key={source.id}
              onClick={() => onSelectSource(source)}
              title={source.name}
              type="button"
            >
              <Icon icon="globe-network" />
              <span><strong>{source.name}</strong><small>{source.system}</small></span>
              <Tag minimal intent={statusIntent(source.status)}>{i18n.status(source.status)}</Tag>
            </button>
          ))}
          {selectedSource ? (
            <section className="code-external-source-detail">
              <header>
                <Button icon="chevron-left" minimal onClick={() => onSelectSource(null)} text={i18n.t("common.back")} />
                <strong>{i18n.t("code.externalSystems.inputConfiguration")}</strong>
              </header>
              <SourceFact label={i18n.t("code.externalSystems.sourceName")} value={selectedSource.name} />
              <SourceFact label={i18n.t("code.externalSystems.endpoint")} value={selectedSource.endpoint || i18n.t("common.notReported")} />
              <SourceFact label={i18n.t("dataConnection.system")} value={selectedSource.system} />
              <SourceFact label={i18n.t("dataConnection.runtime")} value={selectedSource.runtime} />
              <SourceFact label={i18n.t("dataConnection.authentication")} value={selectedSource.authMode} />
              <SourceFact label={i18n.t("dataConnection.owner")} value={selectedSource.owner} />
              <div className="code-external-source-section">
                <strong>{i18n.t("dataConnection.capabilities")}</strong>
                <div className="code-external-source-badges">
                  {selectedSource.capabilities.map((capability) => <Tag key={capability} minimal>{capability}</Tag>)}
                </div>
              </div>
            </section>
          ) : null}
        </div>
      ) : (
        <div className="code-external-systems-empty">
          <Icon icon="globe-network" />
          <strong>{i18n.t("code.externalSystems.noSources")}</strong>
          <span>{i18n.t("code.externalSystems.noSourcesDetail")}</span>
        </div>
      )}
    </aside>
  );
}

function SourceFact({ label, value }: { label: string; value: string }) {
  return <label><span>{label}</span><input readOnly value={value} /></label>;
}
