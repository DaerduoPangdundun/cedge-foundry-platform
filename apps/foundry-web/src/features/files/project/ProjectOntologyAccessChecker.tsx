import { Button, Callout, HTMLSelect, Icon, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type {
  PlatformProjectOntologyAccessDecision,
  PlatformProjectOntologyAccessResponse,
  PlatformProjectOntologyResourceInventoryResponse,
  PlatformProjectPrincipalRecord
} from "../../../shared/types";
import { useI18n } from "../../../i18n/context";
import { projectRoleLabelKey } from "../catalog/filesExplorerCatalog";
import { apiGet } from "../../../shared/api";
import { type ResourceOption } from "./ProjectOntologyResourceAccessManager";
import { OntologyResourceAccessDecision } from "./OntologyResourceAccessDecision";
import {
  ontologyResourceKindLabelKey,
  ontologyResourceOptionLabel,
  projectOntologyAccessReasonKey,
  projectOntologyCapabilityLabelKey
} from "./ontologyAccessPresentation";

type ProjectOntologyAccessCheckerProps = {
  busy: boolean;
  projectId: string;
  notice: string | null;
  principalId: string;
  principals: PlatformProjectPrincipalRecord[];
  result: PlatformProjectOntologyAccessResponse | null;
  onCheck: (resource?: ResourceOption) => void;
  onPrincipalChange: (principalId: string) => void;
};

export function ProjectOntologyAccessChecker({
  busy,
  projectId,
  notice,
  principalId,
  principals,
  result,
  onCheck,
  onPrincipalChange
}: ProjectOntologyAccessCheckerProps) {
  const i18n = useI18n();
  const [resources, setResources] = useState<ResourceOption[]>([]);
  const [selectedResourceKey, setSelectedResourceKey] = useState("");
  const [resourceNotice, setResourceNotice] = useState<string | null>(null);
  const selectedResource = useMemo(
    () => resources.find((resource) => resourceKey(resource) === selectedResourceKey),
    [resources, selectedResourceKey]
  );

  useEffect(() => {
    let current = true;
    setResources([]);
    setSelectedResourceKey("");
    setResourceNotice(null);
    void apiGet<PlatformProjectOntologyResourceInventoryResponse>(
      `/api/projects/${encodeURIComponent(projectId)}/ontology-resource-inventory`
    ).then((inventory) => {
      if (current) setResources(inventory.resources);
    }).catch((error) => {
      if (current) {
        setResources([]);
        setResourceNotice(errorMessage(error, i18n.t("files.ontologyResourceInventoryLoadFailed")));
      }
    });
    return () => { current = false; };
  }, [i18n, projectId]);

  return (
    <div className="project-ontology-access-checker">
      <div>
        <h3>{i18n.t("files.projectOntologyAccessChecker")}</h3>
        <p>{i18n.t("files.projectOntologyAccessCheckerDescription")}</p>
      </div>
      <div className="project-ontology-access-checker__controls">
        <HTMLSelect
          aria-label={i18n.t("files.projectOntologyAccessPrincipal")}
          disabled={busy || !principals.length}
          fill
          value={principalId}
          onChange={(event) => onPrincipalChange(event.currentTarget.value)}
        >
          <option value="">
            {i18n.t(principals.length ? "files.projectOntologyAccessPrincipal" : "files.noProjectOntologyAccessPrincipals")}
          </option>
          {principals.map((principal) => (
            <option key={principal.principalId} value={principal.principalId}>
              {principal.displayName} · {principal.principalId}
            </option>
          ))}
        </HTMLSelect>
        <HTMLSelect
          aria-label={i18n.t("files.ontologyResourceAclResource")}
          disabled={busy}
          fill
          value={selectedResourceKey}
          onChange={(event) => setSelectedResourceKey(event.currentTarget.value)}
        >
          <option value="">{i18n.t("files.projectOntologyAccessProjectScope")}</option>
          {resources.map((resource) => (
            <option key={resourceKey(resource)} value={resourceKey(resource)}>
              {ontologyResourceOptionLabel(resources, resource, (kind) => i18n.t(ontologyResourceKindLabelKey(kind)))}
            </option>
          ))}
        </HTMLSelect>
        <Button
          disabled={busy || !principalId}
          icon="search"
          loading={busy}
          type="button"
          onClick={() => onCheck(selectedResource)}
        >
          {i18n.t("files.projectOntologyAccessCheck")}
        </Button>
      </div>
      {resourceNotice ? <Callout icon="warning-sign" intent="warning">{resourceNotice}</Callout> : null}
      {notice ? <Callout icon="error" intent="danger">{notice}</Callout> : null}
      {result ? (
        <div className="project-ontology-access-checker__result">
          <div className="project-ontology-access-checker__summary">
            <strong>{result.principal.displayName}</strong>
            <span>{result.principal.principalId}</span>
            <Tag minimal>
              {result.projectRole ? i18n.t(projectRoleLabelKey(result.projectRole)) : i18n.t("files.noProjectRole")}
            </Tag>
          </div>
          <div className="project-ontology-access-checker__sources">
            {i18n.t("files.projectOntologyAccessSources")}: {result.matchedMemberPrincipalIds.join(", ") || i18n.t("common.none")}
          </div>
          <div className="project-ontology-access-checker__decisions">
            {result.decisions.map((decision) => (
              <AccessDecision key={decision.capability} decision={decision} />
            ))}
          </div>
          {result.resourceAccess ? (
            <div className="project-ontology-access-checker__resource-result">
              <strong>
                {i18n.t(ontologyResourceKindLabelKey(result.resourceAccess.resourceKind))} · {result.resourceAccess.resourceId}
              </strong>
              <Tag minimal>
                {i18n.t(result.resourceAccess.inheritance === "project"
                  ? "files.ontologyResourceAclInheritProject"
                  : "files.ontologyResourceAclRestricted")}
              </Tag>
              <div className="project-ontology-access-checker__decisions">
                {result.resourceAccess.decisions.map((decision) => (
                  <OntologyResourceAccessDecision decision={decision} key={decision.capability} />
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function resourceKey(resource: ResourceOption): string {
  return `${resource.resourceKind}:${resource.resourceId}`;
}

function AccessDecision({ decision }: { decision: PlatformProjectOntologyAccessDecision }) {
  const i18n = useI18n();
  return (
    <div className={`project-ontology-access-decision ${decision.allowed ? "is-allowed" : "is-denied"}`}>
      <Icon icon={decision.allowed ? "tick-circle" : "disable"} intent={decision.allowed ? "success" : "danger"} />
      <div>
        <strong>{i18n.t(projectOntologyCapabilityLabelKey(decision.capability))}</strong>
        <span>{i18n.t(projectOntologyAccessReasonKey(decision.reason))}</span>
      </div>
      <div className="project-ontology-access-decision__factors">
        <Tag intent={decision.accountPermission ? "success" : "none"} minimal>
          {i18n.t("files.accountPermissionFactor")}: {i18n.t(decision.accountPermission ? "common.yes" : "common.no")}
        </Tag>
        <Tag intent={decision.projectCapability ? "success" : "none"} minimal>
          {i18n.t("files.projectCapabilityFactor")}: {i18n.t(decision.projectCapability ? "common.yes" : "common.no")}
        </Tag>
      </div>
    </div>
  );
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}
