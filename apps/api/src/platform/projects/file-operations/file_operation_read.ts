import {FILE_CHUNK_BYTES, readVerifiedProjectFileWindow, decodeProjectFileUtf8Window} from "../files/platform_file_verified_read.js";
import {fileUnavailable, type FileOperationAuthority} from "./file_operation_authority.js";
export {FILE_CHUNK_BYTES};
/** Backward-compatible protocol adapter; EOF/SHA/size and bounded IO live in the native file domain. */
export async function readVerifiedFileWindow(authority: FileOperationAuthority, input: Readonly<Record<string, unknown>>, signal?: AbortSignal) {
  try {return await readVerifiedProjectFileWindow(authority, input, signal);} catch (error) {return translate(error);}
}
export function decodeFileUtf8Window(bytes: Buffer, endOfFile: boolean) {
  try {return decodeProjectFileUtf8Window(bytes, endOfFile);} catch (error) {return translate(error);}
}
function translate(error: unknown): never {
  if ((error as {code?: string}).code === "file_unavailable") return fileUnavailable((error as Error).message, (error as {status: number}).status);
  throw error;
}
