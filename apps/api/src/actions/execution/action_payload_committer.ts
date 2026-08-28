import type { ActionAttachmentService } from "../attachments/action_attachment_service.js";
import type { ActionMediaService } from "../attachments/action_media_service.js";
import type { PlatformActionPayloadCommitter } from "../proposals/write_proposal_service.js";

export function createActionPayloadCommitter(
  attachments: ActionAttachmentService,
  media: ActionMediaService
): PlatformActionPayloadCommitter {
  return {
    name: "action-payload-committer",
    async commit(proposal, outbox) {
      await attachments.linkExecutedProposal(proposal, outbox);
      await media.commitExecutedProposal(proposal);
    },
    async discard(proposal) {
      if (!proposal.organizationId || !proposal.spaceId) return;
      const scope = {
        organizationId: proposal.organizationId,
        spaceId: proposal.spaceId
      };
      await attachments.discardProposal(proposal.proposalId, scope);
      await media.discardProposal(proposal.proposalId, scope);
    }
  };
}
