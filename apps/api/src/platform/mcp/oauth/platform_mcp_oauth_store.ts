import {cadTimingSpan,cadTimingSyncSpan} from "../../cad/cad_timing.js";
import { z } from 'zod';
import { developerApplicationOperationBindingSchema } from '../../developer-applications/developer_application_operation_bindings.js';
import type { PlatformExecutionKernelPersistence, PlatformExecutionReadPair, PlatformExecutionRecord } from '../../executions/platform_execution_kernel.js';
import { McpOAuthError } from './platform_mcp_oauth_contract.js';
const id = z.string().min(1).max(256), time = z.string().datetime(), hash = z.string().regex(/^[a-f0-9]{64}$/);
const scalar = z.union([z.string().max(8192), z.number().finite(), z.boolean(), z.null()]);
const strings = z.array(id).max(4096);
const principal = z.object({
    id, displayName: z.string().max(512).optional(), roles: strings.optional(), groups: strings.optional(), permissions: strings.optional(), organizationIds: strings.optional(), markingIds: strings.optional(), classificationIds: strings.optional(), attributes: z.record(z.string().max(256), z.union([scalar, z.array(scalar).max(256)])).optional(), source: z.literal('verified_session')
}).strict();
const common = {
    schemaVersion: z.literal(1), recordId: id, organizationId: id, spaceId: id, issuer: z.string().url(), createdAt: time, updatedAt: time
};
export const oauthClientSchema = z.object({
    ...common, kind: z.literal('client'), status: z.enum(['active', 'revoked']), clientName: z.string().max(128), redirectUris: z.array(z.string().url()).min(1).max(10)
}).strict();
export const oauthScopeSchema = z.enum(['mcp:read', 'mcp:write', 'mcp:compute', 'mcp:read mcp:write', 'mcp:read mcp:compute', 'mcp:write mcp:compute', 'mcp:read mcp:write mcp:compute']);
export const oauthGrantSchema = z.object({
    refreshTokenHash: hash.optional(),
    refreshTokenExpiresAt: time.optional(),
    usedRefreshTokenHashes: z.array(hash).optional(),
    refreshRetryHash: hash.optional(),
    refreshRetryUntil: time.optional(),
    refreshRetryResponse: z.string().max(16384).optional(),
    accessMode: z.enum(['all_projects_read','all_projects_access']).optional(),
    requestedScope: oauthScopeSchema.optional(),
    grantedScope: oauthScopeSchema.optional(),
    ...common, kind: z.literal('grant'), status: z.enum(['pending_consent', 'code_issued', 'active', 'denied', 'revoked']), clientId: id, actor: id, principal, redirectUri: z.string().url(), resource: z.string().url(), codeChallenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/), state: z.string().max(1024).optional(), csrfHash: hash, requestHash: hash, authorizationExpiresAt: time, codeHash: hash.optional(), tokenHash: hash.optional(), tokenExpiresAt: time.optional(), projectId: id.optional(), operationBindings: z.array(developerApplicationOperationBindingSchema).max(100).optional(), revokedAt: time.optional()
}).strict();
export type McpOAuthClientRecord = z.infer<typeof oauthClientSchema>;
export type McpOAuthGrantRecord = z.infer<typeof oauthGrantSchema>;
export type McpOAuthRecord = McpOAuthClientRecord | McpOAuthGrantRecord;
export type McpOAuthStored<T extends McpOAuthRecord> = {
    record: T;
    revision: number;
};
interface McpOAuthGrantClientReads {
    readonly readGrant: () => Promise<McpOAuthStored<McpOAuthGrantRecord> | null>;
    readonly readClient: (clientId: string) => Promise<McpOAuthStored<McpOAuthClientRecord> | null>;
}
export class McpOAuthStore {
    constructor(readonly kernel: PlatformExecutionKernelPersistence, readonly namespace: string) { if (!kernel.compareAndSetExecution)
        throw new McpOAuthError('server_error', 'OAuth requires atomic persistence.', 503); }
    async read<T extends McpOAuthRecord>(kind: T['kind'], recordId: string, tenant: {
        organizationId: string;
        spaceId: string;
    }): Promise<McpOAuthStored<T> | null> {
        const row = await cadTimingSpan(kind === "client" ? "oauth.client.kernel" : "oauth.grant.kernel",
            () => this.kernel.getExecution(this.namespace, `mcp/oauth/${kind}/${recordId}`, tenant));
        return this.decode<T>(kind, recordId, tenant, row);
    }
    private decode<T extends McpOAuthRecord>(kind: T['kind'], recordId: string, tenant: {organizationId: string; spaceId: string}, row: PlatformExecutionRecord | null): McpOAuthStored<T> | null {
        return cadTimingSyncSpan(kind === "client" ? "oauth.client.decode" : "oauth.grant.decode", () => {
        if (!row)
            return null;
        const record = (kind === 'client' ? oauthClientSchema : oauthGrantSchema).parse(row.body) as T;
        if (row.kindId !== `mcp.oauth.${kind}` || record.recordId !== recordId || row.status !== record.status || record.organizationId !== tenant.organizationId || record.spaceId !== tenant.spaceId || row.organizationId !== tenant.organizationId || row.spaceId !== tenant.spaceId)
            throw new McpOAuthError('server_error', 'OAuth persistence invariant failed.', 503);
        return {
            record, revision: row.revision
        };
        });
    }
    /** One active checkpoint only: both SELECTs stay fresh, with grant validation between them. */
    async withGrantClientReads<T>(grantId: string, grantTenant: {organizationId: string; spaceId: string}, clientTenant: {organizationId: string; spaceId: string}, work: (reads: McpOAuthGrantClientReads) => Promise<T>): Promise<T> {
        const tenant = Object.freeze({organizationId: grantTenant.organizationId, spaceId: grantTenant.spaceId});
        const clientScope = Object.freeze({organizationId: clientTenant.organizationId, spaceId: clientTenant.spaceId});
        const native = this.kernel.withExecutionReadPair;
        const unavailable = () => new McpOAuthError('server_error', 'OAuth paired persistence authority is unavailable.', 503);
        if (native !== undefined && typeof native !== 'function') throw unavailable();
        if (tenant.organizationId !== clientScope.organizationId || tenant.spaceId !== clientScope.spaceId || native === undefined)
            return work({readGrant: () => this.read('grant', grantId, tenant), readClient: id => this.read('client', id, clientScope)});
        let open = true, invoked = false, complete = false, failed = false;
        let value: T | undefined, failure: unknown;
        const remember = (error: unknown): never => {if (!failed) {failed = true; failure = error;} throw error;};
        try {
            const returned = await cadTimingSpan('oauth.active.pair', () => native.call(this.kernel, this.namespace, `mcp/oauth/grant/${grantId}`, tenant, async (reader: PlatformExecutionReadPair) => {
                if (!open || invoked) return remember(unavailable());
                invoked = true;
                try {
                    if (!reader || typeof reader.readFirst !== 'function' || typeof reader.readSecond !== 'function') throw unavailable();
                    let phase = 0, busy = false;
                    const read = async <R extends McpOAuthRecord>(kind: R['kind'], id: string): Promise<McpOAuthStored<R> | null> => {
                        if (!open || busy || failed || phase !== (kind === 'grant' ? 0 : 1)) return remember(unavailable());
                        busy = true;
                        try {
                            const row = await cadTimingSpan(kind === 'grant' ? 'oauth.grant.kernel' : 'oauth.client.kernel', () => kind === 'grant'
                                ? reader.readFirst() : reader.readSecond(`mcp/oauth/client/${id}`));
                            if (row === undefined) throw unavailable();
                            const decoded = this.decode<R>(kind, id, tenant, row);
                            phase++;
                            return decoded;
                        } catch (error) {return remember(error);} finally {busy = false;}
                    };
                    value = await work(Object.freeze({readGrant: () => read<McpOAuthGrantRecord>('grant', grantId), readClient: (id: string) => read<McpOAuthClientRecord>('client', id)}));
                    if (failed) throw failure;
                    if (!open || phase !== 2 || busy) throw unavailable();
                    complete = true;
                    return value;
                } catch (error) {return remember(error);}
            }));
            if (failed) throw failure;
            if (!invoked || !complete || !Object.is(returned, value)) throw unavailable();
            return value as T;
        } finally {open = false;}
    }
    async save<T extends McpOAuthRecord>(value: T, expected: number | null): Promise<McpOAuthStored<T>> {
        const record = (value.kind === 'client' ? oauthClientSchema : oauthGrantSchema).parse(value) as T;
        const tenant = {
            organizationId: record.organizationId, spaceId: record.spaceId
        }, kindId = `mcp.oauth.${record.kind}`;
        const statuses = record.kind === 'client' ? ['active', 'revoked'] : ['pending_consent', 'code_issued', 'active', 'denied', 'revoked'];
        const terminalStatuses = record.kind === 'client' ? ['revoked'] : ['denied', 'revoked'];
        const kind = await this.kernel.getKind(this.namespace, kindId, tenant);
        if (!kind || statuses.some(status => !kind.allowedStatuses.includes(status)))
            await this.kernel.registerKind({
                ...tenant, namespace: this.namespace, kindId, displayName: `MCP OAuth ${record.kind}`, scope: 'platform', lifecycle: 'run', allowedStatuses: statuses, terminalStatuses, defaultMaxAttempts: 1
            });
        const row = await this.kernel.compareAndSetExecution!({
            ...tenant, namespace: this.namespace, executionId: `mcp/oauth/${record.kind}/${record.recordId}`, kindId, status: record.status, attempt: 1, maxAttempts: 1, queuedAt: record.createdAt, startedAt: record.createdAt, changedAt: record.updatedAt, ...(record.kind === 'grant' ? {
                changedBy: record.actor
            } : {}), ...(terminalStatuses.includes(record.status) ? {finishedAt: record.updatedAt} : {}), body: record
        }, expected);
        if (!row)
            throw new McpOAuthError('invalid_grant', 'Authorization changed or was already consumed.', 400);
        return {
            record: row.body, revision: row.revision
        };
    }
}
