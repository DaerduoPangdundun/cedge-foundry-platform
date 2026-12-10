import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import { platformAuthRequestContext } from "../../identity/platform_auth.js";
import { McpOAuthError, type McpOAuthActor, type McpOAuthService, type McpOAuthServiceOptions } from "../oauth/platform_mcp_oauth_contract.js";
import { DOUBAO_APP_ID, type DoubaoFamily, type DoubaoService, type DoubaoTokenResponse } from "./doubao_contract.js";
import { McpOAuthStore, type McpOAuthGrantRecord, type McpOAuthClientRecord } from '../oauth/platform_mcp_oauth_store.js';

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const equal = (left: string, right: string) => left.length === right.length && timingSafeEqual(Buffer.from(left), Buffer.from(right));
function denied(message: string, status = 401): never { throw new McpOAuthError("invalid_grant", message, status); }
const familySchema = z.object({
  id: z.string().uuid(), appId: z.string(), status: z.enum(["pending", "active"]),
  actor: z.object({ actor: z.string(), organizationId: z.string(), spaceId: z.string(), principal: z.object({ id: z.string() }).passthrough() }),
  openIdHash: z.string().length(64), codeHash: z.string().length(64), codeExpires: z.number(), createdAt: z.string(),
  accessHash: z.string().optional(), accessExpires: z.number().optional(), refreshHash: z.string().optional(), refreshExpires: z.number().optional(),
  sealedNativeToken: z.string().optional(), sealedRootToken: z.string().optional(), nativeClientId: z.string().optional()
});

export function createDoubaoService(options: McpOAuthServiceOptions, oauth: McpOAuthService, secret: string, fetcher: typeof fetch = fetch): DoubaoService {
  if (!options.kernel.compareAndSetExecution) throw new Error("Doubao requires atomic execution persistence");
  const configuredAppId = options.doubaoAppId ?? DOUBAO_APP_ID;
  if (!/^db_app_[A-Za-z0-9]+$/.test(configuredAppId)) throw new Error("Invalid Doubao application ID");
  const now = () => Date.parse(options.now?.() ?? new Date().toISOString());
  const key = createHash("sha256").update("cedge-doubao-token-v1\0" + secret).digest();
  const tenant = options.storageTenant;
  const kindId = "mcp.doubao.authorization";
  const namespace = options.namespace;
  const nativeStore = new McpOAuthStore(options.kernel, namespace);
  const timestamp = () => new Date(now()).toISOString();
  const apiOrigin = process.env.DOUBAO_OPENAPI_BASE_DOMAIN ?? "https://api.doubao-dev.com";
  const parsedOrigin = new URL(apiOrigin);
  if (parsedOrigin.origin !== apiOrigin || parsedOrigin.protocol !== "https:") throw new Error("Doubao OpenAPI requires an HTTPS origin");
  const seal = (token: string) => {
    const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key, iv);
    const encrypted = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64url");
  };
  const unseal = (value: string) => {
    const bytes = Buffer.from(value, "base64url"), decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
  };
  let registered: Promise<void> | undefined;
  const ready = () => registered ??= options.kernel.registerKind({ ...tenant, namespace, kindId, displayName: "Doubao account authorization", scope: "platform", lifecycle: "run", allowedStatuses: ["pending", "active"], terminalStatuses: [], defaultMaxAttempts: 1 }).then(() => undefined).catch(error => { registered = undefined; throw error; });
  async function read(id: string) {
    const row = await options.kernel.getExecution(namespace, "mcp/doubao/" + id, tenant);
    if (!row) return null;
    if (row.kindId !== kindId || row.organizationId !== tenant.organizationId || row.spaceId !== tenant.spaceId) denied("Authorization storage mismatch", 503);
    return { body: row.body as Record<string, unknown>, revision: row.revision };
  }
  async function save(id: string, body: Record<string, unknown>, revision: number | null) {
    await ready();
    const row = await options.kernel.compareAndSetExecution!({ ...tenant, namespace, executionId: "mcp/doubao/" + id, kindId, status: String(body.status), attempt: 1, maxAttempts: 1, queuedAt: String(body.createdAt), startedAt: String(body.createdAt), changedAt: timestamp(), body }, revision);
    if (!row) denied("Authorization changed or was already consumed", 409);
    return row;
  }
  function validateApp(appId: string) { if (appId !== configuredAppId) denied("Application does not match", 400); }
  function tokenId(token: string, prefix: string) {
    const match = new RegExp(`^${prefix}\\.([a-f0-9-]{36})\\.([A-Za-z0-9_-]{43})$`).exec(token);
    if (!match) denied("Credential is invalid");
    return match[1];
  }
  function credential(prefix: string, id: string) { return `${prefix}.${id}.${randomBytes(32).toString("base64url")}`; }
  async function family(id: string) {
    const stored = await read("family/" + id);
    if (!stored) denied("Authorization is unavailable");
    const value = familySchema.parse(stored.body) as DoubaoFamily;
    if (value.id !== id) denied("Authorization storage mismatch", 503);
    if (value.appId !== configuredAppId) denied("Authorization is unavailable");
    return { ...stored, value };
  }
  async function validateNativeParent(token: string, actor: McpOAuthActor) {
    const parts = token.split('.');
    const location = z.tuple([z.string().min(1).max(256), z.string().min(1).max(256), z.string().uuid()]).parse(JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')));
    const grant = await nativeStore.read<McpOAuthGrantRecord>('grant', location[2], { organizationId: location[0], spaceId: location[1] });
    if (parts[0] !== 'fma' || !grant || grant.record.status !== 'active' || grant.record.issuer !== oauth.issuer || grant.record.resource !== oauth.resource
      || grant.record.actor !== actor.actor || grant.record.organizationId !== actor.organizationId || grant.record.spaceId !== actor.spaceId
      || grant.record.accessMode !== 'all_projects_access' || grant.record.grantedScope !== 'mcp:read mcp:write mcp:compute'
      || !grant.record.tokenHash || !equal(grant.record.tokenHash, hash(token))) denied('Cedge authorization was revoked');
    const client = await nativeStore.read<McpOAuthClientRecord>('client', grant.record.clientId, tenant);
    if (!client || client.record.status !== 'active' || client.record.issuer !== oauth.issuer) denied('Cedge client authorization was revoked');
  }
  async function issueNative(actor: McpOAuthActor, existingClientId?: string) {
    const redirect = oauth.issuer + "/api/mcp/doubao/complete";
    const client = existingClientId ? { client_id: existingClientId } : await oauth.registerClient({ client_name: "Cedge Doubao " + configuredAppId, redirect_uris: [redirect] });
    const verifier = randomBytes(32).toString("base64url");
    const begin = await oauth.beginAuthorization({ response_type: "code", client_id: client.client_id, redirect_uri: redirect, resource: oauth.resource, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", scope: "mcp:read mcp:write mcp:compute" }, actor);
    const consent = await oauth.consent(begin.requestId, begin.csrfToken, { allProjectsAccess: true }, actor);
    const code = new URL(consent.redirectUri).searchParams.get("code");
    if (!code) denied("Cedge authorization was declined", 403);
    const token = await oauth.exchangeCode({ grant_type: "authorization_code", client_id: client.client_id, redirect_uri: redirect, resource: oauth.resource, code_verifier: verifier, code });
    return { token: token.access_token, expires: token.expires_in, clientId: client.client_id };
  }
  async function activate(stored: Awaited<ReturnType<typeof family>>): Promise<DoubaoTokenResponse> {
    const parent = stored.value.sealedRootToken ? unseal(stored.value.sealedRootToken) : undefined;
    if (parent) await validateNativeParent(parent, stored.value.actor);
    if (stored.value.sealedNativeToken) await validateNativeParent(unseal(stored.value.sealedNativeToken), stored.value.actor);
    const native = await issueNative(stored.value.actor, stored.value.nativeClientId);
    const access = credential("fdba", stored.value.id), refresh = credential("fdbr", stored.value.id);
    const refreshExpires = stored.value.refreshExpires ?? now() + 30 * 86400000;
    try {
      if (parent) await validateNativeParent(parent, stored.value.actor);
      await save("family/" + stored.value.id, { ...stored.value, status: "active", codeHash: hash(randomBytes(32).toString("hex")), accessHash: hash(access), accessExpires: now() + native.expires * 1000, refreshHash: hash(refresh), refreshExpires, sealedNativeToken: seal(native.token), sealedRootToken: stored.value.sealedRootToken ?? seal(native.token), nativeClientId: native.clientId }, stored.revision);
    } catch (error) {
      await oauth.revoke(native.token, native.clientId).catch(() => undefined);
      throw error;
    }
    if (stored.value.sealedNativeToken && stored.value.nativeClientId && unseal(stored.value.sealedNativeToken) !== parent) await oauth.revoke(unseal(stored.value.sealedNativeToken), stored.value.nativeClientId).catch(() => undefined);
    return { access_token: access, expires_in: native.expires, refresh_token: refresh, refresh_token_expires_in: Math.max(0, Math.floor((refreshExpires - now()) / 1000)) };
  }
  return {
    async login(input, request) {
      validateApp(input.app_id);
      if (input.consent !== true) denied("Account authorization is required", 403);
      const response = await fetcher(apiOrigin + "/api/login/v1/developer/get_openid", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ app_id: configuredAppId, app_secret: secret, grant_type: "authorization_code", login_code: input.login_code }), signal: AbortSignal.timeout(15000), redirect: "error" });
      const identity = await response.json() as { code?: number; log_id?: string; data?: { open_id?: string } };
      console.info(JSON.stringify({ event: "doubao.get_openid", appId: configuredAppId, httpStatus: response.status,
        providerCode: typeof identity.code === "number" ? identity.code : undefined,
        providerLogId: typeof identity.log_id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(identity.log_id) ? identity.log_id : undefined }));
      if (!response.ok || identity.code !== 0 || typeof identity.data?.open_id !== "string" || !identity.data.open_id || identity.data.open_id.length > 512) denied("Doubao login authorization is invalid or expired", 400);
      const openIdHash = hash(configuredAppId + "\0" + identity.data.open_id);
      const bindingKey = "binding/" + openIdHash;
      const existing = await read(bindingKey);
      let actor: McpOAuthActor;
      if (input.username || input.password) {
        const auth = options.auth();
        if (!auth) denied("Account authentication is unavailable", 503);
        const loggedIn = await auth.login({ usernameOrEmail: input.username, password: input.password, totpCode: input.totpCode, ...tenant }, platformAuthRequestContext(request));
        actor = { actor: loggedIn.user.userId, organizationId: loggedIn.user.organizationId ?? tenant.organizationId, spaceId: loggedIn.user.defaultSpaceId ?? tenant.spaceId, principal: loggedIn.principal };
        if (existing) {
          const previous = existing.body.actor as McpOAuthActor;
          if (previous.actor !== actor.actor || previous.organizationId !== actor.organizationId || previous.spaceId !== actor.spaceId) denied("This Doubao identity is already linked to another Cedge account", 409);
        } else {
          await save(bindingKey, { status: "active", createdAt: timestamp(), actor, appId: configuredAppId, openIdHash }, null);
        }
      } else {
        if (!existing) denied("Sign in with your Cedge account to link this Doubao identity", 403);
        actor = existing.body.actor as McpOAuthActor;
      }
      const id = randomUUID(), code = credential("fdbc", id);
      const value: DoubaoFamily = { id, appId: configuredAppId, status: "pending", actor, openIdHash, codeHash: hash(code), codeExpires: now() + 120000, createdAt: timestamp() };
      await save("family/" + id, { ...value }, null);
      return { code };
    },
    async exchange(appId, code) {
      validateApp(appId);
      const stored = await family(tokenId(code, "fdbc"));
      if (stored.value.status !== "pending" || stored.value.codeExpires <= now() || !equal(stored.value.codeHash, hash(code))) denied("Login code expired or already used");
      return activate(stored);
    },
    async refresh(appId, token) {
      validateApp(appId);
      const stored = await family(tokenId(token, "fdbr"));
      if (stored.value.status !== "active" || !stored.value.refreshHash || !stored.value.refreshExpires || stored.value.refreshExpires <= now() || !equal(stored.value.refreshHash, hash(token))) denied("Refresh authorization expired or already used");
      return activate(stored);
    },
    async authenticate(openId, token) {
      const stored = await family(tokenId(token, "fdba"));
      const value = stored.value;
      if (!openId || value.status !== "active" || !value.accessHash || !value.accessExpires || value.accessExpires <= now() || !equal(value.openIdHash, hash(configuredAppId + "\0" + openId)) || !equal(value.accessHash, hash(token)) || !value.sealedNativeToken) denied("MCP identity or authorization is invalid");
      const native = unseal(value.sealedNativeToken);
      if (!value.sealedRootToken) denied('Cedge authorization is unavailable');
      await validateNativeParent(unseal(value.sealedRootToken), value.actor);
      await oauth.verifyAccessToken(native);
      return native;
    },
    async deleteUserInfo(input) {
      // This integration requests no host profile or phone fields. The notification
      // must preserve independently owned Foundry accounts and authorizations.
      z.object({ request_id: z.string().min(1).max(256), open_id: z.string().min(1).max(512), fields: z.array(z.object({ field_name: z.string().max(128), hard_delete: z.boolean() }).passthrough()).max(32) }).passthrough().parse(input);
    }
  };
}
