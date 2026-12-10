import type { WorkflowNativeOutputRead } from "#shared/workflow-orchestration";
import { workflowObject } from "./WorkflowEditorModel";

/** Build an image only after every actual window agrees and the complete file SHA matches. */
export async function readVerifiedWorkflowImage(load: (offset: number) => Promise<WorkflowNativeOutputRead>, signal: AbortSignal,
  progress: (bytes: number, total: number) => void = () => undefined): Promise<Uint8Array<ArrayBuffer>> {
  let bytes: Uint8Array<ArrayBuffer> | undefined, offset = 0, sha: unknown, jobId: unknown;
  for (let window = 0; window < 50; window++) {
    signal.throwIfAborted();
    const response = await load(offset), output = workflowObject(response.output), result = workflowObject(output.result), artifact = workflowObject(result.artifact);
    signal.throwIfAborted();
    if (response.status !== "completed" || response.isError || output.outcome !== "succeeded" || output.engineStopConfirmed !== true || result.kind !== "png_byte_window"
      || artifact.mediaType !== "image/png" || !Number.isSafeInteger(result.totalBytes) || Number(result.totalBytes) < 33 || Number(result.totalBytes) > 6 * 1024 * 1024
      || artifact.sizeBytes !== result.totalBytes || typeof artifact.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(artifact.sha256)
      || result.offset !== offset || !Number.isSafeInteger(result.returnedBytes) || Number(result.returnedBytes) < 1 || Number(result.returnedBytes) > 131072
      || typeof result.contentBase64 !== "string" || result.contentBase64.length > 174764) throw new Error("invalid_native_image_window");
    if (!bytes) { bytes = new Uint8Array(Number(result.totalBytes)); sha = artifact.sha256; jobId = response.job.jobId; }
    if (result.totalBytes !== bytes.length || sha !== artifact.sha256 || jobId !== response.job.jobId || workflowObject(output.job).jobId !== jobId) throw new Error("native_image_changed");
    const encoded = atob(result.contentBase64), next = offset + encoded.length;
    if (encoded.length !== result.returnedBytes || next > bytes.length || btoa(encoded) !== result.contentBase64
      || result.eof !== (next === bytes.length) || result.nextOffset !== (next === bytes.length ? null : next)) throw new Error("invalid_native_image_window");
    bytes.set(Uint8Array.from(encoded, character => character.charCodeAt(0)), offset); offset = next; progress(offset, bytes.length);
    if (result.eof) {
      const actual = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes.buffer))].map(value => value.toString(16).padStart(2, "0")).join("");
      signal.throwIfAborted();
      if (actual !== sha) throw new Error("native_image_sha_changed");
      return bytes;
    }
  }
  throw new Error("native_image_window_limit");
}
