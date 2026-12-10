import {nativeTileFields,nativeTilePackedIntegers,nativeTileInteger,nativeTileMessage} from "./platform_object_tile_protobuf.js";
/** Native binary field projection. Removing tags alone leaks the original
 * dictionary values; rebuild both dictionaries from retained public tags. */
export function projectNativeObjectTileFields(content:Uint8Array,hiddenPropertyIds:ReadonlySet<string>):Uint8Array{
 if(!hiddenPropertyIds.size||!content.byteLength)return content;
 const decode=new TextDecoder("utf-8",{fatal:true});
 const invalid=():never=>{throw Object.assign(new Error("Native tile field projection is invalid"),{status:502});};
 const known=(bytes:Uint8Array,numbers:ReadonlySet<number>)=>{const output=[];for(const field of nativeTileFields(bytes))if(numbers.has(field.number))output.push(field);return output;};
 const layers=known(content,new Set([3])).map(layer=>{
  if(layer.wire!==2)return invalid();const fields=known(layer.bytes,new Set([1,2,3,4,5,15])),keys=fields.filter(field=>field.number===3),values=fields.filter(field=>field.number===4);
  const names=keys.map(key=>{if(key.wire!==2)return invalid();return decode.decode(key.bytes);});
  const keyIndexes=new Map<number,number>(),valueIndexes=new Map<number,number>(),publicKeys:Uint8Array[]=[],publicValues:Uint8Array[]=[];
  const features=fields.filter(field=>field.number===2).map(feature=>{
   if(feature.wire!==2)return invalid();const parts=known(feature.bytes,new Set([1,2,3,4])),tags=parts.filter(part=>part.number===2).flatMap(part=>{if(part.wire!==2)return invalid();return nativeTilePackedIntegers(part.bytes);});
   if(tags.length%2)return invalid();const retained:number[]=[];
   for(let i=0;i<tags.length;i+=2){const oldKey=tags[i]!,oldValue=tags[i+1]!;if(oldKey>=keys.length||oldValue>=values.length)return invalid();if(hiddenPropertyIds.has(names[oldKey]!))continue;
    if(!keyIndexes.has(oldKey)){keyIndexes.set(oldKey,publicKeys.length);publicKeys.push(nativeTileMessage(3,keys[oldKey]!.bytes));}
    if(!valueIndexes.has(oldValue)){
     const value=values[oldValue]!;if(value.wire!==2)return invalid();
     const scalarFields=known(value.bytes,new Set([1,2,3,4,5,6,7]));
     if(scalarFields.length!==1)return invalid();const scalar=scalarFields[0]!;
     if(scalar.wire!==(scalar.number===1?2:scalar.number===2?5:scalar.number===3?1:0))return invalid();
     valueIndexes.set(oldValue,publicValues.length);publicValues.push(nativeTileMessage(4,scalar.encoded));
    }
    retained.push(keyIndexes.get(oldKey)!,valueIndexes.get(oldValue)!);
   }
   const identityAndGeometry=parts.filter(part=>part.number===1||part.number===3||part.number===4).map(part=>part.encoded);
   return nativeTileMessage(2,Buffer.concat([...identityAndGeometry,...(retained.length?[nativeTileMessage(2,Buffer.concat(retained.map(nativeTileInteger)))]:[])]));
  });
  const definition=fields.filter(field=>field.number===1||field.number===5||field.number===15).map(field=>field.encoded);
  return nativeTileMessage(3,Buffer.concat([...definition,...features,...publicKeys,...publicValues]));
 });
 if(!layers.length)return invalid();return Buffer.concat(layers);
}
