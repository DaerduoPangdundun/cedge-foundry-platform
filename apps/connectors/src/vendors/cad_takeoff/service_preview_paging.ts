import {createHash} from "node:crypto";
import {createReadStream} from "node:fs";
import {realpath} from "node:fs/promises";
import {extname} from "node:path";
import type {CadTakeoffConnectorServiceConfig} from "./service_config.js";
import type { CadProjectUnitPolicy } from "#shared/projects";
import { cadProjectUnitPolicyIdentity } from "./service_project_units.js";
import { normalizeCadSourceDisplayRequest } from "./bridge_execution.js";

export function cadPreviewOffset(offset: number | undefined, expectedSnapshotId?: string): number {
  const value=offset ?? 0;
  if (!Number.isInteger(value) || value<0 || value>1_000_000_000) throw new Error("Invalid CAD preview offset");
  if (value>0 && !expectedSnapshotId) throw new Error("CAD continuation requires the previous page snapshotId");
  return value;
}

async function fileHash(file: string): Promise<string> {
  const hash=createHash("sha256");for await(const chunk of createReadStream(file,{highWaterMark:4*1024*1024}))hash.update(chunk);return hash.digest("hex");
}

export async function cadPreviewSnapshot(input: {
  sourcePath: string; kernelPath: string; objectRef: string;
  filters?: Record<string,string|string[]>; fieldNames?: string[];
  projectUnitPolicy?: CadProjectUnitPolicy;
  /** Trusted service-computed DWG runtime/config identity; never copied from request DTOs. */
  runtimeSha256?: string;
}) {
  if(input.runtimeSha256!==undefined&&(typeof input.runtimeSha256!=="string"||!/^[a-f0-9]{64}$/u.test(input.runtimeSha256)))throw new Error("Invalid CAD preview runtime identity");
  const [sourceSha256,kernelSha256]=await Promise.all([fileHash(input.sourcePath),fileHash(input.kernelPath)]);
  const snapshotId=createHash("sha256").update(JSON.stringify({version:input.runtimeSha256===undefined?"cad-preview-page-v2":"cad-preview-page-v3",sourceSha256,kernelSha256,
    ...(input.runtimeSha256===undefined?{}:{runtimeSha256:input.runtimeSha256}),
    projectUnitPolicy:cadProjectUnitPolicyIdentity(input.projectUnitPolicy),
    objectRef:input.objectRef,filters:Object.fromEntries(Object.entries(input.filters??{}).sort(([a],[b])=>a.localeCompare(b))),
    fieldNames:input.fieldNames??[]})).digest("hex");
  return {sourceSha256,kernelSha256,snapshotId};
}

export function cadPreviewPage(offset:number,returnedRows:number,totalRows:number,snapshotId:string) {
  if (!Number.isSafeInteger(totalRows)||totalRows<0||returnedRows<0||offset+returnedRows>Math.max(offset,totalRows)
    ||(returnedRows===0&&offset<totalRows)) throw new Error("CAD preview returned an inconsistent page");
  return {offset,returnedRows,totalRows,nextOffset:offset+returnedRows<totalRows?offset+returnedRows:null,snapshotId};
}

/** The caller first verifies actual source/toolchain/profile bytes. Logical and
 * canonical operands additionally distinguish deployments of identical bytes.
 * This builder alone is not a producer verifier or an authorization decision. */
export async function cadDwgPreviewPageRuntimeIdentity(config:Pick<CadTakeoffConnectorServiceConfig,"dwgreadPath"|"nativeRuntimePath"|"ac1018InlineProducer"|"sourceDisplayCapabilities"|"sceneVersion">,runtimeSha256:string):Promise<string>{
  if(typeof runtimeSha256!=="string"||!/^[a-f0-9]{64}$/u.test(runtimeSha256))throw new Error("Invalid CAD preview runtime identity");
  const negotiation = normalizeCadSourceDisplayRequest({ operation: "probe", sourceRoot: "", artifactRoot: "",
    sceneVersion: config.sceneVersion ?? "cad-scene.v2", sourceDisplayCapabilities: config.sourceDisplayCapabilities });
  const profile=config.ac1018InlineProducer;
  const configuration=[config.nativeRuntimePath,await realpath(config.nativeRuntimePath),config.dwgreadPath??null,
    config.dwgreadPath?await realpath(config.dwgreadPath):null,
    profile?[profile.wrapperPath,await realpath(profile.wrapperPath),profile.wrapperSha256,
      profile.producerPath,await realpath(profile.producerPath),profile.producerSha256]:null];
  return createHash("sha256").update(JSON.stringify(["cad-dwg-preview-runtime-v1",runtimeSha256,configuration,
    ...(negotiation.sourceDisplayCapabilities?.length ? [negotiation.sourceDisplayCapabilities] : [])])).digest("hex");
}

/** Build the same page identity for ordinary reads and complete-export EOF checks. */
export async function cadSourcePreviewSnapshot(
  config: Pick<CadTakeoffConnectorServiceConfig, "dwgreadPath" | "nativeRuntimePath" | "ac1018InlineProducer" | "sourceDisplayCapabilities" | "sceneVersion">,
  input: Parameters<typeof cadPreviewSnapshot>[0],
  identity: {sourceSha256: string; runtimeSha256: string}
) {
  const runtimeSha256 = extname(input.sourcePath).toLowerCase() === ".dwg"
    ? await cadDwgPreviewPageRuntimeIdentity(config, identity.runtimeSha256)
    : undefined;
  const snapshot = await cadPreviewSnapshot({...input, runtimeSha256});
  if (snapshot.sourceSha256 !== identity.sourceSha256)
    throw new Error("CAD source changed during snapshot verification");
  return snapshot;
}
