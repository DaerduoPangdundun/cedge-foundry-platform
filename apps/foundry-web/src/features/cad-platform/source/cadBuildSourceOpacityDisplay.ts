import {CadSceneDecodeError,decodeCadSceneArtifactWithSourceOpacity} from '../../../shared/cad-preview/CadSceneArtifactContent';
import type {CadPreviewArtifact} from '../../../shared/cad-preview/contracts';
import type {CadSourceDisplayBinding} from './cadSourceDisplayContracts';
import {cadSnapshotSourceOpacityWorkerContext,type CadSourceOpacityWorkerContext} from './cadSourceOpacityTransport';
import {cadBuildSourceDisplay,type CadSourceDisplayResult} from './cadBuildSourceDisplay';
/** Explicit, evidence-bound inline source display. This never requests a producer capability or acquires a project lease. */
export async function cadBuildSourceOpacityDisplay(preview:CadPreviewArtifact,binding:CadSourceDisplayBinding,context:CadSourceOpacityWorkerContext,signal?:AbortSignal):Promise<CadSourceDisplayResult>{
 signal?.throwIfAborted();
 // Snapshot caller input before any asynchronous decode; no mutable context is reread after proof admission.
 let pinned:CadSourceOpacityWorkerContext,artifact:CadPreviewArtifact,bound:CadSourceDisplayBinding;
 try{bound=structuredClone(binding);pinned=cadSnapshotSourceOpacityWorkerContext(context,bound);artifact=structuredClone(preview);}catch(cause){throw new CadSceneDecodeError('source_display','CAD source opacity trusted input is invalid.',{cause});}
 if(artifact.encoding!=='gzip+base64'||typeof artifact.data!=='string'||!artifact.data)throw new CadSceneDecodeError('source_display','Explicit source opacity display requires the verified inline artifact.');
 const {scene,metadata}=await decodeCadSceneArtifactWithSourceOpacity(artifact,async()=>{throw Error('Inline source opacity display cannot fetch alternate bytes.');},pinned,signal);
 signal?.throwIfAborted();
 try{const result=cadBuildSourceDisplay(scene,artifact,bound,{meshOutput:'buffers',sourceOpacity:{metadata,modelContainerName:pinned.modelContainerName,projectCatalogSha256:pinned.projectCatalogSha256}});signal?.throwIfAborted();return result;}
 catch(cause){signal?.throwIfAborted();if(cause instanceof CadSceneDecodeError)throw cause;throw new CadSceneDecodeError('source_display','CAD source opacity geometry ownership or display admission is invalid.',{cause});}
}
