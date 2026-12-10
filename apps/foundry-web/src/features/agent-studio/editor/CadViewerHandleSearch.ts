import type { DrawItem, Scene } from "./CadViewerScene";
import type { CadAncestorInstance } from "./CadSpatialScene";
import { cadDisplayText } from "../../../shared/cad-preview/CadTextPresentation";

type Bounds = [number, number, number, number];
export type CadHandleMatch = {
  key: string; handle: string; entityType: string; kind: "member" | "insert" | "source-null";
  ancestorInstances: CadAncestorInstance[]; blockName?: string; instanceOrdinal: number;
  items: DrawItem[]; memberCount: number; bounds: Bounds | null;
};
export type CadHandleSearchResult = { matches: CadHandleMatch[]; truncated: boolean };
const RESULT_LIMIT = 40, BATCH_SIZE = 2500;

function cancelled(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException("Search cancelled", "AbortError");
}
function yieldSearch(signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(new DOMException("Search cancelled", "AbortError")); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, 0);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) { signal.removeEventListener("abort", abort); abort(); }
  });
}
function mergeBounds(left: Bounds | null, right: Bounds): Bounds {
  return left ? [Math.min(left[0], right[0]), Math.min(left[1], right[1]),
    Math.max(left[2], right[2]), Math.max(left[3], right[3])] : [...right];
}

/** Search the prepared shared-engine instances; never fabricate a parent entity or geometry. */
export async function searchCadHandles(scene: Scene, items: DrawItem[], text: string, hidden: Set<number>,
  signal: AbortSignal, yieldBatch: (signal: AbortSignal) => Promise<void> = yieldSearch): Promise<CadHandleSearchResult> {
  const query = text.trim().toLocaleLowerCase(), matches = new Map<string, CadHandleMatch>();
  const members = new Map<string, Set<string>>();
  let truncated = false;
  cancelled(signal);
  if (!query) return { matches: [], truncated: false };
  function add(key: string, create: () => CadHandleMatch, item?: DrawItem) {
    let match = matches.get(key);
    if (!match) {
      if (matches.size >= RESULT_LIMIT) {
        truncated = true;
        const candidate = create();
        if (candidate.handle.toLocaleLowerCase() !== query) return;
        const fuzzy = [...matches.entries()].reverse().find(([,value]) => value.handle.toLocaleLowerCase() !== query);
        if (!fuzzy) return;
        matches.delete(fuzzy[0]); members.delete(fuzzy[0]);
      }
      match = create(); matches.set(key, match); members.set(key, new Set());
    }
    if (item) {
      match.items.push(item); match.bounds = mergeBounds(match.bounds, item.bounds!);
      members.get(key)!.add(item.sourceInstanceKey ?? JSON.stringify([item.entity[0], item.ancestorHandles, item.matrix]));
      match.memberCount = members.get(key)!.size;
    }
  }
  // Preserve explicit source-null audit records as non-locatable metadata.
  const sources = [scene.model, ...scene.blocks.map(block => block[3])];
  let scanned = 0;
  for (const rows of sources) for (const entity of rows) {
    if (++scanned % BATCH_SIZE === 0) { await yieldBatch(signal); cancelled(signal); }
    if (entity[4][0] === "Z3" && entity[4][1] === "skipped_explicit_zero_target_insert"
      && entity[0].toLocaleLowerCase().includes(query)) {
      const key = `source-null:${entity[0]}`;
      add(key, () => ({ key, handle: entity[0], entityType: entity[1], kind: "source-null",
        ancestorInstances: [], instanceOrdinal: 0, items: [], memberCount: 0, bounds: null }));
    }
  }
  for (let index = 0; index < items.length; index++) {
    if (index > 0 && index % BATCH_SIZE === 0) { await yieldBatch(signal); cancelled(signal); }
    const item = items[index]!;
    if (hidden.has(item.entity[2]) || item.ancestorLayers.some(layer => hidden.has(layer))
      || !item.bounds?.every(Number.isFinite)) continue;
    const entityMatch = item.entity[0].toLocaleLowerCase().includes(query)
      || (item.entity[4][0] === "T" && cadDisplayText(String(item.entity[4][3])).toLocaleLowerCase().includes(query));
    if (entityMatch) {
      const key = `member:${item.sourceInstanceKey ?? JSON.stringify([item.entity[0], item.ancestorHandles, item.matrix])}`;
      add(key, () => ({ key, handle: item.entity[0], entityType: item.entity[1], kind: "member",
        ancestorInstances: item.ancestorInstances ?? [], instanceOrdinal: 0, items: [], memberCount: 0, bounds: null }), item);
    }
    (item.ancestorInstances ?? []).forEach((ancestor, depth) => {
      if (!ancestor.handle.toLocaleLowerCase().includes(query)) return;
      const key = `insert:${ancestor.key}`;
      add(key, () => ({ key, handle: ancestor.handle, entityType: ancestor.entityType, kind: "insert",
        ancestorInstances: item.ancestorInstances!.slice(0, depth), blockName: ancestor.blockName,
        instanceOrdinal: ancestor.ordinal, items: [], memberCount: 0, bounds: null }), item);
    });
  }
  cancelled(signal);
  const result = [...matches.values()];
  // Exact source handles remain first without changing source-instance or painter order.
  result.sort((left, right) => Number(right.handle.toLocaleLowerCase() === query) - Number(left.handle.toLocaleLowerCase() === query));
  return { matches: result, truncated };
}
