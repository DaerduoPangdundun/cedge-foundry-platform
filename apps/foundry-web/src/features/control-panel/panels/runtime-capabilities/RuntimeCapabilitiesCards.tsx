import { Callout, Card, Intent, Tag } from "@blueprintjs/core";
import type { I18nApi } from "../../../../i18n/core";
import type { RuntimeBusinessCapability } from "../../../../shared/types";
import { capabilityTitle, capabilitySummary, type RuntimeBusinessCapabilityValidationIssue } from "./runtimeCapabilitiesModel";
import { businessCapabilityIntent, validationIssueIntent } from "./runtimeCapabilitiesPresentation";

export function RuntimeHealthCard({
  intent = Intent.NONE,
  label,
  value
}: {
  intent?: Intent;
  label: string;
  value: string;
}) {
  return (
    <Card className="aip-control-runtime-health-card">
      <span>{label}</span>
      <strong>{value}</strong>
      {intent !== Intent.NONE ? <Tag minimal intent={intent}>{value}</Tag> : null}
    </Card>
  );
}

export function RuntimeBusinessCapabilityCard({
  capability,
  issues,
  locale,
  t
}: {
  capability: RuntimeBusinessCapability;
  issues: RuntimeBusinessCapabilityValidationIssue[];
  locale: string;
  t: I18nApi["t"];
}) {
  const visibleGaps = capability.gaps.slice(0, 3);
  const visibleNextActions = capability.nextActions.slice(0, 3);
  return (
    <Card className="aip-control-runtime-business-card">
      <header>
        <div>
          <h3>{capabilityTitle(capability, locale)}</h3>
          <p>{capabilitySummary(capability, locale)}</p>
        </div>
        <Tag minimal intent={businessCapabilityIntent(capability.status)}>
          {t(`aipControl.runtime.status.${capability.status}`)}
        </Tag>
      </header>
      <div className="aip-control-runtime-business-meta">
        <span>{t("aipControl.runtime.domain")}: <strong>{capability.domain}</strong></span>
        <span>{t("aipControl.runtime.demoFit")}: <strong>{capability.demoFit}</strong></span>
      </div>
      <div className="aip-control-runtime-business-counts">
        <RuntimeBusinessCount label={t("aipControl.runtime.objectTypes")} value={listSize(capability.objectTypes)} />
        <RuntimeBusinessCount label={t("aipControl.runtime.tools")} value={listSize(capability.tools)} />
        <RuntimeBusinessCount label={t("aipControl.runtime.actions")} value={listSize(capability.actionTypes)} />
        <RuntimeBusinessCount label={t("aipControl.runtime.scenarios")} value={listSize(capability.scenarios)} />
        <RuntimeBusinessCount label={t("aipControl.runtime.dataSources")} value={listSize(capability.dataSources)} />
      </div>
      {visibleGaps.length || visibleNextActions.length ? (
        <div className="aip-control-runtime-business-lists">
          {visibleGaps.length ? (
            <section>
              <strong>{t("aipControl.runtime.gaps")}</strong>
              <div>{visibleGaps.map((item) => <Tag key={item} minimal intent={Intent.WARNING}>{item}</Tag>)}</div>
            </section>
          ) : null}
          {visibleNextActions.length ? (
            <section>
              <strong>{t("aipControl.runtime.nextActions")}</strong>
              <div>{visibleNextActions.map((item) => <Tag key={item} minimal>{item}</Tag>)}</div>
            </section>
          ) : null}
        </div>
      ) : null}
      {issues.length ? (
        <div className="aip-control-runtime-validation-list">
          <strong>{t("aipControl.runtime.validationIssues")}</strong>
          {issues.slice(0, 4).map((issue) => (
            <Callout key={`${issue.capabilityId}-${issue.field}-${issue.value}-${issue.message}`} intent={validationIssueIntent(issue)}>
              <span>{issue.field}: {issue.message}</span>
            </Callout>
          ))}
        </div>
      ) : null}
    </Card>
  );
}

function RuntimeBusinessCount({ label, value }: { label: string; value: number }) {
  return (
    <span>
      <strong>{value}</strong>
      <em>{label}</em>
    </span>
  );
}

function listSize(value: string[] | undefined): number {
  return value?.length ?? 0;
}
