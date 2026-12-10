import { type CadAnalysisRun, type CadColorGroup, type CadCostResult } from "./types";
import { nativeSegmentLabel, record, records, text } from "./value";

export function sceneHasNoCompletePreview(inspection: CadCostResult): boolean {
  return !records(inspection.result.artifacts).some(artifact => artifact.kind === "cad_scene" && artifact.complete === true);
}

export function cadDisplaySceneIndex(inspection: CadCostResult): number {
  if(inspection.result.kind==="drawing_document"){const source=record(inspection.result.source),page=record(inspection.result.page);return records(inspection.result.artifacts).findIndex(artifact=>artifact.kind==="drawing_document_page"&&artifact.sourceSha256===source.sourceSha256&&artifact.pageFingerprint===page.pageFingerprint);}
  const sourceSha256 = text(record(inspection.result.drawing).sourceSha256);
  return records(inspection.result.artifacts).findIndex(artifact => artifact.kind === "cad_scene" && artifact.complete === true
    || artifact.kind === "cad_partial_scene" && artifact.complete === false && artifact.displayOnly === true
      && artifact.quantityEligible === false && artifact.partialReasonCode === "incomplete_source_geometry"
      && /^[a-f0-9]{64}$/u.test(text(artifact.partialReasonSha256)) && /^[a-f0-9]{64}$/u.test(sourceSha256)
      && artifact.drawingSourceSha256 === sourceSha256);
}

export function canLocateCadRun(run: Pick<CadAnalysisRun, "inspection" | "sourceFragments" | "colorGroups">): boolean {
  return cadDisplaySceneIndex(run.inspection) >= 0 || Boolean(run.sourceFragments) && run.colorGroups.length > 0;
}

export function colorHash(value: string): number {
  let n = 2166136261; for (const c of value) n = Math.imul(n ^ c.charCodeAt(0), 16777619); return n >>> 0;
}

export function color(value: string): string {
  const hash = colorHash(value), hue = hash % 360, saturation = 0.72, lightness = 0.38 + ((hash >>> 9) % 10) / 100;
  const a = saturation * Math.min(lightness, 1 - lightness);
  const channel = (n: number) => {const k = (n + hue / 30) % 12; return Math.round(255 * (lightness - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0");};
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

export function cadColorGroups(rows: Record<string, unknown>[], unclassifiedLabel: string, blockedLabel: string): CadColorGroup[] {
  const groups = new Map<string, CadColorGroup>();
  for (const row of rows) {
    const rowId = text(row.segmentId) || text(row.lineId) || text(row.summaryId); if (!rowId) continue;
    const blocked = row.rowKind === "blocked_target", segment = Boolean(row.segmentId);
    const key = segment ? JSON.stringify([blocked ? "blocked" : row.specKind, row.targetLayer, row.valuePrimary, row.valueSecondary, row.unit]) : rowId;
    const id = `color:${colorHash(key).toString(16)}`;
    const layer = text(row.targetLayer) || text(row.sourceLayer) || text(row.layer);
    const name = segment ? blocked ? blockedLabel : nativeSegmentLabel(row)
      : text(row.specification).startsWith("Unclassified ") ? unclassifiedLabel
        : text(row.componentName) || text(row.definitionName) || text(row.specification) || layer || rowId;
    let group = groups.get(key);
    if (!group) {group = {id, label: [name, layer !== name ? layer : ""].filter(Boolean).join(" · ").slice(0, 160), color: blocked ? "#dc2626" : color(key), recordIds: []}; groups.set(key, group);}
    if (!group.recordIds.includes(rowId)) group.recordIds.push(rowId);
  }
  return [...groups.values()];
}
