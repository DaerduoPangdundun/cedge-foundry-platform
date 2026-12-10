import {verifyCadAc1018ReleaseProducer,type CadAc1018ReleaseProducerIdentity} from "./runtime_ac1018_producer_identity.js";
import type {CadAc1018ProducerProfile} from "./bridge_dwg_ac1018_profile.js";
import {createHash} from "node:crypto";
import {realpath,stat} from "node:fs/promises";
import {dirname,isAbsolute,relative,resolve,join} from "node:path";
import {createNativeIntegrityFileVerifier,createNativeIntegrityProbeSharing,mapNativeIntegrityFiles,NATIVE_INTEGRITY_LIMITS,readNativeIntegrityBytes,withNativeIntegrityJob} from "./runtime_integrity.js";

type Identity = {required:boolean;verified:boolean;state:string;buildId?:string;instanceId?:string;manifestSha256?:string;
  kernelSha256?:string;packageJsonSha256?:string;identityVersion?:2|3;ac1018ProducerProfile?:Readonly<CadAc1018ReleaseProducerIdentity>;dwgreadSha256?:string;dwg2dxfSha256?:string;nodeVersion:string;error?:string};
const hash=(data:Buffer|string)=>createHash("sha256").update(data).digest("hex");
const validHash=(v:unknown):v is string=>typeof v==="string" && /^[a-f0-9]{64}$/u.test(v);
function inside(root:string,path:string){
  const part=relative(root,path);if(!part || part.startsWith("..") || isAbsolute(part))throw Error("Release file escapes its package root");
}
async function file(root:string,canonicalRoot:string,path:string,expected:string,signal:AbortSignal,verifier:ReturnType<typeof createNativeIntegrityFileVerifier>){
  const resolved=resolve(root,path);inside(root,resolved);
  const actual=await realpath(resolved);inside(canonicalRoot,actual);
  if(!(await stat(actual)).isFile())throw Error("Release member is not a regular file");
  if((await verifier.hash(actual,Number.MAX_SAFE_INTEGER,signal)).sha256!==expected)throw Error("Release member hash mismatch");
}

/** Checks actual package members, module entry and the executable used by dispatch.
 * Explicit v2 retains legacy reader binding; v3 additionally binds the closed AC1018 producer. */
export function createCadReleaseIdentityProbe(options:{env?:NodeJS.ProcessEnv;entryPath:string;nativeRuntimePath:string;dwgreadPath?:string;ac1018InlineProducer?:CadAc1018ProducerProfile}) {
  const env=options.env??process.env,manifestPath=env.CAD_CONNECTOR_RELEASE_MANIFEST_PATH;
  const configuredReader=options.dwgreadPath,configuredVersion=env.CAD_CONNECTOR_RELEASE_IDENTITY_VERSION;
  const configuredProfile=options.ac1018InlineProducer===undefined?undefined:Object.freeze({...options.ac1018InlineProducer});
  let startupBuildId:string|undefined;
  const verifier=createNativeIntegrityFileVerifier();
  const verify=async(signal?:AbortSignal):Promise<Identity>=>{
    signal?.throwIfAborted();
    try{
      const identity=await withNativeIntegrityJob<Identity>(async jobSignal=>{
      const version=env.CAD_CONNECTOR_RELEASE_IDENTITY_VERSION;
      if((version!=="2"&&version!=="3")||version!==configuredVersion)throw Error("Invalid or changed CAD release identity version");
      if(version==="2"&&configuredProfile!==undefined)throw Error("An AC1018 producer cannot be attested by release identity v2.");
      if(version==="3"&&configuredProfile===undefined)throw Error("Release identity v3 requires an explicit AC1018 producer profile.");
      if(!manifestPath || !validHash(env.CAD_CONNECTOR_RELEASE_MANIFEST_SHA256) || !validHash(env.CAD_CONNECTOR_RELEASE_KERNEL_SHA256))
        throw Error("Pinned CAD release requires manifest path, manifest SHA256 and kernel SHA256");
      const root=dirname(resolve(manifestPath)),raw=await readNativeIntegrityBytes(manifestPath,NATIVE_INTEGRITY_LIMITS.releaseManifestBytes,jobSignal),manifestSha256=hash(raw);
      if(manifestSha256!==env.CAD_CONNECTOR_RELEASE_MANIFEST_SHA256)throw Error("Release manifest hash mismatch");
      const manifest=JSON.parse(raw.toString("utf8"));
      if(manifest.kind!=="foundry_cad_connector_runtime_files" || !Array.isArray(manifest.files)
        || !manifest.files.length || manifest.files.length>4096 || manifest.fileCount!==manifest.files.length)throw Error("Invalid CAD runtime manifest");
      const runtimeRoot=resolve(root,"apps/connectors/dist"),members=new Set<string>();
      for(const member of manifest.files){
        if(typeof member.path!=="string" || !validHash(member.sha256) || members.has(member.path))throw Error("Invalid or duplicate release member");
        members.add(member.path);
      }
      const canonicalRuntimeRoot=await realpath(runtimeRoot),canonicalRoot=await realpath(root);
      await mapNativeIntegrityFiles(manifest.files as Array<{path:string;sha256:string}>,(member,_index,memberSignal)=>file(runtimeRoot,canonicalRuntimeRoot,member.path,member.sha256,memberSignal,verifier),jobSignal);
      if(!members.has(manifest.entry) || await realpath(options.entryPath)!==await realpath(resolve(runtimeRoot,manifest.entry)))
        throw Error("Loaded CAD entry does not match the pinned package");
      const packageJson=manifest.packageJson;
      if(packageJson?.path!=="apps/connectors/package.json" || !validHash(packageJson.sha256))throw Error("Missing package resolution identity");
      await file(root,canonicalRoot,packageJson.path,packageJson.sha256,jobSignal,verifier);
      const kernelSha256=(await verifier.hash(options.nativeRuntimePath,Number.MAX_SAFE_INTEGER,jobSignal)).sha256;
      if(kernelSha256!==env.CAD_CONNECTOR_RELEASE_KERNEL_SHA256)throw Error("Native executable hash mismatch");
      if(!configuredReader||!isAbsolute(configuredReader)||!validHash(env.CAD_CONNECTOR_RELEASE_DWGREAD_SHA256)||!validHash(env.CAD_CONNECTOR_RELEASE_DWG2DXF_SHA256))
        throw Error("CAD identity v2 requires the configured reader and both reader/converter SHA256 pins");
      // Match bridge_dwg.ts: companion is relative to the configured logical
      // reader path, not a different caller-supplied converter or symlink root.
      const paths=[configuredReader,join(dirname(configuredReader),process.platform==="win32"?"dwg2dxf.exe":"dwg2dxf")];
      try{
        const dual=await stat(join(dirname(configuredReader),process.platform==="win32"?"foundry-libredwg-dual-reader.exe":"foundry-libredwg-dual-reader"));
        if(dual.isFile()&&dual.size>0)throw Error("CAD identity v2 does not support an unbound preferred dual reader");
      }catch(error){if((error as NodeJS.ErrnoException).code!=="ENOENT")throw error;}
      const expected=[env.CAD_CONNECTOR_RELEASE_DWGREAD_SHA256,env.CAD_CONNECTOR_RELEASE_DWG2DXF_SHA256];
      const hashes=await mapNativeIntegrityFiles(paths,async(path,index,memberSignal)=>{
        const actual=await realpath(path);if(!(await stat(actual)).isFile())throw Error("CAD reader/converter is not a regular file");
        const digest=(await verifier.hash(actual,Number.MAX_SAFE_INTEGER,memberSignal)).sha256;
        if(digest!==expected[index])throw Error("CAD reader/converter executable hash mismatch");return digest;
      },jobSignal);
      const readerHashes={dwgreadSha256:hashes[0]!,dwg2dxfSha256:hashes[1]!};
      const membersIdentity=[manifestSha256,kernelSha256,packageJson.sha256,process.version,process.versions.modules];
      const producerIdentity=version==="3"?await verifyCadAc1018ReleaseProducer(configuredProfile!,jobSignal,verifier):undefined;
      const buildId=hash(JSON.stringify(version==="2"
        ?["cad-connector-identity-v2",...membersIdentity,readerHashes.dwgreadSha256,readerHashes.dwg2dxfSha256]
        :["cad-connector-identity-v3",...membersIdentity,readerHashes.dwgreadSha256,readerHashes.dwg2dxfSha256,
          producerIdentity!.kind,producerIdentity!.layout,producerIdentity!.profileIdentity,producerIdentity!.configurationSha256,
          producerIdentity!.wrapperSha256,producerIdentity!.producerSha256]));
      if(startupBuildId && startupBuildId!==buildId)throw Error("Running release identity changed since startup");
      jobSignal.throwIfAborted();startupBuildId??=buildId;
      return {required:true,verified:true,state:"verified_pinned_release",identityVersion:version==="2"?2:3,...(producerIdentity?{ac1018ProducerProfile:producerIdentity}:{}),...readerHashes,buildId,manifestSha256,kernelSha256,
        ...(env.CAD_CONNECTOR_RELEASE_INSTANCE_ID?{instanceId:env.CAD_CONNECTOR_RELEASE_INSTANCE_ID}:{}),
        packageJsonSha256:packageJson.sha256,nodeVersion:process.version};
      },signal);
      signal?.throwIfAborted();return identity;
    }catch(error){signal?.throwIfAborted();return {required:true,verified:false,state:"release_identity_invalid",nodeVersion:process.version,
      error:error instanceof Error?error.message:"Release identity verification failed"};}
  };
  const share=createNativeIntegrityProbeSharing<Identity>();
  return (signal?:AbortSignal)=>share(JSON.stringify([env.CAD_CONNECTOR_RELEASE_IDENTITY_VERSION,manifestPath,
    env.CAD_CONNECTOR_RELEASE_MANIFEST_SHA256,env.CAD_CONNECTOR_RELEASE_KERNEL_SHA256,
    env.CAD_CONNECTOR_RELEASE_DWGREAD_SHA256,env.CAD_CONNECTOR_RELEASE_DWG2DXF_SHA256,
    env.CAD_CONNECTOR_RELEASE_INSTANCE_ID,configuredProfile]),verify,signal);
}
