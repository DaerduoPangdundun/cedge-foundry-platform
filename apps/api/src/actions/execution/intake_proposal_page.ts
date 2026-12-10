import type { PlatformIntakePageFilters, PlatformWriteProposalService } from "../../core/runtime/platform_runtime_services.js";

export type IntakeProposalReader = Pick<PlatformWriteProposalService, "list" | "listIntakePage">;

const PAGE_SIZE = 20;

export async function readIntakeProposalPage(proposals: IntakeProposalReader, filters: PlatformIntakePageFilters) {
  if (proposals.listIntakePage) return proposals.listIntakePage(PAGE_SIZE, filters);
  const { stage: _stage, ...query } = filters;
  const records = await proposals.list(PAGE_SIZE, query);
  const last = records.length === PAGE_SIZE ? records.at(-1) : undefined;
  return { records, nextBefore: last && { createdAt: last.createdAt, proposalId: last.proposalId } };
}
