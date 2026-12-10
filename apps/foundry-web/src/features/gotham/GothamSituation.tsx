import { Button, Callout, Card, Tag } from "@blueprintjs/core";
import { useMemo } from "react";
import type {
  PlatformApplicationOperationalRole,
  PlatformOperationalApplicationSituationItem,
  PlatformOperationalApplicationSituationResponse,
  PlatformOperationalApplicationSituationSource
} from "#shared/applications";
import { useI18n } from "../../i18n/context";
import { localizedText } from "../../shared/localized-text";
import { BusinessSituationOverview } from "./BusinessSituationOverview";
import type { OperationalSituationRoleFilter } from "../operational-app/model/operationalApplication";

const OPERATIONAL_ROLES: PlatformApplicationOperationalRole[] = [
  "risk",
  "event",
  "decision",
  "evidence",
  "focus",
  "context"
];

export function GothamSituation({
  situation,
  role,
  onRoleChange,
  onFocusObject,
  canFocusObject = () => true
}: {
  situation: PlatformOperationalApplicationSituationResponse;
  role: OperationalSituationRoleFilter;
  onRoleChange: (role: OperationalSituationRoleFilter) => void;
  onFocusObject: (item: PlatformOperationalApplicationSituationItem) => void;
  canFocusObject?: (item: PlatformOperationalApplicationSituationItem) => boolean;
}) {
  const i18n = useI18n();
  const sources = useMemo(
    () => role === "all" ? situation.sources : situation.sources.filter((source) => source.operationalRole === role),
    [role, situation.sources]
  );
  const roleCounts = useMemo(() => situationRoleCounts(situation.sources), [situation.sources]);
  const availableRoles = useMemo(() => situationAvailableRoles(situation.sources), [situation.sources]);
  const objectTypeLabels = useMemo(() => new Map(
    situation.ontology.definitions.map((definition) => [
      definition.objectTypeId,
      localizedText(definition.label, i18n.locale) ?? definition.objectTypeId
    ])
  ), [i18n.locale, situation.ontology.definitions]);
  const visibleRoles = OPERATIONAL_ROLES.filter((candidate) =>
    sources.some((source) => source.operationalRole === candidate)
  );

  return (
    <section className="gotham-situation" aria-label={i18n.t("gotham.situationTitle")}>
      <div className="gotham-situation__heading">
        <div>
          <h2>{i18n.t("gotham.situationTitle")}</h2>
          <p>{i18n.t("gotham.situationDescription")}</p>
        </div>
        <div className="gotham-situation__controls">
          <Tag icon="database" minimal>{i18n.t("gotham.situationSourceCount", { count: situation.summary.sources })}</Tag>
          <Tag icon="cube" minimal>{i18n.t("gotham.situationRecordCount", { count: situation.summary.total })}</Tag>
        </div>
      </div>
      <BusinessSituationOverview situation={situation} onFocusObject={onFocusObject} canFocusObject={canFocusObject}/>
      {availableRoles.length ? (
        <nav className="gotham-situation__role-filter" aria-label={i18n.t("gotham.situationRoleFilter")}>
          <Button
            active={role === "all"}
            aria-pressed={role === "all"}
            icon="layers"
            minimal
            onClick={() => onRoleChange("all")}
          >
            <span>{i18n.t("gotham.situationRoleAll")}</span><Tag minimal round>{situation.summary.total}</Tag>
          </Button>
          {availableRoles.map((candidate) => (
            <Button
              active={role === candidate}
              aria-pressed={role === candidate}
              icon={roleIcon(candidate)}
              key={candidate}
              minimal
              onClick={() => onRoleChange(candidate)}
            >
              <span>{i18n.t(`gotham.operationalRole.${candidate}`)}</span><Tag minimal round>{roleCounts[candidate]}</Tag>
            </Button>
          ))}
        </nav>
      ) : null}
      {situation.state !== "ready" ? (
        <Callout
          className="gotham-situation__diagnostic"
          intent={situation.state === "blocked" ? "danger" : "warning"}
          icon="warning-sign"
          title={i18n.t(`gotham.situationState.${situation.state}`)}
        >
          {situation.diagnostics.join(" ")}
        </Callout>
      ) : null}
      {!visibleRoles.length ? (
        <Callout icon="inbox" title={i18n.t("gotham.situationEmptyTitle")}>
          {i18n.t("gotham.situationEmptyDescription")}
        </Callout>
      ) : (
        <div className="gotham-situation__lanes">
          {visibleRoles.map((candidate) => (
            <section className="gotham-situation__lane" key={candidate}>
              <header>
                <Tag intent={roleIntent(candidate)} minimal>{i18n.t(`gotham.operationalRole.${candidate}`)}</Tag>
                <span>{sources.filter((source) => source.operationalRole === candidate).reduce((sum, source) => sum + source.total, 0)}</span>
              </header>
              <div className="gotham-situation__sources">
                {sources.filter((source) => source.operationalRole === candidate).map((source) => (
                  <SituationSource
                    key={`${source.objectSetId}:${source.bindingId ?? ""}`}
                    objectTypeLabel={source.objectTypeId ? objectTypeLabels.get(source.objectTypeId) : undefined}
                    source={source}
                    onFocusObject={onFocusObject}
                    canFocusObject={canFocusObject}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </section>
  );
}

function SituationSource({
  source,
  objectTypeLabel,
  onFocusObject,
  canFocusObject
}: {
  source: PlatformOperationalApplicationSituationSource;
  objectTypeLabel?: string;
  onFocusObject: (item: PlatformOperationalApplicationSituationItem) => void;
  canFocusObject: (item: PlatformOperationalApplicationSituationItem) => boolean;
}) {
  const i18n = useI18n();
  return (
    <Card className="gotham-situation__source">
      <div className="gotham-situation__source-heading">
        <div>
          <strong>{source.label}</strong>
          <small title={source.objectTypeId ?? source.objectSetId}>{objectTypeLabel ?? source.objectTypeId ?? source.objectSetId}</small>
        </div>
        <Tag intent={source.status === "available" ? "success" : "danger"} minimal>
          {i18n.t(`gotham.situationSourceStatus.${source.status}`)}
        </Tag>
      </div>
      {source.diagnostic ? <Callout compact intent="warning">{source.diagnostic}</Callout> : null}
      <div className="gotham-situation__items">
        {source.items.map((item) => (
          <Button
            alignText="left"
            fill
            icon="cube"
            key={`${item.record.objectTypeId}:${item.record.objectId}`}
            minimal
            disabled={!canFocusObject(item)}
            onClick={() => onFocusObject(item)}
            rightIcon="arrow-right"
          >
            <span className="gotham-situation__item-copy">
              <strong>{item.title}</strong>
              <small>
                {objectTypeLabel ?? item.record.objectTypeId}
                {item.record.updatedAt ? ` · ${formatSituationTime(item.record.updatedAt, i18n.locale)}` : ""}
              </small>
            </span>
          </Button>
        ))}
        {source.status === "available" && !source.items.length ? (
          <span className="gotham-situation__source-empty">{i18n.t("gotham.situationSourceEmpty")}</span>
        ) : null}
      </div>
      <footer>
        <span>{i18n.t("gotham.situationReturned", { returned: source.returned, total: source.total })}</span>
        <small>{source.membershipVersion ?? "—"}</small>
      </footer>
    </Card>
  );
}

function roleIntent(role: PlatformApplicationOperationalRole) {
  if (role === "risk") return "danger" as const;
  if (role === "event") return "primary" as const;
  if (role === "decision") return "success" as const;
  if (role === "evidence") return "warning" as const;
  return "none" as const;
}

function roleIcon(role: PlatformApplicationOperationalRole) {
  if (role === "risk") return "warning-sign" as const;
  if (role === "event") return "feed" as const;
  if (role === "decision") return "endorsed" as const;
  if (role === "evidence") return "document" as const;
  if (role === "focus") return "locate" as const;
  return "layers" as const;
}

export function situationRoleCounts(sources: readonly Pick<PlatformOperationalApplicationSituationSource, "operationalRole" | "total">[]): Record<PlatformApplicationOperationalRole, number> {
  const counts = Object.fromEntries(OPERATIONAL_ROLES.map((role) => [role, 0])) as Record<PlatformApplicationOperationalRole, number>;
  for (const source of sources) counts[source.operationalRole] += source.total;
  return counts;
}

export function situationAvailableRoles(
  sources: readonly Pick<PlatformOperationalApplicationSituationSource, "operationalRole">[]
): PlatformApplicationOperationalRole[] {
  const declaredRoles = new Set(sources.map((source) => source.operationalRole));
  return OPERATIONAL_ROLES.filter((role) => declaredRoles.has(role));
}

function formatSituationTime(value: string, locale: string): string {
  const timestamp = new Date(value);
  return Number.isNaN(timestamp.getTime()) ? value : timestamp.toLocaleString(locale);
}
