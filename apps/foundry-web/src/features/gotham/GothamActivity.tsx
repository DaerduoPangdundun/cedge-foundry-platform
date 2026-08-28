import { Button, Callout, Card, FormGroup, HTMLSelect, Icon, Tag } from "@blueprintjs/core";
import { useMemo } from "react";
import type {
  PlatformOperationalApplicationActivityItem,
  PlatformOperationalApplicationActivityKind,
  PlatformOperationalApplicationActivityResponse
} from "#shared/applications";
import { useI18n } from "../../i18n/context";
import type { OperationalActivityFilter } from "../operational-app/model/operationalApplication";
import { gothamOperationalStatusIntent } from "./model/gothamStatus";

type ObjectFocus = NonNullable<PlatformOperationalApplicationActivityItem["objectFocus"]>;

export function GothamActivity({
  activity,
  filter,
  onFilterChange,
  onFocusObject
}: {
  activity: PlatformOperationalApplicationActivityResponse;
  filter: OperationalActivityFilter;
  onFilterChange: (filter: OperationalActivityFilter) => void;
  onFocusObject: (focus: ObjectFocus) => void;
}) {
  const i18n = useI18n();
  const items = useMemo(
    () => filter === "all" ? activity.items : activity.items.filter((item) => item.kind === filter),
    [activity.items, filter]
  );
  const { auditItems, snapshotItems } = useMemo(() => partitionActivityItems(items), [items]);

  return (
    <section className="gotham-activity" aria-label={i18n.t("gotham.activityTitle")}>
      <div className="gotham-activity__heading">
        <div>
          <h2>{i18n.t("gotham.activityTitle")}</h2>
          <p>{i18n.t("gotham.activityDescription")}</p>
        </div>
        <Tag intent={activityStateIntent(activity.state)} minimal>
          {i18n.t(`gotham.activityState.${activity.state}`)}
        </Tag>
      </div>
      {activity.state !== "ready" ? (
        <Callout
          className="gotham-activity__diagnostic"
          compact
          icon="warning-sign"
          intent={activity.state === "blocked" ? "danger" : "warning"}
          title={i18n.t(`gotham.activityState.${activity.state}`)}
        >
          {activity.diagnostics.join(" ")}
        </Callout>
      ) : null}
      <div className="gotham-activity__metrics">
        <ActivityMetric label={i18n.t("gotham.activityMetricHistorical")} value={activity.summary.historicalAuditEvents} />
        <ActivityMetric label={i18n.t("gotham.activityMetricApplication")} value={activity.summary.applicationAuditEvents} />
        <ActivityMetric label={i18n.t("gotham.activityMetricGovernance")} value={activity.summary.governanceAuditEvents} />
        <ActivityMetric label={i18n.t("gotham.activityMetricSnapshots")} value={activity.summary.objectSnapshots} />
      </div>
      <Card className="gotham-activity__coverage" compact>
        <strong>{i18n.t("gotham.activityCoverageTitle")}</strong>
        <CoverageTag label={i18n.t("gotham.activityCoverageApplication")} value={activity.coverage.applicationAudit} />
        <CoverageTag label={i18n.t("gotham.activityCoverageGovernance")} value={activity.coverage.governanceAudit} />
        <CoverageTag label={i18n.t("gotham.activityCoverageObjects")} value={activity.coverage.objectSnapshots} />
      </Card>
      <div className="gotham-activity__toolbar">
        <FormGroup label={i18n.t("gotham.activityFilter")} labelFor="gotham-activity-filter">
          <HTMLSelect
            id="gotham-activity-filter"
            value={filter}
            onChange={(event) => onFilterChange(event.currentTarget.value as OperationalActivityFilter)}
          >
            <option value="all">{i18n.t("gotham.activityFilterAll")}</option>
            <option value="application_audit">{i18n.t("gotham.activityKind.application_audit")}</option>
            <option value="governance_audit">{i18n.t("gotham.activityKind.governance_audit")}</option>
            <option value="object_snapshot">{i18n.t("gotham.activityKind.object_snapshot")}</option>
          </HTMLSelect>
        </FormGroup>
        <Tag icon="time" minimal>{formatDateTime(activity.generatedAt)}</Tag>
      </div>
      <div className="gotham-activity__streams">
        {auditItems.length ? (
          <section className="gotham-activity__lane" aria-label={i18n.t("gotham.activityAuditLaneTitle")}>
            <header className="gotham-activity__lane-heading">
              <div>
                <h3>{i18n.t("gotham.activityAuditLaneTitle")}</h3>
                <p>{i18n.t("gotham.activityAuditLaneDescription")}</p>
              </div>
              <Tag icon="history" minimal round>{auditItems.length}</Tag>
            </header>
            <div className="gotham-activity__timeline">
              {auditItems.map((item) => (
                <ActivityRow item={item} key={item.activityId} onFocusObject={onFocusObject} />
              ))}
            </div>
          </section>
        ) : null}
        {snapshotItems.length ? (
          <section className="gotham-activity__lane gotham-activity__lane--current" aria-label={i18n.t("gotham.activitySnapshotLaneTitle")}>
            <header className="gotham-activity__lane-heading">
              <div>
                <h3>{i18n.t("gotham.activitySnapshotLaneTitle")}</h3>
                <p>{i18n.t("gotham.activitySnapshotLaneDescription")}</p>
              </div>
              <Tag icon="cube" minimal round>{snapshotItems.length}</Tag>
            </header>
            <div className="gotham-activity__snapshot-grid">
              {snapshotItems.map((item) => (
                <ActivityRow item={item} key={item.activityId} onFocusObject={onFocusObject} />
              ))}
            </div>
          </section>
        ) : null}
        {!items.length ? <span className="gotham-activity__empty">{i18n.t("gotham.activityEmpty")}</span> : null}
      </div>
    </section>
  );
}

export function partitionActivityItems<T extends Pick<PlatformOperationalApplicationActivityItem, "kind">>(items: readonly T[]): {
  auditItems: T[];
  snapshotItems: T[];
} {
  const auditItems: T[] = [];
  const snapshotItems: T[] = [];
  for (const item of items) {
    (item.kind === "object_snapshot" ? snapshotItems : auditItems).push(item);
  }
  return { auditItems, snapshotItems };
}

function ActivityMetric({ label, value }: { label: string; value: number }) {
  return (
    <Card className="gotham-activity__metric" compact>
      <span>{label}</span>
      <strong>{value}</strong>
    </Card>
  );
}

function CoverageTag({
  label,
  value
}: {
  label: string;
  value: PlatformOperationalApplicationActivityResponse["coverage"][keyof PlatformOperationalApplicationActivityResponse["coverage"]];
}) {
  const i18n = useI18n();
  return (
    <Tag intent={coverageIntent(value)} minimal>
      {label}: {i18n.t(`gotham.activityCoverage.${value}`)}
    </Tag>
  );
}

function ActivityRow({
  item,
  onFocusObject
}: {
  item: PlatformOperationalApplicationActivityItem;
  onFocusObject: (focus: ObjectFocus) => void;
}) {
  const i18n = useI18n();
  return (
    <Card className={`gotham-activity__item gotham-activity__item--${item.kind}`} compact>
      <div className="gotham-activity__rail">
        <span><Icon icon={activityIcon(item.kind)} /></span>
      </div>
      <div className="gotham-activity__copy">
        <div className="gotham-activity__item-heading">
          <div><strong>{item.title}</strong><small>{item.eventType}</small></div>
          <time dateTime={item.at}>{formatDateTime(item.at)}</time>
        </div>
        {item.detail ? <p>{item.detail}</p> : null}
        <div className="gotham-activity__tags">
          <Tag minimal>{i18n.t(`gotham.activityKind.${item.kind}`)}</Tag>
          <Tag minimal>{item.source}</Tag>
          {item.operationalRole ? <Tag minimal>{i18n.t(`gotham.operationalRole.${item.operationalRole}`)}</Tag> : null}
          {item.actor ? <Tag icon="person" minimal>{item.actor}</Tag> : null}
          {item.status ? (
            <Tag intent={gothamOperationalStatusIntent(item.status)} minimal>{i18n.status(item.status)}</Tag>
          ) : null}
          {item.applicationVersion !== undefined ? <Tag icon="git-branch" minimal>v{item.applicationVersion}</Tag> : null}
        </div>
      </div>
      {item.objectFocus ? (
        <Button
          icon="locate"
          minimal
          onClick={() => onFocusObject(item.objectFocus!)}
          text={i18n.t("gotham.activityOpenObject")}
        />
      ) : null}
    </Card>
  );
}

function activityIcon(kind: PlatformOperationalApplicationActivityKind) {
  if (kind === "application_audit") return "applications" as const;
  if (kind === "governance_audit") return "endorsed" as const;
  return "cube" as const;
}

function activityStateIntent(state: PlatformOperationalApplicationActivityResponse["state"]) {
  return state === "ready" ? "success" as const : state === "blocked" ? "danger" as const : "warning" as const;
}

function coverageIntent(value: PlatformOperationalApplicationActivityResponse["coverage"][keyof PlatformOperationalApplicationActivityResponse["coverage"]]) {
  return value === "available" ? "success" as const : value === "unavailable" ? "danger" as const : "warning" as const;
}

function formatDateTime(value: string): string {
  const timestamp = new Date(value);
  return Number.isNaN(timestamp.getTime()) ? value : timestamp.toLocaleString();
}
