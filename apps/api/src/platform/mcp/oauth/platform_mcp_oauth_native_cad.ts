import type {PlatformOperationDefinition} from "#shared/platform-operations";
import {isReadOnlyPlatformOperation,isSupportedPlatformMcpComputeOperation} from "#shared/platform-operations";
import {CAD_SCENE_IMAGE_OPERATION,CAD_SCENE_WAIT_OPERATION} from '#shared/agents';

const fileReads = new Set(["platform.cad.files.list.v1","platform.cad.file.inspect.v1","platform.cad.query.v1","platform.cad.source.views.v1",
  "platform.cad.jobs.list.v1","platform.cad.jobs.get.v1",CAD_SCENE_WAIT_OPERATION,CAD_SCENE_IMAGE_OPERATION,"platform.cad.jobs.result.v1"]);
const modelingReads = new Set(["platform.cad.modeling.capabilities.v1","platform.cad.modeling.source.entities.v1",
  "platform.cad.modeling.result.read.v1","platform.cad.modeling.source.result.read.v1",
  "platform.cad.modeling.result.inspect.v1","platform.cad.modeling.source.result.inspect.v1"]);
const modelingComputes = new Set([
  "platform.cad.modeling.preview.v1","platform.cad.modeling.from-source.v1",
  "platform.cad.modeling.result.release.v1","platform.cad.modeling.source.result.release.v1",
  "platform.cad.modeling.result.revise.v1","platform.cad.modeling.source.result.revise.v1",
  "platform.cad.modeling.live.open.v1","platform.cad.modeling.source.live.open.v1"]);

const quantityPins = {expectedCatalogSha256:"catalogSha256",expectedUnitPolicySha256:"unitPolicySha256",
  expectedEngineRevision:"engineRevision",ruleCatalogSha256:"ruleCatalogSha256"};
function exactSet(actual: readonly string[] | undefined, expected: readonly string[]): boolean {
  return Boolean(actual && actual.length === expected.length && new Set(actual).size === expected.length && expected.every(value => actual.includes(value)));
}
/** One reviewed deterministic source-bound calculator; lookalikes retain full grant rebuilding. */
function isQuantityCalculation(definition: PlatformOperationDefinition): boolean {
  const sdk = definition.sdk, mappings = sdk?.requestPins;
  return definition.apiName === "platform.cad.quantity.calculate.v1" && definition.operationId === "platform.cad.quantity.calculate"
    && definition.version === "1.0.0" && definition.owner.version === "1.0.0"
    && definition.effect === "compute" && definition.execution === "sync" && definition.projectAccess === "read"
    && definition.resultRetention === "ephemeral" && definition.externalInteraction === false
    && definition.job === undefined && definition.governance === undefined && definition.nativeCommand === undefined
    && definition.scopeAuthority === undefined && definition.requiredPermissions.length === 0
    && exactSet(definition.allowedPrincipalSources,["verified_session","api_key","mcp_oauth"])
    && exactSet(definition.surfaces,["http","mcp"])
    && sdk?.target === "project_resource" && sdk.authority?.provider === "platform.cad.quantity-authority.v1"
    && Object.keys(sdk).every(key => ["target","authority","requestPins"].includes(key))
    && Object.keys(sdk.authority).length === 1 && Object.hasOwn(sdk.authority,"provider")
    && Boolean(mappings && Object.keys(mappings).length === 4 && Object.entries(quantityPins).every(([key,value]) => Object.hasOwn(mappings,key) && mappings[key] === value));
}

/** Native CAD leases recheck project/file/runtime pins themselves. Full transport authorization
 * remains mandatory before dispatch and delivery; this only permits refreshing the exact original
 * credential inside those domain checks without recursively rebuilding the same source grant. */
export function isNativeCadCredentialRefreshOperation(definition: PlatformOperationDefinition): boolean {
  if (definition.owner.kind !== "platform" || definition.owner.id !== "cad" || definition.scope !== "project"
    || definition.resultAccess !== "custom" || definition.externalInteraction === true || !definition.surfaces.includes("mcp")
    || !definition.allowedPrincipalSources?.includes("mcp_oauth") || !definition.sdk?.authority) return false;
  return isQuantityCalculation(definition)
    || definition.apiName === "platform.cad.drafting.create.v1" && isSupportedPlatformMcpComputeOperation(definition)
    || fileReads.has(definition.apiName) && definition.sdk.authority.provider === "platform.cad.file-authority.v1"
      && isReadOnlyPlatformOperation(definition)
    || definition.sdk.authority.provider === "platform.cad.modeling.authority.v1" && definition.resultRetention === "ephemeral"
      && (modelingReads.has(definition.apiName) && isReadOnlyPlatformOperation(definition)
        || modelingComputes.has(definition.apiName) && isSupportedPlatformMcpComputeOperation(definition));
}
