import { Callout, FormGroup, InputGroup, TextArea } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";
import type { PlatformAuthIdentitySource } from "../../../../shared/types";
import type { IdentitySourceProtocolDraft } from "./identitySourceProtocolModel";

export function IdentitySourceProtocolFields({
  disabled,
  secretPlaceholder,
  sourceType,
  value,
  onChange
}: {
  disabled: boolean;
  secretPlaceholder?: string;
  sourceType: PlatformAuthIdentitySource["type"];
  value: IdentitySourceProtocolDraft;
  onChange: (patch: Partial<IdentitySourceProtocolDraft>) => void;
}) {
  const i18n = useI18n();

  if (sourceType === "internal") return null;

  if (sourceType === "saml") {
    return (
      <>
        <Callout className="control-panel-service-form-wide" icon="diagram-tree" title={i18n.t("controlPanel.authentication.protocolSamlTitle")}>
          {i18n.t("controlPanel.authentication.protocolSamlDescription")}
        </Callout>
        <FormGroup label={i18n.t("controlPanel.authentication.ssoUrl")}>
          <InputGroup
            disabled={disabled}
            placeholder="https://idp.example.com/saml/sso"
            value={value.ssoUrl}
            onChange={(event) => onChange({ ssoUrl: event.currentTarget.value })}
          />
        </FormGroup>
        <FormGroup label={i18n.t("controlPanel.authentication.entityId")}>
          <InputGroup
            disabled={disabled}
            placeholder="https://idp.example.com/entity"
            value={value.entityId}
            onChange={(event) => onChange({ entityId: event.currentTarget.value })}
          />
        </FormGroup>
        <FormGroup className="control-panel-service-form-wide" label={i18n.t("controlPanel.authentication.x509Certificate")}>
          <TextArea
            disabled={disabled}
            fill
            placeholder="-----BEGIN CERTIFICATE-----"
            rows={6}
            value={value.x509Certificate}
            onChange={(event) => onChange({ x509Certificate: event.currentTarget.value })}
          />
        </FormGroup>
        <FormGroup className="control-panel-service-form-wide" label={i18n.t("controlPanel.authentication.x509CertificateFingerprint")}>
          <InputGroup
            disabled={disabled}
            placeholder="SHA256:..."
            value={value.x509CertificateFingerprint}
            onChange={(event) => onChange({ x509CertificateFingerprint: event.currentTarget.value })}
          />
        </FormGroup>
      </>
    );
  }

  return (
    <>
      <Callout className="control-panel-service-form-wide" icon="globe-network" title={i18n.t("controlPanel.authentication.protocolOidcTitle")}>
        {i18n.t("controlPanel.authentication.protocolOidcDescription")}
      </Callout>
      <FormGroup className="control-panel-service-form-wide" label={i18n.t("controlPanel.authentication.discoveryUrl")}>
        <InputGroup
          disabled={disabled}
          placeholder="https://idp.example.com/.well-known/openid-configuration"
          value={value.discoveryUrl}
          onChange={(event) => onChange({ discoveryUrl: event.currentTarget.value })}
        />
      </FormGroup>
      <FormGroup label={i18n.t("controlPanel.authentication.issuer")}>
        <InputGroup disabled={disabled} value={value.issuer} onChange={(event) => onChange({ issuer: event.currentTarget.value })} />
      </FormGroup>
      <FormGroup label={i18n.t("controlPanel.authentication.clientId")}>
        <InputGroup disabled={disabled} value={value.clientId} onChange={(event) => onChange({ clientId: event.currentTarget.value })} />
      </FormGroup>
      <FormGroup label={i18n.t("controlPanel.authentication.authorizationEndpoint")}>
        <InputGroup disabled={disabled} value={value.authorizationEndpoint} onChange={(event) => onChange({ authorizationEndpoint: event.currentTarget.value })} />
      </FormGroup>
      <FormGroup label={i18n.t("controlPanel.authentication.tokenEndpoint")}>
        <InputGroup disabled={disabled} value={value.tokenEndpoint} onChange={(event) => onChange({ tokenEndpoint: event.currentTarget.value })} />
      </FormGroup>
      <FormGroup label={i18n.t("controlPanel.authentication.jwksUri")}>
        <InputGroup disabled={disabled} value={value.jwksUri} onChange={(event) => onChange({ jwksUri: event.currentTarget.value })} />
      </FormGroup>
      <FormGroup label={i18n.t("controlPanel.authentication.scopes")}>
        <InputGroup disabled={disabled} placeholder="openid, profile, email" value={value.scopes} onChange={(event) => onChange({ scopes: event.currentTarget.value })} />
      </FormGroup>
      <FormGroup label={i18n.t("controlPanel.authentication.groupClaim")}>
        <InputGroup disabled={disabled} placeholder="groups" value={value.groupClaim} onChange={(event) => onChange({ groupClaim: event.currentTarget.value })} />
      </FormGroup>
      <FormGroup className="control-panel-service-form-wide" label={i18n.t("controlPanel.authentication.clientSecret")}>
        <InputGroup
          disabled={disabled}
          placeholder={secretPlaceholder}
          type="password"
          value={value.clientSecret}
          onChange={(event) => onChange({ clientSecret: event.currentTarget.value })}
        />
      </FormGroup>
    </>
  );
}
