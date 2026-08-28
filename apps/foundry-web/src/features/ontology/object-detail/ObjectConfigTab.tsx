import { Icon } from "@blueprintjs/core";
import type { I18nApi } from "../../../i18n";
import type { LinkType, ObjectTypeConfigForm } from "../../../shared/types";
import { CapabilityCard } from "./ObjectDetailPrimitives";
import type { ObjectPropertyRow, ObjectValidationItem, ObjectValidationStatus } from "./ObjectTypeDetailModel";
import { ObjectTypeConfigEditor } from "./ObjectTypeConfigEditor";
import { ObjectH3CapabilityEditor } from "./ObjectH3CapabilityEditor";
import { ObjectRadiusCapabilityEditor } from "./ObjectRadiusCapabilityEditor";
import { ObjectSearchAroundCapabilityEditor } from "./ObjectSearchAroundCapabilityEditor";

export function ObjectConfigTab({
  changed,
  form,
  i18n,
  links,
  properties,
  saving,
  locked,
  lockedReason,
  saveDisabled,
  validationItems,
  validationStatus,
  onChange,
  onReset,
  onSave
}: {
  changed: boolean;
  form: ObjectTypeConfigForm;
  i18n: I18nApi;
  links: readonly LinkType[];
  properties: ObjectPropertyRow[];
  saving: boolean;
  locked?: boolean;
  lockedReason?: string;
  saveDisabled?: boolean;
  validationItems: ObjectValidationItem[];
  validationStatus: ObjectValidationStatus;
  onChange: (patch: Partial<ObjectTypeConfigForm>) => void;
  onReset: () => void;
  onSave: () => void;
}) {
  return (
    <div className="detail-body capability-workspace">
      <ObjectTypeConfigEditor
        changed={changed}
        form={form}
        i18n={i18n}
        properties={properties}
        saving={saving}
        locked={locked}
        lockedReason={lockedReason}
        saveDisabled={saveDisabled}
        validationItems={validationItems}
        validationStatus={validationStatus}
        onChange={onChange}
        onReset={onReset}
        onSave={onSave}
      />

      <CapabilityCard
        icon="media"
        title={i18n.t("detail.mediaReferences")}
        description={i18n.t("detail.mediaReferencesDescription")}
        aside={i18n.t("common.learnMore")}
        learnMoreHref="https://www.palantir.com/docs/foundry/object-link-types/base-types#media-references"
      />
      <CapabilityCard
        icon="chart"
        title={i18n.t("detail.measures")}
        description={i18n.t("detail.measuresDescription")}
        aside={i18n.t("common.learnMore")}
        learnMoreHref="https://www.palantir.com/docs/foundry/object-link-types/metadata-typeclasses"
      />
      <CapabilityCard
        icon="time"
        title={i18n.t("detail.eventCapability")}
        description={i18n.t("detail.eventCapabilityDescription")}
        aside={i18n.t("common.learnMore")}
        learnMoreHref="https://www.palantir.com/docs/foundry/object-link-types/metadata-typeclasses"
      />
      <ObjectH3CapabilityEditor
        form={form}
        i18n={i18n}
        locked={locked}
        properties={properties}
        onChange={onChange}
      />
      <ObjectRadiusCapabilityEditor
        form={form}
        i18n={i18n}
        locked={locked}
        properties={properties}
        onChange={onChange}
      />
      <ObjectSearchAroundCapabilityEditor form={form} i18n={i18n} links={links}
        locked={locked} onChange={onChange} />
      <CapabilityCard
        icon="graph"
        title={i18n.t("detail.vertex")}
        description={i18n.t("detail.vertexDescription")}
        aside={i18n.t("common.learnMore")}
        learnMoreHref="https://www.palantir.com/docs/foundry/ontology/applications/"
      />

      <section className="capability-card capability-card--expanded">
        <header>
          <span className="capability-card__icon"><Icon icon="calendar" /></span>
          <span>
            <strong>{i18n.t("detail.dynamicScheduling")}</strong>
            <small>{i18n.t("detail.dynamicSchedulingDescription")}</small>
          </span>
          <a
            className="bp6-button bp6-minimal bp6-small capability-doc-link"
            href="https://www.palantir.com/docs/foundry/dynamic-scheduling/scheduling-overview"
            rel="noreferrer"
            target="_blank"
          >{i18n.t("common.learnMore")}</a>
        </header>
        <div className="capability-scheduling-body">
          <div className="capability-scheduling-empty">
            <Icon icon="timeline-line-chart" />
            <strong>{i18n.t("detail.enableScheduling")}</strong>
            <span>{i18n.t("detail.enableSchedulingDescription")}</span>
            <a
              className="bp6-button bp6-intent-success capability-doc-link"
              href="https://www.palantir.com/docs/foundry/dynamic-scheduling/scheduling-getting-started"
              rel="noreferrer"
              target="_blank"
            >
              <Icon icon="add" />
              <span className="bp6-button-text">{i18n.t("detail.getStarted")}</span>
            </a>
          </div>
          <aside className="capability-scheduling-steps">
            <div>
              <Icon icon="cube" />
              <span>
                <strong>{i18n.t("detail.setUpOntology")}</strong>
                <small>{i18n.t("detail.setUpOntologyDescription")}</small>
              </span>
            </div>
            <div>
              <Icon icon="page-layout" />
              <span>
                <strong>{i18n.t("detail.configureWorkshopWidget")}</strong>
                <small>{i18n.t("detail.configureWorkshopWidgetDescription")}</small>
              </span>
            </div>
            <div>
              <Icon icon="lightbulb" />
              <span>
                <strong>{i18n.t("detail.supportDecisionMaking")}</strong>
                <small>{i18n.t("detail.supportDecisionMakingDescription")}</small>
              </span>
            </div>
          </aside>
        </div>
      </section>
    </div>
  );
}
