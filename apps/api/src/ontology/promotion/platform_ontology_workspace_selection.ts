import type {
  PlatformOntologyDefinitions,
  PlatformOntologyPromotionDraft,
  PlatformOntologyPromotionPromoted,
  PlatformOntologyPromotionValidationIssue,
  PlatformOntologyWorkspaceDraft,
} from "./platform_ontology_promotion_contract.js";
import { issue, promotionErrorKeys } from "./platform_ontology_promotion_issues.js";

interface OntologyPromotionAssessment {
  candidate: PlatformOntologyDefinitions;
  promoted: PlatformOntologyPromotionPromoted;
  issues: PlatformOntologyPromotionValidationIssue[];
}

export function assessOntologyPromotionWorkspace(
  draft: PlatformOntologyPromotionDraft,
  workspaceDrafts: readonly PlatformOntologyWorkspaceDraft[],
  assess: (drafts: readonly PlatformOntologyWorkspaceDraft[], current?: PlatformOntologyPromotionDraft) => OntologyPromotionAssessment,
): OntologyPromotionAssessment {
  const siblings = workspaceDrafts.filter((sibling) => !sibling.draftId || sibling.draftId !== draft.draftId);
  const eligible = siblings.filter((sibling) => !sibling.hasNonPromotionErrors);
  let selected = eligible;
  let result = assess(selected, draft);
  if (selected.length && result.issues.some((item) => item.severity === "error")) {
    // Protect compatible pending work from a candidate that introduces a new conflict.
    const compatible = selectCompatibleOntologyWorkspaceDrafts(
      eligible,
      (drafts) => promotionErrorKeys(assess(drafts).issues),
    );
    if (compatible.length < eligible.length) {
      selected = selectCompatibleOntologyWorkspaceDrafts(
        eligible,
        (drafts) => promotionErrorKeys(assess(drafts, draft).issues),
        compatible,
      );
      result = assess(selected, draft);
    }
  }
  const excluded = siblings.length - selected.length;
  if (excluded > 0) {
    result.issues.push(issue("warning", "draft", "workspace", `${excluded} pending ontology draft(s) have unresolved validation issues and were excluded from this check.`));
  }
  return result;
}

function selectCompatibleOntologyWorkspaceDrafts(
  drafts: readonly PlatformOntologyWorkspaceDraft[],
  errorKeys: (drafts: PlatformOntologyWorkspaceDraft[]) => ReadonlySet<string>,
  required: readonly PlatformOntologyWorkspaceDraft[] = [],
): PlatformOntologyWorkspaceDraft[] {
  const selected = new Set(required);

  function checkBatch(batch: readonly PlatformOntologyWorkspaceDraft[]): ReadonlySet<string> {
    const additions = new Set(batch);
    return errorKeys(drafts.filter((draft) => selected.has(draft) || additions.has(draft)));
  }

  let pending = drafts.filter((draft) => !selected.has(draft));
  while (pending.length > 0) {
    const isolatedErrors = new Map<PlatformOntologyWorkspaceDraft, ReadonlySet<string>>();
    function tryBatch(batch: PlatformOntologyWorkspaceDraft[], errors = checkBatch(batch)): void {
      if (!errors.size) {
        for (const draft of batch) selected.add(draft);
      } else if (batch.length === 1) {
        isolatedErrors.set(batch[0]!, errors);
      } else {
        const midpoint = Math.floor(batch.length / 2);
        tryBatch(batch.slice(0, midpoint));
        tryBatch(batch.slice(midpoint));
      }
    }

    const previousSize = selected.size;
    const jointErrors = checkBatch(pending);
    tryBatch(pending, jointErrors);
    if (selected.size === previousSize && pending.length > 1) {
      // A draft whose own errors clear in the joint composition may need a mutually dependent peer.
      const baselineErrors = checkBatch([]);
      let coupled = pending.filter((draft) => [...(isolatedErrors.get(draft) ?? [])]
        .some((key) => !baselineErrors.has(key) && !jointErrors.has(key)));
      let coupledErrors = jointErrors;
      if (coupled.length > 1 && coupled.length < pending.length) {
        coupledErrors = checkBatch(coupled);
        tryBatch(coupled, coupledErrors);
      }

      // A bundle can resolve one dependency while still carrying an error of its own.
      // Check the remainder together and look for any dependencies lost with that bundle.
      while (selected.size === previousSize && coupled.length > 1) {
        const remaining = coupled.filter((draft) => [...(isolatedErrors.get(draft) ?? [])]
          .every((key) => baselineErrors.has(key) || !coupledErrors.has(key)));
        if (remaining.length < 2 || remaining.length === coupled.length) break;
        coupled = remaining;
        coupledErrors = checkBatch(coupled);
        tryBatch(coupled, coupledErrors);
      }
    }
    if (selected.size === previousSize) break;
    // Later drafts can supply prerequisites for earlier ones.
    pending = pending.filter((draft) => !selected.has(draft));
  }
  return drafts.filter((draft) => selected.has(draft));
}
