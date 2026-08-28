import { Button, HTMLSelect, Icon, Tag, TextArea } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../../../i18n/context";
import type {
  CodeMergeMode,
  FileExplorerRecord,
  FoundryCodeBranchComparison,
  FoundryCodeProposal,
  FoundryCodeRepo
} from "../../../../shared/types";
import { checkIntent, formatTime } from "../../domain/codeUtils";
import { compareCodeBranches } from "../../clients/version-control/codeBranchClient";
import { parsePullRequestDiff } from "./codePullRequestDiff";
import {
  getPullRequestMergeBlockers,
  getPullRequestReviewerRequirements
} from "./codePullRequestReviewModel";
import "./CodePullRequestDetail.css";

export type CodePullRequestDetailProps = {
  proposal: FoundryCodeProposal;
  defaultPortfolio: string;
  projectContext: FileExplorerRecord | null;
  repoId: string;
  repoSettings?: FoundryCodeRepo["settings"];
  onBack: () => void;
  onComment?: (
    proposalId: string,
    body: string,
    location?: { path: string; line: number; side: "old" | "new" }
  ) => Promise<boolean>;
  onMerge?: (proposalId: string, mode: CodeMergeMode) => Promise<boolean>;
  onReview?: (proposalId: string, state: "approved" | "rejected", body?: string) => Promise<boolean>;
};

export function CodePullRequestDetail({
  proposal,
  defaultPortfolio,
  projectContext,
  repoId,
  repoSettings,
  onBack,
  onComment,
  onMerge,
  onReview
}: CodePullRequestDetailProps) {
  const i18n = useI18n();
  const [comment, setComment] = useState("");
  const [reviewBody, setReviewBody] = useState("");
  const [mergeMode, setMergeMode] = useState<CodeMergeMode>(repoSettings?.mergeModes[0] ?? "squash");
  const [submitting, setSubmitting] = useState<"comment" | "review" | "merge" | null>(null);
  const [comparison, setComparison] = useState<FoundryCodeBranchComparison | null>(null);
  const [comparisonError, setComparisonError] = useState("");
  const [selectedPath, setSelectedPath] = useState(proposal.changeSummary.files[0]?.path ?? "");
  const [inlineTarget, setInlineTarget] = useState<{
    path: string;
    line: number;
    side: "old" | "new";
  } | null>(null);
  const [inlineComment, setInlineComment] = useState("");
  const [activeTab, setActiveTab] = useState<"overview" | "commits" | "files">("overview");
  const fileDiffs = useMemo(() => parsePullRequestDiff(comparison?.diff ?? ""), [comparison?.diff]);
  const selectedDiff = fileDiffs.find((file) => file.path === selectedPath) ?? fileDiffs[0];
  const isActive = proposal.status === "open" || proposal.status === "blocked";
  const mergeBlockers = useMemo(
    () => getPullRequestMergeBlockers(proposal, repoSettings, mergeMode),
    [mergeMode, proposal, repoSettings]
  );
  const reviewerRequirements = useMemo(
    () => getPullRequestReviewerRequirements(proposal, repoSettings),
    [proposal, repoSettings]
  );

  useEffect(() => {
    let active = true;
    setComparison(null);
    setComparisonError("");
    void compareCodeBranches(
      repoId,
      { defaultPortfolio, projectContext },
      proposal.targetBranch,
      proposal.branch
    ).then((result) => {
      if (!active) return;
      setComparison(result.comparison);
      setSelectedPath((current) => current || result.comparison.files[0]?.path || "");
    }).catch((error: unknown) => {
      if (active) setComparisonError(error instanceof Error ? error.message : "Failed to load pull request diff.");
    });
    return () => {
      active = false;
    };
  }, [defaultPortfolio, projectContext?.id, proposal.branch, proposal.proposalId, proposal.targetBranch, repoId]);

  async function submitComment() {
    if (!comment.trim() || !onComment) return;
    setSubmitting("comment");
    const saved = await onComment(proposal.proposalId, comment.trim());
    if (saved) setComment("");
    setSubmitting(null);
  }

  async function submitInlineComment() {
    if (!inlineTarget || !inlineComment.trim() || !onComment) return;
    setSubmitting("comment");
    const saved = await onComment(proposal.proposalId, inlineComment.trim(), inlineTarget);
    if (saved) {
      setInlineComment("");
      setInlineTarget(null);
    }
    setSubmitting(null);
  }

  async function submitReview(state: "approved" | "rejected") {
    if (!onReview) return;
    setSubmitting("review");
    const saved = await onReview(proposal.proposalId, state, reviewBody.trim() || undefined);
    if (saved) setReviewBody("");
    setSubmitting(null);
  }

  async function submitMerge() {
    if (!onMerge) return;
    setSubmitting("merge");
    await onMerge(proposal.proposalId, mergeMode);
    setSubmitting(null);
  }

  return (
    <section className="code-pull-request-detail" aria-label={`Pull request ${proposal.title}`}>
      <div className="code-pull-request-detail__header">
        <Button icon="arrow-left" minimal onClick={onBack}>Pull requests</Button>
        <div>
          <h3>{proposal.title} <span>#{proposal.proposalId.slice(0, 8)}</span></h3>
          <p>{proposal.branch} → {proposal.targetBranch}</p>
        </div>
        <Tag intent={proposal.status === "blocked" ? "danger" : proposal.status === "merged" ? "success" : "primary"}>
          {proposal.status}
        </Tag>
      </div>

      <nav className="code-pull-request-detail__tabs" aria-label="Pull request sections">
        <button
          aria-current={activeTab === "overview" ? "page" : undefined}
          className={activeTab === "overview" ? "active" : ""}
          onClick={() => setActiveTab("overview")}
          type="button"
        >
          Overview
        </button>
        <button
          aria-current={activeTab === "commits" ? "page" : undefined}
          className={activeTab === "commits" ? "active" : ""}
          onClick={() => setActiveTab("commits")}
          type="button"
        >
          Commits <span>{comparison?.commits.length ?? 0}</span>
        </button>
        <button
          aria-current={activeTab === "files" ? "page" : undefined}
          className={activeTab === "files" ? "active" : ""}
          onClick={() => setActiveTab("files")}
          type="button"
        >
          Files changed <span>{proposal.changeSummary.summary.changedFiles}</span>
        </button>
      </nav>

      <div className="code-pull-request-detail__grid">
        <div className="code-pull-request-detail__main">
          {activeTab === "overview" ? <section>
            <h4>Description</h4>
            <p>{proposal.description}</p>
          </section> : null}
          {activeTab === "commits" ? <section>
            <h4>Commits on {proposal.branch}</h4>
            {comparisonError ? <p className="code-pull-request-muted">{comparisonError}</p> : null}
            {!comparison && !comparisonError ? <p className="code-pull-request-muted">Loading commits…</p> : null}
            {comparison?.commits.length ? (
              <ol className="code-pull-request-commits">
                {comparison.commits.map((commit) => (
                  <li key={commit.hash}>
                    <Icon icon="git-commit" />
                    <span>
                      <strong>{commit.message}</strong>
                      <small>{commit.authorName} · {formatTime(i18n.locale, commit.committedAt)}</small>
                    </span>
                    <code title={commit.hash}>{commit.shortHash}</code>
                  </li>
                ))}
              </ol>
            ) : comparison ? <p className="code-pull-request-muted">No commits are unique to this branch.</p> : null}
          </section> : null}
          {activeTab === "files" ? <section>
            <h4>Files changed ({proposal.changeSummary.summary.changedFiles})</h4>
            {proposal.changeSummary.files.length ? (
              <div className="code-pull-request-diff-layout">
                <nav className="code-pull-request-files" aria-label="Changed files">
                  {proposal.changeSummary.files.map((file) => (
                    <button
                      className={selectedPath === file.path ? "active" : ""}
                      key={file.path}
                      onClick={() => setSelectedPath(file.path)}
                      type="button"
                    >
                      <Tag minimal>{file.status}</Tag><code>{file.path}</code>
                    </button>
                  ))}
                </nav>
                <div className="code-pull-request-diff">
                  {comparisonError ? <p className="code-pull-request-muted">{comparisonError}</p> : null}
                  {!comparison && !comparisonError ? <p className="code-pull-request-muted">Loading file diff…</p> : null}
                  {selectedDiff ? (
                    <>
                      <header><code>{selectedDiff.path}</code><span>{selectedDiff.lines.length} lines</span></header>
                      <div className="code-pull-request-diff-lines">
                        {selectedDiff.lines.map((line, index) => {
                          const reviewLine = line.newLine ?? line.oldLine ?? index + 1;
                          const reviewSide = line.kind === "deletion" ? "old" : "new";
                          const comments = proposal.comments.filter((entry) =>
                            entry.path === selectedDiff.path
                            && entry.line === reviewLine
                            && (entry.side ?? "new") === reviewSide
                          );
                          return <div className={`code-pull-request-diff-row ${line.kind}`} key={`${line.kind}-${reviewLine}-${index}`}>
                            <button
                              aria-label={`Comment on ${selectedDiff.path} ${reviewSide} line ${reviewLine}`}
                              className="code-pull-request-diff-line-number"
                              onClick={() => {
                                setInlineTarget({ path: selectedDiff.path, line: reviewLine, side: reviewSide });
                                setInlineComment("");
                              }}
                              type="button"
                            >
                              <span>{line.oldLine ?? ""}</span><span>{line.newLine ?? ""}</span>
                            </button>
                            <pre>{line.kind === "addition" ? "+" : line.kind === "deletion" ? "-" : " "}{line.content}</pre>
                            {comments.map((entry) => <article className="code-pull-request-inline-comment" key={entry.commentId}>
                              <strong>{entry.createdBy}</strong><span>{entry.body}</span>
                            </article>)}
                            {inlineTarget?.path === selectedDiff.path
                            && inlineTarget.line === reviewLine
                            && inlineTarget.side === reviewSide ? (
                              <div className="code-pull-request-inline-compose">
                                <TextArea
                                  aria-label={`Inline comment on ${reviewSide} line ${reviewLine}`}
                                  fill
                                  value={inlineComment}
                                  onChange={(event) => setInlineComment(event.currentTarget.value)}
                                />
                                <div>
                                  <Button disabled={!inlineComment.trim()} loading={submitting === "comment"} onClick={() => void submitInlineComment()}>Comment</Button>
                                  <Button minimal onClick={() => setInlineTarget(null)}>Cancel</Button>
                                </div>
                              </div>
                            ) : null}
                          </div>;
                        })}
                      </div>
                    </>
                  ) : comparison ? <p className="code-pull-request-muted">No textual diff is available.</p> : null}
                </div>
              </div>
            ) : <p className="code-pull-request-muted">No changed file details were recorded.</p>}
          </section> : null}
          {activeTab === "overview" ? <section>
            <h4>Conversation</h4>
            {proposal.comments.length ? proposal.comments.map((entry) => (
              <article className="code-pull-request-comment" key={entry.commentId}>
                <strong>{entry.createdBy}</strong>
                <time>{formatTime(i18n.locale, entry.createdAt)}</time>
                <p>{entry.body}</p>
                {entry.path ? <code>{entry.path}{entry.line ? `:${entry.line}` : ""}</code> : null}
              </article>
            )) : <p className="code-pull-request-muted">No comments yet.</p>}
            {onComment && isActive ? (
              <div className="code-pull-request-compose">
                <TextArea
                  aria-label="Add a comment"
                  fill
                  onChange={(event) => setComment(event.currentTarget.value)}
                  placeholder="Leave a comment"
                  value={comment}
                />
                <Button disabled={!comment.trim()} loading={submitting === "comment"} onClick={() => void submitComment()}>
                  Comment
                </Button>
              </div>
            ) : null}
          </section> : null}
        </div>

        <aside className="code-pull-request-detail__sidebar">
          <section>
            <h4>Checks</h4>
            {proposal.checks.map((check) => (
              <div className="code-pull-request-check" key={check.checkId}>
                <Icon icon={check.status === "passing" ? "tick-circle" : "error"} intent={checkIntent(check.status)} />
                <span><strong>{check.name}</strong><small>{check.description}</small></span>
              </div>
            ))}
          </section>
          <section>
            <h4>Reviews</h4>
            {reviewerRequirements.length ? (
              <div className="code-pull-request-review-requirements" aria-label="Required reviewers">
                <strong>Required reviewers</strong>
                {reviewerRequirements.map(({ requirement, satisfied }) => (
                  <div key={`${requirement.principalType}:${requirement.principalId}`}>
                    <Icon
                      icon={satisfied ? "tick-circle" : "circle"}
                      intent={satisfied ? "success" : "none"}
                    />
                    <span>
                      <strong>{requirement.principalId}</strong>
                      <small>{requirement.principalType} · {satisfied ? "Approved" : "Awaiting approval"}</small>
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
            {proposal.reviews.length ? proposal.reviews.map((review) => (
              <div className="code-pull-request-review" key={review.reviewId}>
                <Tag intent={review.state === "approved" ? "success" : "danger"} minimal>{review.state}</Tag>
                <span>{review.createdBy}</span>
                {review.body ? <small>{review.body}</small> : null}
              </div>
            )) : <p className="code-pull-request-muted">No reviews submitted.</p>}
            {onReview && isActive ? (
              <div className="code-pull-request-compose">
                <TextArea
                  aria-label="Review summary"
                  fill
                  onChange={(event) => setReviewBody(event.currentTarget.value)}
                  placeholder="Review summary (optional)"
                  value={reviewBody}
                />
                <div>
                  <Button intent="success" loading={submitting === "review"} onClick={() => void submitReview("approved")}>Approve</Button>
                  <Button intent="danger" loading={submitting === "review"} onClick={() => void submitReview("rejected")}>Reject</Button>
                </div>
              </div>
            ) : null}
          </section>
          {onMerge && isActive ? (
            <section className="code-pull-request-merge">
              <h4>Merge pull request</h4>
              <HTMLSelect
                aria-label="Merge mode"
                fill
                onChange={(event) => setMergeMode(event.currentTarget.value as CodeMergeMode)}
                value={mergeMode}
              >
                {(repoSettings?.mergeModes ?? ["squash", "merge", "fast-forward"]).map((mode) => (
                  <option key={mode} value={mode}>{mode}</option>
                ))}
              </HTMLSelect>
              {mergeBlockers.length ? (
                <div className="code-pull-request-merge__blocked" role="status">
                  <strong>Merge blocked</strong>
                  <ul>
                    {mergeBlockers.map((blocker) => <li key={blocker}>{blocker}</li>)}
                  </ul>
                </div>
              ) : (
                <div className="code-pull-request-merge__ready">
                  <Icon icon="tick-circle" intent="success" />
                  <span>All merge requirements have passed.</span>
                </div>
              )}
              <Button
                disabled={mergeBlockers.length > 0}
                intent="primary"
                loading={submitting === "merge"}
                onClick={() => void submitMerge()}
              >
                Merge
              </Button>
            </section>
          ) : null}
        </aside>
      </div>
    </section>
  );
}
