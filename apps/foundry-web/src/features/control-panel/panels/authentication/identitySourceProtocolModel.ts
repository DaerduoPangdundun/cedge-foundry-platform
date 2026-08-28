import type {
  PlatformAuthCreateIdentitySourceRequest,
  PlatformAuthIdentitySource
} from "../../../../shared/types";

export interface IdentitySourceProtocolDraft {
  discoveryUrl: string;
  issuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  jwksUri: string;
  clientId: string;
  clientSecret: string;
  scopes: string;
  groupClaim: string;
  ssoUrl: string;
  entityId: string;
  x509Certificate: string;
  x509CertificateFingerprint: string;
}

export function emptyIdentitySourceProtocolDraft(): IdentitySourceProtocolDraft {
  return {
    discoveryUrl: "",
    issuer: "",
    authorizationEndpoint: "",
    tokenEndpoint: "",
    jwksUri: "",
    clientId: "",
    clientSecret: "",
    scopes: "",
    groupClaim: "",
    ssoUrl: "",
    entityId: "",
    x509Certificate: "",
    x509CertificateFingerprint: ""
  };
}

export function identitySourceProtocolDraftFromSource(
  source: PlatformAuthIdentitySource
): IdentitySourceProtocolDraft {
  return {
    discoveryUrl: source.discoveryUrl ?? "",
    issuer: source.issuer ?? "",
    authorizationEndpoint: source.authorizationEndpoint ?? "",
    tokenEndpoint: source.tokenEndpoint ?? "",
    jwksUri: source.jwksUri ?? "",
    clientId: source.clientId ?? "",
    clientSecret: "",
    scopes: source.scopes?.join(", ") ?? "",
    groupClaim: source.groupClaim ?? "",
    ssoUrl: source.ssoUrl ?? "",
    entityId: source.entityId ?? "",
    x509Certificate: source.x509Certificate ?? "",
    x509CertificateFingerprint: source.x509CertificateFingerprint ?? ""
  };
}

export function identitySourceProtocolRequest(
  type: PlatformAuthIdentitySource["type"],
  draft: IdentitySourceProtocolDraft
): Partial<PlatformAuthCreateIdentitySourceRequest> {
  if (type === "saml") {
    return compactIdentitySourceProtocolRequest({
      ssoUrl: draft.ssoUrl,
      entityId: draft.entityId,
      x509Certificate: draft.x509Certificate,
      x509CertificateFingerprint: draft.x509CertificateFingerprint
    });
  }

  if (type === "oidc" || type === "adfs") {
    return compactIdentitySourceProtocolRequest({
      discoveryUrl: draft.discoveryUrl,
      issuer: draft.issuer,
      authorizationEndpoint: draft.authorizationEndpoint,
      tokenEndpoint: draft.tokenEndpoint,
      jwksUri: draft.jwksUri,
      clientId: draft.clientId,
      clientSecret: draft.clientSecret,
      scopes: authorizationListValues(draft.scopes),
      groupClaim: draft.groupClaim
    });
  }

  return {};
}

function compactIdentitySourceProtocolRequest(
  value: Partial<PlatformAuthCreateIdentitySourceRequest>
): Partial<PlatformAuthCreateIdentitySourceRequest> {
  return Object.fromEntries(Object.entries(value)
    .map(([key, entry]) => [key, typeof entry === "string" ? entry.trim() : entry])
    .filter(([, entry]) => {
      if (Array.isArray(entry)) return entry.length > 0;
      return entry !== "" && entry !== undefined;
    })) as Partial<PlatformAuthCreateIdentitySourceRequest>;
}

function authorizationListValues(value: string): string[] {
  return Array.from(new Set(value
    .split(/[\n,]+/g)
    .map((item) => item.trim())
    .filter(Boolean)));
}
