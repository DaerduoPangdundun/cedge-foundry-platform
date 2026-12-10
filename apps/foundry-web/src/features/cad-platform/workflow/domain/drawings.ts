import { record, records, text, unwrapToolResponse } from "./value";
import { type CadCostResult, type CadDrawing, type CadTaskDraft } from "./types";
import { sceneHasNoCompletePreview } from "./scenes";

export function readDrawingProfile(value: unknown): Record<string, unknown> {
  const result = record(value), expectedSha = text(record(result.drawing).sourceSha256) || text(result.sourceSha256);
  const valueProfile = result.drawingProfile;
  const profiles = Array.isArray(valueProfile) ? records(valueProfile) : Object.keys(record(valueProfile)).length ? [record(valueProfile)] : [];
  // inspect returns native table rows. Select the inspected source, never a different drawing's statistics.
  if (expectedSha) return profiles.find(profile => text(profile.sha256) === expectedSha)
    ?? (profiles.length === 1 && !text(profiles[0]?.sha256) ? profiles[0]! : {});
  return profiles.length === 1 ? profiles[0]! : {};
}

export function readDrawings(value: unknown): CadDrawing[] {
  return records(value).flatMap(row => {
    const id = text(row.id), name = text(row.name), fileId = text(row.fileId);
    return id && name && fileId ? [{id, name, fileId, sourceScope: "project_file" as const, sourceResourceId: text(row.sourceResourceId), sourceSha256: text(row.sourceSha256)}] : [];
  });
}

export async function inspectCadTaskDrawing(drawing: CadDrawing, draft: CadTaskDraft,
  read: (previewFirst: boolean) => Promise<unknown>): Promise<{inspection: CadCostResult; sourceFragments: boolean}> {
  let inspection: CadCostResult;
  try { inspection = unwrapToolResponse(await read(true)); }
  catch (error) {
    // A source query may proceed after a successful metadata inspection. A
    // failed metadata read still fails; preview failure never supplies quantities.
    if (draft.task !== "evidence" && draft.task !== "candidates") throw error;
    inspection = unwrapToolResponse(await read(false));
  }
  if (inspection.result.kind !== "agent_cad" || inspection.result.operation !== "inspect"
    || drawing.sourceSha256 && text(record(inspection.result.drawing).sourceSha256) !== drawing.sourceSha256)
    throw new Error("The drawing inspection does not match the selected source.");
  if (draft.task === "measurements" && sceneHasNoCompletePreview(inspection))
    throw new Error("Measurement tasks require a complete drawing preview.");
  return {inspection, sourceFragments: sceneHasNoCompletePreview(inspection)};
}

// Presentation only. Conversion and confirmation remain owned by the parser.
const projectUnitSymbols=["", "in", "ft", "mi", "mm", "cm", "m", "km", "µin", "mil", "yd",
  "Å", "nm", "µm", "dm", "dam", "hm", "Gm", "au", "ly", "pc", "ft (US survey)", "in (US survey)",
  "yd (US survey)", "mi (US survey)"];
export function projectDrawingUnitSymbol(value:unknown):string|null{
 const result=record(value),sha=text(record(result.drawing).sourceSha256)||text(result.sourceSha256),evidence=record(result.unitEvidence),confirmation=record(evidence.projectUnitConfirmation),code=Number(confirmation.unitsCode);
 if(!/^[a-f0-9]{64}$/u.test(sha)||confirmation.sourceDrawingSha256!==sha||confirmation.kind!=='project-cad-unit-policy.v1'||confirmation.applied!==true||confirmation.evidenceAuthority!=='supplied_project_unit_confirmation'
   ||evidence.resolutionStatus!=='project_confirmed'||evidence.lengthNormalizationAvailable!==true||!Number.isSafeInteger(code)||code<1||code>=projectUnitSymbols.length)return null;
 return projectUnitSymbols[code]||null;
}
