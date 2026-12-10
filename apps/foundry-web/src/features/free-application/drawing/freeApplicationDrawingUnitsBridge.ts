import type {PlatformApplicationLaunchResponse} from "#shared/applications";
import {FreeApplicationOperationError} from "../bridge/freeApplicationErrors";
import {freeApplicationDrawingUnitsReference, resolveFreeApplicationDrawingUnits,
  type FreeApplicationDrawingUnitsReference, type FreeApplicationDrawingUnitsSource} from "./freeApplicationDrawingUnits";

type Options = {
  publicAccess: boolean;
  get: (path: string, signal: AbortSignal) => Promise<unknown>;
  post: (path: string, body: unknown, signal: AbortSignal) => Promise<unknown>;
  assertCurrent: (signal?: AbortSignal) => Promise<void>;
  assertActive: () => void;
  retained: (reference: FreeApplicationDrawingUnitsReference) => boolean;
  onOpen?: (source: FreeApplicationDrawingUnitsSource) => void;
};
const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value)
  ? value as Record<string, unknown> : {};
const invalid = (): never => {throw new FreeApplicationOperationError("REQUEST_INVALID", "bridge", 400);};

/** Opens the existing host unit editor for one retained, current source. It cannot write a policy. */
export function createFreeApplicationDrawingUnitsBridge(launch: PlatformApplicationLaunchResponse, options: Options) {
  const pending = new Set<AbortController>();
  async function open(value: unknown) {
    options.assertActive();
    if (options.publicAccess || !launch.bridge.tools.includes("agent.cad") || !options.onOpen)
      throw new FreeApplicationOperationError("ACCESS_DENIED", "bridge", 403);
    const reference = freeApplicationDrawingUnitsReference(value);
    if (!options.retained(reference)) throw new FreeApplicationOperationError("RESULT_CHANGED", "bridge", 409);
    for (const previous of pending) previous.abort();
    pending.clear();
    const controller = new AbortController(), signal = controller.signal;
    pending.add(controller);
    try {
      await options.assertCurrent(signal); options.assertActive();
      const source = await resolveFreeApplicationDrawingUnits(reference, {projectId: launch.binding.projectId,
        resourceIds: launch.bridge.resourceIds}, {
        openResult: async ref => {
          const query = new URLSearchParams({projectId: launch.binding.projectId, version: String(launch.binding.applicationVersion)});
          return options.post(`/api/free-apps/${encodeURIComponent(launch.binding.resourceId)}/results/${encodeURIComponent(ref.resultId)}/open?${query}`, {sha256: ref.sha256}, signal);
        },
        readCurrentFile: async source => {
          const seen = new Set<string>();
          let cursor: string | undefined;
          for (let page = 0; page < 50; page++) {
            signal.throwIfAborted(); options.assertActive();
            const query = new URLSearchParams({limit: "200", ...(cursor ? {cursor} : {})});
            const listed = object(await options.get(`/api/projects/${encodeURIComponent(source.projectId)}/resources/${encodeURIComponent(source.sourceResourceId)}/files?${query}`, signal));
            signal.throwIfAborted();
            if (!Array.isArray(listed.items) || listed.items.length > 200) return invalid();
            const matches = listed.items.filter(file => object(file).fileId === source.fileId);
            if (matches.length > 1) return invalid();
            if (matches.length === 1) return matches[0];
            const next = object(listed.page).nextCursor;
            if (next === null || next === undefined) return null;
            if (typeof next !== "string" || !next || next.length > 4096 || seen.has(next)) return invalid();
            seen.add(next); cursor = next;
          }
          throw new FreeApplicationOperationError("REQUEST_BUSY", "bridge", 429);
        }
      }, signal);
      await options.assertCurrent(signal); signal.throwIfAborted(); options.assertActive();
      options.onOpen(source);
      return {opened: true, sourceSha256: source.sourceSha256};
    } finally {pending.delete(controller); controller.abort();}
  }
  return {open, dispose() {for (const controller of pending) controller.abort(); pending.clear();}};
}
