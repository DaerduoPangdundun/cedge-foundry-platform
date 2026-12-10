import type { PlatformApplicationLaunchResponse } from "#shared/applications";

const identifier = (value: unknown): value is string => typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,239}$/u.test(value);
const record = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const reserved = new Set(["projectId", "resourceId", "resourceType", "projectBinding", "applicationBinding", "actor", "actorGroups", "actorPermissions", "actorMarkingIds", "principal", "credentialActor", "organizationId", "spaceId", "inputBindings", "mode", "unrestricted", "elevation", "sessionSourceAccess", "toolConfig", "toolConfiguration", "toolConfigurations"]);

/** A frame chooses an alias and business inputs; scope, mode and version come from its committed publication. */
export function freeApplicationReadonlyLogicCall(launch: PlatformApplicationLaunchResponse, value: unknown) {
  if (!record(value) || Object.keys(value).some(key => !["key", "input"].includes(key)) || !identifier(value.key) || !record(value.input)) throw new Error("Invalid application calculation request.");
  const configuration = launch.bridge.publicConfiguration?.readonlyFunctions;
  if (!Array.isArray(configuration) || !configuration.length || configuration.length > 8) throw new Error("This application has no published calculation binding.");
  const aliases = new Set<string>();
  for (const item of configuration) {
    if (!record(item) || Object.keys(item).some(key => !["key", "functionId", "resourceId", "version"].includes(key))
      || !identifier(item.key) || !identifier(item.functionId) || !identifier(item.resourceId)
      || typeof item.version !== "string" || !/^\d+\.\d+\.\d+(?:[-+][a-zA-Z0-9.-]+)?$/u.test(item.version)
      || !launch.bridge.resourceIds.includes(item.resourceId) || aliases.has(item.key)) throw new Error("Invalid published calculation binding.");
    aliases.add(item.key);
  }
  const binding = configuration.find(item => item.key === value.key) as { key: string; functionId: string; resourceId: string; version: string } | undefined;
  if (!binding) throw new Error("Calculation is outside this application's published bindings.");
  const sealed=launch.bridge.logicOperationBindings?.find(item=>item.key===binding.key);
  if(!sealed||sealed.functionId!==binding.functionId||sealed.resourceId!==binding.resourceId||sealed.version!==binding.version)throw new Error("Republish this application to enable server-verified calculations.");
  let nodes = 0;
  const seen = new Set<object>();
  function validate(input: unknown, depth: number): void {
    if (++nodes > 2048 || depth > 8) throw new Error("Calculation input exceeds its limits.");
    if (input === null || typeof input === "boolean" || typeof input === "string") return;
    if (typeof input === "number" && Number.isFinite(input)) return;
    if (!input || typeof input !== "object" || seen.has(input)) throw new Error("Calculation input must be finite JSON.");
    if (!Array.isArray(input) && Object.getPrototypeOf(input) !== Object.prototype && Object.getPrototypeOf(input) !== null) throw new Error("Calculation input must be plain JSON.");
    seen.add(input);
    for (const [key, entry] of Object.entries(input)) {
      if (["__proto__", "constructor", "prototype"].includes(key) || (depth === 0 && reserved.has(key))) throw new Error("Application calculation scope cannot be overridden.");
      validate(entry, depth + 1);
    }
    seen.delete(input);
  }
  validate(value.input, 0);
  if (new TextEncoder().encode(JSON.stringify(value.input)).byteLength > 16_384) throw new Error("Calculation input exceeds its limits.");
  const query = new URLSearchParams({ projectId: launch.binding.projectId,version:String(launch.binding.applicationVersion),artifactSha256:launch.artifact.sha256 });
  return { path: `/api/free-apps/${encodeURIComponent(launch.binding.resourceId)}/logic-operations/call?${query}`, body: { key:binding.key,input:value.input },binding:sealed };
}
