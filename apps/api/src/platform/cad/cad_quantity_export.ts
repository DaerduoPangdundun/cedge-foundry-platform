import type {PlatformBlobStore} from '../../core/persistence/platform_blob_store.js';
import type {PlatformOperationContext} from '../operations/platform_operation_registry.js';
import type {CadReadPins,CadSourceSelection} from './cad_contract.js';
import {cadSourceAuthority,cadDenied,withCadSourceBytes,type CadSourceServices} from './cad_source.js';
import {storeCadQuantityExport} from './cad_quantity_export_store.js';

/** Internal owner entry; public admission/transport is enabled only after provider qualification. */
export async function persistCadCompleteQuantity(options:CadSourceServices & {blobStore:PlatformBlobStore;onEngineComplete?:()=>Promise<void>;onDispatch?:()=>Promise<void>;observeRow?:(row:readonly string[])=>void},
  context:PlatformOperationContext,request:CadSourceSelection & CadReadPins) {
  const source=await cadSourceAuthority(options,context,request,request);
  const port=options.engine.completeQuantity;
  if(!port||!options.blobStore.writeStream)return cadDenied('Complete CAD quantity export is unavailable on this provider.',503);
  if(!source.file||!source.pin||!/\.(dwg|dxf)$/i.test(source.file.fileName))return cadDenied('Complete quantity export requires an exact DWG or DXF source.',422);
  const pin=source.pin,signal=context.signal??new AbortController().signal;
  return withCadSourceBytes(source,signal,async content=>{
    const input={fileName:source.file!.fileName,content,projectUnitPolicy:source.units.policy,authorize:source.assertCurrent};
    await source.assertCurrent();
    const identity=structuredClone(await port.preflight(input,signal));
    if(identity.sourceSha256!==pin.sourceSha256||identity.unitPolicySha256!==pin.unitPolicySha256||
      ![identity.runtimeSha256,identity.kernelSha256].every(value=>/^[a-f0-9]{64}$/.test(value))||
      !['cad-scene.v1','cad-scene.v2'].includes(identity.sceneVersion))
      return cadDenied('CAD export preflight differs from the selected source or unit policy.',409);
    await source.assertCurrent();signal.throwIfAborted();
    await options.onDispatch?.();
    const result=await port.consume({...input,identity},async output=>storeCadQuantityExport({
      store:options.blobStore,content:output.chunks,receipt:output.metadata,
      format:port.deliveryFormat,observeRow:options.observeRow,
      expected:{sourceSha256:pin.sourceSha256,runtimeSha256:identity.runtimeSha256,unitPolicySha256:pin.unitPolicySha256,sceneVersion:identity.sceneVersion},
      validateSourceBeforePublish:async()=>{await output.validateBeforePublish();await source.assertCurrent();await options.onEngineComplete?.();},authorize:source.assertCurrent,signal
    }),signal);
    await source.assertCurrent();signal.throwIfAborted();
    return result;
  });
}
