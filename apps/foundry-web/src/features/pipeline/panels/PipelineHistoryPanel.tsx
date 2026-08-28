import { Button, HTMLSelect, Icon, Menu, MenuItem, Popover, Tag } from "@blueprintjs/core";
import { useMemo, useState } from "react";
import type { PipelineRevisionKind, PipelineRevisionRecord } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import type { ScopedPipelineUrl } from "../clients/pipelineApiClient";
import { PipelineCreateBranchDialog } from "../view/PipelineVersionControlDialogs";
import { PipelineRevisionViewerDialog } from "../view/PipelineRevisionViewerDialog";
import "./PipelineHistoryPanel.css";

export function PipelineHistoryPanel({
  i18n,
  revisions,
  scopedPipelineUrl,
  onCreateBranch
}: {
  i18n: I18nApi;
  revisions: PipelineRevisionRecord[];
  scopedPipelineUrl: ScopedPipelineUrl;
  onCreateBranch: (
    name: string,
    source?: { branchName: string; revisionId?: string }
  ) => Promise<boolean>;
}) {
  const [branchFilter, setBranchFilter] = useState("all");
  const [branchSourceRevision, setBranchSourceRevision] = useState<PipelineRevisionRecord | null>(null);
  const [viewer, setViewer] = useState<{
    mode: "details" | "changes";
    revision: PipelineRevisionRecord;
  } | null>(null);
  const formatter = new Intl.DateTimeFormat(i18n.locale, {
    dateStyle: "medium",
    timeStyle: "short"
  });
  const branchNames = useMemo(
    () => [...new Set(revisions.map((revision) => revision.branchName))].sort(),
    [revisions]
  );
  const ordered = useMemo(
    () => revisions
      .filter((revision) => branchFilter === "all" || revision.branchName === branchFilter)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt)),
    [branchFilter, revisions]
  );
  const previousRevision = viewer?.revision.parentRevisionId
    ? revisions.find((revision) => revision.revisionId === viewer.revision.parentRevisionId) ?? null
    : null;

  return (
    <section className="pipeline-history-panel" aria-label={i18n.t("pipeline.history.title")}>
      <header className="pipeline-history-panel__header">
        <div>
          <h2>{i18n.t("pipeline.history.title")}</h2>
          <p>{i18n.t("pipeline.history.description")}</p>
        </div>
        <div className="pipeline-history-panel__filters">
          <HTMLSelect
            aria-label={i18n.t("pipeline.history.branchFilter")}
            onChange={(event) => setBranchFilter(event.currentTarget.value)}
            value={branchFilter}
          >
            <option value="all">{i18n.t("pipeline.history.allBranches")}</option>
            {branchNames.map((branchName) => (
              <option key={branchName} value={branchName}>{branchName}</option>
            ))}
          </HTMLSelect>
          <Tag minimal>{i18n.t("pipeline.history.revisionCount", { count: ordered.length })}</Tag>
        </div>
      </header>

      {ordered.length ? (
        <ol className="pipeline-history-panel__timeline">
          {ordered.map((revision) => (
            <li key={revision.revisionId} className="pipeline-history-panel__revision">
              <span className="pipeline-history-panel__marker">
                <Icon icon={revisionIcon(revision.kind)} size={14} />
              </span>
              <article>
                <div className="pipeline-history-panel__revision-heading">
                  <strong>{revisionKindLabel(i18n, revision.kind)}</strong>
                  <Tag minimal>{revision.branchName}</Tag>
                </div>
                <p>
                  {i18n.t("pipeline.history.revisionMetadata", {
                    actor: revision.createdBy,
                    time: formatter.format(new Date(revision.createdAt))
                  })}
                </p>
                <code>{revision.revisionId}</code>
                <Popover
                  content={(
                    <Menu>
                      <MenuItem
                        icon="git-branch"
                        onClick={() => setBranchSourceRevision(revision)}
                        text={i18n.t("pipeline.history.action.createBranch")}
                      />
                      <MenuItem
                        icon="eye-open"
                        onClick={() => setViewer({ mode: "details", revision })}
                        text={i18n.t("pipeline.history.action.viewDetails")}
                      />
                      <MenuItem
                        disabled={!revision.parentRevisionId}
                        icon="changes"
                        onClick={() => setViewer({ mode: "changes", revision })}
                        text={i18n.t("pipeline.history.action.viewChanges")}
                      />
                    </Menu>
                  )}
                  placement="bottom-end"
                >
                  <Button icon="more" minimal small>
                    {i18n.t("pipeline.history.actions")}
                  </Button>
                </Popover>
              </article>
            </li>
          ))}
        </ol>
      ) : (
        <div className="pipeline-history-panel__empty">
          <Icon icon="history" size={28} />
          <strong>{i18n.t("pipeline.history.empty")}</strong>
          <span>{i18n.t("pipeline.history.emptyDescription")}</span>
        </div>
      )}
      <PipelineCreateBranchDialog
        i18n={i18n}
        isOpen={Boolean(branchSourceRevision)}
        onClose={() => setBranchSourceRevision(null)}
        onCreate={(name) => branchSourceRevision
          ? onCreateBranch(name, {
              branchName: branchSourceRevision.branchName,
              revisionId: branchSourceRevision.revisionId
            })
          : Promise.resolve(false)}
      />
      <PipelineRevisionViewerDialog
        i18n={i18n}
        isOpen={Boolean(viewer)}
        mode={viewer?.mode ?? "details"}
        previousRevision={previousRevision}
        revision={viewer?.revision ?? null}
        scopedPipelineUrl={scopedPipelineUrl}
        onClose={() => setViewer(null)}
      />
    </section>
  );
}

function revisionKindLabel(i18n: I18nApi, kind: PipelineRevisionKind): string {
  switch (kind) {
    case "branch_created":
      return i18n.t("pipeline.history.kind.branchCreated");
    case "proposal_merged":
      return i18n.t("pipeline.history.kind.proposalMerged");
    case "workspace_saved":
      return i18n.t("pipeline.history.kind.workspaceSaved");
  }
}

function revisionIcon(kind: PipelineRevisionKind): "git-branch" | "git-merge" | "floppy-disk" {
  if (kind === "branch_created") return "git-branch";
  if (kind === "proposal_merged") return "git-merge";
  return "floppy-disk";
}
