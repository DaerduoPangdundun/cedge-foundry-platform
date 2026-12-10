import type { LibreDwgCatalogRecords, LibreDwgClassRecord, LibreDwgSourceEntityPreviewGraphic, RawLibreDwgObject } from "./bridge_dwg_catalog_types.js";
import { integer, isSurfacePreviewEntityType, opaqueSourceObjectType, validateSurfacePreviewEntity } from "./bridge_dwg_class_catalog_validation.js";

/** Keep the source display cache separately from unsupported business geometry. */
export function sourceEntityPreviewGraphic(
  raw: RawLibreDwgObject,
  klass: LibreDwgClassRecord | undefined
): LibreDwgSourceEntityPreviewGraphic | null {
  if (opaqueSourceObjectType(raw) !== "UNKNOWN_ENT" || !klass ||
      klass.itemClassId !== 498 || !klass.name || raw.preview_exists !== 1) return null;
  const optionalHandle = (value: unknown) => Array.isArray(value) && value.at(-1) === 0 ? undefined : value;
  const record = validateSurfacePreviewEntity({ ...raw, ownerhandle: optionalHandle(raw.ownerhandle),
    layer: optionalHandle(raw.layer) }, klass.classId, klass.name);
  if (!record.previewPayloadAvailable) return null;
  // Visibility and original entity color must be known before displaying a cache.
  if (raw.invisible !== 0 && raw.invisible !== 1) return null;
  const color = raw.color;
  const sourceColor = color && typeof color === "object" && !Array.isArray(color)
    ? color as Record<string, unknown> : undefined;
  // LibreDWG's JSON writer omits index when zero. An explicit zero ENC raw
  // value has no true-color flags and retains source ByBlock index zero.
  const index = sourceColor?.index === undefined
    ? (sourceColor?.raw === 0 ? 0 : undefined) : sourceColor.index;
  if (index === undefined) return null;
  const colorIndex = integer(index, "source preview color index");
  if (colorIndex < 0 || colorIndex > 256) throw new Error("source preview color index is out of range");
  return { ...record, colorIndex, invisible: raw.invisible === 1 };
}

export class LibreDwgEntityPreviewCollector {
  private readonly classes = new Map<number, LibreDwgClassRecord>();
  private readonly handles = new Set<string>();
  readonly records: LibreDwgSourceEntityPreviewGraphic[] = [];
  totalBytes = 0;
  setClasses(classes: LibreDwgClassRecord[]): void {
    this.classes.clear();
    for (const klass of classes) this.classes.set(klass.classId, klass);
  }
  accept(raw: RawLibreDwgObject): void {
    const klass = typeof raw.type === "number" ? this.classes.get(raw.type) : undefined;
    if (!klass || isSurfacePreviewEntityType(klass.name.toUpperCase())) return;
    const preview = sourceEntityPreviewGraphic(raw, klass);
    if (!preview) return;
    if (this.handles.has(preview.handle)) throw new Error(`duplicate source entity preview ${preview.handle}`);
    this.totalBytes += preview.previewBytes;
    if (this.totalBytes > 256 * 1024 * 1024) throw new Error("LibreDWG source preview payload budget exceeds 256 MiB");
    this.handles.add(preview.handle); this.records.push(preview);
  }
  snapshot(): Pick<LibreDwgCatalogRecords, "sourceEntityPreviewGraphics"> {
    return this.records.length ? { sourceEntityPreviewGraphics: this.records } : {};
  }
}
