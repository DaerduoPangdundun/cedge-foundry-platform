/** Host-side acceptance gate. Inputs are projections of authorized sources, not model reports. */
export type InventoryEvidenceBasis = {
  goalId: string;
  revision: number;
  sourceId: string;
  snapshotId: string;
};

export type InventoryCoverageRequirements = {
  basis: InventoryEvidenceBasis;
  criterionId: string;
  /** Frozen by the host. The worker cannot remove a category or partition. */
  unitIds: readonly string[];
};

type EvidenceQuality = "complete" | "partial" | "truncated" | "unknown";

export type InventoryCoverageCheckpoint = {
  basis: InventoryEvidenceBasis;
  /** Each complete unit attests to enumeration, even if its item list is empty. */
  units: readonly {
    id: string;
    quality: EvidenceQuality;
    evidence: readonly string[];
    items: readonly { id: string; status: "checked" | "unresolved"; evidence: readonly string[] }[];
  }[];
};

export type InventoryCoverageDecision = {
  criterionId: string;
  status: "satisfied" | "continue" | "review";
  reason: "complete" | "incomplete" | "invalid_evidence" | "no_progress" | "limit_reached";
  evidence: string[];
  unresolvedUnits: string[];
  unresolvedItems: { unitId: string; itemId: string }[];
};

/** Caller supplies current durable tool receipts resolved to this exact basis. */
export type InventoryCoverageFact = {
  /** Durable Run/tool ref used by the existing Goal reviewer. */
  ref: string;
  /** Host-assigned key when one durable read attests to multiple distinct facts. */
  factId?: string;
  quality: EvidenceQuality;
  unitId: string;
} & ({ kind: "enumeration"; itemCount?: number; itemIds?: readonly string[] } | { kind: "item"; itemId: string });

export type InventoryCoverageReceipt = InventoryCoverageFact & {basis: InventoryEvidenceBasis};

const id = (value: string) => typeof value === "string" && value.length > 0 && value.length <= 512 && value === value.trim();
const unique = (values: readonly string[]) => values.every(id) && new Set(values).size === values.length;
const sameBasis = (a: InventoryEvidenceBasis, b: InventoryEvidenceBasis) => a.goalId === b.goalId && a.revision === b.revision
  && a.sourceId === b.sourceId && a.snapshotId === b.snapshotId;
const qualityValid = (quality: EvidenceQuality) => ["complete", "partial", "truncated", "unknown"].includes(quality);

/** Partial observations may guide another round, but cannot count as a checked unit or item. */
export function evaluateInventoryCoverage(
  requirements: InventoryCoverageRequirements,
  current: InventoryCoverageCheckpoint,
  options: {
    receipts: readonly InventoryCoverageReceipt[];
    canContinue: boolean;
    /** Prior host checkpoint and its admitted durable receipts; evidence is cumulative for the frozen snapshot. */
    previous?: { checkpoint: InventoryCoverageCheckpoint; receipts: readonly InventoryCoverageReceipt[] };
  },
): InventoryCoverageDecision {
  const {basis, criterionId, unitIds} = requirements;
  const invalid: InventoryCoverageDecision = {criterionId, status:"review", reason:"invalid_evidence", evidence:[], unresolvedUnits:[...unitIds], unresolvedItems:[]};
  if (![basis.goalId, basis.sourceId, basis.snapshotId, criterionId].every(id) || !Number.isSafeInteger(basis.revision)
    || basis.revision < 1 || !unitIds.length || !unique(unitIds)) return invalid;
  const allowed = new Set(unitIds);

  function project(checkpoint: InventoryCoverageCheckpoint, receipts: readonly InventoryCoverageReceipt[]) {
    const receiptKey = (receipt: InventoryCoverageReceipt) => receipt.factId ?? receipt.ref;
    if (!sameBasis(basis, checkpoint.basis) || !unique(checkpoint.units.map(unit=>unit.id))
      || !unique(receipts.map(receiptKey)) || !receipts.every(receipt=>id(receipt.ref))) return;
    const receiptByRef = new Map(receipts.map(receipt=>[receiptKey(receipt), receipt]));
    function admissible(refs: readonly string[], unitId: string, target: {itemIds:readonly string[]}|{itemId:string}, complete: boolean) {
      return unique(refs) && (!complete || !!refs.length) && refs.every(ref=>{
        const receipt = receiptByRef.get(ref);
        if (!receipt || !sameBasis(basis, receipt.basis) || receipt.unitId !== unitId || !qualityValid(receipt.quality)
          || complete && receipt.quality !== "complete") return false;
        if ("itemId" in target) return receipt.kind === "item" && receipt.itemId === target.itemId;
        if (receipt.kind !== "enumeration" || receipt.itemIds !== undefined && !unique(receipt.itemIds)
          || receipt.itemCount !== undefined && (!Number.isSafeInteger(receipt.itemCount) || receipt.itemCount < 0)) return false;
        if (receipt.quality !== "complete") return true;
        if (!receipt.itemIds) return false;
        const items = new Set(receipt.itemIds);
        return items.size === receipt.itemCount && (!complete || items.size === target.itemIds.length && target.itemIds.every(item=>items.has(item)));
      });
    }
    const enumerated = new Map<string, Set<string>>();
    const checked = new Set<string>();
    const evidence = new Set<string>();
    const unresolvedItems: InventoryCoverageDecision["unresolvedItems"] = [];
    const itemKey = (unitId: string, itemId: string) => JSON.stringify([unitId,itemId]);
    for (const unit of checkpoint.units) {
      if (!allowed.has(unit.id) || !qualityValid(unit.quality) || !unique(unit.items.map(item=>item.id))) return;
      const complete = unit.quality === "complete";
      if (!admissible(unit.evidence, unit.id, {itemIds:unit.items.map(item=>item.id)}, complete)) return;
      if (complete) {
        enumerated.set(unit.id, new Set(unit.items.map(item=>item.id)));
        unit.evidence.forEach(ref=>evidence.add(receiptByRef.get(ref)!.ref));
      }
      for (const item of unit.items) {
        if (item.status !== "checked" && item.status !== "unresolved") return;
        if (!admissible(item.evidence, unit.id, {itemId:item.id}, item.status === "checked")) return;
        if (!complete || item.status !== "checked") unresolvedItems.push({unitId:unit.id,itemId:item.id});
        else {
          checked.add(itemKey(unit.id,item.id));
          item.evidence.forEach(ref=>evidence.add(receiptByRef.get(ref)!.ref));
        }
      }
    }
    return {enumerated, checked, evidence:[...evidence], unresolvedItems, unresolvedUnits:unitIds.filter(unitId=>!enumerated.has(unitId))};
  }

  const state = project(current, options.receipts);
  if (!state) return invalid;
  let progressed = true;
  if (options.previous) {
    const prior = project(options.previous.checkpoint, options.previous.receipts);
    if (!prior) return invalid;
    // A previously complete enumeration cannot change or disappear inside the same source revision.
    for (const [unitId, priorIds] of prior.enumerated) {
      const currentIds = state.enumerated.get(unitId);
      if (!currentIds || currentIds.size !== priorIds.size || [...priorIds].some(itemId=>!currentIds.has(itemId))) return invalid;
    }
    if ([...prior.checked].some(item=>!state.checked.has(item))) return invalid;
    progressed = state.enumerated.size > prior.enumerated.size || state.checked.size > prior.checked.size;
  }
  const {evidence, unresolvedUnits, unresolvedItems} = state;
  const outcome = {criterionId, evidence, unresolvedUnits, unresolvedItems};
  if (!unresolvedUnits.length && !unresolvedItems.length) return {...outcome,status:"satisfied",reason:"complete"};
  if (!options.canContinue) return {...outcome,status:"review",reason:"limit_reached"};
  if (!progressed) return {...outcome,status:"review",reason:"no_progress"};
  return {...outcome,status:"continue",reason:"incomplete"};
}
