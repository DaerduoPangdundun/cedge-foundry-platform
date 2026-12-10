import {copyPlatformLiveOutputProvenance} from "./platform_operation_live_output.js";
import { createHash, randomUUID } from "node:crypto";
import type {
  PlatformOperationDefinition, PlatformOperationIdentity, PlatformOperationOwner,
  PlatformOperationOwnerKind, PlatformOperationResult, PlatformOperationSurface, PlatformOperationJobAdmission, PlatformOperationTarget, PlatformOperationScopeAuthority,
  PlatformOperationSdkAuthoritySnapshot, PlatformOperationSdkGrant
} from "#shared/platform-operations";
import { isReadOnlyPlatformOperation, isSupportedPlatformMcpComputeOperation, isSupportedPlatformMcpLifecycleOperation, isSupportedPlatformGovernedOperation, isSupportedPlatformNativeCommand, platformOperationTargetResourceScope } from "#shared/platform-operations";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import { validateOperationSchema } from "./platform_operation_schema_validation.js";
import { copyPlatformModelAccessContext } from "../model-resources/platform_model_access_context.js";
import { copyPlatformOperationFinalizers } from "./platform_operation_finalizers.js";
import { isPlatformOperationJobAdmission } from "./platform_operation_job_contract.js";
import { isPlatformOperationGovernanceReceipt } from "./platform_operation_governance_contract.js";
import { isPlatformOperationNativeCommandReceipt } from "./platform_operation_native_command_contract.js";
import { isPlatformOperationScopeAuthority, samePlatformOperationScopeAuthority, validScopeAuthorityProvider } from "./platform_operation_scope_authority.js";
import {validPlatformOperationCompletion,type PlatformOperationCompletionProvider} from "./platform_operation_completion_contract.js";
import {createPlatformOperationCompletionRegistry} from "./platform_operation_completion_registry.js";
import {CAD_ASSEMBLY_INPUT_LIMIT} from '#shared/cad-model-preview';

export interface PlatformOperationContext {
  readonly organizationId: string;
  readonly spaceId: string;
  readonly actor: string;
  readonly access: PlatformObjectSetAccessRequest;
  readonly signal?: AbortSignal;
  readonly operation?: Readonly<PlatformOperationIdentity>;
  readonly surface?: PlatformOperationSurface;
  /** Recorded result origin for domain query semantics; never replaces current surface authorization. */
  readonly resultOriginSurface?: PlatformOperationSurface;
  readonly nativeUploadReceiptInputSha256?: string;
}

export interface PlatformOperationContribution {
  resolveScopeAuthority?(context: PlatformOperationContext): Promise<PlatformOperationScopeAuthority>;
  definition: PlatformOperationDefinition;
  /** Domain authorization is reused for both execution and later result reads. */
  authorize(input: Readonly<Record<string, unknown>>, context: PlatformOperationContext): Promise<void>;
  /** SDK catalog/grant validation must resolve the target through the owning domain. */
  authorizeTarget?(target: Readonly<PlatformOperationTarget>, context: PlatformOperationContext): Promise<void>;
  /** Trusted domain resolver: requested snapshots select a version but never establish its authority. */
  resolveSdkGrant?(target: Readonly<PlatformOperationTarget>, requestedAuthority: Readonly<PlatformOperationSdkAuthoritySnapshot> | undefined, context: PlatformOperationContext): Promise<PlatformOperationSdkAuthoritySnapshot>;
  execute?(input: Readonly<Record<string, unknown>>, context: PlatformOperationContext): Promise<unknown>;
  /** Await durable domain admission only; the existing domain worker owns execution. */
  admit?(input: Readonly<Record<string, unknown>>, context: PlatformOperationContext): Promise<PlatformOperationJobAdmission>;
  /** The native owner reopens actual work/results; this never installs a second execution queue. */
  completion?: PlatformOperationCompletionProvider;
  authorizeResult?(input: Readonly<Record<string, unknown>>, data: unknown, context: PlatformOperationContext): Promise<void>;
  /** Results delivered from the owning store can skip a second record for HTTP and MCP calls. */
  ephemeralDelivery?(result: PlatformOperationResult, surface: "http" | "mcp"): boolean;
  isReady?: () => boolean;
}

export interface PlatformOperationOwnerContribution {
  owner: PlatformOperationOwner;
  operations: PlatformOperationContribution[];
}

export interface PlatformOperationInvocation {
  surface: PlatformOperationSurface;
  expected?: Pick<PlatformOperationIdentity, "version" | "generation">;
  signal?: AbortSignal;
}

/** Supplied by the current trusted transport, never restored from stored result JSON. */
export interface PlatformOperationResultAuthorization {
  delivery?: boolean;
  surface?: PlatformOperationSurface;
  signal?: AbortSignal;
  /** Supplied by the storage adapter when the original upload bytes were compacted. */
  nativeUploadReceiptInputSha256?: string;
}

export class PlatformOperationError extends Error {
  constructor(readonly code: string, message: string, readonly status = 400, readonly details?: { limitBytes: number }) {
    super(message);
  }
}

type Entry = PlatformOperationContribution & { identity: PlatformOperationIdentity };
type EntryPurpose = "invocation" | "completion_read" | "origin_read" | "definition_catalog";
const SURFACES = new Set(["mcp", "http", "agent", "workflow", "application"]);
const RESERVED_INPUTS = new Set([
  "actor", "principal", "objectAccess", "credentialActor", "organizationId", "spaceId", "projectId",
  "resourceId", "resourceType", "projectBinding", "unrestricted", "elevation", "sourceAccessMode"
]);

/** Trusted server composition owns registration; no transport accepts handlers or execution context. */
export function createPlatformOperationRegistry(reservedNames: Iterable<string> = []) {
  const reserved = new Set(reservedNames);
  let entries = new Map<string, Entry>();
  let generation = randomUUID();

  function ready(entry: Entry,completionRead=false) {
    try { return completionRead&&entry.completion?.isReady ? entry.completion.isReady()===true : !entry.isReady || entry.isReady() === true; } catch { return false; }
  }

  function visible(entry: Entry, access: PlatformObjectSetAccessRequest | undefined, surface?: PlatformOperationSurface, purpose: EntryPurpose = "invocation") {
    try {
      requireContext(access);
      if (entry.definition.allowedPrincipalSources && !entry.definition.allowedPrincipalSources.includes(access?.principal?.source as "verified_session" | "api_key" | "function_runtime" | "mcp_oauth")) return false;
      if (purpose !== 'definition_catalog') {
        if (entry.definition.resourceRequired && (!access?.resourceId || !access.resourceType)) return false;
        if (entry.definition.scope === "project" && !access?.projectId) return false;
        if (entry.definition.resourceTypes && (!access?.resourceId || !access.resourceType || !entry.definition.resourceTypes.includes(access.resourceType))) return false;
      }
      if (!entry.definition.requiredPermissions.every((permission) => access?.principal?.permissions?.includes(permission))) return false;
      return (!surface || entry.definition.surfaces.includes(surface)) && (purpose === "origin_read" || ready(entry,purpose === "completion_read"));
    } catch { return false; }
  }

  function requireEntry(name: string, access: PlatformObjectSetAccessRequest, invocation?: PlatformOperationInvocation, purpose: EntryPurpose = "invocation") {
    const entry = entries.get(name);
    if (!entry || !visible(entry, access, invocation?.surface,purpose)) {
      throw new PlatformOperationError("operation_unavailable", "Operation is unavailable in the current scope.", 404);
    }
    if (invocation?.expected && (invocation.expected.version !== entry.identity.version || invocation.expected.generation !== entry.identity.generation)) {
      throw new PlatformOperationError("operation_changed", "Operation changed; refresh the capability catalog.", 409);
    }
    if (purpose === "invocation" && entry.definition.projectAccess === "write" && access.mode !== "use") {
      throw new PlatformOperationError("operation_forbidden", "Operation requires authorized project use access.", 403);
    }
    return entry;
  }

  function requireContract(identity: Omit<PlatformOperationIdentity, "generation">, access: PlatformObjectSetAccessRequest, surface: PlatformOperationSurface, purpose: EntryPurpose = "invocation") {
    const entry = requireEntry(identity.apiName, access, { surface },purpose);
    if (identity.operationId !== entry.identity.operationId || identity.version !== entry.identity.version
      || identity.contractDigest !== entry.identity.contractDigest || identity.owner.kind !== entry.identity.owner.kind
      || identity.owner.id !== entry.identity.owner.id || identity.owner.version !== entry.identity.owner.version) {
      throw new PlatformOperationError("operation_changed", "Operation contract is no longer available.", 409);
    }
    return entry;
  }

  async function readScopeAuthority(entry: Entry, context: PlatformOperationContext,completionRead=false): Promise<PlatformOperationScopeAuthority | undefined> {
    if (!entry.definition.scopeAuthority) return undefined;
    let witness: unknown;
    try { witness = await entry.resolveScopeAuthority!(context); }
    catch (error) {
      if (error instanceof PlatformOperationError) throw error;
      throw new PlatformOperationError("operation_scope_unavailable", "Operation is unavailable in the current installation scope.", 503);
    }
    if (!isPlatformOperationScopeAuthority(witness) || witness.provider !== entry.definition.scopeAuthority.provider) {
      throw new PlatformOperationError("invalid_scope_authority", "Operation scope authority is invalid.", 503);
    }
    if (entries.get(entry.identity.apiName) !== entry || !visible(entry, context.access, context.surface,completionRead ? "completion_read" : "invocation")) {
      throw new PlatformOperationError("operation_changed", "Operation changed while authorizing its installation scope.", 409);
    }
    return freeze({ provider: witness.provider, revision: witness.revision });
  }

  async function assertScopeAuthority(entry: Entry, context: PlatformOperationContext, expected: PlatformOperationScopeAuthority | undefined): Promise<void> {
    const current = await readScopeAuthority(entry, context);
    if (!samePlatformOperationScopeAuthority(current, expected)) {
      throw new PlatformOperationError("operation_scope_changed", "Operation installation authorization changed before delivery.", 409);
    }
  }

  function replaceEntries(kind: PlatformOperationOwnerKind, owners: PlatformOperationOwnerContribution[], remove: (entry: Entry) => boolean, commit = true): void {
    const next = new Map([...entries].filter(([, entry]) => !remove(entry)));
    const nextGeneration = randomUUID();
    const ownerIds = new Set<string>();
    const operationIds = new Set([...next.values()].map((entry) => `${entry.definition.operationId}@${entry.definition.version}`));
    for (const ownerContribution of owners) {
      const { owner, operations } = ownerContribution;
      if (owner.kind !== kind || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(owner.id) || ownerIds.has(owner.id)) {
        throw new Error("Invalid or duplicate operation owner.");
      }
      ownerIds.add(owner.id);
      for (const contribution of operations) {
        const definition = structuredClone(contribution.definition);
        validateDefinition(definition, owner, contribution);
        const versionId = `${definition.operationId}@${definition.version}`;
        if (reserved.has(definition.apiName) || next.has(definition.apiName) || operationIds.has(versionId)) {
          throw new Error(`Duplicate or reserved operation: ${definition.apiName}`);
        }
        operationIds.add(versionId);
        const identity: PlatformOperationIdentity = {
          operationId: definition.operationId, apiName: definition.apiName, version: definition.version,
          owner: definition.owner, generation: nextGeneration, contractDigest: contractDigest(definition)
        };
        next.set(definition.apiName, { ...contribution,
          ...(contribution.completion?{completion:Object.freeze({...contribution.completion})}:{}),
          definition: freeze(definition), identity: freeze(identity) });
      }
    }
    // No live state is changed until every contribution has been validated.
    if (commit) { entries = next; generation = nextGeneration; }
  }

  return {
    ...createPlatformOperationCompletionRegistry({
      entry:(identity,access,surface)=>requireContract(identity,access,surface,"completion_read"),context:requireContext,
      current:(entry,context)=>{if(entries.get(entry.identity.apiName)!==entry||!visible(entry,context.access,context.surface,"completion_read"))
        throw new PlatformOperationError("operation_changed","Native task operation changed before delivery.",409);},
      scope:(entry,context)=>readScopeAuthority(entry,context,true),input:(entry,value)=>operationInput(entry.definition,value),json:boundedJson,freeze,
      fail:(code,message,status)=>{throw new PlatformOperationError(code,message,status);}
    }),
    /** Replace all owners of one kind in one transaction. Missing owners are revoked. */
    replace(kind: PlatformOperationOwnerKind, owners: PlatformOperationOwnerContribution[]): void {
      replaceEntries(kind, owners, entry => entry.definition.owner.kind === kind);
    },
    /** Activate or revoke one owner without replacing sibling owners or their live identities. */
    replaceOwner(owner: PlatformOperationOwner, operations: PlatformOperationContribution[]): void {
      replaceEntries(owner.kind, [{ owner, operations }], entry => entry.definition.owner.kind === owner.kind && entry.definition.owner.id === owner.id);
    },
    /** Preflight against current siblings without changing any live activation identity. */
    validateOwner(owner: PlatformOperationOwner, operations: PlatformOperationContribution[]): void {
      replaceEntries(owner.kind, [{ owner, operations }], entry => entry.definition.owner.kind === owner.kind && entry.definition.owner.id === owner.id, false);
    },
    snapshot(): { generation: string; definitions: PlatformOperationDefinition[] } {
      return { generation, definitions: [...entries.values()].map((entry) => structuredClone(entry.definition)) };
    },
    describe(name: string): PlatformOperationDefinition | null {
      const entry = entries.get(name);
      return entry && ready(entry) ? structuredClone(entry.definition) : null;
    },
    deliversWithoutStorage(name: string, result: PlatformOperationResult, surface: PlatformOperationSurface, preserveResultReference = false): boolean {
      const entry = entries.get(name);
      return entry?.definition.resultRetention === "ephemeral"
        || (!preserveResultReference && (surface === "http" || surface === "mcp") && entry?.ephemeralDelivery?.(result, surface) === true);
    },
    list(access: PlatformObjectSetAccessRequest | undefined, surface?: PlatformOperationSurface) {
      return [...entries.values()].filter((entry) => visible(entry, access, surface))
        .map((entry) => ({ definition: structuredClone(entry.definition), identity: structuredClone(entry.identity) }));
    },
    /** Definition discovery never establishes a target grant; invocation still requires its real scope. */
    listAccountProjectDefinitions(access:PlatformObjectSetAccessRequest,surface:PlatformOperationSurface){
      return [...entries.values()].filter(entry=>entry.definition.scope==='project'&&visible(entry,access,surface,'definition_catalog'))
        .map(entry=>({definition:structuredClone(entry.definition),identity:structuredClone(entry.identity)}));
    },
    /** Trusted Task creation/recovery catalog. Ordinary tool discovery keeps its original admission readiness. */
    listTaskContracts(access: PlatformObjectSetAccessRequest, surface: PlatformOperationSurface) {
      if (access.mode !== "use") return [];
      return [...entries.values()].filter(entry => entry.definition.job?.completion && entry.completion && visible(entry, access, surface, "completion_read"))
        .map(entry => ({definition: structuredClone(entry.definition), identity: structuredClone(entry.identity),
          canAdmit: ready(entry), canRecover: typeof entry.completion?.recoverAdmission === "function"}));
    },
    assertCurrent(identity: PlatformOperationIdentity, access: PlatformObjectSetAccessRequest, surface: PlatformOperationSurface): void {
      requireEntry(identity.apiName, requireContext(access).access, { surface, expected: identity });
    },
    /** Background tasks survive unchanged restarts, but not contract, owner or authority changes. */
    assertContract(identity: Omit<PlatformOperationIdentity, "generation">, access: PlatformObjectSetAccessRequest, surface: PlatformOperationSurface): void {
      requireContract(identity, requireContext(access).access, surface);
    },
    /** Registered origin only: native owners must separately authorize every result and original installation witness. No execution permission is created. */
    assertResultOriginContract(identity: Omit<PlatformOperationIdentity, "generation">, access: PlatformObjectSetAccessRequest, surface: PlatformOperationSurface): void {
      requireContract(identity, requireContext(access).access, surface, "origin_read");
    },
    /** Native consumers recover the current activation identity without inventing a generation or admitting work. */
    resolveResultOriginIdentity(identity: Omit<PlatformOperationIdentity, "generation">, access: PlatformObjectSetAccessRequest, surface: PlatformOperationSurface): PlatformOperationIdentity {
      return structuredClone(requireContract(identity, requireContext(access).access, surface, "origin_read").identity);
    },
    async authorizeScope(name: string, access: PlatformObjectSetAccessRequest, surface: PlatformOperationSurface): Promise<void> {
      const verified = requireContext(access), entry = requireEntry(name, verified.access, { surface });
      await readScopeAuthority(entry, Object.freeze({ ...verified, operation: entry.identity, surface }));
    },
    async authorizeTarget(identity: Omit<PlatformOperationIdentity, "generation">, target: PlatformOperationTarget,
      access: PlatformObjectSetAccessRequest, surface: PlatformOperationSurface): Promise<void> {
      const verified = requireContext(access);
      const entry = requireContract(identity, verified.access, surface);
      if (!entry.definition.sdk || !(isReadOnlyPlatformOperation(entry.definition) || isSupportedPlatformMcpComputeOperation(entry.definition)) || !entry.authorizeTarget
        || entry.definition.sdk.target !== target.kind || platformOperationTargetResourceScope(target).resourceId !== verified.access.resourceId
        || platformOperationTargetResourceScope(target).resourceType !== verified.access.resourceType) {
        throw new PlatformOperationError("operation_sdk_forbidden", "Operation is not available for this application's exact target.", 403);
      }
      const context = Object.freeze({ ...verified, operation: entry.identity, surface });
      const witness = await readScopeAuthority(entry, context);
      await entry.authorizeTarget(freeze(structuredClone(target)), context);
      await assertScopeAuthority(entry, context, witness);
      if (entries.get(identity.apiName) !== entry || !visible(entry, verified.access, surface)) {
        throw new PlatformOperationError("operation_changed", "Operation changed while authorizing its target.", 409);
      }
    },
    async resolveSdkGrant(identity: Omit<PlatformOperationIdentity, "generation">, target: PlatformOperationTarget,
      requestedAuthority: PlatformOperationSdkAuthoritySnapshot | undefined, access: PlatformObjectSetAccessRequest, surface: PlatformOperationSurface): Promise<PlatformOperationSdkGrant> {
      const verified = requireContext(access), entry = requireContract(identity, verified.access, surface);
      const policy = entry.definition.sdk;
      if (!policy?.authority || !policy.requestPins || !entry.resolveSdkGrant) throw new PlatformOperationError("operation_sdk_policy_required", "This operation has no explicit SDK grant policy.", 403);
      if (requestedAuthority && !validSdkSnapshot(requestedAuthority)) throw new PlatformOperationError("invalid_sdk_authority", "Requested SDK authority is invalid.", 400);
      await this.authorizeTarget(identity, target, access, surface);
      const context = Object.freeze({...verified, operation: entry.identity, surface});
      const witness = await readScopeAuthority(entry, context);
      const snapshot = boundedJson(await entry.resolveSdkGrant(freeze(structuredClone(target)), requestedAuthority ? freeze(structuredClone(requestedAuthority)) : undefined, context), 32768) as PlatformOperationSdkAuthoritySnapshot;
      if (!validSdkSnapshot(snapshot) || snapshot.provider !== policy.authority.provider) throw new PlatformOperationError("invalid_sdk_authority", "Domain SDK authority snapshot is invalid.", 503);
      const properties = entry.definition.inputSchema.properties as Record<string, Record<string, unknown>>;
      const requestPins: PlatformOperationSdkGrant["requestPins"] = {};
      for (const [property, source] of Object.entries(policy.requestPins)) {
        const root = entry.definition.inputSchema;
        const pinSchema = {...(root.$schema ? {$schema: root.$schema} : {}), ...(root.$defs ? {$defs: root.$defs} : {}),
          ...(root.definitions ? {definitions: root.definitions} : {}), properties, allOf: [properties[property]!]};
        if (!Object.hasOwn(snapshot.values, source) || !validateOperationSchema(pinSchema, snapshot.values[source]).valid) throw new PlatformOperationError("invalid_sdk_pin", "Domain SDK request pin does not match the real operation input schema.", 503);
        requestPins[property] = snapshot.values[source]!;
      }
      await assertScopeAuthority(entry, context, witness);
      if (entries.get(identity.apiName) !== entry || !visible(entry, context.access, surface)) throw new PlatformOperationError("operation_changed", "Operation changed while resolving its SDK authority.", 409);
      return freeze({authoritySnapshot: snapshot, requestPins});
    },
    async invoke(name: string, input: unknown, access: PlatformObjectSetAccessRequest, invocation: PlatformOperationInvocation): Promise<PlatformOperationResult> {
      const verified = requireContext(access, invocation.signal);
      const entry = requireEntry(name, verified.access, invocation);
      const context = Object.freeze({ ...verified, operation: entry.identity, surface: invocation.surface });
      const execution: PlatformOperationResult["execution"] = {
        actor: context.actor, organizationId: context.organizationId, spaceId: context.spaceId, surface: invocation.surface,
        ...(context.access.projectId ? { projectId: context.access.projectId } : {}),
        ...(context.access.resourceId ? { resourceId: context.access.resourceId } : {}),
        ...(context.access.resourceType ? { resourceType: context.access.resourceType } : {})
      };
      const base = { kind: "platform_operation_result" as const, operation: structuredClone(entry.identity), execution };
      try {
        const args = operationInput(entry.definition, input);
        const witness = await readScopeAuthority(entry, context);
        if (witness) execution.scopeAuthority = witness;
        invocation.signal?.throwIfAborted();
        await entry.authorize(args, context);
        await assertScopeAuthority(entry, context, witness);
        // A revocation while an ACL lookup was in progress must prevent dispatch.
        if (entries.get(name) !== entry || !visible(entry, context.access, invocation.surface)) throw new PlatformOperationError("operation_changed", "Operation changed; refresh the capability catalog.", 409);
        invocation.signal?.throwIfAborted();
        const value = entry.definition.execution === "job" ? await entry.admit!(args, context) : await entry.execute!(args, context);
        await assertScopeAuthority(entry, context, witness);
        invocation.signal?.throwIfAborted();
        if (entries.get(name) !== entry || !visible(entry, context.access, invocation.surface)) {
          throw new PlatformOperationError("operation_changed", "Operation changed while executing; refresh the capability catalog.", 409);
        }
        const data = freeze(copyPlatformLiveOutputProvenance(value,boundedJson(value, 512 * 1024)));
        if (entry.definition.job && !isPlatformOperationJobAdmission(data, entry.definition.job.provider)) {
          throw new PlatformOperationError("invalid_output", "Operation did not return a valid domain task reference.", 502);
        }
        if (entry.definition.governance && !isPlatformOperationGovernanceReceipt(data, entry.definition.governance)) {
          throw new PlatformOperationError("invalid_output", "Operation did not return a valid native governance receipt.", 502);
        }
        if (entry.definition.nativeCommand && !isPlatformOperationNativeCommandReceipt(data, entry.definition.nativeCommand)) {
          throw new PlatformOperationError("invalid_output", "Operation did not return a valid native command receipt.", 502);
        }
        if (!validateOperationSchema(entry.definition.outputSchema, data).valid) {
          throw new PlatformOperationError("invalid_output", "Operation result does not match its declared schema.", 502);
        }
        if (entry.authorizeResult) await entry.authorizeResult(args, data, context);
        await assertScopeAuthority(entry, context, witness);
        if (entries.get(name) !== entry || !visible(entry, context.access, invocation.surface)) {
          throw new PlatformOperationError("operation_changed", "Operation changed before result delivery.", 409);
        }
        return { ...base, ok: true, data };
      } catch (error) {
        const known = error instanceof PlatformOperationError;
        const limitBytes = known ? error.details?.limitBytes : undefined;
        const failure = known && limitBytes !== undefined && Number.isSafeInteger(limitBytes) && limitBytes >= 0
          ? { code: error.code, status: error.status, limitBytes }
          : undefined;
        return { ...base, ok: false, error: {
          code: known ? error.code : invocation.signal?.aborted ? "operation_cancelled" : "operation_failed",
          message: known ? error.message : invocation.signal?.aborted ? "Operation was cancelled." : "Operation execution failed."
        }, ...(failure ? { failure } : {}) };
      }
    },
    async authorizeResult(name: string, input: unknown, result: PlatformOperationResult, access: PlatformObjectSetAccessRequest, options: PlatformOperationResultAuthorization = {}): Promise<void> {
      const verified = requireContext(access, options.signal);
      // Reading a native receipt does not submit its command again. Its owner still
      // reopens the signed receipt and current target ACL through authorizeResult.
      const receiptRead = entries.get(name)?.definition.nativeCommand !== undefined;
      const entry = requireEntry(name, verified.access, options.surface ? {surface: options.surface} : undefined, receiptRead ? "completion_read" : "invocation");
      if (entry.definition.resultRetention === "ephemeral" && !options.delivery) {
        throw new PlatformOperationError("operation_result_unavailable", "This operation does not retain results.", 404);
      }
      const nativeUploadReceiptInputSha256 = options.nativeUploadReceiptInputSha256;
      if (nativeUploadReceiptInputSha256 !== undefined && (options.delivery || !result.ok
        || !validNativeUploadInputBudget(entry.definition) || !/^[a-f0-9]{64}$/u.test(nativeUploadReceiptInputSha256))) {
        throw new PlatformOperationError("invalid_result", "Saved native upload receipt is invalid.", 404);
      }
      const executed = result.execution;
      if(executed?.surface!==undefined&&!SURFACES.has(executed.surface))throw new PlatformOperationError("invalid_result_origin","Saved operation execution origin is invalid.",404);
      const context = Object.freeze({ ...verified, operation: entry.identity, ...(options.surface ? {surface: options.surface} : {}),
        ...(executed?.surface?{resultOriginSurface:executed.surface}:{}),
        ...(nativeUploadReceiptInputSha256 ? { nativeUploadReceiptInputSha256 } : {}) });
      if (!executed || executed.actor !== context.actor || executed.organizationId !== context.organizationId || executed.spaceId !== context.spaceId
        || executed.projectId !== context.access.projectId || executed.resourceId !== context.access.resourceId || executed.resourceType !== context.access.resourceType) {
        throw new PlatformOperationError("operation_result_forbidden", "Operation result is not available in this execution scope.", 404);
      }
      if (result.operation.apiName !== name || result.operation.operationId !== entry.identity.operationId
        || result.operation.version !== entry.identity.version || result.operation.contractDigest !== entry.identity.contractDigest
        || result.operation.owner?.kind !== entry.identity.owner.kind || result.operation.owner?.id !== entry.identity.owner.id
        || result.operation.owner?.version !== entry.identity.owner.version) {
        throw new PlatformOperationError("operation_changed", "Operation result is no longer available.", 404);
      }
      try {
        const saved = executed.scopeAuthority;
        if (entry.definition.scopeAuthority ? !isPlatformOperationScopeAuthority(saved) || saved.provider !== entry.definition.scopeAuthority.provider : saved !== undefined) {
          throw new PlatformOperationError("invalid_scope_authority", "Saved operation scope authority is invalid.", 404);
        }
        const witness = await readScopeAuthority(entry, context);
        if (options.delivery && !samePlatformOperationScopeAuthority(saved, witness)) {
          throw new PlatformOperationError("operation_scope_changed", "Operation installation authorization changed during storage.", 409);
        }
        const args = operationInput(entry.definition, input, nativeUploadReceiptInputSha256 !== undefined);
        await entry.authorize(args, context);
        if (result.ok) {
          const data = freeze(options.delivery?copyPlatformLiveOutputProvenance(result.data,boundedJson(result.data, 512 * 1024)):boundedJson(result.data, 512 * 1024));
          if (entry.definition.job && !isPlatformOperationJobAdmission(data, entry.definition.job.provider)) throw new PlatformOperationError("invalid_result", "Saved task reference is invalid.", 404);
          if (entry.definition.governance && !isPlatformOperationGovernanceReceipt(data, entry.definition.governance)) throw new PlatformOperationError("invalid_result", "Saved governance receipt is invalid.", 404);
          if (entry.definition.nativeCommand && !isPlatformOperationNativeCommandReceipt(data, entry.definition.nativeCommand)) throw new PlatformOperationError("invalid_result", "Saved native command receipt is invalid.", 404);
          if (!validateOperationSchema(entry.definition.outputSchema, data).valid) throw new PlatformOperationError("invalid_result", "Saved operation result is invalid.", 404);
          if (entry.authorizeResult) await entry.authorizeResult(args, data, context);
        }
        await assertScopeAuthority(entry, context, witness);
      } catch (error) {
        if (error instanceof PlatformOperationError) throw new PlatformOperationError(error.code, error.message, error.status);
        const status = (error as { status?: unknown } | null)?.status;
        throw new PlatformOperationError("operation_result_forbidden", "Operation result authorization is unavailable.",
          typeof status === "number" && status >= 400 && status < 500 ? 404 : 503);
      }
      options.signal?.throwIfAborted();
      if (entries.get(name) !== entry || !visible(entry, context.access, options.surface)) throw new PlatformOperationError("operation_changed", "Operation result is no longer available.", 404);
    }
  };
}

export type PlatformOperationRegistry = ReturnType<typeof createPlatformOperationRegistry>;

function contractDigest(definition: PlatformOperationDefinition): string {
  const { title: _title, description: _description, ...semantic } = definition;
  const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical)
    : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, child]) => [key, canonical(child)])) : value;
  return createHash("sha256").update(JSON.stringify(canonical(semantic))).digest("hex");
}

function requireContext(access: PlatformObjectSetAccessRequest | undefined, signal?: AbortSignal): PlatformOperationContext {
  if (!access?.principal?.id?.trim() || !access.organizationId?.trim() || !access.spaceId?.trim()) {
    throw new PlatformOperationError("unauthenticated_operation", "Operation requires a server-verified identity and tenant.", 401);
  }
  if ((access.resourceId || access.resourceType) && !access.projectId) {
    throw new PlatformOperationError("invalid_scope", "Operation resource scope requires a project.", 403);
  }
  const snapshot = structuredClone(access);
  copyPlatformModelAccessContext(access, snapshot);
  copyPlatformOperationFinalizers(access, snapshot);
  freeze(snapshot);
  return Object.freeze({ actor: snapshot.principal!.id!, organizationId: snapshot.organizationId!, spaceId: snapshot.spaceId!, access: snapshot, signal });
}

function operationInput(definition: PlatformOperationDefinition, input: unknown, compactedUploadReceipt = false): Readonly<Record<string, unknown>> {
  const args = boundedJson(input, definition.inputByteLimit ?? 64 * 1024);
  if (args && typeof args === "object" && Object.keys(args).some((key) => RESERVED_INPUTS.has(key))) {
    throw new PlatformOperationError("invalid_input", "Operation arguments cannot contain server-owned context.");
  }
  let schema = definition.inputSchema;
  if (compactedUploadReceipt) {
    const { contentBase64: _contentBase64, ...properties } = (schema.properties ?? {}) as Record<string, unknown>;
    schema = { ...schema, properties, required: ["uploadId", "index", "sha256"] };
  }
  const validation = validateOperationSchema(schema, args);
  if (!validation.valid) throw new PlatformOperationError("invalid_input", "Invalid operation arguments.");
  return freeze(args as Record<string, unknown>);
}

function validateDefinition(definition: PlatformOperationDefinition, owner: PlatformOperationOwner, contribution: PlatformOperationContribution) {
  if (!definition || definition.owner.kind !== owner.kind || definition.owner.id !== owner.id || definition.owner.version !== owner.version
    || !/^[a-z0-9][a-z0-9_.-]{1,127}$/.test(definition.operationId)
    || !/^\d+\.\d+\.\d+$/.test(definition.version)
    || definition.apiName.length > 128 || !/^[a-z0-9_.-]+$/.test(definition.apiName)
    || !definition.apiName.startsWith(`${owner.kind}.${owner.id}.`) || !definition.apiName.endsWith(`.v${definition.version.split(".")[0]}`)
    || !definition.title?.trim() || !definition.description?.trim()
    || !["project", "tenant"].includes(definition.scope)
    || (definition.resourceRequired !== undefined && (typeof definition.resourceRequired !== "boolean" || definition.scope !== "project"))
    || (definition.resourceTypes !== undefined && (definition.scope !== "project" || !Array.isArray(definition.resourceTypes)
      || !definition.resourceTypes.length || definition.resourceTypes.some((type) => typeof type !== "string" || !type.trim())))
    || (definition.resultAccess !== undefined && !["same_authorized_input", "custom"].includes(definition.resultAccess))
    || (definition.resultRetention !== undefined && (definition.resultRetention !== "ephemeral" || !(isReadOnlyPlatformOperation(definition) || isSupportedPlatformMcpComputeOperation(definition))
      || !Array.isArray(definition.surfaces) || definition.surfaces.some(surface => surface !== "http" && surface !== "mcp")))
    || (definition.externalInteraction !== undefined && typeof definition.externalInteraction !== "boolean")
    || (definition.resultAccess === "custom" ? typeof contribution.authorizeResult !== "function" : contribution.authorizeResult !== undefined)
    || (contribution.ephemeralDelivery !== undefined && (typeof contribution.ephemeralDelivery !== "function"
      || owner.kind !== "platform" || definition.execution !== "sync" || definition.resultAccess !== "custom"
      || !(isReadOnlyPlatformOperation(definition) || (definition.nativeCommand && validNativeUploadInputBudget(definition)))))
    || (definition.projectAccess !== undefined && !["read", "write"].includes(definition.projectAccess))
    || (definition.inputByteLimit !== undefined && !validNativeUploadInputBudget(definition) && !validCadModelingInputBudget(definition))
    || (definition.sdk !== undefined && (!definition.sdk || typeof definition.sdk !== "object" || Array.isArray(definition.sdk)
      || Object.keys(definition.sdk).some((key) => !["target", "authority", "requestPins", "resourceStates"].includes(key)) || !["project", "ontology_resource", "project_resource", "data_connection_source"].includes(definition.sdk.target)
      || definition.scope !== "project" || !(isReadOnlyPlatformOperation(definition) || isSupportedPlatformMcpComputeOperation(definition)) || typeof contribution.authorizeTarget !== "function"))
    || (definition.sdk === undefined && contribution.authorizeTarget !== undefined)
    || !validSdkPolicy(definition, contribution)
    || (definition.scopeAuthority !== undefined ? !definition.scopeAuthority || typeof definition.scopeAuthority !== "object"
      || Array.isArray(definition.scopeAuthority) || Object.keys(definition.scopeAuthority).length !== 1
      || !validScopeAuthorityProvider(definition.scopeAuthority.provider) || typeof contribution.resolveScopeAuthority !== "function"
      : contribution.resolveScopeAuthority !== undefined)
    || (definition.allowedPrincipalSources !== undefined && (!Array.isArray(definition.allowedPrincipalSources)
      || !definition.allowedPrincipalSources.length || new Set(definition.allowedPrincipalSources).size !== definition.allowedPrincipalSources.length
      || definition.allowedPrincipalSources.some((source) => !["verified_session", "api_key", "function_runtime", "mcp_oauth"].includes(source))))
    || !validExecution(definition, contribution)
    || !validPlatformOperationCompletion(definition,contribution.completion)
    || !Array.isArray(definition.requiredPermissions) || definition.requiredPermissions.some((permission) => typeof permission !== "string" || !permission.trim())
    || !Array.isArray(definition.surfaces) || !definition.surfaces.length || definition.surfaces.some((surface) => !SURFACES.has(surface))
    || typeof contribution.authorize !== "function"
    || (contribution.isReady !== undefined && typeof contribution.isReady !== "function")) {
    throw new Error("Invalid operation contribution; supported execution handlers and task lifecycle policies are required.");
  }
  if (definition.inputSchema.type !== "object" || definition.inputSchema.additionalProperties !== false
    || Object.keys((definition.inputSchema.properties ?? {}) as object).some((key) => RESERVED_INPUTS.has(key))) {
    throw new Error("Operation inputs must be closed business arguments without server-owned context fields.");
  }
  for (const schema of [definition.inputSchema, definition.outputSchema]) {
    if (schema.$schema && schema.$schema !== "https://json-schema.org/draft/2020-12/schema") throw new Error("Operation contracts require JSON Schema 2020-12.");
    const validation = validateOperationSchema(schema, undefined);
    if (!validation.valid && validation.schemaInvalid) throw new Error("Invalid operation schema.");
  }
}

/** A platform-owned fixed exception, never an arbitrary plugin/caller budget. */
function validNativeUploadInputBudget(definition: PlatformOperationDefinition): boolean {
  return definition.inputByteLimit === 384 * 1024
    && definition.owner.kind === "platform" && definition.owner.id === "files" && definition.owner.version === "1.0.0"
    && definition.apiName === "platform.files.upload.chunk.v1" && definition.operationId === "platform.files.upload.chunk" && definition.version === "1.0.0"
    && definition.nativeCommand?.provider === "platform.files.upload.v1" && definition.nativeCommand.action === "chunk"
    && definition.scope === "project" && definition.projectAccess === "write" && definition.resultAccess === "custom"
    && isSupportedPlatformNativeCommand(definition)
    && Boolean(definition.allowedPrincipalSources && [2,3].includes(definition.allowedPrincipalSources.length)
      && definition.allowedPrincipalSources.includes("verified_session") && definition.allowedPrincipalSources.includes("api_key")
      && definition.allowedPrincipalSources.every(source => source === "verified_session" || source === "api_key" || source === "mcp_oauth"))
    && definition.surfaces.length === 2 && definition.surfaces.includes("http") && definition.surfaces.includes("mcp");
}

/** The authored assembly request stays below the MCP HTTP and native connector envelopes. */
function validCadModelingInputBudget(definition: PlatformOperationDefinition): boolean {
  return definition.inputByteLimit === CAD_ASSEMBLY_INPUT_LIMIT
    && definition.owner.kind === 'platform' && definition.owner.id === 'cad' && definition.owner.version === '1.0.0'
    && definition.apiName === 'platform.cad.modeling.preview.v1' && definition.operationId === 'platform.cad.modeling.preview'
    && definition.version === '1.0.0' && definition.scope === 'project' && definition.projectAccess === 'write'
    && definition.effect === 'compute' && definition.execution === 'sync' && definition.resultRetention === 'ephemeral'
    && definition.resultAccess === 'custom' && isSupportedPlatformMcpComputeOperation(definition)
    && definition.sdk?.target === 'project' && definition.sdk.authority?.provider === 'platform.cad.modeling.authority.v1'
    && definition.allowedPrincipalSources?.length === 2 && definition.allowedPrincipalSources.includes('verified_session')
    && definition.allowedPrincipalSources.includes('mcp_oauth')
    && definition.surfaces.length === 2 && definition.surfaces.includes('http') && definition.surfaces.includes('mcp');
}

function validExecution(definition: PlatformOperationDefinition, contribution: PlatformOperationContribution): boolean {
  if (definition.nativeCommand !== undefined) {
    return Boolean(definition.nativeCommand && typeof definition.nativeCommand === "object" && !Array.isArray(definition.nativeCommand)
      && Object.keys(definition.nativeCommand).every(key => ["provider", "action", "statuses"].includes(key))
      && isSupportedPlatformNativeCommand(definition) && typeof contribution.execute === "function" && contribution.admit === undefined);
  }
  if (definition.governance !== undefined) {
    return Boolean(definition.governance && typeof definition.governance === "object" && !Array.isArray(definition.governance)
      && Object.keys(definition.governance).every((key) => ["provider", "action"].includes(key))
      && isSupportedPlatformGovernedOperation(definition) && typeof contribution.execute === "function" && contribution.admit === undefined);
  }
  if (definition.job !== undefined) {
    if (!definition.job || typeof definition.job !== "object" || Array.isArray(definition.job)
      || Object.keys(definition.job).some((key) => !["provider", "action", "completion"].includes(key))
      || !isSupportedPlatformMcpLifecycleOperation(definition)) return false;
    return definition.execution === "job"
      ? typeof contribution.admit === "function" && contribution.execute === undefined
      : typeof contribution.execute === "function" && contribution.admit === undefined;
  }
  return definition.execution === "sync" && ["read", "compute"].includes(definition.effect)
    && typeof contribution.execute === "function" && contribution.admit === undefined;
}

function validSdkSnapshot(value: PlatformOperationSdkAuthoritySnapshot): boolean {
  return Boolean(value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).every(key => ["provider", "revision", "values"].includes(key))
    && validScopeAuthorityProvider(value.provider) && /^[a-f0-9]{64}$/.test(value.revision) && value.values && typeof value.values === "object" && !Array.isArray(value.values)
    && Object.keys(value.values).length <= 64 && Object.entries(value.values).every(([key, item]) => /^[A-Za-z][A-Za-z0-9_]{0,127}$/.test(key)
      && (item === null || typeof item === "boolean" || typeof item === "number" && Number.isFinite(item) || typeof item === "string" && item.length <= 4096)));
}
function validSdkPolicy(definition: PlatformOperationDefinition, contribution: PlatformOperationContribution): boolean {
  const sdk = definition.sdk;
  if (sdk?.resourceStates !== undefined && (!sdk.authority || !["project_resource", "data_connection_source"].includes(sdk.target)
    || !Array.isArray(sdk.resourceStates) || !sdk.resourceStates.length || sdk.resourceStates.length > 2 || new Set(sdk.resourceStates).size !== sdk.resourceStates.length
    || sdk.resourceStates.some(state => state !== "active" && state !== "draft"))) return false;
  if (!sdk?.authority && sdk?.requestPins === undefined) return contribution.resolveSdkGrant === undefined && sdk?.target !== "project" && sdk?.target !== "ontology_resource";
  if (!sdk?.authority || typeof sdk.authority !== "object" || Object.keys(sdk.authority).length !== 1 || !validScopeAuthorityProvider(sdk.authority.provider)
    || !sdk.requestPins || typeof sdk.requestPins !== "object" || Array.isArray(sdk.requestPins) || Object.keys(sdk.requestPins).length > 64 || typeof contribution.resolveSdkGrant !== "function") return false;
  const properties = definition.inputSchema.properties as Record<string, unknown> | undefined;
  return Object.entries(sdk.requestPins).every(([property, source]) => !RESERVED_INPUTS.has(property) && /^[A-Za-z][A-Za-z0-9_]{0,127}$/.test(property)
    && typeof source === "string" && /^[A-Za-z][A-Za-z0-9_]{0,127}$/.test(source) && Boolean(properties && Object.hasOwn(properties, property)));
}
function boundedJson(value: unknown, maxBytes: number): unknown {
  // Bound traversal before serialization; reject cycles, prototypes and non-JSON values.
  const pending = [{ value, depth: 0 }];
  let nodes = 0;
  let bytes = 0;
  while (pending.length) {
    const { value: item, depth } = pending.pop()!;
    if (++nodes > 20_000 || depth > 40) throw new PlatformOperationError("invalid_payload", "Operation payload exceeds its limits.");
    if (item !== null && typeof item === "object") {
      if (!Array.isArray(item) && ![Object.prototype, null].includes(Object.getPrototypeOf(item))) throw new PlatformOperationError("invalid_payload", "Operation payload must be JSON.");
      for (const [key, child] of Object.entries(item)) {
        bytes += Buffer.byteLength(key, "utf8");
        pending.push({ value: child, depth: depth + 1 });
      }
    } else if (typeof item === "string") bytes += Buffer.byteLength(item, "utf8");
    else if (item !== null && typeof item !== "boolean" && (typeof item !== "number" || !Number.isFinite(item))) {
      throw new PlatformOperationError("invalid_payload", "Operation payload must be JSON.");
    }
    if (bytes > maxBytes) throw new PlatformOperationError("invalid_payload", "Operation payload exceeds its limits.");
  }
  const json = JSON.stringify(value);
  if (Buffer.byteLength(json, "utf8") > maxBytes) throw new PlatformOperationError("invalid_payload", "Operation payload exceeds its limits.");
  return JSON.parse(json);
}

function freeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
