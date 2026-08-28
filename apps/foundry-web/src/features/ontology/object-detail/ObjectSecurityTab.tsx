import { Button, Callout, Icon, Tag } from "@blueprintjs/core";
import type { ReactNode } from "react";
import { SecurityControl } from "../../../components/common";
import type { I18nApi } from "../../../i18n";
import type { ObjectType } from "../../../shared/types";
import { localizedText } from "../../../shared/localized-text";
import { buildObjectSecurityControls } from "./ObjectTypeDetailModel";

export function ObjectSecurityTab({
  definitionAccess,
  i18n,
  objectType,
  onEditPolicies,
  onTestPolicies
}: {
  definitionAccess?: ReactNode;
  i18n: I18nApi;
  objectType: ObjectType;
  onEditPolicies?: () => void;
  /**
   * The policy evaluator is intentionally injected by the host.  Keeping the
   * action optional prevents rendering a clickable-looking no-op while the
   * runtime evaluator is unavailable.
   */
  onTestPolicies?: () => void;
}) {
  const controls = buildObjectSecurityControls(objectType, i18n);
  const security = objectType.security;
  const projectId = objectType.projectBinding?.projectId ?? objectType.projectId;
  const policies = [
    ...(security?.objectPolicies ?? []).map((policy) => ({ ...policy, kind: i18n.t("detail.objectSecurityPolicy") })),
    ...(security?.propertyPolicies ?? []).map((policy) => ({ ...policy, kind: i18n.t("detail.propertySecurityPolicy") }))
  ];

  return (
    <div className="detail-body object-security-workspace">
      <section className="object-security-boundary object-security-boundary--definition">
        <Callout icon="folder-shared" intent="primary" title={i18n.t("detail.projectDefinitionPermissions")}>
          {projectId
            ? i18n.t("detail.projectDefinitionPermissionsDescription", { projectId })
            : i18n.t("detail.projectDefinitionPermissionsUnbound")}
        </Callout>
        {definitionAccess ? <div className="ontology-definition-access-panel">{definitionAccess}</div> : null}
      </section>
      <section className="object-security-boundary object-security-boundary--data">
        <Callout icon="database" title={i18n.t("detail.objectDataAccessBoundary")}>
          {i18n.t("detail.objectDataAccessBoundaryDescription")}
        </Callout>
        {!security ? (
          <Callout intent="warning" title={i18n.t("detail.securityMetadataUnavailable")}>
            {i18n.t("detail.securityMetadataUnavailableDescription")}
          </Callout>
        ) : null}
        <div className="security-grid">
          {controls.map((control) => (
            <SecurityControl
              key={control.id}
              icon={control.icon}
              label={control.label}
              value={control.value}
              status={control.status}
            />
          ))}
        </div>
        <section className="object-security-policy-card">
          <header>
            <span>
              <Icon icon="shield" />
              <strong>{i18n.t("detail.securityPolicies")}</strong>
            </span>
            <span className="object-security-policy-card__actions">
              {onEditPolicies ? (
                <Button
                  icon="edit"
                  onClick={onEditPolicies}
                  outlined
                  small
                  text={i18n.t("detail.editSecurityPolicies")}
                />
              ) : null}
              {security?.canTestPolicies && onTestPolicies ? (
                <Button
                  icon="lab-test"
                  onClick={onTestPolicies}
                  outlined
                  small
                  text={i18n.t("detail.testSecurityPolicies")}
                />
              ) : null}
            </span>
          </header>
          {policies.length ? (
            <div className="object-security-policy-list">
              {policies.map((policy) => (
                <div key={`${policy.kind}-${policy.id}`}>
                  <span>
                    <strong>{localizedText(policy.label, i18n.locale) ?? policy.id}</strong>
                    <small>{policy.kind}</small>
                  </span>
                  <Tag minimal intent={policy.status === "ready" ? "success" : "warning"}>
                    {i18n.status(policy.status)}
                  </Tag>
                  <small>
                    {policy.propertyIds?.length
                      ? i18n.t("common.properties", { count: i18n.number(policy.propertyIds.length) })
                      : i18n.t("detail.allProperties")}
                  </small>
                </div>
              ))}
            </div>
          ) : (
            <Callout icon="info-sign" title={i18n.t("detail.noSecurityPolicies")}>
              {security
                ? i18n.t("detail.noSecurityPoliciesDescription")
                : i18n.t("detail.securityPolicyStatusUnknown")}
            </Callout>
          )}
        </section>
      </section>
    </div>
  );
}
