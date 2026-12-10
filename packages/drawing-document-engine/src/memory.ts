import {readFile} from "node:fs/promises";
export const DRAWING_DOCUMENT_MAX_BYTES = 32 * 1024 * 1024;
export const DRAWING_DOCUMENT_MAX_PAGES = 500;
const MIB = 1024 * 1024, WORKER_TIMEOUT_MS = 20_000;
export class DrawingDocumentCapacityError extends Error {code = "requires_capacity";}
export class DrawingDocumentBusyError extends DrawingDocumentCapacityError {override code = "renderer_busy";retryable = true;retryAfterMs = WORKER_TIMEOUT_MS;}

/** Polling can miss native short peaks; a reported Linux peak must also fit. */
export function enforceDrawingDocumentPeakRss(resourceUsage:unknown,rssLimitBytes:number,platform:string=process.platform){
  if(platform!=="linux")return;
  const usage=resourceUsage&&typeof resourceUsage==="object"?resourceUsage as Record<string,unknown>:{};
  if(typeof usage.peakRssKiB!=="number"||!Number.isFinite(usage.peakRssKiB)||usage.peakRssKiB<=0)throw new Error("The renderer returned invalid Linux memory measurements.");
  if(usage.peakRssKiB*1024>rssLimitBytes)throw new DrawingDocumentCapacityError(`The selected PDF exceeded its ${Math.floor(rssLimitBytes/MIB)} MiB renderer RSS budget. Use a smaller source or increase the configured document-renderer memory budget together with application memory capacity.`);
}

/** Measured renderer working set plus source-buffer and raster headroom; the AS limit reserves 64 MiB for mappings above the RSS budget. */
export function drawingDocumentMemoryBudget(inputBytes: number, cgroup?: {maximum: number; current: number}, configuredLimit = 192) {
  const requiredBytes = 80 * MIB + 2 * inputBytes;
  const memoryLimitMiB = Number.isInteger(configuredLimit) && configuredLimit >= 128 && configuredLimit <= 512 ? configuredLimit : 192;
  if (cgroup && cgroup.maximum - cgroup.current < requiredBytes) throw new DrawingDocumentCapacityError(
    `The PDF renderer requires ${Math.ceil(requiredBytes / MIB)} MiB of available memory for this file; the application currently has ${Math.max(0,Math.floor((cgroup.maximum-cgroup.current)/MIB))} MiB. Use a smaller PDF or increase application memory capacity.`);
  const configuredRssLimitBytes=(memoryLimitMiB-64)*MIB;
  // The child's own PDF bytes are already counted in its RSS. Reserve one Node
  // source buffer and 16 MiB of parent/output headroom, without subtracting them twice.
  const rssLimitBytes = cgroup ? Math.max(64 * MIB, Math.min(configuredRssLimitBytes, cgroup.maximum - cgroup.current - inputBytes - 16 * MIB)) : configuredRssLimitBytes;
  return {memoryLimitMiB, rssLimitBytes, requiredBytes, cgroup: cgroup ?? null};
}
export async function currentCgroupBudget(inputBytes: number, configuredLimit = 192) {
  if (process.platform !== "linux") return drawingDocumentMemoryBudget(inputBytes, undefined, configuredLimit);
  for (const [limitPath,currentPath] of [["/sys/fs/cgroup/memory.max","/sys/fs/cgroup/memory.current"],
    ["/sys/fs/cgroup/memory/memory.limit_in_bytes","/sys/fs/cgroup/memory/memory.usage_in_bytes"]]) {
    try {
      const [limit,current] = await Promise.all([readFile(limitPath,"utf8"),readFile(currentPath,"utf8")]);
      const maximum = Number(limit.trim()), usage = Number(current.trim());
      if (Number.isFinite(maximum) && maximum > 0 && maximum < Number.MAX_SAFE_INTEGER && Number.isFinite(usage) && usage >= 0)
        return drawingDocumentMemoryBudget(inputBytes,{maximum,current:usage},configuredLimit);
    } catch (error) {if (error instanceof DrawingDocumentCapacityError) throw error;}
  }
  return drawingDocumentMemoryBudget(inputBytes, undefined, configuredLimit);
}

