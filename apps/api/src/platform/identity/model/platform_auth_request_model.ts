import type {
  PlatformAuthEffectiveAccess,
  PlatformAuthNativeDevice,
  PlatformAuthSession,
  PlatformAuthSessionResponse,
  PlatformAuthStatusResponse,
  PlatformAuthUser,
  PlatformPrincipal
} from "#shared/identity";

export interface PlatformAuthRequestContext {
  userAgent?: string;
  ipAddress?: string;
  actor?: PlatformAuthUser;
  credentialSource?: "cookie" | "bearer";
  nativeDevice?: PlatformAuthNativeDevice;
}

export interface PlatformAuthRequestResolution {
  authenticated: boolean;
  user?: PlatformAuthUser;
  principal?: PlatformPrincipal;
  session?: PlatformAuthSession;
  access?: PlatformAuthEffectiveAccess;
  token?: string;
  warning?: string;
}

export type PlatformAuthRouteSession = Omit<PlatformAuthSessionResponse, "auth"> & { auth?: PlatformAuthStatusResponse };

export interface PlatformAuthAuthorization {
  allowed: boolean;
  publicRoute: boolean;
  resolution?: PlatformAuthRequestResolution;
  status?: number;
  body?: unknown;
}
