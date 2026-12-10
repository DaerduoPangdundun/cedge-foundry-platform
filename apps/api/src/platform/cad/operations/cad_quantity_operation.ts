import type {PlatformCadService} from "../cad_contract.js";
import {authorizeCadQuantityCalculation} from "../cad_quantity_calculation.js";
import {CadError, cadDigest} from "../cad_source.js";
import {buildingQuantityPolicy} from "../quantities/building_quantity_catalog.js";
import {declaredWallCalculationInputSchema, type DeclaredWallCalculationRequest} from "../quantities/building_quantity_declared_wall.js";
import {PlatformOperationError, type PlatformOperationContext, type PlatformOperationContribution} from "../../operations/platform_operation_registry.js";
import type {PlatformOperationOwner, PlatformOperationSdkAuthoritySnapshot, PlatformOperationTarget} from "#shared/platform-operations";
import type {PlatformAuthService} from "../../identity/platform_auth.js";
import {cadTimingRoot} from "../cad_timing.js";

export const CAD_QUANTITY_CALCULATE_OPERATION = "platform.cad.quantity.calculate.v1";
const provider = "platform.cad.quantity-authority.v1";
const sha = {type: "string", pattern: "^[a-f0-9]{64}$"};

export function cadQuantityCalculationOperation(services: {cad(): PlatformCadService | undefined; auth(): PlatformAuthService | undefined},
  owner: PlatformOperationOwner): PlatformOperationContribution {
  const native = () => {
    const service = services.cad();
    if (!service?.calculateQuantity) throw new PlatformOperationError("cad_quantity_unavailable", "Source-bound quantity calculation is unavailable.", 503);
    return service as PlatformCadService & Required<Pick<PlatformCadService, "calculateQuantity">>;
  };
  const pins = (input: Readonly<Record<string, unknown>>) => ({expectedCatalogSha256: input.expectedCatalogSha256 as string,
    expectedUnitPolicySha256: input.expectedUnitPolicySha256 as string, expectedEngineRevision: input.expectedEngineRevision as string});
  const grant = async (target: Readonly<PlatformOperationTarget>, requested: Readonly<PlatformOperationSdkAuthoritySnapshot> | undefined,
    context: PlatformOperationContext) => cadTimingRoot("quantityCalculate.grant", () => safe(async () => {
    if (target.kind !== "project_resource" || target.resourceType !== "upload-files" || target.resourceId !== context.access.resourceId)
      throw new PlatformOperationError("cad_target_forbidden", "Quantity calculation requires its exact uploaded CAD resource.", 403);
    const current = await native().read(context, {action: "files"});
    const values = {actorId: context.actor, projectId: context.access.projectId!, resourceId: target.resourceId,
      catalogSha256: current.catalogSha256, unitPolicySha256: current.unitPolicySha256, engineRevision: current.engine.revision,
      ruleCatalogSha256: buildingQuantityPolicy().sha256};
    const snapshot = {provider, revision: cadDigest(values), values};
    if (requested && cadDigest(requested) !== cadDigest(snapshot)) throw new PlatformOperationError("cad_changed", "Quantity source or rule catalog changed; refresh its exact grant.", 409);
    return snapshot;
  }));
  const calculate = (input: Readonly<Record<string, unknown>>, context: PlatformOperationContext) =>
    safe(() => native().calculateQuantity(context, input as DeclaredWallCalculationRequest & {fileId: string}));
  return {
    definition: {
      owner, operationId: "platform.cad.quantity.calculate", apiName: CAD_QUANTITY_CALCULATE_OPERATION, version: "1.0.0",
      title: "Calculate a source-bound declared wall quantity",
      description: "Calculate a declared wall candidate net face area or volume from one native walls overlap or one direct placed layout LINE length row. For walls: query building_quantity_objects with quantitySource=walls and use sourceSnapshotId. For LINE: query quantity_primitives with exactly these metadata fields, excluding evidenceJson: quantityId,drawingId,entityId,sourceInstanceEntityId,handle,containerType,containerName,layer,entityType,definitionName,quantityScope,quantityKind,sourceValue,sourceUnitCode,normalizedValue,normalizedUnit,calculation,geometrySource,methodVersion. Use page.snapshotId, exact quantityId, original page offset/limit/filters and catalog/unit/engine pins; unqualified nested instances and definition rollups are refused. Get ruleCatalogSha256 from building_quantity_rules. interpretation.lengthBasis must match sourceTable: selected_overlap_as_wall_measurement_length for walls, selected_source_line_as_wall_measurement_length for quantity_primitives. Declare rise, explicit opening deductions, and thickness for volume with units/reasons. Source line role, physical wall identity, joins/intersections, opening ownership and project measurement standards remain unverified. Returns formula, facts, declaration provenance and unfiltered source coverage. No approved, installation or procurement quantity is established.",
      scope: "project", resourceRequired: true, resourceTypes: ["upload-files"], effect: "compute", execution: "sync", projectAccess: "read", resultAccess: "custom", resultRetention: "ephemeral",
      externalInteraction: false, allowedPrincipalSources: ["verified_session", "api_key", "mcp_oauth"], requiredPermissions: [], surfaces: ["http", "mcp"],
      sdk: {target: "project_resource", authority: {provider}, requestPins: {expectedCatalogSha256: "catalogSha256",
        expectedUnitPolicySha256: "unitPolicySha256", expectedEngineRevision: "engineRevision", ruleCatalogSha256: "ruleCatalogSha256"}},
      inputSchema: {...declaredWallCalculationInputSchema,
        required: ["fileId", ...declaredWallCalculationInputSchema.required],
        properties: {...declaredWallCalculationInputSchema.properties, fileId: {type: "string", minLength: 1, maxLength: 256}}},
      outputSchema: {type: "object", required: ["kind", "catalogSha256", "unitPolicySha256", "engine", "value"],
        properties: {kind: {const: "cad_quantity_calculation"}, catalogSha256: sha, unitPolicySha256: sha,
          engine: {type: "object", required: ["provider", "revision"], properties: {provider: {type: "string"}, revision: sha}},
          value: {type: "object", required: ["schema", "quantityEligible", "approvedQuantity", "installationQuantity", "automaticPromotionAllowed", "projectMeasurementStandardApplied"],
            properties: {schema: {const: "cad-declared-wall-calculation.v1"}, quantityEligible: {const: false}, approvedQuantity: {type: "null"},
              installationQuantity: {type: "null"}, automaticPromotionAllowed: {const: false}, projectMeasurementStandardApplied: {const: false}}}}}
    },
    isReady: () => Boolean(services.cad()?.calculateQuantity && services.auth()?.resolveObjectSecurityPrincipal),
    authorize: (input, context) => cadTimingRoot("quantityCalculate.authorize", () => safe(async () => {await native().read(context, {action: "files", ...pins(input)});})),
    authorizeTarget: async (target, context) => {await grant(target, undefined, context);},
    resolveSdkGrant: grant,
    execute: (input, context) => cadTimingRoot("quantityCalculate.execute", () => calculate(input, context)),
    authorizeResult: (input, output, context) => cadTimingRoot("quantityCalculate.authorizeResult", () => safe(() => {
      const service = native();
      return authorizeCadQuantityCalculation(service.calculateQuantity, input, output, context,
        () => service.calculateQuantity(context, input as DeclaredWallCalculationRequest & {fileId: string}));
    }))
  };
}

async function safe<T>(work: () => Promise<T>): Promise<T> {
  try {return await work();} catch (error) {
    if (error instanceof PlatformOperationError) throw error;
    if (error instanceof CadError) throw new PlatformOperationError(error.code, error.publicMessage, error.status);
    throw new PlatformOperationError("cad_quantity_unavailable", "Quantity source or current authority is unavailable.", 503);
  }
}
