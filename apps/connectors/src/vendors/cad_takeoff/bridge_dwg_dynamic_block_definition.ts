import { absoluteHandle, absoluteHandleOrNull, integer } from "./bridge_dwg_class_catalog_validation.js";
import type { LibreDwgDynamicBlockEntity, RawLibreDwgObject } from "./bridge_dwg_catalog_types.js";

export interface MutableLibreDwgDynamicBlockDefinition {
  sourceBlockName: string;
  effectiveName: string;
  sourceBlockHeaderHandle: string;
  sourceObjectIndex: number;
  entityRefs: Set<string>;
  entities: Map<string, LibreDwgDynamicBlockEntity>;
  legacyObjects: Map<string, RawLibreDwgObject>;
}

export function dynamicBlockDefinition(
  raw: RawLibreDwgObject,
  recoveryBlockNames?: ReadonlySet<string>,
  canonicalBlockNamesByHeaderHandle?: ReadonlyMap<string, string>
): Omit<MutableLibreDwgDynamicBlockDefinition, "entities" | "legacyObjects"> | null {
  const sourceBlockName = typeof raw.name === "string" ? raw.name : "";
  if (sourceBlockName.length === 0) return null;
  const effectiveName = sourceBlockEffectiveName(raw, canonicalBlockNamesByHeaderHandle);
  if (!effectiveName) return null;
  const selected = recoveryBlockNames
    ? recoveryBlockNames.has(effectiveName)
    : sourceBlockName === "*U" && /^A\$[0-9A-F]+$/u.test(effectiveName);
  if (!selected) return null;
  if (!Array.isArray(raw.entities)) {
    throw new Error(`LibreDWG source block ${effectiveName} has no source entity inventory`);
  }
  if (sourceBlockName === "*U" && raw.entities.length === 0) {
    throw new Error(`LibreDWG dynamic block ${effectiveName} has no source entity inventory`);
  }
  const entityRefs = new Set(raw.entities.map((value, index) =>
    absoluteHandle(value, `source block ${effectiveName} entity reference ${index}`)));
  if (entityRefs.size !== raw.entities.length) {
    throw new Error(`LibreDWG source block ${effectiveName} has duplicate source entity references`);
  }
  return {
    sourceBlockName,
    effectiveName,
    sourceBlockHeaderHandle: absoluteHandle(raw.handle, "source block header handle"),
    sourceObjectIndex: integer(raw.index, "source block header index"),
    entityRefs
  };
}

export function sourceBlockEffectiveName(
  raw: RawLibreDwgObject,
  canonicalBlockNamesByHeaderHandle?: ReadonlyMap<string, string>
): string | null {
  if (typeof raw.name !== "string" || raw.name.length === 0) return null;
  if (raw.name !== "*U") return validBlockName(raw.name) ? raw.name : null;
  const trueNames = Array.isArray(raw.eed)
    ? raw.eed
      .filter((item): item is { code?: unknown; value?: unknown } =>
        typeof item === "object" && item !== null)
      .filter((item) => item.code === 0 && typeof item.value === "string" && /^A\$[0-9A-F]+$/u.test(item.value))
      .map((item) => item.value as string)
    : [];
  if (trueNames.length > 1) {
    throw new Error(`LibreDWG dynamic block has ambiguous true names at ${absoluteHandle(raw.handle, "handle")}`);
  }
  if (trueNames[0]) return trueNames[0];
  const sourceHandle = absoluteHandleOrNull(raw.handle);
  return sourceHandle ? canonicalBlockNamesByHeaderHandle?.get(sourceHandle) ?? null : null;
}

function validBlockName(value: string): boolean {
  return value.length > 0 && value.length <= 255 &&
    ![...value].some((character) => character < " " || character === "\u007f");
}
