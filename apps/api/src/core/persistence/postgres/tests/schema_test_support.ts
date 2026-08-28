import { readFileSync, readdirSync } from "node:fs";

const baselineRoot = new URL("../../../../../schema/baseline/", import.meta.url);
const moduleMarkerPrefix = "-- Consolidated source module: ";

export function readConsolidatedBaselineModule(sourceModule: string): string {
  for (const filename of readdirSync(baselineRoot).filter((entry) => entry.endsWith(".sql")).sort()) {
    const source = readFileSync(new URL(filename, baselineRoot), "utf8");
    const marker = `${moduleMarkerPrefix}${sourceModule}`;
    const start = source.indexOf(marker);
    if (start < 0) continue;
    const next = source.indexOf(moduleMarkerPrefix, start + marker.length);
    return source.slice(start, next < 0 ? undefined : next);
  }
  const absorbedStartMarker = `-- BEGIN ABSORBED MODULE: ${sourceModule}`;
  const absorbedEndMarker = `-- END ABSORBED MODULE: ${sourceModule}`;
  for (const filename of readdirSync(baselineRoot).filter((entry) => entry.endsWith(".sql")).sort()) {
    const source = readFileSync(new URL(filename, baselineRoot), "utf8");
    const start = source.indexOf(absorbedStartMarker);
    if (start < 0) continue;
    const end = source.indexOf(absorbedEndMarker, start + absorbedStartMarker.length);
    if (end >= 0) return source.slice(start, end + absorbedEndMarker.length);
  }
  throw new Error(`consolidated baseline source module not found: ${sourceModule}`);
}
