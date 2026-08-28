import { beforeEach, describe, expect, it, vi } from "vitest";
import { appendAgentAudioAnalysis, ensureAgentAudioReviewQueue } from "./agentAudioArchive";

const apiGetMock = vi.hoisted(() => vi.fn());
const apiPostMock = vi.hoisted(() => vi.fn());

vi.mock("../../../shared/api", () => ({
  apiGet: apiGetMock,
  apiPost: apiPostMock
}));

describe("agent audio evidence archive", () => {
  beforeEach(() => {
    apiGetMock.mockReset().mockResolvedValue({
      items: [{
        resourceId: "audio-review-queue-1",
        resourceType: "dataset",
        status: "active",
        metadata: { source: "agent-studio-audio-review-queue" }
      }],
      page: { limit: 100, nextCursor: null }
    });
    apiPostMock.mockReset().mockResolvedValue({ ok: true });
  });

  it("links evidence files and a queryable Dataset row to a fail-closed review proposal", async () => {
    const queueResourceId = await appendAgentAudioAnalysis({
      agentId: "agent-1",
      evidenceResourceId: "audio-evidence-1",
      fileName: "家长会议.wav",
      projectId: "hk-school",
      run: {
        kind: "agent_test_run",
        runId: "run-1",
        status: "completed",
        answer: "家长希望学校记录粤语为家庭语言。"
      }
    });

    expect(queueResourceId).toBe("audio-review-queue-1");
    expect(apiPostMock).toHaveBeenNthCalledWith(
      1,
      "/api/projects/hk-school/resources/audio-evidence-1/files",
      expect.objectContaining({ files: expect.any(Array) })
    );
    const evidenceBody = apiPostMock.mock.calls[0]?.[1] as { files: Array<{ fileName: string; contentBase64: string }> };
    expect(Buffer.from(evidenceBody.files[0]!.contentBase64, "base64").toString("utf8"))
      .toBe("家长希望学校记录粤语为家庭语言。");
    const proposal = JSON.parse(Buffer.from(evidenceBody.files[1]!.contentBase64, "base64").toString("utf8"));
    expect(proposal).toMatchObject({
      proposalId: "audio-review-run-1",
      sourceEvidenceResourceId: "audio-evidence-1",
      reviewQueueResourceId: "audio-review-queue-1",
      agentId: "agent-1",
      agentRunId: "run-1",
      reviewProposal: {
        status: "pending_human_review",
        approvalRequired: true,
        writebackEnabled: false,
        proposedChanges: []
      }
    });
    expect(apiPostMock).toHaveBeenNthCalledWith(
      2,
      "/api/projects/hk-school/resources/audio-review-queue-1/files",
      expect.objectContaining({ files: expect.any(Array) })
    );
    const queueBody = apiPostMock.mock.calls[1]?.[1] as { files: Array<{ contentBase64: string }> };
    const csv = Buffer.from(queueBody.files[0]!.contentBase64, "base64").toString("utf8");
    expect(csv).toContain("proposalId,projectId,agentId,agentRunId");
    expect(csv).toContain("pending_human_review,true,false,sensitive_education_data,false");
    expect(csv).toContain("家长希望学校记录粤语为家庭语言。");
  });

  it("creates the governed Dataset when the project has no review queue", async () => {
    apiGetMock.mockResolvedValue({ items: [], page: { limit: 100, nextCursor: null } });
    apiPostMock
      .mockResolvedValueOnce({ resource: { resourceId: "created-review-queue" } })
      .mockResolvedValue({ ok: true });

    await appendAgentAudioAnalysis({
      evidenceResourceId: "audio-evidence-2",
      fileName: "parent.wav",
      projectId: "project-one",
      run: { runId: "run-2", status: "completed", answer: "test" }
    });

    expect(apiPostMock).toHaveBeenNthCalledWith(
      1,
      "/api/projects/project-one/resources",
      expect.objectContaining({
        resourceType: "dataset",
        metadata: expect.objectContaining({
          source: "agent-studio-audio-review-queue",
          approvalRequired: true,
          writebackEnabled: false
        })
      }),
      { signal: expect.any(AbortSignal) }
    );
  });

  it("coalesces concurrent review queue provisioning by project", async () => {
    apiGetMock.mockResolvedValue({ items: [], page: { limit: 100, nextCursor: null } });
    apiPostMock.mockResolvedValue({ resource: { resourceId: "shared-review-queue" } });

    const [first, second] = await Promise.all([
      ensureAgentAudioReviewQueue("project-one"),
      ensureAgentAudioReviewQueue("project-one")
    ]);

    expect(first).toBe("shared-review-queue");
    expect(second).toBe("shared-review-queue");
    expect(apiGetMock).toHaveBeenCalledTimes(1);
    expect(apiPostMock).toHaveBeenCalledTimes(1);
  });
});
