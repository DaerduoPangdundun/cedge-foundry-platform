import type {
  PlatformAuthNativeDevice,
  PlatformAuthNativeLoginRequest,
  PlatformAuthExternalLoginStartResponse,
  PlatformAuthNativeSsoExchangeRequest,
  PlatformAuthNativeSsoStartRequest,
  PlatformAuthNativeTokenResponse
} from "#shared/identity";
import type {
  PlatformMobilePushRegistrationRequest,
  PlatformMobilePushRegistrationResponse,
  PlatformMobilePushRegistrationsResponse,
  PlatformMobileMutationBatchRequest,
  PlatformMobileMutationBatchResponse,
  PlatformMobileUploadInitiateRequest,
  PlatformMobileUploadResponse,
  PlatformMobileWorkspaceProvisioningResponse
} from "#shared";

export interface PlatformNativeRefreshCredential {
  refreshToken: string;
  refreshExpiresAt: string;
}

/** Implement this with Keychain/Keystore-backed storage, never AsyncStorage. */
export interface PlatformNativeTokenStorage {
  load(): Promise<PlatformNativeRefreshCredential | null>;
  save(credential: PlatformNativeRefreshCredential): Promise<void>;
  clear(): Promise<void>;
}

export interface PlatformNativeAuthOptions {
  baseUrl: string;
  device: PlatformAuthNativeDevice;
  storage: PlatformNativeTokenStorage;
  fetchImpl?: typeof fetch;
  refreshSkewSeconds?: number;
}

export type PlatformNativeLoginCredentials = Omit<PlatformAuthNativeLoginRequest, "device">;

export class PlatformNativeAuthError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: unknown
  ) {
    super(message);
  }
}

export class PlatformNativeAuth {
  private readonly baseUrl: string;
  private readonly device: PlatformAuthNativeDevice;
  private readonly storage: PlatformNativeTokenStorage;
  private readonly fetchImpl: typeof fetch;
  private readonly refreshSkewMilliseconds: number;
  private tokens?: PlatformAuthNativeTokenResponse;
  private refreshInFlight?: Promise<PlatformAuthNativeTokenResponse>;

  constructor(options: PlatformNativeAuthOptions) {
    this.baseUrl = nativeBaseUrl(options.baseUrl);
    this.device = { ...options.device };
    this.storage = options.storage;
    // Wrap the host fetch instead of storing it directly. Browser fetch is a
    // Web IDL function and some runtimes reject calling it with this class as
    // the receiver ("Illegal invocation").
    this.fetchImpl = options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
    this.refreshSkewMilliseconds = Math.max(0, options.refreshSkewSeconds ?? 30) * 1_000;
  }

  current(): PlatformAuthNativeTokenResponse | undefined {
    return this.tokens;
  }

  async login(credentials: PlatformNativeLoginCredentials): Promise<PlatformAuthNativeTokenResponse> {
    const tokens = await this.post("/api/v1/auth/native/login", {
      ...credentials,
      device: this.device
    });
    await this.accept(tokens);
    return tokens;
  }

  async startSso(
    sourceId: string,
    request: Omit<PlatformAuthNativeSsoStartRequest, "device">
  ): Promise<PlatformAuthExternalLoginStartResponse> {
    return this.postJson(`/api/v1/auth/native/sso/${encodeURIComponent(sourceId)}/start`, {
      ...request,
      device: this.device
    }) as Promise<PlatformAuthExternalLoginStartResponse>;
  }

  async exchangeSso(request: PlatformAuthNativeSsoExchangeRequest): Promise<PlatformAuthNativeTokenResponse> {
    const tokens = await this.post("/api/v1/auth/native/sso/exchange", request);
    await this.accept(tokens);
    return tokens;
  }

  async registerPush(
    request: Omit<PlatformMobilePushRegistrationRequest, "deviceId" | "appId">
  ): Promise<PlatformMobilePushRegistrationResponse> {
    if (!this.device.appId) {
      throw new PlatformNativeAuthError("Native device appId is required for push registration", 400, null);
    }
    return this.authorizedJson("/api/v1/mobile/push-registrations", {
      method: "PUT",
      body: JSON.stringify({ ...request, deviceId: this.device.deviceId, appId: this.device.appId })
    }) as Promise<PlatformMobilePushRegistrationResponse>;
  }

  async listPushRegistrations(): Promise<PlatformMobilePushRegistrationsResponse> {
    return this.authorizedJson("/api/v1/mobile/push-registrations") as Promise<PlatformMobilePushRegistrationsResponse>;
  }

  async unregisterPush(
    registrationId: string,
    expectedUpdatedAt: string
  ): Promise<PlatformMobilePushRegistrationResponse> {
    return this.authorizedJson(`/api/v1/mobile/push-registrations/${encodeURIComponent(registrationId)}`, {
      method: "DELETE",
      body: JSON.stringify({ expectedUpdatedAt })
    }) as Promise<PlatformMobilePushRegistrationResponse>;
  }

  async initiateUpload(request: PlatformMobileUploadInitiateRequest): Promise<PlatformMobileUploadResponse> {
    return this.authorizedJson("/api/v1/mobile/uploads", {
      method: "POST",
      body: JSON.stringify(request)
    }) as Promise<PlatformMobileUploadResponse>;
  }

  async uploadChunk(
    uploadId: string,
    index: number,
    content: Uint8Array,
    sha256: string
  ): Promise<PlatformMobileUploadResponse> {
    return this.authorizedJson(`/api/v1/mobile/uploads/${encodeURIComponent(uploadId)}/chunks/${index}`, {
      method: "PUT",
      headers: { "content-type": "application/octet-stream", "x-content-sha256": sha256 },
      body: content as BodyInit
    }) as Promise<PlatformMobileUploadResponse>;
  }

  async uploadStatus(uploadId: string): Promise<PlatformMobileUploadResponse> {
    return this.authorizedJson(`/api/v1/mobile/uploads/${encodeURIComponent(uploadId)}`) as Promise<PlatformMobileUploadResponse>;
  }

  async completeUpload(uploadId: string): Promise<PlatformMobileUploadResponse> {
    return this.authorizedJson(`/api/v1/mobile/uploads/${encodeURIComponent(uploadId)}/complete`, { method: "POST" }) as Promise<PlatformMobileUploadResponse>;
  }

  async cancelUpload(uploadId: string): Promise<PlatformMobileUploadResponse> {
    return this.authorizedJson(`/api/v1/mobile/uploads/${encodeURIComponent(uploadId)}`, { method: "DELETE" }) as Promise<PlatformMobileUploadResponse>;
  }

  async applyMutationBatch(request: PlatformMobileMutationBatchRequest): Promise<PlatformMobileMutationBatchResponse> {
    return this.authorizedJson("/api/v1/mobile/mutation-batches", {
      method: "POST",
      body: JSON.stringify(request)
    }) as Promise<PlatformMobileMutationBatchResponse>;
  }

  async workspaceProvisioningStatus(): Promise<PlatformMobileWorkspaceProvisioningResponse> {
    return this.authorizedJson("/api/v1/mobile/workspace-provisioning") as Promise<PlatformMobileWorkspaceProvisioningResponse>;
  }

  /** Starts or safely resumes the server-configured app entitlement. */
  async provisionWorkspace(): Promise<PlatformMobileWorkspaceProvisioningResponse> {
    return this.authorizedJson("/api/v1/mobile/workspace-provisioning", {
      method: "POST",
      body: "{}"
    }) as Promise<PlatformMobileWorkspaceProvisioningResponse>;
  }

  /**
   * Calls an authenticated platform API with the same refresh-and-retry policy
   * as the built-in mobile endpoints. The path must use the public /api/v1
   * surface so callers cannot accidentally bind a mobile app to a legacy route.
   */
  async requestJson<T>(path: `/api/v1/${string}`, init: RequestInit = {}): Promise<T> {
    return this.authorizedJson(path, init) as Promise<T>;
  }

  /** Suitable for PlatformClient.tokenProvider; refreshes once and deduplicates concurrent callers. */
  async getAccessToken(): Promise<string> {
    if (this.tokens && Date.parse(this.tokens.expiresAt) - this.refreshSkewMilliseconds > Date.now()) {
      return this.tokens.accessToken;
    }
    return (await this.refresh()).accessToken;
  }

  async refresh(): Promise<PlatformAuthNativeTokenResponse> {
    if (this.refreshInFlight) return this.refreshInFlight;
    this.refreshInFlight = this.rotateRefreshToken().finally(() => {
      this.refreshInFlight = undefined;
    });
    return this.refreshInFlight;
  }

  async logout(): Promise<void> {
    try {
      let accessToken = this.tokens?.accessToken;
      if (!accessToken) {
        try {
          accessToken = (await this.refresh()).accessToken;
        } catch {
          // An absent or rejected local refresh credential has no usable server
          // session to revoke through this client. Local cleanup still applies.
        }
      }
      if (accessToken) {
        await this.fetchImpl(`${this.baseUrl}/api/v1/auth/logout`, {
          method: "POST",
          headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" }
        });
      }
    } finally {
      this.tokens = undefined;
      await this.storage.clear();
    }
  }

  private async rotateRefreshToken(): Promise<PlatformAuthNativeTokenResponse> {
    const credential = await this.storage.load();
    if (!credential || Date.parse(credential.refreshExpiresAt) <= Date.now()) {
      await this.storage.clear();
      throw new PlatformNativeAuthError("Native session is not available or has expired", 401, null);
    }
    try {
      const tokens = await this.post("/api/v1/auth/native/refresh", {
        refreshToken: credential.refreshToken,
        deviceId: this.device.deviceId
      });
      await this.accept(tokens);
      return tokens;
    } catch (error) {
      if (error instanceof PlatformNativeAuthError && [401, 403].includes(error.status)) {
        this.tokens = undefined;
        await this.storage.clear();
      }
      throw error;
    }
  }

  private async accept(tokens: PlatformAuthNativeTokenResponse): Promise<void> {
    if (
      tokens.tokenType !== "Bearer"
      || !tokens.accessToken
      || !tokens.refreshToken
      || !Number.isFinite(Date.parse(tokens.expiresAt))
      || !Number.isFinite(Date.parse(tokens.refreshExpiresAt))
    ) {
      throw new PlatformNativeAuthError("Platform returned an invalid native token response", 502, tokens);
    }
    await this.storage.save({
      refreshToken: tokens.refreshToken,
      refreshExpiresAt: tokens.refreshExpiresAt
    });
    this.tokens = tokens;
  }

  private async post(path: string, body: unknown): Promise<PlatformAuthNativeTokenResponse> {
    return this.postJson(path, body) as Promise<PlatformAuthNativeTokenResponse>;
  }

  private async postJson(path: string, body: unknown): Promise<unknown> {
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify(body)
    });
    const text = await response.text();
    const responseBody = parseNativeResponse(text);
    if (!response.ok) {
      throw new PlatformNativeAuthError(
        `${response.status} ${response.statusText}`,
        response.status,
        responseBody
      );
    }
    return responseBody;
  }

  private async authorizedJson(path: string, init: RequestInit = {}, retry = true): Promise<unknown> {
    const accessToken = await this.getAccessToken();
    const headers = new Headers(init.headers);
    headers.set("accept", "application/json");
    headers.set("authorization", `Bearer ${accessToken}`);
    if (init.body !== undefined && !headers.has("content-type")) headers.set("content-type", "application/json");
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, { ...init, headers });
    if (response.status === 401 && retry) {
      this.tokens = undefined;
      await this.refresh();
      return this.authorizedJson(path, init, false);
    }
    const responseBody = parseNativeResponse(await response.text());
    if (!response.ok) {
      throw new PlatformNativeAuthError(`${response.status} ${response.statusText}`, response.status, responseBody);
    }
    return responseBody;
  }
}

function nativeBaseUrl(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("PlatformNativeAuth baseUrl must be an absolute HTTP(S) URL");
  }
  if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error("PlatformNativeAuth baseUrl must be an absolute HTTP(S) URL without credentials, query, or fragment");
  }
  return trimmed;
}

function parseNativeResponse(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
