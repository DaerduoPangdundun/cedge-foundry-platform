import type { CadBoqPage } from "../cad/quantities/cad_source_pages.js";
import { readCadElectricalBomCandidates } from "./review/electrical_bom.js";
import { readCadElectricalConnectionPointCandidates } from "./review/electrical_connection_points.js";
import { readCadElectricalSchematicCandidates, primaryRevision } from "./review/electrical_schematic.js";
import { readCadElectricalTextBomCandidates } from "./review/electrical_text_bom.js";
import { cadInspectionElectricalReview } from "./review/inspection_electrical.js";
import { cadInspectionPartsList } from "./review/inspection_parts.js";

export { cadBomPageEvidence } from "./review/bom_page_evidence.js";
export { cadElectricalReferenceRole } from "./review/electrical_bom.js";

type Row = Record<string, unknown>;
type ElectricalSource = "electrical_parts_list" | "electrical_schematic" | "electrical_review" | "electrical_connection_points";
type ReadPage = (
  table: "inserts" | "texts" | "entities" | "blocks",
  offset: number,
  snapshot?: string,
  filters?: Record<string, string>
) => Promise<CadBoqPage>;

export const electricalSnapshotPolicies = {
  electricalBomPolicyVersion: 3,
  electricalSchematicPolicyVersion: 12,
  primarySymbolLibrarySha256: primaryRevision,
  electricalTextBomPolicyVersion: 4
} as const;

export function isElectricalCandidateSource(source: string): source is ElectricalSource {
  return source === "electrical_parts_list" || source === "electrical_schematic"
    || source === "electrical_review" || source === "electrical_connection_points";
}

/** The caller owns authorization, page limits and snapshot revalidation. */
export async function readCadElectricalCandidates(source: ElectricalSource, read: ReadPage) {
  const inserts = (offset: number, snapshot?: string) => read("inserts", offset, snapshot);
  const texts = (offset: number, snapshot?: string) => read("texts", offset, snapshot);
  const schematic = () => readCadElectricalSchematicCandidates(inserts, texts, {
    fetchFrameEntities: (offset, snapshot) => read("entities", offset, snapshot, {containerName: "EPLFRAME", containerType: "block"}),
    fetchBlocks: (offset, snapshot) => read("blocks", offset, snapshot)
  });
  if (source === "electrical_connection_points") return readCadElectricalConnectionPointCandidates(inserts, texts);
  if (source === "electrical_schematic") return schematic();
  const inserted = await readCadElectricalBomCandidates(inserts);
  const parts = inserted.selectedSourceRowCount > 0 ? inserted : await readCadElectricalTextBomCandidates(texts);
  if (source === "electrical_parts_list") return parts;
  return parts.selectedSourceRowCount > 0
    ? {...parts, resolvedCandidateSource: "electrical_parts_list"}
    : {...await schematic(), resolvedCandidateSource: "electrical_schematic"};
}

/** A source-authored parts list takes precedence over schematic interpretation. */
export async function inspectElectricalSources(
  profiles: Row[] | undefined, read: Parameters<typeof cadInspectionPartsList>[1], expectedSha: string
) {
  const sourcePartsList: Row = profiles ? await cadInspectionPartsList(profiles, read, expectedSha)
    : {status: "unavailable", tableAbsenceEstablished: false};
  const review = profiles && !(Array.isArray(sourcePartsList.lines) && sourcePartsList.lines.length)
    ? await cadInspectionElectricalReview(profiles, read, expectedSha) : undefined;
  const {sourceNativeText, ...fields} = review ?? {};
  return {sourcePartsList, sourceNativeText, sourceElectricalReview: review ? fields : undefined};
}
