import { Button, Callout, Checkbox, HTMLSelect } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import {
  PLATFORM_PROJECT_ONTOLOGY_RESOURCE_CAPABILITIES,
  type PlatformProjectOntologyResourceCapability
} from "#shared/projects";
import { useI18n } from "../../../i18n/context";
import { apiGet, apiPut } from "../../../shared/api";
import { localizedText } from "../../../shared/localized-text";
import "../../../styles/vendor/blueprint-deferred-forms.scss";
import "./ProjectOntologyResourceAccessManager.css";
import type {
  ActionTypeRegistryResponse,
  OntologyRegistryResponse,
  PlatformProjectOntologyAccessResponse,
  PlatformProjectOntologyResourceInventoryResponse,
  PlatformProjectOntologyResourceAccessPolicy,
  PlatformProjectOntologyResourceAccessResponse,
  PlatformProjectOntologyResourceKind,
  PlatformProjectPrincipalDirectoryResponse,
  PlatformProjectPrincipalRecord
} from "../../../shared/types";
import { OntologyResourceAccessDecision } from "./OntologyResourceAccessDecision";
import {
  ontologyResourceCapabilityLabelKey,
  ontologyResourceKindLabelKey,
  ontologyResourceOptionLabel
} from "./ontologyAccessPresentation";

export type ResourceOption = {
  resourceKind: PlatformProjectOntologyResourceKind;
  resourceId: string;
  label: string;
};

type ProjectOntologyResourceAccessManagerProps = {
  projectId: string;
  principals?: PlatformProjectPrincipalRecord[];
  resourceKind?: PlatformProjectOntologyResourceKind;
  resourceId?: string;
  resourceLabel?: string;
};

export function ProjectOntologyResourceAccessManager({
  projectId,
  principals,
  resourceKind,
  resourceId,
  resourceLabel
}: ProjectOntologyResourceAccessManagerProps) {
  const i18n = useI18n();
  const [resources, setResources] = useState<ResourceOption[]>([]);
  const [directoryPrincipals, setDirectoryPrincipals] = useState<PlatformProjectPrincipalRecord[]>([]);
  const [selectedKey, setSelectedKey] = useState("");
  const [policy, setPolicy] = useState<PlatformProjectOntologyResourceAccessPolicy | null>(null);
  const [projectUpdatedAt, setProjectUpdatedAt] = useState<string>();
  const [policyRevision, setPolicyRevision] = useState<number | null>(null);
  const [principalId, setPrincipalId] = useState("");
  const [effective, setEffective] = useState<PlatformProjectOntologyAccessResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const selected = useMemo(
    () => resources.find((resource) => resourceKey(resource) === selectedKey) ?? null,
    [resources, selectedKey]
  );
  const visiblePrincipals = principals ?? directoryPrincipals;
  const fixedResource = Boolean(resourceKind && resourceId);
  const availableGrantPrincipals = visiblePrincipals.filter((principal) =>
    principal.status === "active"
    && !policy?.grants.some((grant) => grant.principalId.toLowerCase() === principal.principalId.toLowerCase())
  );
  const userPrincipals = visiblePrincipals.filter((principal) => principal.principalType === "user" && principal.status === "active");

  useEffect(() => {
    let current = true;
    setResources([]);
    setSelectedKey("");
    setPolicy(null);
    setNotice(null);
    setDirectoryPrincipals([]);
    if (resourceKind && resourceId) {
      const next = [{ resourceKind, resourceId, label: resourceLabel ?? resourceId }];
      setResources(next);
      setSelectedKey(resourceKey(next[0]!));
      return () => { current = false; };
    }
    void apiGet<PlatformProjectOntologyResourceInventoryResponse>(
      `/api/projects/${encodeURIComponent(projectId)}/ontology-resource-inventory`
    )
      .then((inventory) => {
        if (!current) return;
        const next = [...inventory.resources];
        setResources(next);
        setSelectedKey(next[0] ? resourceKey(next[0]) : "");
      })
      .catch((error) => current && setNotice(errorMessage(error, i18n.t("files.ontologyResourceAclLoadFailed"))));
    return () => { current = false; };
  }, [i18n, projectId, resourceId, resourceKind, resourceLabel]);

  useEffect(() => {
    if (!selected) return;
    let current = true;
    setBusy(true);
    setNotice(null);
    setEffective(null);
    void apiGet<PlatformProjectOntologyResourceAccessResponse>(policyPath(projectId, selected))
      .then((response) => {
        if (!current) return;
        setPolicy(response.policy);
        setProjectUpdatedAt(response.projectUpdatedAt);
        setPolicyRevision(response.policyRevision);
      })
      .catch((error) => current && setNotice(errorMessage(error, i18n.t("files.ontologyResourceAclLoadFailed"))))
      .finally(() => current && setBusy(false));
    return () => { current = false; };
  }, [i18n, projectId, selected]);

  useEffect(() => {
    if (principals || !policy) return;
    let current = true;
    const query = new URLSearchParams({ projectId, limit: "500", status: "active" });
    void apiGet<PlatformProjectPrincipalDirectoryResponse>(`/api/projects/principals?${query}`)
      .then((response) => current && setDirectoryPrincipals(response.items))
      .catch((error) => current && setNotice(errorMessage(error, i18n.t("files.projectPrincipalDirectoryLoadFailed"))));
    return () => { current = false; };
  }, [i18n, policy?.resourceId, principals, projectId]);

  async function savePolicy() {
    if (!selected || !policy) return;
    setBusy(true);
    setNotice(null);
    try {
      const response = await apiPut<PlatformProjectOntologyResourceAccessResponse>(
        policyPath(projectId, selected),
        {
          inheritance: policy.inheritance,
          grants: policy.inheritance === "restricted" ? policy.grants : [],
          expectedPolicyRevision: policyRevision,
          expectedProjectUpdatedAt: projectUpdatedAt
        }
      );
      setPolicy(response.policy);
      setProjectUpdatedAt(response.projectUpdatedAt);
      setPolicyRevision(response.policyRevision);
      setNotice(i18n.t("files.ontologyResourceAclSaved"));
    } catch (error) {
      setNotice(errorMessage(error, i18n.t("files.ontologyResourceAclSaveFailed")));
    } finally {
      setBusy(false);
    }
  }

  async function checkEffectiveAccess() {
    if (!selected || !principalId) return;
    setBusy(true);
    setNotice(null);
    try {
      const query = new URLSearchParams({
        resourceKind: selected.resourceKind,
        resourceId: selected.resourceId
      });
      setEffective(await apiGet<PlatformProjectOntologyAccessResponse>(
        `/api/projects/${encodeURIComponent(projectId)}/ontology-access/${encodeURIComponent(principalId)}?${query}`
      ));
    } catch (error) {
      setEffective(null);
      setNotice(errorMessage(error, i18n.t("files.projectOntologyAccessCheckFailed")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="project-ontology-resource-acl">
      <div>
        <h3>{i18n.t("files.ontologyResourceAclTitle")}</h3>
        <p>{i18n.t("files.ontologyResourceAclDescription")}</p>
      </div>
      {!fixedResource ? <HTMLSelect
        aria-label={i18n.t("files.ontologyResourceAclResource")}
        disabled={busy || !resources.length}
        fill
        value={selectedKey}
        onChange={(event) => setSelectedKey(event.currentTarget.value)}
      >
        {!resources.length ? <option value="">{i18n.t("files.ontologyResourceAclNoResources")}</option> : null}
        {resources.map((resource) => (
          <option key={resourceKey(resource)} value={resourceKey(resource)}>
            {ontologyResourceOptionLabel(resources, resource, (kind) => i18n.t(ontologyResourceKindLabelKey(kind)))}
          </option>
        ))}
      </HTMLSelect> : null}
      {policy ? (
        <>
          <div className="project-ontology-resource-acl__mode">
            <strong>{i18n.t("files.ontologyResourceAclInheritance")}</strong>
            <HTMLSelect
              disabled={busy}
              value={policy.inheritance}
              onChange={(event) => setPolicy({
                ...policy,
                inheritance: event.currentTarget.value as "project" | "restricted"
              })}
            >
              <option value="project">{i18n.t("files.ontologyResourceAclInheritProject")}</option>
              <option value="restricted">{i18n.t("files.ontologyResourceAclRestricted")}</option>
            </HTMLSelect>
          </div>
          {policy.inheritance === "restricted" ? (
            <div className="project-ontology-resource-acl__grants">
              {policy.grants.map((grant) => (
                <div className="project-ontology-resource-acl__grant" key={grant.principalId}>
                  <div>
                    <strong>{principalLabel(visiblePrincipals, grant.principalId)}</strong>
                    <small>{grant.principalId}</small>
                  </div>
                  <div className="project-ontology-resource-acl__capabilities">
                    {PLATFORM_PROJECT_ONTOLOGY_RESOURCE_CAPABILITIES.map((capability) => (
                      <Checkbox
                        checked={grant.capabilities.includes(capability)}
                        disabled={busy || capability === "view" && grant.capabilities.some((item) => item !== "view")}
                        key={capability}
                        label={i18n.t(ontologyResourceCapabilityLabelKey(capability))}
                        onChange={() => setPolicy(toggleGrantCapability(policy, grant.principalId, capability))}
                      />
                    ))}
                  </div>
                  <Button
                    aria-label={i18n.t("files.ontologyResourceAclRemoveGrant")}
                    disabled={busy}
                    icon="trash"
                    minimal
                    onClick={() => setPolicy({
                      ...policy,
                      grants: policy.grants.filter((candidate) => candidate.principalId !== grant.principalId)
                    })}
                  />
                </div>
              ))}
              <HTMLSelect
                aria-label={i18n.t("files.ontologyResourceAclAddPrincipal")}
                disabled={busy || !availableGrantPrincipals.length}
                fill
                value=""
                onChange={(event) => {
                  if (event.currentTarget.value) setPolicy(addGrant(policy, event.currentTarget.value));
                }}
              >
                <option value="">{i18n.t("files.ontologyResourceAclAddPrincipal")}</option>
                {availableGrantPrincipals.map((principal) => (
                  <option key={principal.principalId} value={principal.principalId}>
                    {principal.displayName} · {i18n.t(principal.principalType === "group"
                      ? "files.projectPrincipalType.group"
                      : "files.projectPrincipalType.user")}
                  </option>
                ))}
              </HTMLSelect>
            </div>
          ) : (
            <Callout icon="inheritance">{i18n.t("files.ontologyResourceAclInheritanceNotice")}</Callout>
          )}
          <Button
            className="project-ontology-resource-acl__save"
            disabled={busy}
            icon="floppy-disk"
            intent="primary"
            loading={busy}
            onClick={() => void savePolicy()}
          >
            {i18n.t("common.save")}
          </Button>
          <div className="project-ontology-resource-acl__effective">
            <HTMLSelect
              aria-label={i18n.t("files.projectOntologyAccessPrincipal")}
              disabled={busy || !userPrincipals.length}
              fill
              value={principalId}
              onChange={(event) => { setPrincipalId(event.currentTarget.value); setEffective(null); }}
            >
              <option value="">{i18n.t("files.projectOntologyAccessPrincipal")}</option>
              {userPrincipals.map((principal) => (
                <option key={principal.principalId} value={principal.principalId}>{principal.displayName}</option>
              ))}
            </HTMLSelect>
            <Button disabled={busy || !principalId} icon="search" onClick={() => void checkEffectiveAccess()}>
              {i18n.t("files.projectOntologyAccessCheck")}
            </Button>
          </div>
          {effective?.resourceAccess ? (
            <div className="project-ontology-resource-acl__decisions project-ontology-access-checker__decisions">
              {effective.resourceAccess.decisions.map((decision) => (
                <OntologyResourceAccessDecision decision={decision} key={decision.capability} />
              ))}
            </div>
          ) : null}
        </>
      ) : null}
      {notice ? <Callout icon="info-sign">{notice}</Callout> : null}
    </div>
  );
}

export function ontologyResourceOptions(
  registry: OntologyRegistryResponse,
  locale = "en-US",
  actionRegistry?: ActionTypeRegistryResponse | null
): ResourceOption[] {
  const label = (value: Parameters<typeof localizedText>[0], fallback: string) => localizedText(value, locale) ?? fallback;
  return [
    ...registry.objectTypes.map((objectType) => ({
      resourceKind: "object_type" as const,
      resourceId: objectType.id,
      label: objectType.name ?? label(objectType.label, objectType.id)
    })),
    ...registry.links.map((link) => ({
      resourceKind: "link_type" as const,
      resourceId: link.id,
      label: link.name ?? label(link.label, link.id)
    })),
    ...registry.dataSources.map((resource) => ({
      resourceKind: "data_source" as const,
      resourceId: resource.id,
      label: label(resource.label, resource.id)
    })),
    ...registry.sourceMappings.map((resource) => ({
      resourceKind: "source_mapping" as const,
      resourceId: resource.id,
      label: label(resource.label, resource.id)
    })),
    ...registry.queryPatterns.map((resource) => ({
      resourceKind: "query_pattern" as const,
      resourceId: resource.id,
      label: label(resource.label, resource.id)
    })),
    ...(registry.sharedProperties ?? []).map((resource) => ({
      resourceKind: "shared_property" as const,
      resourceId: resource.id,
      label: label(resource.label, resource.id)
    })),
    ...(registry.groups ?? []).map((resource) => ({
      resourceKind: "group" as const,
      resourceId: resource.id,
      label: label(resource.label, resource.id)
    })),
    ...(registry.interfaces ?? []).map((resource) => ({
      resourceKind: "interface" as const,
      resourceId: resource.id,
      label: label(resource.label, resource.id)
    })),
    ...(registry.valueTypes ?? []).map((resource) => ({
      resourceKind: "value_type" as const,
      resourceId: resource.id,
      label: label(resource.label, resource.id)
    })),
    ...(registry.ontologyCodeRepositories ?? []).map((resource) => ({
      resourceKind: "ontology_code_repository" as const,
      resourceId: resource.id,
      label: label(resource.label, resource.id)
    })),
    ...(actionRegistry?.actionTypes ?? []).map((resource) => ({
      resourceKind: "action_type" as const,
      resourceId: resource.id,
      label: resource.title || resource.id
    }))
  ].sort((left, right) => left.label.localeCompare(right.label));
}

export function toggleGrantCapability(
  policy: PlatformProjectOntologyResourceAccessPolicy,
  principalId: string,
  capability: PlatformProjectOntologyResourceCapability
): PlatformProjectOntologyResourceAccessPolicy {
  return {
    ...policy,
    grants: policy.grants.map((grant) => {
      if (grant.principalId !== principalId) return grant;
      const selected = grant.capabilities.includes(capability);
      let capabilities = selected
        ? grant.capabilities.filter((candidate) => candidate !== capability)
        : [...grant.capabilities, capability];
      if (capabilities.some((candidate) => candidate !== "view") && !capabilities.includes("view")) {
        capabilities = ["view", ...capabilities];
      }
      return { ...grant, capabilities };
    })
  };
}

function addGrant(
  policy: PlatformProjectOntologyResourceAccessPolicy,
  principalId: string
): PlatformProjectOntologyResourceAccessPolicy {
  return { ...policy, grants: [...policy.grants, { principalId, capabilities: ["view"] }] };
}

function resourceKey(resource: Pick<ResourceOption, "resourceKind" | "resourceId">): string {
  return `${resource.resourceKind}:${resource.resourceId}`;
}

function policyPath(projectId: string, resource: ResourceOption): string {
  return `/api/projects/${encodeURIComponent(projectId)}/ontology-resources/`
    + `${encodeURIComponent(resource.resourceKind)}/${encodeURIComponent(resource.resourceId)}/access-policy`;
}

function principalLabel(principals: PlatformProjectPrincipalRecord[], principalId: string): string {
  return principals.find((principal) => principal.principalId === principalId)?.displayName ?? principalId;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}
