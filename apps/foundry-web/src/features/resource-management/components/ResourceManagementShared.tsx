import { Icon, Tag } from "@blueprintjs/core";
import type { ReactNode } from "react";
import { useI18n } from "../../../i18n/context";
type ResourceManagementSignalStatus = "connected" | "missing";

export function ResourcePageHeader({
  actions,
  description,
  eyebrow,
  title
}: {
  actions?: ReactNode;
  description: string;
  eyebrow?: string;
  title: string;
}) {
  return (
    <header className="resource-management-view-header">
      <div>
        {eyebrow ? <span className="resource-management-eyebrow">{eyebrow}</span> : null}
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {actions ? <div className="resource-management-view-actions">{actions}</div> : null}
    </header>
  );
}

export function ResourcePanel({
  actions,
  children,
  description,
  title
}: {
  actions?: ReactNode;
  children: ReactNode;
  description?: string;
  title: string;
}) {
  return (
    <section className="resource-management-panel">
      <header className="resource-management-panel-header">
        <div>
          <h2>{title}</h2>
          {description ? <p>{description}</p> : null}
        </div>
        {actions ? <div className="resource-management-panel-actions">{actions}</div> : null}
      </header>
      {children}
    </section>
  );
}

export function ResourceMetricGrid({ children }: { children: ReactNode }) {
  return <section className="resource-management-metric-grid">{children}</section>;
}

export function ResourceMetric({
  detail,
  icon,
  label,
  tone = "default",
  value
}: {
  detail?: string;
  icon: string;
  label: string;
  tone?: "default" | "good" | "warning";
  value: string;
}) {
  return (
    <article className={`resource-management-metric is-${tone}`}>
      <Icon icon={icon as never} />
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
        {detail ? <small>{detail}</small> : null}
      </div>
    </article>
  );
}

export function ResourceSignalState({
  connectedDescription,
  missingDescription,
  status
}: {
  connectedDescription: string;
  missingDescription: string;
  status: ResourceManagementSignalStatus | undefined;
}) {
  const i18n = useI18n();
  const connected = status === "connected";
  return (
    <div className={`resource-management-signal-state is-${connected ? "connected" : "missing"}`}>
      <Icon icon={connected ? "endorsed" : "offline"} />
      <div>
        <Tag intent={connected ? "success" : "none"} minimal>
          {connected ? i18n.t("resourceManagement.connected") : i18n.t("resourceManagement.notConnected")}
        </Tag>
        <p>{connected ? connectedDescription : missingDescription}</p>
      </div>
    </div>
  );
}

export function ResourceEmptyState({
  action,
  description,
  icon = "inbox",
  title
}: {
  action?: ReactNode;
  description: string;
  icon?: string;
  title: string;
}) {
  return (
    <div className="resource-management-empty-state">
      <Icon icon={icon as never} size={28} />
      <strong>{title}</strong>
      <p>{description}</p>
      {action}
    </div>
  );
}

export function ResourceProgress({ value, tone = "blue" }: { value: number; tone?: "blue" | "red" | "yellow" }) {
  const normalized = Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0));
  return (
    <div className={`resource-management-progress is-${tone}`} aria-valuemax={100} aria-valuemin={0} aria-valuenow={normalized} role="progressbar">
      <span style={{ width: `${normalized}%` }} />
    </div>
  );
}

export function formatCompactNumber(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: value >= 100 ? 0 : 1, notation: "compact" }).format(value);
}

export function formatPercent(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 1, style: "percent" }).format(value);
}

export function formatUsd(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    currency: "USD",
    maximumFractionDigits: value >= 100 ? 0 : 2,
    style: "currency"
  }).format(value);
}

export function formatDateTime(value: string | undefined, locale: string): string {
  const timestamp = Date.parse(value ?? "");
  if (!Number.isFinite(timestamp)) return "--";
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(timestamp));
}
