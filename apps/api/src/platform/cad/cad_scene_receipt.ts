import type {CadSceneReceipt} from "./cad_contract.js";
const partialKeys=["partialReasonCode","partialReasonSha256"];
const keys=["version","complete","completenessScope","modelEntityCount","reachableEntityCount","layerCount","blockCount","uncompressedBytes"];
/** Native display coverage is separate from professional quantity approval. */
export function validCadSceneReceipt(value:unknown):value is CadSceneReceipt {
  if(!value||typeof value!=="object"||Array.isArray(value))return false;const scene=value as CadSceneReceipt;
  const hasCode=Object.hasOwn(scene,"partialReasonCode"),hasSha=Object.hasOwn(scene,"partialReasonSha256"),hasPartial=hasCode||hasSha;
  if(hasPartial&&(!hasCode||!hasSha||scene.complete!==false||scene.partialReasonCode!=="incomplete_source_geometry"||typeof scene.partialReasonSha256!=="string"||!/^[a-f0-9]{64}$/.test(scene.partialReasonSha256)))return false;
  return Object.keys(scene).length===keys.length+(hasPartial?2:0)&&Object.keys(scene).every(key=>keys.includes(key)||hasPartial&&partialKeys.includes(key))
    &&["cad-scene.v1","cad-scene.v2"].includes(scene.version)&&typeof scene.complete==="boolean"
    &&["model_and_reachable_blocks","model_and_all_block_definitions","all_source_entities"].includes(scene.completenessScope)
    &&[scene.modelEntityCount,scene.reachableEntityCount,scene.layerCount,scene.blockCount].every(value=>Number.isSafeInteger(value)&&value>=0&&value<=100000000)
    &&Number.isSafeInteger(scene.uncompressedBytes)
    &&scene.uncompressedBytes>0&&scene.uncompressedBytes<=512*1024*1024&&scene.reachableEntityCount>=scene.modelEntityCount;
}
