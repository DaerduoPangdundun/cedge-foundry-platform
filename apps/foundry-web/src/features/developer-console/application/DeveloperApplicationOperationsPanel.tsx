import { Card, Icon, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { DeveloperApplicationOperations } from "../developerConsoleClient";

export function DeveloperApplicationOperationsPanel({ operations }: { operations: DeveloperApplicationOperations }) {
  const i18n = useI18n();
  return (
    <div className="developer-console-detail__operations-grid">
      <Card className="developer-console-detail__card">
        <header><h2>{i18n.t("developerConsole.usageTelemetry")}</h2><Tag minimal>{operations.usage.total}</Tag></header>
        <div className="developer-console-detail__decision-bar"><span style={{ flex: operations.usage.authorized || 1 }} /><i style={{ flex: operations.usage.denied }} /></div>
        <p>{i18n.t("developerConsole.usageSummary", { authorized: operations.usage.authorized, denied: operations.usage.denied })}</p>
        <div className="developer-console-detail__dimension-list">{operations.usage.byOperation.map((item) => <span key={item.id}><code>{item.id}</code><strong>{item.total}</strong></span>)}</div>
      </Card>
      <Card className="developer-console-detail__card">
        <header><h2>{i18n.t("developerConsole.resourceBindings")}</h2><Tag minimal>{operations.bindings.filter((binding) => binding.status === "active").length}</Tag></header>
        {operations.bindings.length ? <div className="developer-console-detail__binding-list">{operations.bindings.map((binding) => <article key={binding.bindingId}><Icon icon={binding.kind === "code_repository" ? "code" : "application"} /><span><strong>{binding.targetResourceName}</strong><small>{binding.targetResourceType}</small></span><Tag minimal>{binding.status}</Tag></article>)}</div> : <p>{i18n.t("developerConsole.noBindings")}</p>}
      </Card>
    </div>
  );
}
