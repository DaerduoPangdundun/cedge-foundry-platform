import type {
  PlatformAccountUsageHeartbeatRequest,
  PlatformAccountUsageHeartbeatResponse,
  PlatformAccountUsageSummary,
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

class NativeSessionChangedError extends PlatformNativeAuthError {
  constructor() {
    super("Native session changed", 401, null);
  }
}

interface NativeSessionState {
  open: boolean;
  tokens?: PlatformAuthNativeTokenResponse;
  refresh?: { response: Promise<PlatformAuthNativeTokenResponse>; accepted: Promise<PlatformAuthNativeTokenResponse> };
  logout?: Promise<void>;
}

export class PlatformNativeAuth {
  private readonly baseUrl: string;
  private readonly device: PlatformAuthNativeDevice;
  private readonly storage: PlatformNativeTokenStorage;
  private readonly fetchImpl: typeof fetch;
  private readonly refreshSkewMilliseconds: number;
  private session: NativeSessionState = { open: true };
  private signInAttempt?: object;
  private credentialWrites: Promise<void> = Promise.resolve();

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
    return this.session.tokens;
  }

  async login(credentials: PlatformNativeLoginCredentials): Promise<PlatformAuthNativeTokenResponse> {
    return this.establishSession("/api/auth/native/login", {
      ...credentials,
      device: this.device
    });
  }

  async startSso(
    sourceId: string,
    request: Omit<PlatformAuthNativeSsoStartRequest, "device">
  ): Promise<PlatformAuthExternalLoginStartResponse> {
    return this.postJson(`/api/auth/native/sso/${encodeURIComponent(sourceId)}/start`, {
      ...request,
      device: this.device
    }) as Promise<PlatformAuthExternalLoginStartResponse>;
  }

  async exchangeSso(request: PlatformAuthNativeSsoExchangeRequest): Promise<PlatformAuthNativeTokenResponse> {
    return this.establishSession("/api/auth/native/sso/exchange", request);
  }

  /** Continue a stream while the user interacts in the foreground, and start a new stream after a pause. */
  recordAccountActivity(request: PlatformAccountUsageHeartbeatRequest, signal?: AbortSignal): Promise<PlatformAccountUsageHeartbeatResponse> {
    return this.authorizedJson("/api/auth/me/usage/heartbeat", {
      method: "POST", body: JSON.stringify(request), signal
    }) as Promise<PlatformAccountUsageHeartbeatResponse>;
  }

  accountUsage(month?: string): Promise<PlatformAccountUsageSummary> {
    const query = month === undefined ? "" : `?month=${encodeURIComponent(month)}`;
    return this.authorizedJson(`/api/auth/me/usage${query}`) as Promise<PlatformAccountUsageSummary>;
  }

  async registerPush(
    request: Omit<PlatformMobilePushRegistrationRequest, "deviceId" | "appId">
  ): Promise<PlatformMobilePushRegistrationResponse> {
    if (!this.device.appId) {
      throw new PlatformNativeAuthError("Native device appId is required for push registration", 400, null);
    }
    return this.authorizedJson("/api/mobile/push-registrations", {
      method: "PUT",
      body: JSON.stringify({ ...request, deviceId: this.device.deviceId, appId: this.device.appId })
    }) as Promise<PlatformMobilePushRegistrationResponse>;
  }

  async listPushRegistrations(): Promise<PlatformMobilePushRegistrationsResponse> {
    return this.authorizedJson("/api/mobile/push-registrations") as Promise<PlatformMobilePushRegistrationsResponse>;
  }

  async unregisterPush(
    registrationId: string,
    expectedUpdatedAt: string
  ): Promise<PlatformMobilePushRegistrationResponse> {
    return this.authorizedJson(`/api/mobile/push-registrations/${encodeURIComponent(registrationId)}`, {
      method: "DELETE",
      body: JSON.stringify({ expectedUpdatedAt })
    }) as Promise<PlatformMobilePushRegistrationResponse>;
  }

  async initiateUpload(request: PlatformMobileUploadInitiateRequest): Promise<PlatformMobileUploadResponse> {
    return this.authorizedJson("/api/mobile/uploads", {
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
    return this.authorizedJson(`/api/mobile/uploads/${encodeURIComponent(uploadId)}/chunks/${index}`, {
      method: "PUT",
      headers: { "content-type": "application/octet-stream", "x-content-sha256": sha256 },
      body: content as BodyInit
    }) as Promise<PlatformMobileUploadResponse>;
  }

  async uploadStatus(uploadId: string): Promise<PlatformMobileUploadResponse> {
    return this.authorizedJson(`/api/mobile/uploads/${encodeURIComponent(uploadId)}`) as Promise<PlatformMobileUploadResponse>;
  }

  async completeUpload(uploadId: string): Promise<PlatformMobileUploadResponse> {
    return this.authorizedJson(`/api/mobile/uploads/${encodeURIComponent(uploadId)}/complete`, { method: "POST" }) as Promise<PlatformMobileUploadResponse>;
  }

  async cancelUpload(uploadId: string): Promise<PlatformMobileUploadResponse> {
    return this.authorizedJson(`/api/mobile/uploads/${encodeURIComponent(uploadId)}`, { method: "DELETE" }) as Promise<PlatformMobileUploadResponse>;
  }

  async applyMutationBatch(request: PlatformMobileMutationBatchRequest): Promise<PlatformMobileMutationBatchResponse> {
    return this.authorizedJson("/api/mobile/mutation-batches", {
      method: "POST",
      body: JSON.stringify(request)
    }) as Promise<PlatformMobileMutationBatchResponse>;
  }

  async workspaceProvisioningStatus(): Promise<PlatformMobileWorkspaceProvisioningResponse> {
    return this.authorizedJson("/api/mobile/workspace-provisioning") as Promise<PlatformMobileWorkspaceProvisioningResponse>;
  }

  /** Starts or safely resumes the server-configured app entitlement. */
  async provisionWorkspace(): Promise<PlatformMobileWorkspaceProvisioningResponse> {
    return this.authorizedJson("/api/mobile/workspace-provisioning", {
      method: "POST",
      body: "{}"
    }) as Promise<PlatformMobileWorkspaceProvisioningResponse>;
  }

  /**
   * Calls an authenticated platform API with the same refresh-and-retry policy
   * as the built-in mobile endpoints. The path must use the public /api
   * surface so callers cannot accidentally bind a mobile app to a legacy route.
   */
  async requestJson<T>(path: `/api/${string}`, init: RequestInit = {}): Promise<T> {
    return this.authorizedJson(path, init) as Promise<T>;
  }

  /** Suitable for PlatformClient.tokenProvider; refreshes once and deduplicates concurrent callers. */
  async getAccessToken(): Promise<string> {
    const session = this.session;
    this.ensureCurrentSession(session);
    if (session.tokens && Date.parse(session.tokens.expiresAt) - this.refreshSkewMilliseconds > Date.now()) {
      return session.tokens.accessToken;
    }
    const tokens = await this.refresh();
    this.ensureCurrentSession(session);
    return tokens.accessToken;
  }

  async refresh(): Promise<PlatformAuthNativeTokenResponse> {
    const session = this.session;
    this.ensureCurrentSession(session);
    if (session.refresh) return session.refresh.accepted;
    const response = this.refreshCurrentCredential(session);
    const accepted = this.acceptRefresh(session, response).finally(() => {
      session.refresh = undefined;
    });
    session.refresh = { response, accepted };
    return accepted;
  }

  async logout(): Promise<void> {
    const previous = this.session;
    this.signInAttempt = undefined;
    if (previous.logout) return previous.logout;
    const closing: NativeSessionState = { open: false };
    this.session = closing;
    const bearer = previous.tokens && Date.parse(previous.tokens.expiresAt) > Date.now()
      ? previous.tokens.accessToken : undefined;
    const pending = previous.refresh?.response;
    const cleared = this.writeCredential(async () => {
      try {
        // Capture only the retiring credential before clearing it, in write order.
        return bearer ? null : await this.storage.load();
      } finally {
        await this.storage.clear();
      }
    });
    const revoked = this.revokeOnLogout(bearer, pending, cleared);
    const logout = Promise.allSettled([cleared, revoked]).then(([local, remote]) => {
      if (local.status === "rejected") throw local.reason;
      if (remote.status === "rejected") throw remote.reason;
    }).finally(() => {
      closing.logout = undefined;
    });
    closing.logout = logout;
    return logout;
  }

  private async revokeOnLogout(
    bearer: string | undefined,
    pending: Promise<PlatformAuthNativeTokenResponse> | undefined,
    savedBeforeLogout: Promise<PlatformNativeRefreshCredential | null>
  ): Promise<void> {
    let accessToken = bearer;
    if (!accessToken) {
      try {
        let rotated: PlatformAuthNativeTokenResponse | undefined;
        if (pending) {
          try {
            rotated = await pending;
          } catch (error) {
            // A refresh fenced before dispatch leaves the captured credential usable.
            if (!(error instanceof NativeSessionChangedError)) throw error;
          }
        }
        if (!rotated) {
          const saved = await savedBeforeLogout;
          if (saved && Date.parse(saved.refreshExpiresAt) > Date.now()) {
            rotated = await this.rotateCredential(saved);
          }
        }
        accessToken = rotated?.accessToken;
      } catch {
        // Local logout also applies when a usable server credential cannot be recovered.
      }
    }
    if (accessToken) {
      await this.fetchImpl(`${this.baseUrl}/api/auth/logout`, {
        method: "POST",
        headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" }
      });
    }
  }

  private async refreshCurrentCredential(session: NativeSessionState): Promise<PlatformAuthNativeTokenResponse> {
    const credential = await this.storage.load();
    this.ensureCurrentSession(session);
    if (!credential || !(Date.parse(credential.refreshExpiresAt) > Date.now())) {
      throw new PlatformNativeAuthError("Native session is not available or has expired", 401, null);
    }
    return this.rotateCredential(credential);
  }

  private rotateCredential(credential: PlatformNativeRefreshCredential): Promise<PlatformAuthNativeTokenResponse> {
    return this.post("/api/auth/native/refresh", {
      refreshToken: credential.refreshToken,
      deviceId: this.device.deviceId
    });
  }

  private async acceptRefresh(
    session: NativeSessionState, response: Promise<PlatformAuthNativeTokenResponse>
  ): Promise<PlatformAuthNativeTokenResponse> {
    try {
      const tokens = await response;
      await this.writeCredential(async () => {
        this.ensureCurrentSession(session);
        await this.saveRefreshCredential(tokens);
        this.ensureCurrentSession(session);
        session.tokens = tokens;
      });
      this.ensureCurrentSession(session);
      return tokens;
    } catch (error) {
      if (this.session === session && error instanceof PlatformNativeAuthError && [401, 403].includes(error.status)) {
        session.tokens = undefined;
        await this.writeCredential(async () => {
          if (this.session === session) await this.storage.clear();
        });
      }
      throw error;
    }
  }

  private async establishSession(path: string, body: unknown): Promise<PlatformAuthNativeTokenResponse> {
    const attempt = {};
    this.signInAttempt = attempt;
    const tokens = await this.post(path, body);
    return this.writeCredential(async () => {
      if (this.signInAttempt !== attempt) throw new NativeSessionChangedError();
      const session: NativeSessionState = { open: false };
      this.session = session;
      await this.saveRefreshCredential(tokens);
      if (this.session !== session || this.signInAttempt !== attempt) {
        if (this.session === session) await this.storage.clear();
        throw new NativeSessionChangedError();
      }
      session.tokens = tokens;
      session.open = true;
      return tokens;
    });
  }

  private ensureCurrentSession(session: NativeSessionState): void {
    if (this.session !== session || !session.open) throw new NativeSessionChangedError();
  }

  private writeCredential<T>(write: () => Promise<T>): Promise<T> {
    const operation = this.credentialWrites.then(write);
    this.credentialWrites = operation.then(() => undefined, () => undefined);
    return operation;
  }

  private saveRefreshCredential(tokens: PlatformAuthNativeTokenResponse): Promise<void> {
    return this.storage.save({
      refreshToken: tokens.refreshToken,
      refreshExpiresAt: tokens.refreshExpiresAt
    });
  }

  private async post(path: string, body: unknown): Promise<PlatformAuthNativeTokenResponse> {
    const tokens = await this.postJson(path, body) as PlatformAuthNativeTokenResponse;
    if (
      tokens?.tokenType !== "Bearer"
      || !tokens.accessToken
      || !tokens.refreshToken
      || !Number.isFinite(Date.parse(tokens.expiresAt))
      || !Number.isFinite(Date.parse(tokens.refreshExpiresAt))
    ) {
      throw new PlatformNativeAuthError("Platform returned an invalid native token response", 502, tokens);
    }
    return tokens;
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

  private async authorizedJson(path: string, init: RequestInit = {}, retry = true, session = this.session): Promise<unknown> {
    const { signal } = init;
    ensureNativeRequestActive(signal);
    this.ensureCurrentSession(session);
    const accessToken = await waitForNativeCredential(this.getAccessToken(), signal);
    ensureNativeRequestActive(signal);
    this.ensureCurrentSession(session);
    const headers = new Headers(init.headers);
    headers.set("accept", "application/json");
    headers.set("authorization", `Bearer ${accessToken}`);
    if (init.body !== undefined && !headers.has("content-type")) headers.set("content-type", "application/json");
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, { ...init, headers });
    ensureNativeRequestActive(signal);
    this.ensureCurrentSession(session);
    if (response.status === 401 && retry) {
      if (session.tokens?.accessToken === accessToken) session.tokens = undefined;
      return this.authorizedJson(path, init, false, session);
    }
    const responseBody = parseNativeResponse(await response.text());
    ensureNativeRequestActive(signal);
    this.ensureCurrentSession(session);
    if (!response.ok) {
      throw new PlatformNativeAuthError(`${response.status} ${response.statusText}`, response.status, responseBody);
    }
    return responseBody;
  }
}

function nativeRequestAbortReason(signal: AbortSignal): unknown {
  if (signal.reason !== undefined) return signal.reason;
  const error = new Error("The native request was aborted");
  error.name = "AbortError";
  return error;
}

function ensureNativeRequestActive(signal: RequestInit["signal"]): void {
  if (signal?.aborted) throw nativeRequestAbortReason(signal);
}

function waitForNativeCredential<T>(credential: Promise<T>, signal: RequestInit["signal"]): Promise<T> {
  if (!signal) return credential;
  // A caller can leave a shared refresh without interrupting rotation for other requests.
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(nativeRequestAbortReason(signal));
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
    void credential.then((value) => {
      signal.removeEventListener("abort", onAbort);
      resolve(value);
    }, (reason) => {
      signal.removeEventListener("abort", onAbort);
      reject(reason);
    });
  });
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
