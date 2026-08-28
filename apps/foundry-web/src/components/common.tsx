import { Card, Icon, Intent, NonIdealState, Tag } from "@blueprintjs/core";
import type { IconName } from "@blueprintjs/icons";
import type { ReactElement, ReactNode } from "react";
import { useI18n } from "../i18n/context";
import type { ConfigStatus } from "../shared/types";
import { statusIntent } from "../shared/utils";
import "./common.css";

export function JsonBlock({ data }: { data: unknown }) {
  return <pre className="json-block">{JSON.stringify(data, null, 2)}</pre>;
}

export function EmptyState({
  action,
  description,
  icon = "search",
  title
}: {
  action?: ReactElement;
  description: string;
  icon?: IconName;
  title: string;
}) {
  return (
    <NonIdealState
      action={action}
      icon={icon}
      title={title}
      description={description}
      layout="vertical"
      className="empty-state"
    />
  );
}

export function StudioHeader({ title, subtitle, meta }: { title: string; subtitle: string; meta: string[] }) {
  const i18n = useI18n();
  return (
    <div className="studio-header">
      <div>
        <div className="eyebrow">{i18n.t("workspace.configuration")}</div>
        <h2>{title}</h2>
        <p>{subtitle}</p>
      </div>
      <div className="studio-meta">
        {meta.map((item) => (
          <Tag key={item} minimal>
            {item}
          </Tag>
        ))}
      </div>
    </div>
  );
}

export function Metric({ icon, label, value, intent }: { icon: string; label: string; value: number; intent: Intent | keyof typeof Intent | string }) {
  return (
    <Card className="metric-card">
      <Icon icon={icon as never} intent={intent as Intent} />
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
      </div>
    </Card>
  );
}

export function Panel({
  title,
  icon,
  children,
  className = "",
  headingDescription,
  headingAccessory
}: {
  title: ReactNode;
  icon: string;
  children: ReactNode;
  className?: string;
  headingDescription?: ReactNode;
  headingAccessory?: ReactNode;
}) {
  return (
    <section className={`panel-card ${className}`}>
      <div className="panel-heading">
        <Icon icon={icon as never} />
        <h3>{title}</h3>
        {headingDescription ? <span className="panel-heading__description">{headingDescription}</span> : null}
        {headingAccessory ? <span className="panel-heading__accessory">{headingAccessory}</span> : null}
      </div>
      {children}
    </section>
  );
}

export function DetailTabBar<T extends string>({
  tabs,
  active,
  onChange
}: {
  tabs: Array<{ id: T; label: string; icon: string }>;
  active: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="detail-tabs">
      {tabs.map((tab) => (
        <button
          className={tab.id === active ? "detail-tab active" : "detail-tab"}
          key={tab.id}
          onClick={() => onChange(tab.id)}
          type="button"
        >
          <Icon icon={tab.icon as never} />
          <span>{tab.label}</span>
        </button>
      ))}
    </div>
  );
}

export function DetailList({
  title,
  icon,
  items,
  empty
}: {
  title: string;
  icon: string;
  items: Array<{ label: string; intent?: string }>;
  empty: string;
}) {
  return (
    <div className="detail-list">
      <div className="detail-list__heading">
        <Icon icon={icon as never} />
        <strong>{title}</strong>
      </div>
      <div className="tag-row">
        {items.map((item) => (
          <Tag key={item.label} minimal intent={item.intent as Intent}>
            {item.label}
          </Tag>
        ))}
        {!items.length ? <span className="muted">{empty}</span> : null}
      </div>
    </div>
  );
}

export function SecurityControl({
  icon,
  label,
  value,
  status
}: {
  icon: string;
  label: string;
  value: string;
  status: string;
}) {
  const i18n = useI18n();
  return (
    <div className="security-control">
      <Icon icon={icon as never} />
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
      </div>
      <Tag minimal intent={statusIntent(status)}>
        {i18n.status(status)}
      </Tag>
    </div>
  );
}

export function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="mini-stat">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

export function Gate({ label, value }: { label: string; value: ConfigStatus }) {
  const i18n = useI18n();
  return (
    <div className="gate-row">
      <span>{label}</span>
      <Tag minimal intent={statusIntent(value)}>
        {i18n.status(value)}
      </Tag>
    </div>
  );
}

export function ConfigCard({ title, value, icon }: { title: string; value: string; icon: string }) {
  return (
    <Card className="config-card">
      <Icon icon={icon as never} />
      <div>
        <span>{title}</span>
        <strong>{value}</strong>
      </div>
    </Card>
  );
}
