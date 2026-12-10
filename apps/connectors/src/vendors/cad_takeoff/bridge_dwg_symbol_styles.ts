import { absoluteHandle, finiteNumber, integer } from "./bridge_dwg_class_catalog_validation.js";
import type { RawLibreDwgObject } from "./bridge_dwg_raw_types.js";

export interface LibreDwgSourceSymbolStyle {
  styleType: "DIMSTYLE" | "STYLE";
  handle: string;
  name: string;
  isShape?: true;
  sourceObjectIndex: number;
  values: Record<string, string | number | null>;
  sourceIssues: string[];
}

export function isPreR13DwgVersion(version: unknown): boolean {
  return typeof version === "string" &&
    ["AC1.2", "AC1.40", "AC1.50", "AC2.10", "AC1001", "AC1002", "AC1003", "AC1004", "AC1006", "AC1009"].includes(version);
}

/** Bounded original-DWG evidence. A bad scalar stays null and is never guessed. */
export class LibreDwgSymbolStyleCollector {
  private readonly records: LibreDwgSourceSymbolStyle[] = [];
  private readonly handles = new Set<string>();
  private readonly indices = new Set<number>();
  accept(raw: RawLibreDwgObject, sourceVersion?: unknown): boolean {
    if (raw.object !== "DIMSTYLE" && raw.object !== "STYLE") return false;
    if (this.records.length >= 100_000) throw new Error("LibreDWG symbol style inventory budget exceeded");
    const handle = absoluteHandle(raw.handle, "symbol style handle");
    const index = integer(raw.index, "symbol style index");
    if (index < 0 || index > 1_000_000 || this.handles.has(handle) || this.indices.has(index)) {
      throw new Error("LibreDWG symbol style identity is invalid or duplicated");
    }
    // Pre-R13 JSON retains the STYLE flags while omitting the is_shape field.
    // Use the standard raw flag, independent of the decoder's legacy
    // is_shape/is_vertical assignment. Bit 1 identifies a shape file.
    const legacyShape = isPreR13DwgVersion(sourceVersion) && raw.is_shape === undefined &&
      typeof raw.flag === "number" && Number.isInteger(raw.flag) &&
      raw.flag >= 0 && raw.flag <= 255 && (raw.flag & 1) !== 0;
    const isShape = raw.object === "STYLE" && (raw.is_shape === 1 || legacyShape);
    if (typeof raw.name !== "string" || (!raw.name && !isShape) || Buffer.byteLength(raw.name) > 16_384 || /[\x00-\x1f\x7f]/u.test(raw.name)) {
      throw new Error("LibreDWG symbol style name is invalid");
    }
    const sourceIssues: string[] = [];
    const read = <T extends string | number>(value: unknown, name: string, parse: (v: unknown) => T): T | null => {
      if (value === undefined) return null;
      try { return parse(value); } catch { sourceIssues.push(`invalid_${name}`); return null; }
    };
    const number = (value: unknown, name: string, minimum = -1e12) => read(value, name, v => {
      const result = finiteNumber(v, name);
      if (result < minimum || Math.abs(result) > 1e12) throw new Error(name);
      return result;
    });
    const string = (value: unknown, name: string) => read(value, name, v => {
      if (typeof v !== "string" || Buffer.byteLength(v) > 16_384 || /[\x00-\x1f\x7f]/u.test(v)) throw new Error(name);
      return v;
    });
    let values: LibreDwgSourceSymbolStyle["values"];
    if (raw.object === "DIMSTYLE") {
      values = { DIMSCALE: number(raw.DIMSCALE, "DIMSCALE", 0),
        DIMTXT: number(raw.DIMTXT, "DIMTXT", 0), DIMGAP: number(raw.DIMGAP, "DIMGAP"),
        textStyleHandle: read(raw.DIMTXSTY, "textStyleHandle", v => absoluteHandle(v, "DIMTXSTY")) };
    } else {
      const radians = read(raw.oblique_angle, "obliqueAngleRadians", v => {
        const result = finiteNumber(v, "oblique_angle");
        if (Math.abs(result * 180 / Math.PI) > 1e12) throw new Error("oblique_angle");
        return result;
      });
      const width = number(raw.width_factor, "widthFactor", 0);
      if (width === 0) sourceIssues.push("invalid_widthFactor");
      const generation = read(raw.generation, "generationFlags", v => {
        const result = integer(v, "generation");
        if (result < 0 || result > 255) throw new Error("generation");
        return result;
      });
      values = { fontFile: string(raw.font_file, "fontFile"), bigFontFile: string(raw.bigfont_file, "bigFontFile"),
        fixedHeight: number(raw.text_size, "fixedHeight", 0), widthFactor: width === 0 ? null : width,
        obliqueAngleRadians: radians, obliqueAngleDegrees: radians === null ? null : radians * 180 / Math.PI,
        generationFlags: generation };
    }
    // Shape LOAD entries can have no style name. Their source font is required;
    // the remaining scalars are retained as evidence, never used as text styles.
    if (isShape && (typeof values.fontFile !== "string" || !values.fontFile)) {
      throw new Error("LibreDWG shape style font file is invalid");
    }
    this.handles.add(handle); this.indices.add(index);
    this.records.push({ styleType: raw.object, handle, name: raw.name, ...(isShape ? { isShape: true as const } : {}), sourceObjectIndex: index, values, sourceIssues });
    return true;
  }
  finish(): LibreDwgSourceSymbolStyle[] {
    return this.records.sort((a, b) => a.sourceObjectIndex - b.sourceObjectIndex);
  }
}
