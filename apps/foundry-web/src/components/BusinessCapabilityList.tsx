import { Icon, Tag } from "@blueprintjs/core";
import type { BusinessCapabilityValidationResult } from "#shared/business-capability";
import { useI18n } from "../i18n/context";
import { localizedText } from "../shared/localized-text";
import type { RuntimeBusinessCapability, Selection } from "../shared/types";
import "./BusinessCapabilityList.css";

type BusinessCapabilityListProps = {
  capabilities: RuntimeBusinessCapability[];
  compact?: boolean;
  title?: string;
  validation?: BusinessCapabilityValidationResult;
  onSelect?: (selection: Selection) => void;
};

export function BusinessCapabilityList({
  capabilities,
  compact = false,
  title,
  validation,
  onSelect
}: BusinessCapabilityListProps) {
  const i18n = useI18n();
  if (!capabilities.length) return null;
  const issueCountByCapability = new Map<string, number>();
  for (const issue of validation?.issues ?? []) {
    issueCountByCapability.set(issue.capabilityId, (issueCountByCapability.get(issue.capabilityId) ?? 0) + 1);
  }
  const totalIssues = capabilities.reduce((total, capability) => total + (issueCountByCapability.get(capability.id) ?? 0), 0);

  return (
    <section className={`business-capability-panel${compact ? " compact" : ""}`}>
      <div className="business-capability-panel__heading">
        <Icon icon="layers" />
        <strong>{title ?? i18n.t("businessCapabilities.title")}</strong>
        <Tag minimal>{i18n.number(capabilities.length)}</Tag>
        <Tag minimal intent={totalIssues ? "warning" : "success"}>
          {totalIssues ? i18n.t("businessCapabilities.issueCount", { count: totalIssues }) : i18n.t("businessCapabilities.aligned")}
        </Tag>
      </div>
      <div className="business-capability-list">
        {capabilities.map((capability) => {
          const label = localizedText(capability.title, i18n.locale) ?? capability.id;
          const summary = localizedText(capability.summary, i18n.locale) ?? capability.id;
          const issueCount = issueCountByCapability.get(capability.id) ?? 0;
          const content = (
            <>
              <Icon icon="cube" />
              <span className="business-capability-row__body">
                <strong>{label}</strong>
                <small>{summary}</small>
                <span className="business-capability-row__coverage">
                  <b>{i18n.t("businessCapabilities.objects")}: {i18n.number(capability.objectTypes.length)}</b>
                  <b>{i18n.t("businessCapabilities.actions")}: {i18n.number(capability.actionTypes.length)}</b>
                  <b>{i18n.t("businessCapabilities.sources")}: {i18n.number(capability.dataSources.length)}</b>
                  <b>{i18n.t("businessCapabilities.frontend")}: {i18n.number(capability.frontendSections.length)}</b>
                </span>
              </span>
              <Tag minimal intent={capability.status === "ready" ? "success" : capability.status === "blocked" ? "danger" : "warning"}>
                {i18n.status(capability.status)}
              </Tag>
              <Tag minimal intent={issueCount ? "warning" : "success"}>
                {issueCount ? i18n.t("businessCapabilities.issueCount", { count: issueCount }) : i18n.t("businessCapabilities.referenceOk")}
              </Tag>
              <Icon icon="chevron-right" />
            </>
          );
          return onSelect ? (
            <button
              className="business-capability-row"
              key={capability.id}
              onClick={() => onSelect({ type: "businessCapability", id: capability.id, payload: capability })}
              type="button"
            >
              {content}
            </button>
          ) : (
            <div className="business-capability-row" key={capability.id}>
              {content}
            </div>
          );
        })}
      </div>
    </section>
  );
}
