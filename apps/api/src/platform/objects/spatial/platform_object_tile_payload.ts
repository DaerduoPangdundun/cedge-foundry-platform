import {nativeTileFields,type NativeTileField} from "./platform_object_tile_protobuf.js";
import {PlatformObjectTileError} from "./platform_object_tiles.js";
/** Validate the native MVT envelope without changing its bytes or imposing a
 * second whole-tile size limit. Unknown protobuf extension fields are legal. */
export function assertNativeObjectTilePayload(content:Uint8Array):void {
 if(!content.byteLength)return; // Native Martin 204 / empty MVT.
 const fail=():never=>{throw new PlatformObjectTileError("Martin returned an invalid native objects vector tile",502);};
 const utf8=new TextDecoder("utf-8",{fatal:true});
 const fields=(bytes:Uint8Array,visit:(field:NativeTileField)=>void)=>{for(const field of nativeTileFields(bytes))visit(field);};
 let layers=0;
 try{fields(content,field=>{
  if(field.number!==3)return;if(field.wire!==2)return fail();layers++;let name:string|undefined,version:number|undefined;
  fields(field.bytes,entry=>{
   if(entry.number===1){if(entry.wire!==2||name!==undefined)return fail();name=utf8.decode(entry.bytes);}
   if(entry.number===15){if(entry.wire!==0||entry.bytes.length!==1||version!==undefined)return fail();version=entry.bytes[0];}
   if(entry.number===2){if(entry.wire!==2)return fail();fields(entry.bytes,feature=>{if(feature.number===2||feature.number===4){if(feature.wire!==2)return fail();}else if(feature.number===1||feature.number===3){if(feature.wire!==0)return fail();}});}
   if(entry.number===3){if(entry.wire!==2)return fail();utf8.decode(entry.bytes);}
   if(entry.number===4){if(entry.wire!==2)return fail();fields(entry.bytes,value=>{if(value.number===1){if(value.wire!==2)return fail();utf8.decode(value.bytes);}});}
  });
  if(name!=="objects"||version!==2)return fail();
 });}catch(error){if(error instanceof PlatformObjectTileError)throw error;return fail();}
 if(!layers)return fail();
}
