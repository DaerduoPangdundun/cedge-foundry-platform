import {createHash} from "node:crypto";
import {gunzipSync,gzipSync} from "node:zlib";
import {CAD_HVAC_SNAPSHOT_MAX_BYTES,CAD_TAKEOFF_MAX_BYTES} from "#shared/agents";

const kind="cad-hvac-packed-json.v1";
const sha=(b:Buffer)=>createHash("sha256").update(b).digest("hex");

/** Only the private material record is packed. Its uncompressed JSON has a separate bounded length and digest. */
export function packCadHvacMaterialPayload(json:string){
  const bytes=Buffer.from(json,"utf8");
  if(!bytes.length||bytes.length>CAD_TAKEOFF_MAX_BYTES)throw RangeError("HVAC material payload exceeds its decoded byte limit.");
  return JSON.stringify({kind,encoding:"gzip+base64",decodedBytes:bytes.length,sha256:sha(bytes),data:gzipSync(bytes).toString("base64")});
}
export function readCadHvacMaterialPayload(json:string):unknown{
  const value=JSON.parse(json);
  if(value?.kind!==kind)return value;
  if(value.encoding!=="gzip+base64"||!Number.isSafeInteger(value.decodedBytes)||value.decodedBytes<1||value.decodedBytes>CAD_TAKEOFF_MAX_BYTES||
    typeof value.sha256!=="string"||!/^[0-9a-f]{64}$/u.test(value.sha256)||typeof value.data!=="string"||!value.data.length||
    value.data.length>CAD_HVAC_SNAPSHOT_MAX_BYTES)throw Error("Invalid packed HVAC material payload.");
  const compressed=Buffer.from(value.data,"base64");
  if(compressed.toString("base64")!==value.data)throw Error("Invalid packed HVAC material encoding.");
  const data=gunzipSync(compressed,{maxOutputLength:value.decodedBytes});
  if(data.length!==value.decodedBytes||sha(data)!==value.sha256)throw Error("HVAC material payload verification failed.");
  return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(data));
}
