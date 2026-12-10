import {Client, StreamableHTTPClientTransport, type Tool} from "@modelcontextprotocol/client";
import type {PlatformPersistenceService} from "../../../core/persistence/platform_persistence_service.js";
import type {PlatformSecretStore} from "../../secrets/platform_secret_store.js";
import type {PlatformSecretRef} from "#shared/secrets";
import {withCompensatedPlatformSecretPut} from "../../secrets/platform_secret_store.js";
import {intersectPlatformPrincipal} from "../../identity/access/platform_principal_authority.js";
import {resolvePlatformOperationProjectAuthority, type PlatformOperationAuthorityServices} from "../../operations/platform_operation_project_authority.js";
import {validateOperationSchema} from "../../operations/platform_operation_schema_validation.js";
import {createMcpOutboundFetch, mcpOutboundEndpoint, mcpOutboundParameterHeaderNames, type McpOutboundResolve} from "./mcp_outbound_fetch.js";
import {guardMcpOutboundCatalog} from "./mcp_outbound_catalog.js";
import {McpOutboundRegistrationStore} from "./mcp_outbound_store.js";
import {MCP_OUTBOUND_RESOURCE_TYPE, MCP_OUTBOUND_SECRET_PURPOSE, McpOutboundError, mcpOutboundDigest as hash, outboundBoundedJson,
  outboundIdentifier, outboundSecretRef, outboundUnavailable, outboundProtocol, type McpOutboundProtocol, type McpOutboundCaller, type McpOutboundHostPolicy,
  type McpOutboundRegistrationView, type McpOutboundScope, type McpOutboundApprovedTool} from "./mcp_outbound_contract.js";

export interface McpOutboundBrokerOptions extends PlatformOperationAuthorityServices {
  namespace: string; persistence: PlatformPersistenceService; store: McpOutboundRegistrationStore; secrets: PlatformSecretStore;
  policy: McpOutboundHostPolicy; resolve?: McpOutboundResolve;
}
/** Native outbound tool broker. No remote name becomes a platform capability, and remote annotations confer no authority. */
export function createMcpOutboundBroker(options: McpOutboundBrokerOptions) {
  async function authority(context: McpOutboundCaller, write = false) {
    if (typeof context.resolveCredential !== "function") return outboundUnavailable();
    const credential = await context.resolveCredential(), ceiling = context.access.principal;
    if (!credential || credential.id !== context.actor || credential.source !== ceiling?.source || ceiling?.id !== context.actor) return outboundUnavailable();
    return resolvePlatformOperationProjectAuthority(options, {...context, access: {...context.access,
      principal: intersectPlatformPrincipal(credential, ceiling)}}, {mode: write ? "write" : "read", requireResource: true,
      requireActiveResource: true, resourceTypes: [MCP_OUTBOUND_RESOURCE_TYPE],
      allowedPrincipalSources: write ? ["verified_session"] : ["verified_session", "api_key", "mcp_oauth"]});
  }
  function scope(current: Awaited<ReturnType<typeof authority>>): McpOutboundScope {
    return {organizationId: current.organizationId, spaceId: current.spaceId, projectId: current.project!.projectId, resourceId: current.resource!.resourceId};
  }
  function toolsAllowed(view: McpOutboundRegistrationView) {
    if (hash(view.registration.protocol) !== hash(outboundProtocol(options.policy.protocol))) return outboundUnavailable();
    for (const tool of view.registration.tools) {
      const policy = options.policy.tools[tool.definition.name];
      if (!policy || !["read", "compute"].includes(policy.effect) || policy.effect !== tool.effect
        || hash([...policy.publicResultKeys]) !== hash(tool.publicResultKeys) || hash(tool.definition) !== tool.sha256) return outboundUnavailable();
    }
    mcpOutboundEndpoint(view.registration.endpoint, options.policy);
  }
  async function credentialMetadata(record: Pick<McpOutboundScope, "organizationId" | "spaceId"> & {credentialRef: PlatformSecretRef}) {
    if (!options.secrets.getSecretMetadata) throw new McpOutboundError("mcp_outbound_credential_revision_unavailable", "Versioned credential metadata is required.", 503);
    const metadata = await options.secrets.getSecretMetadata(record.credentialRef, record);
    if (metadata && (typeof metadata.revisionSha256 !== "string" || !/^[a-f0-9]{64}$/u.test(metadata.revisionSha256))) {
      throw new McpOutboundError("mcp_outbound_credential_revision_unavailable", "Versioned credential metadata is required.", 503);
    }
    return metadata;
  }
  async function credential(view: McpOutboundRegistrationView) {
    const record = view.registration, ref = record.credentialRef;
    if (ref.kind !== "platform_secret_ref" || ref.scope !== "platform" || ref.purpose !== MCP_OUTBOUND_SECRET_PURPOSE
      || ref.ref !== outboundSecretRef(record) || ref.ownerUserId || ref.ownerUsername) return outboundUnavailable();
    const metadata = await credentialMetadata(record);
    if (!metadata || metadata.kind !== "platform_secret_ref" || metadata.ref !== ref.ref || metadata.scope !== "platform"
      || metadata.purpose !== MCP_OUTBOUND_SECRET_PURPOSE || metadata.ownerUserId || metadata.ownerUsername
      || metadata.updatedAt !== ref.updatedAt) return outboundUnavailable();
    if (!record.credentialRevisionSha256) throw new McpOutboundError("mcp_outbound_credential_reapproval_required", "Explicit credential reapproval is required.", 409);
    if (metadata.revisionSha256 !== record.credentialRevisionSha256) return outboundUnavailable();
    const value = await options.secrets.getSecret(ref, record);
    if (!value || hash(value) !== record.credentialSha256) return outboundUnavailable();
    // getSecret decrypts by reference; its async read does not pin the metadata version checked above.
    const latest = await credentialMetadata(record);
    if (!latest || hash(latest) !== hash(metadata)) return outboundUnavailable();
    return value;
  }
  async function admitted(context: McpOutboundCaller, withCredential = false) {
    const current = await authority(context), view = await options.store.get(scope(current));
    if (!view?.registration.enabled) return outboundUnavailable();
    const registration = view.registration;
    if (!registration.allowedPrincipalIds.includes(context.actor)
      && !registration.allowedGroups.some(group => current.principal.groups?.includes(group))) return outboundUnavailable();
    toolsAllowed(view);
    const bearerToken = withCredential ? await credential(view) : undefined;
    // Vault and registration reads may yield while credentials, groups or connection revisions change.
    // Verify the same snapshot after credential I/O, then refresh the original transport credential last.
    const latest = await options.store.get(scope(current));
    if (!latest || hash(latest) !== hash(view)) return outboundUnavailable();
    const final = await authority(context);
    if (final.fingerprint !== current.fingerprint) return outboundUnavailable();
    return {current: final, view, bearerToken};
  }
  async function connect<T>(endpoint: string, protocol: McpOutboundProtocol, authorize: () => Promise<{bearerToken: string}>, signal: AbortSignal | undefined,
    run: (client: Client, signal: AbortSignal) => Promise<T>, parameterHeaders?: ReadonlySet<string>) {
    const failure = new AbortController(), abort = AbortSignal.timeout(15_000);
    const combined = AbortSignal.any([failure.signal, abort, ...(signal ? [signal] : [])]);
    const checkedAuthorize = async () => {
      try {return await authorize();} catch (error) {failure.abort(error); throw error;}
    };
    const client = new Client({name: "foundry-native-outbound", version: "1.0.0"}, {capabilities: {}, versionNegotiation: {
      mode: protocol.mode === "pinned-modern" ? {pin: protocol.version} : protocol.mode, probe: {timeoutMs: 5_000, maxRetries: 0}}});
    let rejectedCatalog: McpOutboundError | undefined;
    try {
      const transport = new StreamableHTTPClientTransport(new URL(endpoint), {requestInit: {redirect: "error"},
        fetch: createMcpOutboundFetch({endpoint, policy: options.policy, authorize: checkedAuthorize, signal: combined, resolve: options.resolve, parameterHeaders}),
        reconnectionOptions: {maxRetries: 0, initialReconnectionDelay: 100, maxReconnectionDelay: 100, reconnectionDelayGrowFactor: 1}});
      await client.connect(transport, {signal: combined, timeout: 15_000});
      guardMcpOutboundCatalog(transport, error => {rejectedCatalog = error; failure.abort(error);});
      return await run(client, combined);
    } catch (error) {
      if (rejectedCatalog) throw rejectedCatalog;
      if (error instanceof McpOutboundError) throw error;
      throw new McpOutboundError("mcp_outbound_exchange_failed", "Remote MCP exchange failed or its authority changed.", 502);
    } finally {await client.close().catch(() => {});}
  }
  async function discover(client: Client, signal: AbortSignal): Promise<Tool[]> {
    const tools: Tool[] = [], cursors = new Set<string>(); let cursor: string | undefined;
    do {
      const page = outboundBoundedJson(await client.listTools(cursor ? {cursor} : {}, {signal, timeout: 15_000}), 512 * 1024);
      tools.push(...page.tools);
      if (tools.length > 200 || new Set(tools.map(tool => tool.name)).size !== tools.length) throw new McpOutboundError("mcp_outbound_catalog_limit", undefined, 413);
      cursor = page.nextCursor;
      if (cursor && cursors.has(cursor)) throw new McpOutboundError("mcp_outbound_catalog_cursor", undefined, 502);
      if (cursor) cursors.add(cursor);
    } while (cursor);
    return tools;
  }
  return {
    async register(context: McpOutboundCaller, input: {endpoint: string; toolNames: string[]; bearerToken: string; expectedRevision: number | null;
      allowedPrincipalIds?: string[]; allowedGroups?: string[]}) {
      const current = await authority(context, true), target = scope(current);
      if (!options.persistence.withAdvisoryLock) throw new McpOutboundError("mcp_outbound_lock_unavailable", undefined, 503);
      const endpoint = mcpOutboundEndpoint(input.endpoint, options.policy).href;
      const protocol = outboundProtocol(options.policy.protocol);
      if ((input.expectedRevision !== null && (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 1))
        || (input.allowedPrincipalIds?.length ?? 0) > 100 || (input.allowedGroups?.length ?? 0) > 100
        || !input.toolNames.length || input.toolNames.length > 20 || new Set(input.toolNames).size !== input.toolNames.length
        || !input.bearerToken || input.bearerToken.length > 16_384 || /[\r\n]/u.test(input.bearerToken)) return outboundUnavailable();
      for (const name of [...input.toolNames, ...(input.allowedPrincipalIds ?? []), ...(input.allowedGroups ?? [])]) outboundIdentifier(name);
      for (const name of input.toolNames) if (!options.policy.tools[name] || !["read", "compute"].includes(options.policy.tools[name]!.effect)) return outboundUnavailable();
      return options.persistence.withAdvisoryLock(`mcp-outbound-register:${hash([options.namespace, target])}`, async () => {
        const previous = await options.store.get(target);
        if ((previous?.revision ?? null) !== input.expectedRevision) throw new McpOutboundError("mcp_outbound_revision_conflict", undefined, 409);
        const beforeNetwork = async () => {
          if ((await authority(context, true)).fingerprint !== current.fingerprint
            || hash(outboundProtocol(options.policy.protocol)) !== hash(protocol)
            || (await options.store.get(target))?.revision !== previous?.revision
            || await options.secrets.getSecret(outboundSecretRef(target), target) !== input.bearerToken) return outboundUnavailable();
          return {bearerToken: input.bearerToken};
        };
        const saved = await withCompensatedPlatformSecretPut(options.secrets, {ref: outboundSecretRef(target), scope: "platform",
          purpose: MCP_OUTBOUND_SECRET_PURPOSE, value: input.bearerToken, actor: {userId: context.actor}}, async credentialRef => {
          const credentialRecord = {...target, credentialRef}, metadata = await credentialMetadata(credentialRecord);
          if (!metadata || metadata.kind !== "platform_secret_ref" || metadata.ref !== credentialRef.ref || metadata.scope !== "platform"
            || metadata.purpose !== MCP_OUTBOUND_SECRET_PURPOSE || metadata.ownerUserId || metadata.ownerUsername || metadata.updatedAt !== credentialRef.updatedAt) return outboundUnavailable();
          const approvedNetwork = async () => {
            const auth = await beforeNetwork();
            if (hash(await credentialMetadata(credentialRecord)) !== hash(metadata)) return outboundUnavailable();
            return auth;
          };
          const tools = await connect(endpoint, protocol, approvedNetwork, context.signal, (client, signal) => discover(client, signal));
          const selected: McpOutboundApprovedTool[] = input.toolNames.map(name => {
            const definition = tools.find(tool => tool.name === name), policy = options.policy.tools[name]!;
            if (!definition || [input.bearerToken, encodeURIComponent(input.bearerToken), Buffer.from(input.bearerToken).toString("base64")]
              .some(secret => JSON.stringify(definition).includes(secret)) || definition.inputSchema.type !== "object" || !policy.publicResultKeys.length
              || policy.publicResultKeys.some(key => !/^[A-Za-z_][A-Za-z0-9_]{0,127}$/u.test(key) || ["__proto__", "constructor", "prototype"].includes(key))) return outboundUnavailable();
            return {definition: outboundBoundedJson(definition, 64 * 1024), sha256: hash(definition), effect: policy.effect, publicResultKeys: [...policy.publicResultKeys]};
          });
          await approvedNetwork();
          return options.store.save(target, {...target, schemaVersion: 1, endpoint, enabled: true, registeredBy: context.actor,
            allowedPrincipalIds: [...new Set([context.actor, ...(input.allowedPrincipalIds ?? [])])], allowedGroups: [...new Set(input.allowedGroups ?? [])],
            credentialRef, credentialSha256: hash(input.bearerToken), credentialRevisionSha256: metadata.revisionSha256, protocol, tools: selected}, input.expectedRevision);
        }, {tenant: target, actor: {userId: context.actor}});
        await authority(context, true);
        return {resourceId: target.resourceId, revision: saved.revision, toolNames: saved.registration.tools.map(tool => tool.definition.name)};
      }, {timeoutMs: 30_000});
    },
    async setEnabled(context: McpOutboundCaller, enabled: boolean, expectedRevision: number) {
      const current = await authority(context, true), target = scope(current), view = await options.store.get(target);
      if (!view || view.revision !== expectedRevision) throw new McpOutboundError("mcp_outbound_revision_conflict", undefined, 409);
      if (view.registration.enabled === enabled) {
        await authority(context, true);
        return {revision: view.revision, enabled};
      }
      const saved = await options.store.save(target, {...view.registration, enabled}, expectedRevision);
      await authority(context, true);
      return {revision: saved.revision, enabled};
    },
    async inspectManagement(context: McpOutboundCaller) {
      const initial = await authority(context, true), target = scope(initial), view = await options.store.get(target);
      const current = await authority(context, true);
      if (initial.fingerprint !== current.fingerprint) return outboundUnavailable();
      if (!view) return {resourceId: target.resourceId, registered: false as const};
      return {resourceId: target.resourceId, registered: true as const, enabled: view.registration.enabled, revision: view.revision,
        tools: view.registration.tools.map(tool => ({name: tool.definition.name, effect: tool.effect, sha256: tool.sha256}))};
    },
    async inspect(context: McpOutboundCaller) {
      const {view} = await admitted(context);
      return {resourceId: view.registration.resourceId, revision: view.revision,
        tools: view.registration.tools.map(tool => ({name: tool.definition.name, effect: tool.effect, sha256: tool.sha256}))};
    },
    async resolveToolGrant(context: McpOutboundCaller, selection: {toolName?: string} = {}) {
      const {view} = await admitted(context, true);
      const tool = selection.toolName ? view.registration.tools.find(tool => tool.definition.name === selection.toolName)
        : view.registration.tools.length === 1 ? view.registration.tools[0] : undefined;
      if (!tool) throw new McpOutboundError("mcp_outbound_selection_required", "Select one explicitly approved remote tool.", 400);
      return {resourceId: view.registration.resourceId, toolName: tool.definition.name, registrationRevision: view.revision,
        registrationEpoch: view.registration.epoch, toolSha256: tool.sha256,
        policyDigest: hash({endpoint: view.registration.endpoint, protocol: view.registration.protocol, tool: options.policy.tools[tool.definition.name]})};
    },
    async call(context: McpOutboundCaller, input: {toolName: string; arguments: Record<string, unknown>; expectedRevision: number; expectedToolSha256: string}) {
      const initial = await admitted(context, true), target = scope(initial.current), view = initial.view;
      const tool = view.registration.tools.find(tool => tool.definition.name === input.toolName);
      if (!tool || input.expectedRevision !== view.revision || input.expectedToolSha256 !== tool.sha256
        || !validateOperationSchema(tool.definition.inputSchema as Record<string, unknown>, outboundBoundedJson(input.arguments, 256 * 1024)).valid) return outboundUnavailable();
      const token = initial.bearerToken!;
      const beforeNetwork = async () => {
        const next = await admitted(context, true);
        if (hash(next.view) !== hash(view) || next.current.fingerprint !== initial.current.fingerprint || next.bearerToken !== token) return outboundUnavailable();
        return {bearerToken: token};
      };
      const value = await connect(view.registration.endpoint, view.registration.protocol, beforeNetwork, context.signal, async (client, signal) => {
        const currentTool = (await discover(client, signal)).find(item => item.name === input.toolName);
        if (!currentTool || hash(currentTool) !== tool.sha256) throw new McpOutboundError("mcp_outbound_schema_changed", "Remote tool changed; explicit reapproval is required.", 409);
        await beforeNetwork();
        // The exact approved definition also disables the SDK's refresh-and-replay recovery on HeaderMismatch.
        const result = outboundBoundedJson(await client.callTool({name: input.toolName, arguments: input.arguments},
          {signal, timeout: 15_000, toolDefinition: currentTool}), 512 * 1024);
        if (result.isError || !result.structuredContent || typeof result.structuredContent !== "object" || Array.isArray(result.structuredContent)) return outboundUnavailable();
        const projected = Object.fromEntries(tool.publicResultKeys.filter(key => Object.hasOwn(result.structuredContent!, key))
          .map(key => [key, (result.structuredContent as Record<string, unknown>)[key]]));
        const serialized = JSON.stringify(projected);
        if ([token, encodeURIComponent(token), Buffer.from(token).toString("base64")].some(secret => serialized.includes(secret))) return outboundUnavailable();
        await beforeNetwork();
        return outboundBoundedJson(projected, 256 * 1024);
      }, mcpOutboundParameterHeaderNames(tool.definition.inputSchema as Record<string, unknown>));
      await beforeNetwork();
      return {resourceId: target.resourceId, revision: view.revision, toolName: input.toolName, toolSha256: tool.sha256, value};
    }
  };
}
export type McpOutboundBroker = ReturnType<typeof createMcpOutboundBroker>;
