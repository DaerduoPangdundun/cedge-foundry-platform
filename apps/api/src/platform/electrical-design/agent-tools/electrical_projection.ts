import { sourceBomRowForModel } from "./bom_evidence_contract.js";
import { electricalReviewModelPacket, electricalReviewRowForModel } from "./electrical_review_model_packet.js";
import { sourceBomModelContext, sourceBomModelPacket } from "./source_bom_model_packet.js";

const partsInstruction = "Source-authored electrical parts-list drafts, not inferred equipment counts or an approved procurement BOM. Preserve separate source rows with the same tag; unknown catalogue fields stay null. Full list: follow both nextOffset cursors with expectedSnapshotId=page.snapshotId. Field witnesses: fieldEvidenceResultPath in the sealed result.";
const reviewInstructions = new Map([
  ["cad-electrical-terminal-fields-review-v1",
    "Source terminal-property records only. Each row binds fields to its own native entity. A displayed tag does not prove full device identity. Keep level zero, blank identity and unsplit multi-point text as source values, never quantities or connectivity. Locations and property witnesses remain in the sealed row. Follow page.nextOffset with expectedSnapshotId for the requested record scope."],
  ["cad-electrical-schematic-review-v1",
    "Electrical schematic reference review only. nativeReferenceCount counts authored appearances, never physical devices. candidateQuantity and deviceTag are unresolved. sourceDisplayedTag is a source display label, not full device identity. Technical characteristics are not short device tags. Preserve exported full/identifying DT fields separately. Terminals, field witnesses and raw cross references remain in referencesResultPath. sourceTitleBlocks/configurationNotes in the sealed result are source declarations, not proven cabinet identities or selected options. Follow both nextOffset cursors with expectedSnapshotId=page.snapshotId."],
  ["cad-electrical-symbol-properties-review-v1",
    "Non-EPLAN source properties only. SYMBOL/COIL, FA/FB/FC and sourceInstrumentProperties are authored labels, not verified device tags or counts. I_IDNO can be a function designation; empty I_TAG stays unknown. Keep source rows separate; null quantities, blank ratings and placeholders stay unresolved. Do not merge COLOR=R with SYMBOL=R. Field witnesses: fieldEvidenceResultPath. Document notes are unbound context. Follow both paging cursors for a full checklist."],
  ["cad-electrical-unit-text-review-v1",
    "Source cell/type text review only. Cell numbers and type labels are not physical quantities or full cabinet identities. Do not count duplicate type text, choose spares/reserves, correct mixed Latin/Cyrillic glyphs or bind product-header ratings to a unit. Keep source positions/regions separate. Raw text: fieldEvidenceResultPath; unbound product declarations: sourceProductDeclarations in the sealed result. Follow both paging cursors for a full checklist."],
  ["cad-electrical-text-annotation-review-v1",
    "Literal source annotations in an MCC diagram only. Parenthesized numbers have no established role: never promote sourceNumberText or text appearance counts to quantities. Product labels do not establish manufacturer, catalogue, full device tag or cabinet/circuit membership. Keep repeated labels at separate positions distinct. Exact raw text: fieldEvidenceResultPath. Diagram headings are unbound document context. Follow both paging cursors for a full checklist."],
  ["cad-electrical-panel-schedule-review-v1",
    "Source circuit schedule only. Circuit numbers and circuitSlotCount identify source positions, not device or breaker quantities. Keep X/XX/XXXX placeholders and blank load cells unresolved. sourceBreakerTexts are unsplit source text, not established ratings or poles. Load-column labels do not prove wiring or selected configuration. Preserve title and labeled voltage order separately. Source cells: sourceCellsResultPath; header witnesses: sourcePanelDeclarations. Follow both paging cursors for a full checklist."],
]);

/** Every supported source schema owns its evidence projection and interpretation rules. */
export function electricalModelProjection(schema: unknown) {
  if (schema === "eplan-source-parts-list-draft-v1" || schema === "cad-text-source-parts-list-draft-v1") {
    return {kind: "parts" as const, row: sourceBomRowForModel, packet: sourceBomModelPacket, context: sourceBomModelContext,
      instruction: partsInstruction, maxPayloadChars: undefined};
  }
  if (typeof schema !== "string") return undefined;
  const instruction = reviewInstructions.get(schema);
  if (!instruction) return undefined;
  return {kind: "review" as const, row: electricalReviewRowForModel, packet: electricalReviewModelPacket,
    instruction, maxPayloadChars: schema === "cad-electrical-terminal-fields-review-v1" ? 6_000 : undefined};
}
