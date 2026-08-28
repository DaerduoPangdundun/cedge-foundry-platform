import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { apiDelete, apiGet, apiPut } from "../../../shared/api";
import type { I18nApi } from "../../../i18n";
import type {
  PlatformProjectMemberListResponse,
  PlatformProjectMemberRecord,
  PlatformProjectOntologyAccessResponse,
  PlatformProjectPrincipalDirectoryResponse,
  PlatformProjectPrincipalRecord,
  PlatformProjectRecord,
  PlatformProjectResponse
} from "../../../shared/types";
import { sortProjectMembers } from "../model/filesProjectModel";
import type { PlatformProjectOntologyCapability } from "#shared/projects";
import type { ResourceOption } from "./ProjectOntologyResourceAccessManager";

type NewProjectMemberDraft = {
  principalId: string;
  displayName: string;
  role: PlatformProjectMemberRecord["role"];
  capabilities: PlatformProjectOntologyCapability[];
};

type UseProjectMemberManagementOptions = {
  activePlatformProject: PlatformProjectRecord | null;
  canManageActiveProjectMembers: boolean;
  i18n: I18nApi;
  onProjectChanged: (project: PlatformProjectRecord) => void;
};

const emptyProjectMemberDraft: NewProjectMemberDraft = {
  principalId: "",
  displayName: "",
  role: "viewer",
  capabilities: []
};

export function useProjectMemberManagement({
  activePlatformProject,
  canManageActiveProjectMembers,
  i18n,
  onProjectChanged
}: UseProjectMemberManagementOptions) {
  const [projectMembers, setProjectMembers] = useState<Record<string, PlatformProjectMemberRecord[]>>({});
  const [projectPrincipalOptions, setProjectPrincipalOptions] = useState<PlatformProjectPrincipalRecord[]>([]);
  const [projectPrincipalDirectoryLoaded, setProjectPrincipalDirectoryLoaded] = useState(false);
  const [projectPrincipalNextCursor, setProjectPrincipalNextCursor] = useState<string | undefined>();
  const [projectPrincipalSearch, setProjectPrincipalSearch] = useState("");
  const [loadingProjectMembers, setLoadingProjectMembers] = useState(false);
  const [loadingProjectPrincipals, setLoadingProjectPrincipals] = useState(false);
  const [projectMemberBusy, setProjectMemberBusy] = useState(false);
  const [projectMemberNotice, setProjectMemberNotice] = useState<string | null>(null);
  const [ontologyAccessPrincipalId, setOntologyAccessPrincipalId] = useState("");
  const [ontologyAccessResult, setOntologyAccessResult] = useState<PlatformProjectOntologyAccessResponse | null>(null);
  const [ontologyAccessBusy, setOntologyAccessBusy] = useState(false);
  const [ontologyAccessNotice, setOntologyAccessNotice] = useState<string | null>(null);
  const [newProjectMember, setNewProjectMember] = useState<NewProjectMemberDraft>(emptyProjectMemberDraft);
  const principalRequestId = useRef(0);

  const activeProjectMembers = activePlatformProject
    ? sortProjectMembers(projectMembers[activePlatformProject.projectId] ?? activePlatformProject.members)
    : [];
  const activeProjectMemberIds = useMemo(
    () => new Set(activeProjectMembers.map((member) => member.principalId.toLowerCase())),
    [activeProjectMembers]
  );
  const availableProjectPrincipalOptions = useMemo(
    () => projectPrincipalOptions
      .filter((principal) => principal.status === "active")
      .filter((principal) => !activeProjectMemberIds.has(principal.principalId.toLowerCase())),
    [activeProjectMemberIds, projectPrincipalOptions]
  );
  const ontologyAccessPrincipalOptions = useMemo(
    () => projectPrincipalOptions.filter((principal) => principal.principalType === "user"),
    [projectPrincipalOptions]
  );

  function syncProjectMembers(projects: PlatformProjectRecord[]) {
    setProjectMembers((current) => {
      const next = { ...current };
      projects.forEach((project) => {
        next[project.projectId] = sortProjectMembers(project.members);
      });
      return next;
    });
  }

  async function loadProjectMembers(projectId: string) {
    setLoadingProjectMembers(true);
    setProjectMemberNotice(null);
    try {
      const result = await apiGet<PlatformProjectMemberListResponse>(`/api/projects/${encodeURIComponent(projectId)}/members`);
      setProjectMembers((current) => ({ ...current, [projectId]: sortProjectMembers(result.members) }));
    } catch (err) {
      setProjectMemberNotice(err instanceof Error ? err.message : i18n.t("files.projectMembersLoadFailed"));
    } finally {
      setLoadingProjectMembers(false);
    }
  }

  async function loadProjectPrincipalDirectory(options: { append?: boolean; cursor?: string; search?: string } = {}) {
    if (!activePlatformProject) return;
    const requestId = ++principalRequestId.current;
    setLoadingProjectPrincipals(true);
    try {
      const params = new URLSearchParams({
        projectId: activePlatformProject.projectId,
        limit: "50",
        status: "active"
      });
      const search = options.search?.trim();
      if (search) params.set("search", search);
      if (options.cursor) params.set("cursor", options.cursor);
      const result = await apiGet<PlatformProjectPrincipalDirectoryResponse>(
        `/api/projects/principals?${params.toString()}`
      );
      if (requestId !== principalRequestId.current) return;
      setProjectPrincipalOptions((current) => options.append
        ? Array.from(new Map([...current, ...result.items].map((principal) => [principal.principalId, principal])).values())
        : result.items);
      setProjectPrincipalNextCursor(result.page.nextCursor ?? undefined);
      setProjectPrincipalDirectoryLoaded(true);
    } catch (err) {
      if (requestId === principalRequestId.current) {
        setProjectMemberNotice(err instanceof Error ? err.message : i18n.t("files.projectPrincipalDirectoryLoadFailed"));
      }
    } finally {
      if (requestId === principalRequestId.current) setLoadingProjectPrincipals(false);
    }
  }

  function commitProjectMemberUpdate(project: PlatformProjectRecord) {
    onProjectChanged(project);
    setProjectMembers((current) => ({ ...current, [project.projectId]: sortProjectMembers(project.members) }));
  }

  function handleProjectMemberPrincipalChange(principalId: string) {
    const principal = projectPrincipalOptions.find((item) => item.principalId === principalId);
    setNewProjectMember((current) => ({
      ...current,
      principalId: principal?.principalId ?? principalId,
      displayName: principal?.displayName ?? ""
    }));
  }

  async function handleAddProjectMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activePlatformProject || !canManageActiveProjectMembers) return;
    const principalId = newProjectMember.principalId.trim();
    if (!principalId) return;
    const selectedPrincipal = projectPrincipalOptions.find((principal) => principal.principalId === principalId);
    const displayName = selectedPrincipal?.displayName ?? (newProjectMember.displayName.trim() || undefined);
    setProjectMemberBusy(true);
    setProjectMemberNotice(null);
    try {
      const result = await apiPut<PlatformProjectResponse>(
        `/api/projects/${encodeURIComponent(activePlatformProject.projectId)}/members/${encodeURIComponent(principalId)}`,
        {
          displayName,
          role: newProjectMember.role,
          capabilities: newProjectMember.capabilities
        }
      );
      if (result.project) commitProjectMemberUpdate(result.project);
      setNewProjectMember(emptyProjectMemberDraft);
      setProjectMemberNotice(i18n.t("files.projectMemberSaved"));
    } catch (err) {
      setProjectMemberNotice(err instanceof Error ? err.message : i18n.t("files.projectMemberSaveFailed"));
    } finally {
      setProjectMemberBusy(false);
    }
  }

  async function handleRemoveProjectMember(member: PlatformProjectMemberRecord) {
    if (!activePlatformProject || !canManageActiveProjectMembers) return;
    setProjectMemberBusy(true);
    setProjectMemberNotice(null);
    try {
      const result = await apiDelete<PlatformProjectResponse>(
        `/api/projects/${encodeURIComponent(activePlatformProject.projectId)}/members/${encodeURIComponent(member.principalId)}`,
        {}
      );
      if (result.project) commitProjectMemberUpdate(result.project);
      setProjectMemberNotice(i18n.t("files.projectMemberRemoved"));
    } catch (err) {
      setProjectMemberNotice(err instanceof Error ? err.message : i18n.t("files.projectMemberRemoveFailed"));
    } finally {
      setProjectMemberBusy(false);
    }
  }

  async function handleProjectMemberCapabilitiesChange(
    member: PlatformProjectMemberRecord,
    capabilities: PlatformProjectOntologyCapability[]
  ) {
    if (!activePlatformProject || !canManageActiveProjectMembers || member.role === "owner") return;
    setProjectMemberBusy(true);
    setProjectMemberNotice(null);
    try {
      const result = await apiPut<PlatformProjectResponse>(
        `/api/projects/${encodeURIComponent(activePlatformProject.projectId)}/members/${encodeURIComponent(member.principalId)}`,
        { role: member.role, capabilities }
      );
      if (result.project) commitProjectMemberUpdate(result.project);
      setProjectMemberNotice(i18n.t("files.projectMemberSaved"));
    } catch (err) {
      setProjectMemberNotice(err instanceof Error ? err.message : i18n.t("files.projectMemberSaveFailed"));
    } finally {
      setProjectMemberBusy(false);
    }
  }

  async function handleOntologyAccessCheck(resource?: ResourceOption) {
    if (!activePlatformProject || !canManageActiveProjectMembers || !ontologyAccessPrincipalId.trim()) return;
    setOntologyAccessBusy(true);
    setOntologyAccessNotice(null);
    try {
      const query = resource ? new URLSearchParams({
        resourceKind: resource.resourceKind,
        resourceId: resource.resourceId
      }) : null;
      const result = await apiGet<PlatformProjectOntologyAccessResponse>(
        `/api/projects/${encodeURIComponent(activePlatformProject.projectId)}/ontology-access/${encodeURIComponent(ontologyAccessPrincipalId)}`
        + (query ? `?${query}` : "")
      );
      setOntologyAccessResult(result);
    } catch (err) {
      setOntologyAccessResult(null);
      setOntologyAccessNotice(err instanceof Error ? err.message : i18n.t("files.projectOntologyAccessCheckFailed"));
    } finally {
      setOntologyAccessBusy(false);
    }
  }

  useEffect(() => {
    principalRequestId.current += 1;
    setProjectMemberNotice(null);
    setNewProjectMember(emptyProjectMemberDraft);
    setProjectPrincipalOptions([]);
    setProjectPrincipalNextCursor(undefined);
    setProjectPrincipalSearch("");
    setOntologyAccessPrincipalId("");
    setOntologyAccessResult(null);
    setOntologyAccessNotice(null);
    setOntologyAccessBusy(false);
    setLoadingProjectPrincipals(false);
    setProjectPrincipalDirectoryLoaded(false);
  }, [activePlatformProject?.projectId]);

  useEffect(() => {
    if (!activePlatformProject || projectMembers[activePlatformProject.projectId]) return;
    void loadProjectMembers(activePlatformProject.projectId);
  }, [activePlatformProject, projectMembers]);

  useEffect(() => {
    if (!activePlatformProject || !canManageActiveProjectMembers || projectPrincipalDirectoryLoaded || loadingProjectPrincipals) return;
    void loadProjectPrincipalDirectory();
  }, [activePlatformProject, canManageActiveProjectMembers, loadingProjectPrincipals, projectPrincipalDirectoryLoaded]);

  return {
    activeProjectMembers,
    availableProjectPrincipalOptions,
    hasPrincipalDirectory: projectPrincipalDirectoryLoaded && Boolean(projectPrincipalOptions.length),
    handleAddProjectMember,
    handleProjectMemberPrincipalChange,
    handleProjectMemberCapabilitiesChange,
    handleOntologyAccessCheck,
    handleRemoveProjectMember,
    loadProjectMembers,
    loadingProjectMembers,
    loadingProjectPrincipals,
    loadMoreProjectPrincipals: projectPrincipalNextCursor
      ? () => loadProjectPrincipalDirectory({ append: true, cursor: projectPrincipalNextCursor, search: projectPrincipalSearch })
      : undefined,
    newProjectMember,
    ontologyAccessBusy,
    ontologyAccessNotice,
    ontologyAccessPrincipalId,
    ontologyAccessPrincipalOptions,
    ontologyAccessResult,
    projectMemberBusy,
    projectMemberNotice,
    projectPrincipalOptions,
    setNewProjectMemberDisplayName: (displayName: string) => setNewProjectMember((current) => ({ ...current, displayName })),
    setNewProjectMemberPrincipalId: (principalId: string) => setNewProjectMember((current) => ({ ...current, principalId })),
    setNewProjectMemberRole: (role: PlatformProjectMemberRecord["role"]) => setNewProjectMember((current) => ({ ...current, role })),
    setNewProjectMemberCapabilities: (capabilities: PlatformProjectOntologyCapability[]) => setNewProjectMember((current) => ({ ...current, capabilities })),
    setOntologyAccessPrincipalId: (principalId: string) => {
      setOntologyAccessPrincipalId(principalId);
      setOntologyAccessResult(null);
      setOntologyAccessNotice(null);
    },
    projectPrincipalSearch,
    searchProjectPrincipals: () => loadProjectPrincipalDirectory({ search: projectPrincipalSearch }),
    setProjectPrincipalSearch,
    syncProjectMembers
  };
}
