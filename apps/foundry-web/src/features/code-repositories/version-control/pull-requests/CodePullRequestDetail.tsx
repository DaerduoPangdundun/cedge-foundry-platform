import { Button, HTMLSelect, Icon, Tag, TextArea } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../../../i18n/context";
import type { I18nApi } from "../../../../i18n/core";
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
  projectContext,
  repoId,
  repoSettings,
  onBack,
  onComment,
  onMerge,
  onReview
}: CodePullRequestDetailProps) {
  const i18n = useI18n();
  const copy = useMemo(() => pullRequestDetailCopy(i18n), [i18n]);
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
    () => getPullRequestMergeBlockers(proposal, repoSettings, mergeMode, copy.mergeBlockers),
    [copy.mergeBlockers, mergeMode, proposal, repoSettings]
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
      { projectContext },
      proposal.targetBranch,
      proposal.branch
    ).then((result) => {
      if (!active) return;
      setComparison(result.comparison);
      setSelectedPath((current) => current || result.comparison.files[0]?.path || "");
    }).catch((error: unknown) => {
      if (active) setComparisonError(error instanceof Error ? error.message : copy.diffLoadFailed);
    });
    return () => {
      active = false;
    };
  }, [copy.diffLoadFailed, projectContext?.id, proposal.branch, proposal.proposalId, proposal.targetBranch, repoId]);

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
    <section className="code-pull-request-detail" aria-label={copy.pullRequestAria(proposal.title)}>
      <div className="code-pull-request-detail__header">
        <Button icon="arrow-left" minimal onClick={onBack}>{copy.pullRequests}</Button>
        <div>
          <h3>{proposal.title} <span>#{proposal.proposalId.slice(0, 8)}</span></h3>
          <p>{proposal.branch} → {proposal.targetBranch}</p>
        </div>
        <Tag intent={proposal.status === "blocked" ? "danger" : proposal.status === "merged" ? "success" : "primary"}>
          {copy.status(proposal.status)}
        </Tag>
      </div>

      <nav className="code-pull-request-detail__tabs" aria-label={copy.sectionsAria}>
        <button
          aria-current={activeTab === "overview" ? "page" : undefined}
          className={activeTab === "overview" ? "active" : ""}
          onClick={() => setActiveTab("overview")}
          type="button"
        >
          {copy.overview}
        </button>
        <button
          aria-current={activeTab === "commits" ? "page" : undefined}
          className={activeTab === "commits" ? "active" : ""}
          onClick={() => setActiveTab("commits")}
          type="button"
        >
          {copy.commits} <span>{comparison?.commits.length ?? 0}</span>
        </button>
        <button
          aria-current={activeTab === "files" ? "page" : undefined}
          className={activeTab === "files" ? "active" : ""}
          onClick={() => setActiveTab("files")}
          type="button"
        >
          {copy.filesChanged} <span>{proposal.changeSummary.summary.changedFiles}</span>
        </button>
      </nav>

      <div className="code-pull-request-detail__grid">
        <div className="code-pull-request-detail__main">
          {activeTab === "overview" ? <section>
            <h4>{copy.description}</h4>
            <p>{proposal.description}</p>
          </section> : null}
          {activeTab === "commits" ? <section>
            <h4>{copy.commitsOn(proposal.branch)}</h4>
            {comparisonError ? <p className="code-pull-request-muted">{comparisonError}</p> : null}
            {!comparison && !comparisonError ? <p className="code-pull-request-muted">{copy.loadingCommits}</p> : null}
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
            ) : comparison ? <p className="code-pull-request-muted">{copy.noUniqueCommits}</p> : null}
          </section> : null}
          {activeTab === "files" ? <section>
            <h4>{copy.filesChangedCount(proposal.changeSummary.summary.changedFiles)}</h4>
            {proposal.changeSummary.files.length ? (
              <div className="code-pull-request-diff-layout">
                <nav className="code-pull-request-files" aria-label={copy.changedFilesAria}>
                  {proposal.changeSummary.files.map((file) => (
                    <button
                      className={selectedPath === file.path ? "active" : ""}
                      key={file.path}
                      onClick={() => setSelectedPath(file.path)}
                      type="button"
                    >
                      <Tag minimal>{copy.fileStatus(file.status)}</Tag><code>{file.path}</code>
                    </button>
                  ))}
                </nav>
                <div className="code-pull-request-diff">
                  {comparisonError ? <p className="code-pull-request-muted">{comparisonError}</p> : null}
                  {!comparison && !comparisonError ? <p className="code-pull-request-muted">{copy.loadingFileDiff}</p> : null}
                  {selectedDiff ? (
                    <>
                      <header><code>{selectedDiff.path}</code><span>{copy.lines(selectedDiff.lines.length)}</span></header>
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
                              aria-label={copy.commentOnLine(selectedDiff.path, reviewSide, reviewLine)}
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
                                  aria-label={copy.inlineCommentAria(reviewSide, reviewLine)}
                                  fill
                                  value={inlineComment}
                                  onChange={(event) => setInlineComment(event.currentTarget.value)}
                                />
                                <div>
                                  <Button disabled={!inlineComment.trim()} loading={submitting === "comment"} onClick={() => void submitInlineComment()}>{copy.comment}</Button>
                                  <Button minimal onClick={() => setInlineTarget(null)}>{copy.cancel}</Button>
                                </div>
                              </div>
                            ) : null}
                          </div>;
                        })}
                      </div>
                    </>
                  ) : comparison ? <p className="code-pull-request-muted">{copy.noTextualDiff}</p> : null}
                </div>
              </div>
            ) : <p className="code-pull-request-muted">{copy.noChangedFileDetails}</p>}
          </section> : null}
          {activeTab === "overview" ? <section>
            <h4>{copy.conversation}</h4>
            {proposal.comments.length ? proposal.comments.map((entry) => (
              <article className="code-pull-request-comment" key={entry.commentId}>
                <strong>{entry.createdBy}</strong>
                <time>{formatTime(i18n.locale, entry.createdAt)}</time>
                <p>{entry.body}</p>
                {entry.path ? <code>{entry.path}{entry.line ? `:${entry.line}` : ""}</code> : null}
              </article>
            )) : <p className="code-pull-request-muted">{copy.noComments}</p>}
            {onComment && isActive ? (
              <div className="code-pull-request-compose">
                <TextArea
                  aria-label={copy.addCommentAria}
                  fill
                  onChange={(event) => setComment(event.currentTarget.value)}
                  placeholder={copy.leaveComment}
                  value={comment}
                />
                <Button disabled={!comment.trim()} loading={submitting === "comment"} onClick={() => void submitComment()}>
                  {copy.comment}
                </Button>
              </div>
            ) : null}
          </section> : null}
        </div>

        <aside className="code-pull-request-detail__sidebar">
          <section>
            <h4>{copy.checks}</h4>
            {proposal.checks.map((check) => (
              <div className="code-pull-request-check" key={check.checkId}>
                <Icon icon={check.status === "passing" ? "tick-circle" : "error"} intent={checkIntent(check.status)} />
                <span><strong>{check.name}</strong><small>{check.description}</small></span>
              </div>
            ))}
          </section>
          <section>
            <h4>{copy.reviews}</h4>
            {reviewerRequirements.length ? (
              <div className="code-pull-request-review-requirements" aria-label={copy.requiredReviewers}>
                <strong>{copy.requiredReviewers}</strong>
                {reviewerRequirements.map(({ requirement, satisfied }) => (
                  <div key={`${requirement.principalType}:${requirement.principalId}`}>
                    <Icon
                      icon={satisfied ? "tick-circle" : "circle"}
                      intent={satisfied ? "success" : "none"}
                    />
                    <span>
                      <strong>{requirement.principalId}</strong>
                      <small>{copy.principalType(requirement.principalType)} · {satisfied ? copy.approved : copy.awaitingApproval}</small>
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
            {proposal.reviews.length ? proposal.reviews.map((review) => (
              <div className="code-pull-request-review" key={review.reviewId}>
                <Tag intent={review.state === "approved" ? "success" : "danger"} minimal>{copy.reviewState(review.state)}</Tag>
                <span>{review.createdBy}</span>
                {review.body ? <small>{review.body}</small> : null}
              </div>
            )) : <p className="code-pull-request-muted">{copy.noReviews}</p>}
            {onReview && isActive ? (
              <div className="code-pull-request-compose">
                <TextArea
                  aria-label={copy.reviewSummary}
                  fill
                  onChange={(event) => setReviewBody(event.currentTarget.value)}
                  placeholder={copy.reviewSummaryOptional}
                  value={reviewBody}
                />
                <div>
                  <Button intent="success" loading={submitting === "review"} onClick={() => void submitReview("approved")}>{copy.approve}</Button>
                  <Button intent="danger" loading={submitting === "review"} onClick={() => void submitReview("rejected")}>{copy.reject}</Button>
                </div>
              </div>
            ) : null}
          </section>
          {onMerge && isActive ? (
            <section className="code-pull-request-merge">
              <h4>{copy.mergePullRequest}</h4>
              <HTMLSelect
                aria-label={copy.mergeMode}
                fill
                onChange={(event) => setMergeMode(event.currentTarget.value as CodeMergeMode)}
                value={mergeMode}
              >
                {(repoSettings?.mergeModes ?? ["squash", "merge", "fast-forward"]).map((mode) => (
                  <option key={mode} value={mode}>{copy.mergeModeLabel(mode)}</option>
                ))}
              </HTMLSelect>
              {mergeBlockers.length ? (
                <div className="code-pull-request-merge__blocked" role="status">
                  <strong>{copy.mergeBlocked}</strong>
                  <ul>
                    {mergeBlockers.map((blocker) => <li key={blocker}>{blocker}</li>)}
                  </ul>
                </div>
              ) : (
                <div className="code-pull-request-merge__ready">
                  <Icon icon="tick-circle" intent="success" />
                  <span>{copy.mergeReady}</span>
                </div>
              )}
              <Button
                disabled={mergeBlockers.length > 0}
                intent="primary"
                loading={submitting === "merge"}
                onClick={() => void submitMerge()}
              >
                {copy.merge}
              </Button>
            </section>
          ) : null}
        </aside>
      </div>
    </section>
  );
}

export function pullRequestDetailCopy(i18n: I18nApi) {
  return {
    pullRequests: i18n.t("code.pullRequests.detail.back"),
    pullRequestAria: (title: string) => i18n.t("code.pullRequests.detail.aria", { title }),
    sectionsAria: i18n.t("code.pullRequests.detail.sectionsAria"),
    overview: i18n.t("code.pullRequests.detail.overview"),
    commits: i18n.t("code.pullRequests.detail.commits"),
    filesChanged: i18n.t("code.pullRequests.detail.filesChanged"),
    description: i18n.t("code.pullRequests.detail.description"),
    commitsOn: (branch: string) => i18n.t("code.pullRequests.detail.commitsOn", { branch }),
    loadingCommits: i18n.t("code.pullRequests.detail.loadingCommits"),
    noUniqueCommits: i18n.t("code.pullRequests.detail.noUniqueCommits"),
    filesChangedCount: (count: number) => i18n.t("code.pullRequests.detail.filesChangedCount", { count }),
    changedFilesAria: i18n.t("code.pullRequests.detail.changedFilesAria"),
    loadingFileDiff: i18n.t("code.pullRequests.detail.loadingFileDiff"),
    lines: (count: number) => i18n.t("code.pullRequests.detail.lines", { count }),
    commentOnLine: (path: string, side: string, line: number) => i18n.t("code.pullRequests.detail.commentOnLine", { path, side: side === "old" ? i18n.t("code.pullRequests.detail.side.old") : i18n.t("code.pullRequests.detail.side.new"), line }),
    inlineCommentAria: (side: string, line: number) => i18n.t("code.pullRequests.detail.inlineCommentAria", { side: side === "old" ? i18n.t("code.pullRequests.detail.side.old") : i18n.t("code.pullRequests.detail.side.new"), line }),
    comment: i18n.t("code.pullRequests.detail.comment"),
    cancel: i18n.t("code.pullRequests.detail.cancel"),
    noTextualDiff: i18n.t("code.pullRequests.detail.noTextualDiff"),
    noChangedFileDetails: i18n.t("code.pullRequests.detail.noChangedFileDetails"),
    conversation: i18n.t("code.pullRequests.detail.conversation"),
    noComments: i18n.t("code.pullRequests.detail.noComments"),
    addCommentAria: i18n.t("code.pullRequests.detail.addCommentAria"),
    leaveComment: i18n.t("code.pullRequests.detail.leaveComment"),
    checks: i18n.t("code.pullRequests.detail.checks"),
    reviews: i18n.t("code.pullRequests.detail.reviews"),
    requiredReviewers: i18n.t("code.pullRequests.detail.requiredReviewers"),
    approved: i18n.t("code.pullRequests.detail.approved"),
    awaitingApproval: i18n.t("code.pullRequests.detail.awaitingApproval"),
    noReviews: i18n.t("code.pullRequests.detail.noReviews"),
    reviewSummary: i18n.t("code.pullRequests.detail.reviewSummary"),
    reviewSummaryOptional: i18n.t("code.pullRequests.detail.reviewSummaryOptional"),
    approve: i18n.t("code.pullRequests.detail.approve"),
    reject: i18n.t("code.pullRequests.detail.reject"),
    mergePullRequest: i18n.t("code.pullRequests.detail.mergePullRequest"),
    mergeMode: i18n.t("code.pullRequests.detail.mergeMode"),
    mergeBlocked: i18n.t("code.pullRequests.detail.mergeBlocked"),
    mergeReady: i18n.t("code.pullRequests.detail.mergeReady"),
    merge: i18n.t("code.pullRequests.detail.merge"),
    diffLoadFailed: i18n.t("code.pullRequests.detail.diffLoadFailed"),
    status: (status: FoundryCodeProposal["status"]) => i18n.t(`code.pullRequests.detail.status.${status}`),
    fileStatus: (status: FoundryCodeProposal["changeSummary"]["files"][number]["status"]) => i18n.t(`code.pullRequests.detail.fileStatus.${status}`),
    reviewState: (state: FoundryCodeProposal["reviews"][number]["state"]) => i18n.t(`code.pullRequests.detail.reviewState.${state}`),
    principalType: (type: string) => type === "group" ? i18n.t("code.pullRequests.detail.principal.group") : i18n.t("code.pullRequests.detail.principal.user"),
    mergeModeLabel: (mode: CodeMergeMode) => i18n.t(`code.pullRequests.detail.mergeMode.${mode}`),
    mergeBlockers: {
      closed: i18n.t("code.pullRequests.detail.blocker.closed"),
      alreadyMerged: i18n.t("code.pullRequests.detail.blocker.alreadyMerged"),
      mergeModeDisabled: i18n.t("code.pullRequests.detail.blocker.mergeModeDisabled"),
      checksRequired: i18n.t("code.pullRequests.detail.blocker.checksRequired"),
      approvalRequired: i18n.t("code.pullRequests.detail.blocker.approvalRequired"),
      rejectionsUnresolved: i18n.t("code.pullRequests.detail.blocker.rejectionsUnresolved"),
      reviewerRequired: (principalType: string, principalId: string) => i18n.t("code.pullRequests.detail.blocker.reviewerRequired", { principalType: typeLabel(i18n, principalType), principalId }),
      oneAdvancedRuleRequired: i18n.t("code.pullRequests.detail.blocker.oneAdvancedRuleRequired"),
      advancedApprovalRequired: (rules: string) => i18n.t("code.pullRequests.detail.blocker.advancedApprovalRequired", { rules })
    }
  };
}

function typeLabel(i18n: I18nApi, type: string) {
  return type === "group" ? i18n.t("code.pullRequests.detail.principal.group") : i18n.t("code.pullRequests.detail.principal.user");
}
