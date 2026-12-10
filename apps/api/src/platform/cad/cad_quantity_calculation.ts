import type {PlatformOperationContext} from "../operations/platform_operation_registry.js";
import {bindPlatformLiveOutputProvenance, hasCurrentPlatformLiveOutputInvocation, isCurrentPlatformLiveOutputInvocation,
  readPlatformLiveOutputProvenance} from "../operations/platform_operation_live_output.js";
import type {CadSourceSelection} from "./cad_contract.js";
import {cadDenied, cadDigest, cadSourceAuthority, withCadSourceBytes, CadError, type CadSourceServices} from "./cad_source.js";
import {calculateDeclaredWallQuantity, normalizeDeclaredWallCalculationRequest, DeclaredWallCalculationError,
  type DeclaredWallCalculationRequest} from "./quantities/building_quantity_declared_wall.js";
import {CadSourceSnapshotChangedError} from "./transport/platform_cad_transport.js";
import type {NativeQuantityPage} from "./quantities/building_quantity_native.js";

const calculationProof = Symbol("cad.quantity.calculation");
type CalculationProof = {
  [calculationProof]: true;
  owner: object;
  inputDigest: string;
  outputDigest: string;
  scopeDigest: string;
  revalidate: (context: PlatformOperationContext) => Promise<void>;
  replayVerified: boolean;
};
const scopeDigest = (context: PlatformOperationContext) => cadDigest({actor: context.actor, organizationId: context.organizationId,
  spaceId: context.spaceId, operation: context.operation, surface: context.surface, projectId: context.access.projectId,
  resourceId: context.access.resourceId, resourceType: context.access.resourceType, principal: context.access.principal,
  mode: context.access.mode});
const quantityChanged = () => new CadError("cad_changed", "Quantity evidence or its current source authority changed before delivery.", 409);

export async function authorizeCadQuantityCalculation(owner: object, input: Readonly<Record<string, unknown>>,
  output: unknown, context: PlatformOperationContext, replay: () => Promise<Record<string, unknown>>): Promise<void> {
  const raw = readPlatformLiveOutputProvenance(output);
  const proof = raw && calculationProof in raw && isCurrentPlatformLiveOutputInvocation(output) ? raw as CalculationProof : undefined;
  const verify = () => {
    context.signal?.throwIfAborted();
    if (proof && (proof.owner !== owner || proof.inputDigest !== cadDigest(input) || proof.scopeDigest !== scopeDigest(context)
      || proof.outputDigest !== cadDigest(output))) throw quantityChanged();
  };
  verify();
  if (proof?.replayVerified) {
    await proof.revalidate(context);
    verify();
    return;
  }
  if (cadDigest(await replay()) !== cadDigest(output)) throw quantityChanged();
  verify();
  if (proof) proof.replayVerified = true;
}

/** Native rows and their authority are supplied by the server, never by the calculation request. */
export function createCadQuantityCalculationService(services: CadSourceServices) {
  const calculateQuantity = async (context: PlatformOperationContext, request: DeclaredWallCalculationRequest & CadSourceSelection): Promise<Record<string, unknown>> => {
    try {
      context.signal?.throwIfAborted();
      if (!request || typeof request !== "object" || Array.isArray(request)) return cadDenied("Invalid quantity calculation request.", 400);
      const {fileId, ...body} = request;
      if (typeof fileId !== "string" || !fileId.trim() || fileId.length > 256) return cadDenied("An exact uploaded CAD file is required.", 400);
      const input = normalizeDeclaredWallCalculationRequest(body);
      const source = await cadSourceAuthority(services, context, input, {fileId, sourceSha256: input.sourceSha256});
      if (!source.file || !/\.(dwg|dxf)$/iu.test(source.file.fileName)) return cadDenied("Wall quantity calculation requires its native DWG/DXF source.", 422);
      const pins = {sourceSha256: source.file.sha256, expectedCatalogSha256: source.snapshot.catalogSha256,
        expectedUnitPolicySha256: source.units.identity, expectedEngineRevision: source.engine.revision};
      const {engine}=services;
      const queryBatch=engine.queryAuthorization==="owner_callback_fenced"&&engine.queryResponseOwnership==="independent"
        ?engine.queryBatch?.bind(engine):undefined;
      async function runNative<T>(read:()=>Promise<T>):Promise<T>{
        context.signal?.throwIfAborted();
        try{
          const result=await read();
          context.signal?.throwIfAborted();
          return result;
        }catch(error){
          context.signal?.throwIfAborted();
          if(error instanceof CadSourceSnapshotChangedError)throw new CadError("cad_quantity_source_changed",error.message,409);
          throw error;
        }
      }
      const value = await withCadSourceBytes(source, context.signal, content => calculateDeclaredWallQuantity(input, {
        sourceSha256: source.file!.sha256,
        signal: context.signal,
        ...(source.engine.provider==="cad-native-release"?{supportsOpeningLookup:true as const}:{}),
        async validatePins(expected) {
          for (const key of ["sourceSha256", "expectedCatalogSha256", "expectedUnitPolicySha256", "expectedEngineRevision"] as const)
            if (expected[key] !== pins[key]) return cadDenied("The selected quantity source or its measurement pins changed.", 409);
        },
        assertCurrent: source.assertCurrent,
        ...(queryBatch?{queryInitialPair:async queries=>{
          if(queries[0].table!=="drawings"||queries[1].table!==input.object.sourceTable)
            return cadDenied("Unsupported calculation source batch.",400);
          const pair=await runNative(()=>queryBatch({fileName:source.file!.fileName,content,projectUnitPolicy:source.units.policy,
            queries,authorize:source.assertCurrent,...(queries[1].table==="walls"?{wallSnapshot:true}:{})},context.signal));
          return pair as [NativeQuantityPage,NativeQuantityPage];
        }}:{}),
        async query(query) {
          // The calculator owns fresh checks on both sides of this private port.
          // Transport callbacks below also retain checks around their own IO.
          if (!["drawings", "walls", "quantity_primitives", "quantity_coverage", "openings", "entities", "inserts", "texts", "layers"].includes(query.table)) return cadDenied("Unsupported calculation source table.", 400);
          const result=await runNative(()=>engine.query({fileName:source.file!.fileName,content,projectUnitPolicy:source.units.policy,
            query:{...query},authorize:source.assertCurrent},context.signal));
          return result as NativeQuantityPage;
        }
      }));
      await source.assertCurrent();
      context.signal?.throwIfAborted();
      const output = {kind: "cad_quantity_calculation", catalogSha256: pins.expectedCatalogSha256, unitPolicySha256: pins.expectedUnitPolicySha256,
        engine: {...source.engine}, value};
      if (source.engine.provider === "cad-native-release" && services.engine.queryAuthorization === "owner_callback_fenced"
        && hasCurrentPlatformLiveOutputInvocation()) {
        // The first result authorization still replays the native measurement. Further delivery checks
        // in that invocation revalidate the exact source authority without reopening the drawing.
        bindPlatformLiveOutputProvenance(output, {[calculationProof]: true, owner: calculateQuantity, inputDigest: cadDigest(request),
          outputDigest: cadDigest(output), scopeDigest: scopeDigest(context), replayVerified: false,
          async revalidate(currentContext) {
            const current = await cadSourceAuthority(services, currentContext, input, {fileId, sourceSha256: input.sourceSha256});
            if (current.fingerprint !== source.fingerprint) throw quantityChanged();
            await current.assertCurrent();
          }} satisfies CalculationProof);
      }
      return output;
    } catch (error) {
      if (error instanceof DeclaredWallCalculationError) throw new CadError(error.code, error.message, error.status);
      throw error;
    }
  };
  return calculateQuantity;
}
