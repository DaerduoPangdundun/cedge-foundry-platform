import { z } from "zod";
import { PLATFORM_FREE_APPLICATION_RESOURCE_TYPE } from "#shared/applications";
import type { DeveloperApplicationOperationBinding, DeveloperApplicationRestrictionRequirement, OsdkCompatibilityChange } from "#shared/developer-applications";

const exactIdentifier = (max: number) => z.string().trim().min(1).max(max)
  .refine(value => !/[\u0000-\u001f\u007f*]/u.test(value), "Exact identifiers cannot contain wildcards or controls");
const id = exactIdentifier(256), digest = z.string().regex(/^[a-f0-9]{64}$/u);
const owner = z.object({ kind: z.enum(["platform", "application", "plugin"]), id: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/u), version: id.optional() }).strict();
export const developerApplicationOperationBindingSchema = z.object({
  operation: z.object({ operationId: z.string().regex(/^[a-z0-9][a-z0-9_.-]{1,127}$/u),
    apiName: z.string().min(1).max(128).regex(/^[a-z0-9_.-]+$/u), version: z.string().regex(/^\d+\.\d+\.\d+$/u), owner, contractDigest: digest }).strict(),
  target: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("project") }).strict(),
    z.object({ kind: z.literal("ontology_resource"), resourceKind: z.enum(["action_type", "object_type", "link_type", "interface"]), resourceId: id }).strict(),
    z.object({ kind: z.literal("project_resource"), resourceId: id, resourceType: id }).strict(),
    z.object({ kind: z.literal("data_connection_source"), resourceId: id, resourceType: z.literal("data-connection-source"), sourceId: exactIdentifier(512) }).strict()
  ]),
  publication: z.union([
    z.object({ kind: z.literal("free_application").optional(), applicationResourceId: id, version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER), artifactSha256: digest }).strict(),
    z.object({ kind: z.literal("workshop"), applicationResourceId: id, draftId: exactIdentifier(512), version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER), payloadSha256: digest }).strict()
  ]).optional(),
  authoritySnapshot: z.object({provider: z.string().regex(/^[a-z][a-z0-9_.-]{0,127}$/u), revision: digest,
    values: z.record(z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,127}$/u), z.union([z.string().max(4096), z.number().finite(), z.boolean(), z.null()])).refine(value => Object.keys(value).length <= 64)}).strict().optional(),
  requestPins: z.record(z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,127}$/u), z.union([z.string().max(4096), z.number().finite(), z.boolean(), z.null()])).refine(value => Object.keys(value).length <= 64).optional()
}).strict().superRefine((binding, context) => {
  const { operation, target, publication } = binding;
  if (!operation.apiName.startsWith(`${operation.owner.kind}.${operation.owner.id}.`)
    || !operation.apiName.endsWith(`.v${operation.version.split(".")[0]}`)) context.addIssue({ code: "custom", message: "Operation name must match its owner and major version" });
  if (Boolean(binding.authoritySnapshot) !== (binding.requestPins !== undefined)) context.addIssue({code: "custom", message: "SDK authority snapshot and explicit request pins are required together"});
  if (binding.authoritySnapshot) {
    if (publication) context.addIssue({code: "custom", message: "Explicit SDK authority cannot be combined with a legacy publication envelope"});
    if (Object.keys(binding.requestPins ?? {}).some(key => ["projectId", "resourceId", "resourceType", "actor", "principal", "organizationId", "spaceId", "applicationBinding", "operationBinding", "objectAccess"].includes(key))) context.addIssue({code: "custom", message: "SDK request pins cannot grant transport scope"});
    return;
  }
  if (publication && target.kind === "project_resource" && target.resourceType === PLATFORM_FREE_APPLICATION_RESOURCE_TYPE && target.resourceId !== publication.applicationResourceId) context.addIssue({ code: "custom", message: "Application publication must match its target resource" });
  if (publication?.kind === "workshop" && (target.kind !== "project_resource" || target.resourceType !== "runtime-workshop" || target.resourceId !== publication.applicationResourceId)) context.addIssue({ code: "custom", message: "Workshop publication must match a Workshop project resource" });
  if (target.kind === "project_resource" && target.resourceType === PLATFORM_FREE_APPLICATION_RESOURCE_TYPE && publication?.kind === "workshop") context.addIssue({ code: "custom", message: "Free applications cannot borrow a Workshop publication" });
});

export const canonicalOperationBinding = (value: unknown): string => JSON.stringify(canonical(value));
function canonical(value: unknown): unknown {
  return Array.isArray(value) ? value.map(canonical) : value && typeof value === "object"
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, child]) => [key, canonical(child)])) : value;
}
const targetKey = (binding: DeveloperApplicationOperationBinding) => canonicalOperationBinding({ apiName: binding.operation.apiName, target: binding.target });

/** No wildcards or silent normalization: malformed and conflicting pins never become broader grants. */
export function normalizeOperationBindings(value: unknown, options: {allowUnresolved?: boolean} = {}): DeveloperApplicationOperationBinding[] {
  if (value === undefined) return [];
  const parsed = z.array(developerApplicationOperationBindingSchema).max(1000).safeParse(value);
  if (!parsed.success) throw Object.assign(new Error("Invalid application operation bindings"), { status: 400 });
  const targets = new Map<string, string>(), bindings = new Map<string, DeveloperApplicationOperationBinding>();
  for (const binding of parsed.data) {
    if (!options.allowUnresolved && (binding.target.kind === "project" || binding.target.kind === "ontology_resource") && !binding.authoritySnapshot) throw Object.assign(new Error("Domain operation bindings require server-resolved authority"), {status: 400});
    if (!options.allowUnresolved && !binding.authoritySnapshot && binding.target.kind === "project_resource"
      && (binding.target.resourceType === PLATFORM_FREE_APPLICATION_RESOURCE_TYPE && !binding.publication
        || binding.target.resourceType === "runtime-workshop" && binding.publication?.kind !== "workshop")) throw Object.assign(new Error("Legacy application operation bindings require an exact publication"), {status: 400});
    const key = targetKey(binding), text = canonicalOperationBinding(binding);
    if (targets.has(key) && targets.get(key) !== text) throw Object.assign(new Error("Conflicting application operation binding pins"), { status: 400 });
    targets.set(key, text); bindings.set(text, binding);
  }
  return [...bindings].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([, binding]) => binding);
}

/** Audit known stable metadata only: malformed envelopes and unknown fields are never persisted verbatim. */
export function operationBindingAuditMetadata(requirement: DeveloperApplicationRestrictionRequirement): { operationBinding?: DeveloperApplicationOperationBinding } {
  if (requirement.operation !== "platform.operation") return {};
  try { return { operationBinding: normalizeOperationBindings([requirement.operationBinding])[0]! }; }
  catch { return {}; }
}

export function intersectOperationBindings(current: unknown, published: unknown): DeveloperApplicationOperationBinding[] {
  const fixed = new Set(normalizeOperationBindings(published).map(canonicalOperationBinding));
  return normalizeOperationBindings(current).filter(binding => fixed.has(canonicalOperationBinding(binding)));
}

export function operationBindingChanges(previous: unknown, current: unknown): OsdkCompatibilityChange[] {
  const before = new Map(normalizeOperationBindings(previous).map(binding => [targetKey(binding), binding]));
  const after = new Map(normalizeOperationBindings(current).map(binding => [targetKey(binding), binding]));
  const changes: OsdkCompatibilityChange[] = [];
  for (const [key, binding] of before) {
    const next = after.get(key);
    if (!next || canonicalOperationBinding(next) !== canonicalOperationBinding(binding)) changes.push({
      kind: next ? "changed" : "removed", resourceKind: "platform_operation", resourceId: binding.operation.apiName,
      detail: "Exact operation target, contract or publication binding changed.", breaking: true
    });
  }
  for (const [key, binding] of after) if (!before.has(key)) changes.push({ kind: "added", resourceKind: "platform_operation",
    resourceId: binding.operation.apiName, detail: "Exact operation binding added.", breaking: false });
  return changes;
}
