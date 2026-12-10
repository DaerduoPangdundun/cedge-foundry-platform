import {createHash} from "node:crypto";
import {constants} from "node:fs";
import {access,lstat,realpath} from "node:fs/promises";
import {isAbsolute} from "node:path";
import type {CadAc1018ProducerProfile} from "./bridge_dwg_ac1018_profile.js";
import type {createNativeIntegrityFileVerifier} from "./runtime_integrity.js";

export const CAD_AC1018_RELEASE_PROFILE=Object.freeze({
  kind:"cad-ac1018-inline-producer.v1" as const,
  layout:"linux.fixed-producer-reader.v1" as const,
  producerPath:"/producer/reader",
  wrapperSha256:"3f7ab2799ba19f29cac44d549b4a8bbc53248d3d4d3a89f986962384cc5bd1e6",
  producerSha256:"c576c1a81b9f86899c5392b5c4ce20fa12ac90e10c343aa2524dc8daff99cf4b",
  wrapperBytes:199,producerBytes:16465992
});
const digest=(value:string)=>createHash("sha256").update(value).digest("hex");
const fields=["wrapperPath","wrapperSha256","producerPath","producerSha256"] as const;

/** Deployment-only profile. Client DTOs and partial environment hints confer no authority. */
export function normalizeCadAc1018ReleaseProfile(profile:CadAc1018ProducerProfile):Readonly<CadAc1018ProducerProfile>{
  if(!profile||typeof profile!=="object"||Array.isArray(profile)||Object.keys(profile).length!==fields.length
    ||fields.some(field=>!Object.hasOwn(profile,field))||!isAbsolute(profile.wrapperPath??"")||!isAbsolute(profile.producerPath??"")
    ||profile.wrapperSha256!==CAD_AC1018_RELEASE_PROFILE.wrapperSha256||profile.producerSha256!==CAD_AC1018_RELEASE_PROFILE.producerSha256)
    throw new Error("AC1018 release requires the closed approved producer profile and four explicit fields.");
  return Object.freeze({wrapperPath:profile.wrapperPath,wrapperSha256:profile.wrapperSha256,producerPath:profile.producerPath,producerSha256:profile.producerSha256});
}

const environmentFields=Object.freeze({wrapperPath:"CAD_CONNECTOR_AC1018_INLINE_WRAPPER_PATH",wrapperSha256:"CAD_CONNECTOR_AC1018_INLINE_WRAPPER_SHA256",
  producerPath:"CAD_CONNECTOR_AC1018_INLINE_PRODUCER_PATH",producerSha256:"CAD_CONNECTOR_AC1018_INLINE_PRODUCER_SHA256"});
export function cadAc1018ReleaseProfileFromEnv(env:NodeJS.ProcessEnv):Readonly<CadAc1018ProducerProfile>|undefined{
  const values=fields.map(field=>env[environmentFields[field]]);
  if(values.every(value=>value===undefined))return undefined;
  if(env.CAD_CONNECTOR_RELEASE_IDENTITY_VERSION!=="3")throw new Error("AC1018 deployment profile requires release identity v3.");
  if(values.some(value=>typeof value!=="string"||!value))throw new Error("AC1018 deployment profile requires all four environment fields.");
  return normalizeCadAc1018ReleaseProfile(Object.fromEntries(fields.map((field,index)=>[field,values[index]])) as unknown as CadAc1018ProducerProfile);
}

export interface CadAc1018ReleaseProducerIdentity {
  kind:"cad-ac1018-inline-producer.v1";
  layout:"linux.fixed-producer-reader.v1";
  profileIdentity:string;
  configurationSha256:string;
  wrapperSha256:string;
  producerSha256:string;
}

/** Called inside the existing integrity job; never nests the admission scheduler
 * or starts a producer. Exact sizes bound IO before the approved hash check.
 */
export async function verifyCadAc1018ReleaseProducer(profile:CadAc1018ProducerProfile,signal:AbortSignal,
  verifier:ReturnType<typeof createNativeIntegrityFileVerifier>):Promise<Readonly<CadAc1018ReleaseProducerIdentity>>{
  const config=normalizeCadAc1018ReleaseProfile(profile);signal.throwIfAborted();
  if(process.platform!=="linux")throw new Error("AC1018 release producer has no qualified execution layout on this host.");
  const wrapper=await realpath(config.wrapperPath),producer=await realpath(config.producerPath);
  if(producer!==CAD_AC1018_RELEASE_PROFILE.producerPath||wrapper===producer)
    throw new Error("AC1018 release producer does not match the fixed approved invocation layout.");
  for(const [file,expected,size] of [[wrapper,config.wrapperSha256,CAD_AC1018_RELEASE_PROFILE.wrapperBytes],
    [producer,config.producerSha256,CAD_AC1018_RELEASE_PROFILE.producerBytes]] as const){
    signal.throwIfAborted();const info=await lstat(file);
    if(!info.isFile()||info.isSymbolicLink()||info.size!==size)throw new Error("AC1018 release producer file or byte budget differs.");
    await access(file,constants.X_OK);
    if((await verifier.hash(file,size,signal)).sha256!==expected)throw new Error("AC1018 release producer executable hash differs.");
  }
  // Re-resolve both configured operands after verification; no alias may redirect
  // the release to a dependency different from the actual wrapper invocation.
  signal.throwIfAborted();
  if(await realpath(config.wrapperPath)!==wrapper||await realpath(config.producerPath)!==producer)
    throw new Error("AC1018 release producer path changed during verification.");
  return Object.freeze({kind:CAD_AC1018_RELEASE_PROFILE.kind,layout:CAD_AC1018_RELEASE_PROFILE.layout,
    profileIdentity:digest(`cad-ac1018-inline-producer.v1\0${config.wrapperSha256}\0${config.producerSha256}`),
    configurationSha256:digest(JSON.stringify([CAD_AC1018_RELEASE_PROFILE.kind,CAD_AC1018_RELEASE_PROFILE.layout,
      config.wrapperPath,wrapper,config.producerPath,producer,config.wrapperSha256,config.producerSha256])),
    wrapperSha256:config.wrapperSha256,producerSha256:config.producerSha256});
}
