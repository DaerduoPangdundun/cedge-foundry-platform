/** Bounded native tile protobuf primitives. Views retain original byte ranges;
 * field/value decoding never expands geometry or business strings. */
export interface NativeTileField {number:number;wire:number;bytes:Uint8Array;encoded:Uint8Array}
const invalid=():never=>{throw Object.assign(new Error("Invalid native vector tile protobuf"),{status:502});};
export function* nativeTileFields(bytes:Uint8Array):Generator<NativeTileField>{
 let offset=0;
 const unsigned=()=>{let value=0,multiple=1;for(let index=0;index<8;index++){if(offset>=bytes.length)return invalid();const next=bytes[offset++]!;value+=(next&127)*multiple;if(!Number.isSafeInteger(value))return invalid();if(!(next&128))return value;multiple*=128;}return invalid();};
 while(offset<bytes.length){const start=offset,key=unsigned(),number=Math.floor(key/8),wire=key%8;if(!number||number>536870911)return invalid();let valueStart=offset;
  if(wire===0){let terminated=false;for(let index=0;index<10;index++){if(offset>=bytes.length)return invalid();const next=bytes[offset++]!;if(!(next&128)){if(index===9&&next>1)return invalid();terminated=true;break;}}if(!terminated)return invalid();}
  else if(wire===1||wire===5){offset+=wire===1?8:4;if(offset>bytes.length)return invalid();}
  else if(wire===2){const length=unsigned();valueStart=offset;offset+=length;if(offset>bytes.length)return invalid();}
  else return invalid();
  yield {number,wire,bytes:bytes.subarray(valueStart,offset),encoded:bytes.subarray(start,offset)};
 }
}
export function nativeTilePackedIntegers(bytes:Uint8Array):number[]{
 const output:number[]=[];let offset=0;
 while(offset<bytes.length){let value=0,multiple=1,ended=false;for(let i=0;i<5;i++){if(offset>=bytes.length)return invalid();const next=bytes[offset++]!;value+=(next&127)*multiple;if(value>4294967295)return invalid();if(!(next&128)){ended=true;break;}multiple*=128;}if(!ended)return invalid();output.push(value);}
 return output;
}
export function nativeTileInteger(value:number):Uint8Array{if(!Number.isSafeInteger(value)||value<0)return invalid();const bytes:number[]=[];do{const next=value%128;value=Math.floor(value/128);bytes.push(next|(value?128:0));}while(value);return Uint8Array.from(bytes);}
export function nativeTileMessage(number:number,bytes:Uint8Array):Uint8Array{return Buffer.concat([nativeTileInteger(number*8+2),nativeTileInteger(bytes.byteLength),bytes]);}
