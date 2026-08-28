import { Callout, Icon, Tag, type IconName } from "@blueprintjs/core";
import type {
  MachineryProjectBindingDetail,
  MachineryProjectBindingStatus,
} from "../services/machineryProjectClient";
import { useI18n } from "../../../i18n/context";
import { MACHINERY_ELEMENT_ICONS } from "./machineryIconography";

export function MachineryProjectStatus({
  status,
}: {
  status: MachineryProjectBindingStatus | null;
}) {
  const i18n = useI18n();
  if (!status) return <Callout icon="time">{i18n.t("machinery.bindings.checking")}</Callout>;
  const ready = status.dataBindingsReady && status.actionBindingsReady;
  return (
    <div className="machinery-binding-status">
      <h4 className="machinery-binding-status-heading">
        <span aria-hidden="true" className="machinery-binding-status-heading-icon">
          <Icon icon="link" size={14} />
        </span>
        <span>{i18n.t("machinery.bindings.title")}</span>
      </h4>
      {status.processBindings.map((binding) => (
        <Binding
          binding={binding}
          icon={MACHINERY_ELEMENT_ICONS.rootProcess}
          kind={i18n.t("machinery.bindings.process")}
          key={`process:${binding.id}`}
        />
      ))}
      {status.logBindings.map((binding) => (
        <Binding
          binding={binding}
          icon="database"
          kind={i18n.t("machinery.bindings.log")}
          key={`log:${binding.id}`}
        />
      ))}
      {status.linkBindings.map((binding) => (
        <Binding
          binding={binding}
          icon="link"
          kind={i18n.t("machinery.bindings.link")}
          key={`link:${binding.id}`}
        />
      ))}
      <Binding
        binding={{
          id: "action-types",
          label: i18n.t("machinery.bindings.actionTypes"),
          detail: status.actionBindings.length
            ? i18n.t("machinery.bindings.published", {
                ready: status.actionBindings.filter((binding) => binding.ready).length,
                total: status.actionBindings.length,
              })
            : i18n.t("machinery.bindings.noneReferenced"),
          ready: status.actionBindingsReady,
        }}
        icon={MACHINERY_ELEMENT_ICONS.action}
        kind={i18n.t("machinery.bindings.actions")}
      />
      {status.issues.length ? (
        <Callout intent="warning" icon="warning-sign">
          {status.issues.map((issue) => localizeBindingIssue(i18n, issue)).join(" ")}
        </Callout>
      ) : (
        <Callout intent={ready ? "success" : "warning"} icon={ready ? "endorsed" : "warning-sign"}>
          {ready
            ? i18n.t("machinery.bindings.ready")
            : i18n.t("machinery.bindings.incomplete")}
        </Callout>
      )}
    </div>
  );
}

function localizeBindingIssue(i18n: ReturnType<typeof useI18n>, issue: string): string {
  if (issue === "Create and configure at least one process container.") {
    return i18n.t("machinery.bindings.issue.noProcess");
  }
  if (issue === "Configure a log object for the selected data source.") {
    return i18n.t("machinery.bindings.issue.noLog");
  }
  const process = issue.match(/^Process '(.+)' requires a published string state property \((.+)\)\.$/u);
  if (process) return i18n.t("machinery.bindings.issue.process", { label: process[1]!, detail: process[2]! });
  const log = issue.match(/^Log '(.+)' is not ready: (.+)\.$/u);
  if (log) return i18n.t("machinery.bindings.issue.log", { label: log[1]!, detail: log[2]! });
  const subprocess = issue.match(/^Subprocess '(.+)' requires a published parent link \((.+)\)\.$/u);
  if (subprocess) return i18n.t("machinery.bindings.issue.subprocess", { label: subprocess[1]!, detail: subprocess[2]! });
  const action = issue.match(/^Action Type '(.+)' is not ready: (.+)\.$/u);
  if (action) return i18n.t("machinery.bindings.issue.action", { id: action[1]!, detail: action[2]! });
  return issue;
}

function Binding({
  binding,
  icon,
  kind,
}: {
  binding: MachineryProjectBindingDetail;
  icon: IconName;
  kind: string;
}) {
  const i18n = useI18n();
  return (
    <div className="machinery-binding-row">
      <span
        aria-hidden="true"
        className={`machinery-binding-row-icon ${binding.ready ? "is-ready" : "has-issue"}`}
      >
        <Icon icon={icon} size={13} />
      </span>
      <span className="machinery-binding-row-copy">
        <strong>{kind} · {binding.label}</strong>
        <small>{binding.detail}</small>
      </span>
      <Tag className="machinery-binding-row-tag" intent={binding.ready ? "success" : "warning"} minimal round>
        {binding.ready ? i18n.t("machinery.bindings.connected") : i18n.t("machinery.bindings.missing")}
      </Tag>
    </div>
  );
}
