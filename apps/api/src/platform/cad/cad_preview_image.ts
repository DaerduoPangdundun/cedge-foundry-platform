import {spawn} from "node:child_process";
import {createHash} from "node:crypto";
import {fileURLToPath} from "node:url";
import {prepareInlinePngForMcp} from "../mcp/platform_mcp_png.js";
import {bindPlatformLiveOutputProvenance, isCurrentPlatformLiveOutputInvocation, readPlatformLiveOutputProvenance} from "../operations/platform_operation_live_output.js";
import {PlatformOperationError} from "../operations/platform_operation_registry.js";
import {cadDigest} from "./cad_source.js";
import {cadTimingSpan,cadTimingSyncSpan} from "./cad_timing.js";

const maxPngBytes = 320 * 1024;
const maxSvgBytes = 16 * 1024 * 1024;
const imageProof = Symbol("cad preview image");
const imageWorker = fileURLToPath(new URL("../../presets/core/cad_preview_png.py",import.meta.url));
let activePreviews = 0;
type PreviewFormat = "svg" | "mesh" | "step-mesh" | "compact-svg";

class CadPreviewFailure extends Error {
  constructor(readonly reason: "raster_timeout" | "raster_exit" | "png_bytes" | "input_bytes" | "invalid_png") {
    super(reason);
  }
}

export const cadPreviewImageSchema = {
  type:"object", additionalProperties:false, required:["mimeType","sha256","width","height"],
  properties:{mimeType:{const:"image/png"}, data:{type:"string",maxLength:4*Math.ceil(maxPngBytes/3)},
    mcpImage:{type:"object"},
    sha256:{type:"string",pattern:"^[a-f0-9]{64}$"}, width:{type:"integer",minimum:1,maximum:1120}, height:{type:"integer",minimum:1,maximum:840}},
};

function rasterize(prepare: () => string, signal: AbortSignal | undefined, format: PreviewFormat) {
  return new Promise<Buffer>((resolve, reject) => {
    const child = spawn(process.env.FOUNDRY_DRAWING_DOCUMENT_PYTHON?.trim() || (process.platform === "win32" ? "python" : "python3"),
      [imageWorker,format], {stdio:["pipe","pipe","pipe"], windowsHide:true, signal});
    const chunks: Buffer[] = [];
    let bytes = 0, failure: Error | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    child.stdout.on("data", (chunk:Buffer) => {
      bytes += chunk.length;
      if (bytes > maxPngBytes) {
        failure ??= new CadPreviewFailure("png_bytes");
        child.kill();
      } else chunks.push(chunk);
    });
    child.stderr.resume();
    child.on("error", error => { clearTimeout(timer); reject(failure ?? error); });
    child.on("close", code => {
      clearTimeout(timer);
      if (failure || code !== 0) reject(failure ?? new CadPreviewFailure("raster_exit"));
      else resolve(Buffer.concat(chunks, bytes));
    });
    child.stdin.on("error", () => {});
    try {
      // Load the renderer while the request projects the verified geometry.
      const document = prepare();
      signal?.throwIfAborted();
      timer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null && child.kill()) {
          failure ??= new CadPreviewFailure("raster_timeout");
        }
      }, format === "svg" ? 16_000 : 12_000);
      child.stdin.end(document);
    } catch (error) {
      failure = error instanceof Error ? error : Error("CAD preview preparation failed");
      child.kill();
    }
  });
}

export async function renderCadPreviewImage(prepare: () => string, signal?: AbortSignal, format: PreviewFormat = "svg") {
  signal?.throwIfAborted();
  if (activePreviews >= 2)
    throw new PlatformOperationError("cad_image_busy", "CAD image previews are busy. Try again shortly.", 429);
  const started = performance.now();
  let stage = "geometry_projection";
  let inputBytes: number | undefined;
  activePreviews++;
  try {
    const raw = await cadTimingSpan("preview.raster",()=>rasterize(()=>{
      const document = cadTimingSyncSpan("preview.project",prepare);
      inputBytes = Buffer.byteLength(document);
      if (inputBytes > maxSvgBytes) throw new CadPreviewFailure("input_bytes");
      stage = "raster_worker";
      return document;
    }, signal, format));
    signal?.throwIfAborted();
    stage = "png_validation";
    const png = cadTimingSyncSpan("preview.pngValidation",()=>prepareInlinePngForMcp(raw, maxPngBytes));
    if (!png) throw new CadPreviewFailure("invalid_png");
    const bytes = Buffer.from(png.data, "base64");
    return {mimeType:"image/png" as const, data:png.data, sha256:createHash("sha256").update(bytes).digest("hex"),
      width:bytes.readUInt32BE(16), height:bytes.readUInt32BE(20)};
  } catch (error) {
    signal?.throwIfAborted();
    const reason = error instanceof CadPreviewFailure ? error.reason : stage;
    console.warn(JSON.stringify({kind:"cad_preview_render_failure",format,reason,inputBytes,
      elapsedMs:Math.round(performance.now()-started)}));
    if (reason === "raster_timeout")
      throw new PlatformOperationError("cad_image_timeout", "The preview render timed out. Retry the image for the same completed drawing.", 503);
    throw new PlatformOperationError("cad_image_unavailable", "The result could not be rendered as a bounded CAD image.", 422);
  } finally {
    activePreviews--;
  }
}

export function bindCadPreviewImage<T extends object>(output: T, source: object): T {
  bindPlatformLiveOutputProvenance(output, {[imageProof]:true, sourceDigest:cadDigest(source), outputDigest:cadDigest(output)});
  return output;
}

export function assertCadPreviewImage(output: unknown, source: object) {
  const proof = readPlatformLiveOutputProvenance(output);
  if (!proof || !isCurrentPlatformLiveOutputInvocation(output) || !(imageProof in proof)
    || !("sourceDigest" in proof) || proof.sourceDigest !== cadDigest(source)
    || !("outputDigest" in proof) || proof.outputDigest !== cadDigest(output))
    throw new PlatformOperationError("cad_image_changed", "CAD image or its authorized source changed before delivery.", 409);
}
