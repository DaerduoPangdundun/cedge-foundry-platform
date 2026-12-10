import {
  Button,
  Callout,
  Dialog,
  DialogBody,
  DialogFooter,
  FormGroup,
  Icon,
  InputGroup,
  Menu,
  MenuItem,
  Popover,
  Spinner,
  Tag,
  TextArea
} from "@blueprintjs/core";
import "../../styles/vendor/blueprint-deferred-forms.scss";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import type { OntologyBranch, OntologyBranchesResponse } from "#shared/ontology";
import { ApiError, apiDelete, apiGet, apiPost } from "../../shared/api";
import { withProjectIdQuery } from "../../shared/project-query";
import type { I18nApi } from "../../i18n";
import "./OntologyBranchSelector.css";

const MAIN_BRANCH_ID = "main";

type OntologyBranchSelectorProps = {
  branchId: string;
  canCreate?: boolean;
  i18n: I18nApi;
  onBranchChange: (branchId: string) => void;
  projectId?: string;
};

type OntologyBranchCreateResponse = {
  branch: OntologyBranch;
};

export function OntologyBranchSelector(props: OntologyBranchSelectorProps) {
  return <ProjectOntologyBranchSelector key={props.projectId} {...props} />;
}

function loadProjectBranches(projectId: string, signal?: AbortSignal) {
  return apiGet<OntologyBranchesResponse>(
    withProjectIdQuery("/api/ontology/branches?includeArchived=true", projectId),
    { signal }
  );
}

function ProjectOntologyBranchSelector({
  branchId,
  canCreate = true,
  i18n,
  onBranchChange,
  projectId
}: OntologyBranchSelectorProps) {
  const [branches, setBranches] = useState<OntologyBranch[]>([]);
  const [loading, setLoading] = useState(Boolean(projectId));
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [branchName, setBranchName] = useState("");
  const [branchTitle, setBranchTitle] = useState("");
  const [branchDescription, setBranchDescription] = useState("");
  const [creating, setCreating] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [mutatingBranchId, setMutatingBranchId] = useState<string | null>(null);
  const mounted = useRef(false);
  const pendingMutation = useRef(false);
  const activeBranchId = useRef(branchId);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useLayoutEffect(() => {
    activeBranchId.current = branchId;
  }, [branchId]);

  useEffect(() => {
    const controller = new AbortController();
    if (!projectId) {
      setBranches([]);
      setError(null);
      setLoading(false);
      return () => controller.abort();
    }
    setLoading(true);
    setError(null);
    void loadProjectBranches(projectId, controller.signal)
      .then((response) => {
        if (controller.signal.aborted) return;
        setBranches(response.branches);
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        setBranches([]);
        setError(caught instanceof Error ? caught.message : i18n.t("ontology.branch.error"));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [i18n, projectId]);

  const activeBranches = branches.filter((branch) => branch.status === "active");
  const selectedBranch = activeBranches.find((branch) => branch.branchId === branchId);
  const branchUnavailable = !loading && activeBranches.length > 0 && !selectedBranch;
  const branchError = error ?? (branchUnavailable ? i18n.t("ontology.branch.selectionUnavailable") : null);
  const managedBranches = branches.filter((branch) => !branch.isDefault);

  async function createBranch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = branchName.trim();
    const title = branchTitle.trim();
    const description = branchDescription.trim();
    if (!canCreate || !projectId || !name || !title || pendingMutation.current) return;
    pendingMutation.current = true;
    const previousBranch = activeBranchId.current;
    setCreating(true);
    setError(null);
    try {
      const response = await apiPost<OntologyBranchCreateResponse>("/api/ontology/branches", {
        projectId,
        name,
        title,
        ...(description ? { description } : {}),
        fromBranchId: MAIN_BRANCH_ID
      });
      if (!mounted.current) return;
      setBranches((current) => [
        ...current.filter((branch) => branch.branchId !== response.branch.branchId),
        response.branch
      ]);
      if (activeBranchId.current === previousBranch) onBranchChange(response.branch.branchId);
      setCreateOpen(false);
      setBranchName("");
      setBranchTitle("");
      setBranchDescription("");
    } catch (caught: unknown) {
      if (mounted.current) setError(caught instanceof Error ? caught.message : i18n.t("ontology.branch.error"));
    } finally {
      pendingMutation.current = false;
      if (mounted.current) setCreating(false);
    }
  }

  async function setBranchArchived(branch: OntologyBranch, archived: boolean) {
    if (!canCreate || !projectId || pendingMutation.current) return;
    pendingMutation.current = true;
    setMutatingBranchId(branch.branchId);
    setError(null);
    const branchPath = `/api/ontology/branches/${encodeURIComponent(branch.branchId)}`;
    try {
      const response = archived
        ? await apiDelete<OntologyBranchCreateResponse>(withProjectIdQuery(branchPath, projectId), {
            projectId,
            expectedUpdatedAt: branch.updatedAt
          })
        : await apiPost<OntologyBranchCreateResponse>(withProjectIdQuery(`${branchPath}/restore`, projectId), {
            projectId,
            expectedUpdatedAt: branch.updatedAt
          });
      if (!mounted.current) return;
      setBranches((current) => current.map((candidate) =>
        candidate.branchId === response.branch.branchId ? response.branch : candidate
      ));
      if (archived && branch.branchId === activeBranchId.current) onBranchChange(MAIN_BRANCH_ID);
    } catch (caught: unknown) {
      if (!mounted.current) return;
      setError(caught instanceof Error ? caught.message : i18n.t("ontology.branch.error"));
      if (caught instanceof ApiError && (caught.status === 404 || caught.status === 409)) {
        const latest = await loadProjectBranches(projectId).catch(() => null);
        if (mounted.current && latest) {
          setBranches(latest.branches);
          if (latest.branches.some((candidate) => candidate.branchId === activeBranchId.current
            && candidate.status === "archived")) onBranchChange(MAIN_BRANCH_ID);
        }
      }
    } finally {
      pendingMutation.current = false;
      if (mounted.current) setMutatingBranchId(null);
    }
  }

  const menu = (
    <Menu>
      {loading ? (
        <MenuItem disabled icon={<Spinner size={14} />} text={i18n.t("ontology.branch.loading")} />
      ) : activeBranches.length ? (
        activeBranches.map((branch) => (
          <MenuItem
            active={branch.branchId === branchId}
            key={branch.branchId}
            icon={branch.isDefault ? "git-branch" : "git-branch"}
            labelElement={branch.protected ? <Tag minimal>{i18n.t("ontology.branch.protected")}</Tag> : undefined}
            onClick={() => onBranchChange(branch.branchId)}
            text={branch.title || branch.name}
          />
        ))
      ) : (
        <MenuItem disabled text={i18n.t("ontology.branch.error")} />
      )}
      <MenuItem
        disabled={!canCreate || !projectId || loading}
        icon="plus"
        onClick={() => setCreateOpen(true)}
        text={i18n.t("ontology.branch.create")}
      />
      <MenuItem
        disabled={!projectId || loading}
        icon="cog"
        onClick={() => setManageOpen(true)}
        text={i18n.t("ontology.branch.manage")}
      />
    </Menu>
  );

  return (
    <div className="ontology-branch-selector">
      <Popover content={menu} placement="bottom-end">
        <Button
          aria-label={i18n.t("ontology.branch.select")}
          className="ontology-branch-action"
          disabled={!projectId}
          icon={<Icon icon="git-branch" />}
          minimal
          rightIcon="caret-down"
          small
          title={i18n.t("ontology.branch.select")}
          text={selectedBranch?.title || selectedBranch?.name || branchId}
        />
      </Popover>
      {branchError && !createOpen && !manageOpen
        ? <Callout className="ontology-branch-error" intent="danger" compact role="alert">{branchError}</Callout> : null}
      <Dialog
        isOpen={canCreate && createOpen}
        onClose={() => {
          if (!creating) setCreateOpen(false);
        }}
        title={i18n.t("ontology.branch.createTitle")}
      >
        <form onSubmit={createBranch}>
          <DialogBody>
            <p>{i18n.t("ontology.branch.createDescription")}</p>
            {error ? <Callout intent="danger" compact role="alert">{error}</Callout> : null}
            <FormGroup label={i18n.t("ontology.branch.title")} labelFor="ontology-branch-title">
              <InputGroup
                autoFocus
                id="ontology-branch-title"
                placeholder={i18n.t("ontology.branch.titlePlaceholder")}
                value={branchTitle}
                onChange={(event) => setBranchTitle(event.currentTarget.value)}
              />
            </FormGroup>
            <FormGroup label={i18n.t("ontology.branch.name")} labelFor="ontology-branch-name">
              <InputGroup
                id="ontology-branch-name"
                placeholder={i18n.t("ontology.branch.namePlaceholder")}
                value={branchName}
                onChange={(event) => setBranchName(event.currentTarget.value)}
              />
            </FormGroup>
            <FormGroup label={i18n.t("ontology.branch.description")} labelFor="ontology-branch-description">
              <TextArea
                id="ontology-branch-description"
                fill
                placeholder={i18n.t("ontology.branch.descriptionPlaceholder")}
                value={branchDescription}
                onChange={(event) => setBranchDescription(event.currentTarget.value)}
              />
            </FormGroup>
          </DialogBody>
          <DialogFooter actions={(
            <>
              <Button disabled={creating} onClick={() => setCreateOpen(false)} text={i18n.t("common.cancel")} />
              <Button disabled={!branchName.trim() || !branchTitle.trim() || creating} intent="primary" loading={creating} type="submit" text={i18n.t("ontology.branch.createAction")} />
            </>
          )} />
        </form>
      </Dialog>
      <Dialog
        isOpen={manageOpen}
        onClose={() => { if (!mutatingBranchId) setManageOpen(false); }}
        title={i18n.t("ontology.branch.manageTitle")}
      >
        <DialogBody>
          <p>{i18n.t("ontology.branch.manageDescription")}</p>
          {error ? <Callout intent="danger" compact role="alert">{error}</Callout> : null}
          <div className="ontology-branch-management-list">
            {managedBranches.map((branch) => (
              <div className="ontology-branch-management-row" key={branch.branchId}>
                <Icon icon="git-branch" />
                <span>
                  <strong>{branch.title || branch.name}</strong>
                  <small>{branch.name}</small>
                </span>
                <Tag minimal>{i18n.t(branch.status === "archived" ? "ontology.branch.archived" : "ontology.branch.active")}</Tag>
                <Button
                  disabled={!canCreate || mutatingBranchId !== null}
                  icon={branch.status === "archived" ? "history" : "archive"}
                  intent={branch.status === "archived" ? "primary" : "warning"}
                  loading={mutatingBranchId === branch.branchId}
                  minimal
                  onClick={() => void setBranchArchived(branch, branch.status === "active")}
                  text={i18n.t(branch.status === "archived" ? "ontology.branch.restore" : "ontology.branch.archive")}
                />
              </div>
            ))}
            {!managedBranches.length ? <Callout>{i18n.t("ontology.branch.none")}</Callout> : null}
          </div>
        </DialogBody>
        <DialogFooter actions={<Button disabled={mutatingBranchId !== null} onClick={() => setManageOpen(false)} text={i18n.t("common.close")} />} />
      </Dialog>
    </div>
  );
}
