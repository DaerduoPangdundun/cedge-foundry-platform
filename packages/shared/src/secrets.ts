export type PlatformSecretScope = "platform" | "user";

export type PlatformSecretPurpose =
  | "aip_model_api_key"
  | "data_connection_credential"
  | "integration_token"
  | string;

export type PlatformSecretStatus = "configured" | "missing";

export interface PlatformSecretRef {
  kind: "platform_secret_ref";
  scope: PlatformSecretScope;
  purpose: PlatformSecretPurpose;
  ref: string;
  label?: string;
  ownerUserId?: string;
  ownerUsername?: string;
  updatedAt?: string;
  updatedBy?: string;
  status?: PlatformSecretStatus;
}

export interface PlatformSecretMetadata extends PlatformSecretRef {
  createdAt: string;
  updatedAt: string;
}

export interface PlatformSecretsResponse {
  ok: true;
  kind: "platform_secrets";
  generatedAt: string;
  secrets: PlatformSecretMetadata[];
}

export interface PlatformSecretActor {
  userId?: string;
  username?: string;
  displayName?: string;
  organizationId?: string;
  spaceId?: string;
  teamId?: string;
  teamIds?: string[];
}
