import { Button, HTMLTable, Icon } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type { I18nApi } from "../../../../i18n";
import type { FileExplorerRecord, FoundryCodeBranch, FoundryCodeTag } from "../../../../shared/types";
import { formatTime } from "../../domain/codeUtils";
import { createCodeTag, deleteCodeTag, loadCodeTags } from "../../clients/version-control/codeBranchClient";

export function CodeBranchTagsSection({ branches, currentBranch, defaultPortfolio, i18n, projectContext, repoId }: {
  branches: FoundryCodeBranch[];
  currentBranch?: FoundryCodeBranch;
  defaultPortfolio: string;
  i18n: I18nApi;
  projectContext: FileExplorerRecord | null;
  repoId: string;
}) {
  const [tags, setTags] = useState<FoundryCodeTag[]>([]);
  const [panelOpen, setPanelOpen] = useState(false);
  const [name, setName] = useState("");
  const [sourceBranch, setSourceBranch] = useState(currentBranch?.name ?? "");
  const [commitHash, setCommitHash] = useState("");
  const [mutation, setMutation] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!repoId) return;
    void loadCodeTags(repoId, { defaultPortfolio, projectContext })
      .then((result) => setTags(result.tags))
      .catch(() => setTags([]));
  }, [defaultPortfolio, projectContext?.id, repoId]);

  useEffect(() => {
    if (currentBranch?.name) setSourceBranch(currentBranch.name);
  }, [currentBranch?.name]);

  async function createTag() {
    const tagName = name.trim();
    if (!tagName || !sourceBranch) return;
    setMutation(tagName);
    setError("");
    try {
      const result = await createCodeTag(repoId, { defaultPortfolio, projectContext }, {
        name: tagName,
        sourceBranch,
        commitHash: commitHash.trim() || undefined
      });
      setTags(result.tags);
      setName("");
      setCommitHash("");
      setPanelOpen(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : i18n.t("code.tags.createFailed"));
    } finally {
      setMutation("");
    }
  }

  async function removeTag(tagName: string) {
    setMutation(tagName);
    setError("");
    try {
      const result = await deleteCodeTag(repoId, { defaultPortfolio, projectContext }, tagName);
      setTags(result.tags);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : i18n.t("code.tags.deleteFailed"));
    } finally {
      setMutation("");
    }
  }

  return (
    <section className="code-tags-section">
      <div className="code-tab-page-heading">
        <div><h2>{i18n.t("code.tags.title")}</h2><p>{i18n.t("code.tags.description")}</p></div>
        <Button icon="tag" intent="primary" onClick={() => setPanelOpen(true)}>{i18n.t("code.tags.newTag")}</Button>
      </div>
      {panelOpen ? <div className="code-branch-create-panel">
        <label><span>{i18n.t("code.tags.name")}</span><input value={name} onChange={(event) => setName(event.currentTarget.value)} /></label>
        <label><span>{i18n.t("code.tags.sourceBranch")}</span><select value={sourceBranch} onChange={(event) => setSourceBranch(event.currentTarget.value)}>{branches.map((branch) => <option key={branch.name} value={branch.name}>{branch.name}</option>)}</select></label>
        <label><span>{i18n.t("code.tags.commitOptional")}</span><input value={commitHash} onChange={(event) => setCommitHash(event.currentTarget.value)} /></label>
        <div className="code-branch-actions">
          <Button disabled={!name.trim() || !sourceBranch} intent="primary" loading={Boolean(mutation)} onClick={() => void createTag()}>{i18n.t("code.tags.create")}</Button>
          <Button minimal onClick={() => setPanelOpen(false)}>{i18n.t("common.cancel")}</Button>
        </div>
      </div> : null}
      {error ? <div className="code-notice">{error}</div> : null}
      <HTMLTable compact striped className="code-data-table">
        <thead><tr><th>{i18n.t("code.tags.name")}</th><th>{i18n.t("code.tags.sourceBranch")}</th><th>{i18n.t("code.tags.commit")}</th><th>{i18n.t("code.branches.author")}</th><th>{i18n.t("code.branches.lastCommit")}</th><th>{i18n.t("code.branches.actions")}</th></tr></thead>
        <tbody>
          {tags.map((tag) => <tr key={tag.name}><td><Icon icon="tag" /> {tag.name}</td><td>{tag.sourceBranch}</td><td><code>{tag.commitHash?.slice(0, 8) ?? "—"}</code></td><td>{tag.createdBy}</td><td>{formatTime(i18n.locale, tag.createdAt)}</td><td><Button aria-label={i18n.t("code.tags.delete", { tag: tag.name })} icon="trash" intent="danger" loading={mutation === tag.name} minimal small onClick={() => void removeTag(tag.name)} /></td></tr>)}
          {!tags.length ? <tr><td colSpan={6}>{i18n.t("code.tags.empty")}</td></tr> : null}
        </tbody>
      </HTMLTable>
    </section>
  );
}
