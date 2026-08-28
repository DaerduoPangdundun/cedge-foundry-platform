import { Icon, Tag } from "@blueprintjs/core";
import type { PlatformProjectOntologyResourceAccessDecision } from "../../../shared/types";
import { useI18n } from "../../../i18n/context";
import {
  ontologyResourceAccessReasonKey,
  ontologyResourceCapabilityLabelKey
} from "./ontologyAccessPresentation";

export function OntologyResourceAccessDecision({
  decision
}: {
  decision: PlatformProjectOntologyResourceAccessDecision;
}) {
  const i18n = useI18n();
  return (
    <div className={`project-ontology-access-decision ${decision.allowed ? "is-allowed" : "is-denied"}`}>
      <Icon
        icon={decision.allowed ? "tick-circle" : "disable"}
        intent={decision.allowed ? "success" : "danger"}
      />
      <div>
        <strong>{i18n.t(ontologyResourceCapabilityLabelKey(decision.capability))}</strong>
        <span>{i18n.t(ontologyResourceAccessReasonKey(decision.reason))}</span>
      </div>
      <div className="project-ontology-access-decision__factors">
        <Tag intent={decision.projectAllowed ? "success" : "none"} minimal>
          {i18n.t("files.projectAccessFactor")}: {i18n.t(decision.projectAllowed ? "common.yes" : "common.no")}
        </Tag>
        <Tag intent={decision.resourceCapability ? "success" : "none"} minimal>
          {i18n.t("files.resourceCapabilityFactor")}: {i18n.t(decision.resourceCapability ? "common.yes" : "common.no")}
        </Tag>
      </div>
    </div>
  );
}
