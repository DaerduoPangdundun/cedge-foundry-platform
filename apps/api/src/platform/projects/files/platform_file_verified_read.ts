import {createHash} from "node:crypto";
import {fileSnapshotUnavailable as fileUnavailable, type ProjectFileSnapshot} from "./platform_file_snapshot.js";
export const FILE_CHUNK_BYTES = 192 * 1024;
/** Linear verified IO. Only the selected output window is retained; no whole-file Buffer is collected. */
export async function readVerifiedProjectFileWindow(authority: ProjectFileSnapshot, input: Readonly<Record<string, unknown>>, signal?: AbortSignal) {
  return readVerifiedWindow(authority, input, FILE_CHUNK_BYTES, signal);
}
export async function readVerifiedProjectFileContent(authority: ProjectFileSnapshot, fileId: string, maxBytes: number, signal?: AbortSignal) {
  const file = authority.catalog.find(item => item.fileId === fileId);
  if (!file || !Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 16 * 1024 * 1024 || file.sizeBytes > maxBytes) return fileUnavailable("File exceeds its bounded native content budget.", 413);
  return readVerifiedWindow(authority, {fileId, sha256: file.sha256, offset: 0, length: Math.max(1, file.sizeBytes)}, maxBytes, signal);
}
async function readVerifiedWindow(authority: ProjectFileSnapshot, input: Readonly<Record<string, unknown>>, maxRetainedBytes: number, signal?: AbortSignal) {
  const file = authority.catalog.find(file => file.fileId === input.fileId);
  if (!file || input.sha256 !== file.sha256) return fileUnavailable("File does not belong to the exact selected snapshot.", 404);
  const offset = Number(input.offset ?? 0), length = Number(input.length ?? FILE_CHUNK_BYTES);
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > file.sizeBytes || !Number.isSafeInteger(length) || length < 1 || length > maxRetainedBytes) return fileUnavailable("Invalid byte window.", 400);
  signal?.throwIfAborted();
  const response = await authority.service.streamResourceFileAtTransaction!(authority.projectId, authority.resourceId, authority.transactionId, file.fileId, authority.projectAccess);
  if (response.file.fileId !== file.fileId || response.file.sha256 !== file.sha256 || response.file.sizeBytes !== file.sizeBytes) return fileUnavailable("Immutable file manifest changed.");
  const selected = Buffer.alloc(Math.min(length, file.sizeBytes - offset)), hash = createHash("sha256");
  let total = 0, retained = 0;
  const iterator = response.contentStream[Symbol.asyncIterator]();
  try {while (true) {
    const next = await nextFileChunk(iterator, signal);
    if (next.done) break;
    const chunk = next.value;
    signal?.throwIfAborted();
    if (!Buffer.isBuffer(chunk) || total + chunk.length > file.sizeBytes) return fileUnavailable("File stream exceeds its exact persisted size.");
    hash.update(chunk);
    const from = Math.max(0, offset - total), to = Math.min(chunk.length, offset + selected.length - total);
    if (to > from) retained += chunk.copy(selected, retained, from, to);
    total += chunk.length;
  }} finally {
    // Request iterator closure even when abort wins while a native read is pending.
    const close = iterator.return?.();
    if (signal?.aborted) void close?.catch(() => undefined); else await close;
  }
  signal?.throwIfAborted();
  if (total !== file.sizeBytes || retained !== selected.length || hash.digest("hex") !== file.sha256) return fileUnavailable("File stream failed EOF integrity verification.");
  return {file, bytes: selected, offset, totalVerifiedBytes: total};
}
async function nextFileChunk(iterator: AsyncIterator<Buffer>, signal?: AbortSignal): Promise<IteratorResult<Buffer>> {
  signal?.throwIfAborted();
  if (!signal) return iterator.next();
  let aborted!: () => void;
  const cancellation = new Promise<never>((_resolve, reject) => {aborted = () => reject(signal.reason ?? new Error("File read aborted")); signal.addEventListener("abort", aborted, {once: true});});
  try {return await Promise.race([iterator.next(), cancellation]);} finally {signal.removeEventListener("abort", aborted);}
}

/** Only an incomplete final code point of a non-EOF window may be deferred. Invalid UTF-8 is never silently removed. */
export function decodeProjectFileUtf8Window(bytes: Buffer, endOfFile: boolean): {bytes: Buffer; content: string} {
  try {const content=new TextDecoder("utf-8",{fatal:true}).decode(bytes);if(content.includes("\0"))return fileUnavailable("File window is not UTF-8 text; use byte reading.",422);return {bytes,content};} catch(error) {if((error as {code?:string}).code==="file_unavailable")throw error;}
  if(!endOfFile)for(let trim=1;trim<=Math.min(3,bytes.length);trim++){
    const suffix=bytes.subarray(bytes.length-trim),lead=suffix[0]!;
    const width=lead>=0xc2&&lead<=0xdf?2:lead>=0xe0&&lead<=0xef?3:lead>=0xf0&&lead<=0xf4?4:0;
    if(!width||suffix.length>=width||[...suffix.subarray(1)].some(byte=>(byte&0xc0)!==0x80))continue;
    if(suffix.length>1&&(lead===0xe0&&suffix[1]!<0xa0||lead===0xed&&suffix[1]!>0x9f||lead===0xf0&&suffix[1]!<0x90||lead===0xf4&&suffix[1]!>0x8f))continue;
    const prefix=bytes.subarray(0,bytes.length-trim);
    if(!prefix.length)return fileUnavailable("Text window is too small for the next UTF-8 code point; increase its length.",422);
    try{const content=new TextDecoder("utf-8",{fatal:true}).decode(prefix);if(!content.includes("\0"))return {bytes:prefix,content};}catch{/* A bad prefix is not a valid window boundary. */}
  }
  return fileUnavailable("File window is not valid UTF-8 text; use byte reading.",422);
}
