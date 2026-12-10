import { Button, Callout, Checkbox, HTMLSelect, Icon, InputGroup, Tag } from "@blueprintjs/core";
import type { FormEvent, ReactNode } from "react";
import { useI18n } from "../../../i18n/context";
import type {
  FileExplorerRecord,
  PlatformProjectMemberRecord,
  PlatformProjectPrincipalRecord,
  PlatformProjectRecord
} from "../../../shared/types";
import {
  projectLocationLabelFromRecord,
  projectMemberDisplayName
} from "../model/filesProjectModel";
import { projectRoleLabelKey } from "../catalog/filesExplorerCatalog";
import {
  PLATFORM_PROJECT_ONTOLOGY_CAPABILITIES,
  type PlatformProjectOntologyCapability
} from "#shared/projects";
import "../../../styles/vendor/blueprint-deferred-forms.scss";
import { ProjectOntologyAccessChecker } from "./ProjectOntologyAccessChecker";
import { ProjectFolderIcon } from "./ProjectFolderIcon";
import { ProjectCadUnitsPanel } from "./ProjectCadUnitsPanel";
import {
  ProjectOntologyResourceAccessManager,
  type ResourceOption
} from "./ProjectOntologyResourceAccessManager";

type ProjectMemberDraft = {
  displayName: string;
  principalId: string;
  role: PlatformProjectMemberRecord["role"];
  capabilities: PlatformProjectOntologyCapability[];
};

export type ProjectDetailsMode = "overview" | "access" | "activity" | "discoverability" | "resourceQueues";

type ProjectOverviewDetailsPanelProps = {
  activeProject: FileExplorerRecord;
  activeProjectDisplayName: string;
  activeProjectMembers: PlatformProjectMemberRecord[];
  activePlatformProject: PlatformProjectRecord | null;
  onProjectChanged: (project: PlatformProjectRecord) => void;
  onProjectContextChange: (project: FileExplorerRecord) => void;
  availableProjectPrincipalOptions: PlatformProjectPrincipalRecord[];
  canManageProject: boolean;
  canManageMembers: boolean;
  formatDate: (value?: string) => string;
  hasPrincipalDirectory: boolean;
  loadingMembers: boolean;
  loadingPrincipals: boolean;
  loadMorePrincipals?: () => void;
  memberBusy: boolean;
  memberNotice: string | null;
  ontologyAccessBusy: boolean;
  ontologyAccessNotice: string | null;
  ontologyAccessPrincipalId: string;
  ontologyAccessPrincipalOptions: PlatformProjectPrincipalRecord[];
  ontologyAccessResult: import("../../../shared/types").PlatformProjectOntologyAccessResponse | null;
  ontologyResourcePrincipalOptions: PlatformProjectPrincipalRecord[];
  mode: ProjectDetailsMode;
  newMember: ProjectMemberDraft;
  onAddMember: (event: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
  onDisplayNameChange: (displayName: string) => void;
  onMoveProjectToTrash: () => void;
  onPrincipalChange: (principalId: string) => void;
  onPrincipalIdChange: (principalId: string) => void;
  onRefreshMembers: () => void;
  onRemoveMember: (member: PlatformProjectMemberRecord) => void;
  onMemberCapabilitiesChange: (member: PlatformProjectMemberRecord, capabilities: PlatformProjectOntologyCapability[]) => void;
  onOntologyAccessCheck: (resource?: ResourceOption) => void;
  onOntologyAccessPrincipalChange: (principalId: string) => void;
  onRenameProject: () => void;
  onRoleChange: (role: PlatformProjectMemberRecord["role"]) => void;
  onNewMemberCapabilitiesChange: (capabilities: PlatformProjectOntologyCapability[]) => void;
  onSearchPrincipals: () => void;
  principalSearch: string;
  onPrincipalSearchChange: (search: string) => void;
  renderProjectDescription: (project: FileExplorerRecord) => ReactNode;
};

export function ProjectOverviewDetailsPanel({
  activeProject,
  activeProjectDisplayName,
  activeProjectMembers,
  activePlatformProject,
  onProjectChanged,
  onProjectContextChange,
  availableProjectPrincipalOptions,
  canManageProject,
  canManageMembers,
  formatDate,
  hasPrincipalDirectory,
  loadingMembers,
  loadingPrincipals,
  loadMorePrincipals,
  memberBusy,
  memberNotice,
  ontologyAccessBusy,
  ontologyAccessNotice,
  ontologyAccessPrincipalId,
  ontologyAccessPrincipalOptions,
  ontologyAccessResult,
  ontologyResourcePrincipalOptions,
  mode,
  newMember,
  onAddMember,
  onClose,
  onDisplayNameChange,
  onMoveProjectToTrash,
  onPrincipalChange,
  onPrincipalIdChange,
  onRefreshMembers,
  onRemoveMember,
  onMemberCapabilitiesChange,
  onOntologyAccessCheck,
  onOntologyAccessPrincipalChange,
  onRenameProject,
  onRoleChange,
  onNewMemberCapabilitiesChange,
  onSearchPrincipals,
  principalSearch,
  onPrincipalSearchChange,
  renderProjectDescription
}: ProjectOverviewDetailsPanelProps) {
  const i18n = useI18n();

  return (
    <>
      <div className="project-details-header">
        <div className="project-details-title">
          <div className="eyebrow">{i18n.t(mode === "access" ? "files.toolPermissions" : "files.projectOverview")}</div>
          <div>
            {mode === "access" ? <Icon icon="lock" /> : <ProjectFolderIcon className="project-details-title__carbon-icon" />}
            <strong>{activeProjectDisplayName}</strong>
          </div>
        </div>
        <Button aria-label={i18n.t("files.closeDetails")} icon="cross" minimal onClick={onClose} />
      </div>
      {mode === "overview" ? (
        <>
          <section>
            <div className="project-section-title">
              <h2>{i18n.t("files.description")}</h2>
              {canManageProject ? <Icon icon="edit" /> : null}
            </div>
            {canManageProject
              ? renderProjectDescription(activeProject)
              : <p>{activeProject.description || i18n.t("files.enterDescription")}</p>}
          </section>
          <section className="project-management-section">
            <h2>{i18n.t("files.projectManagement")}</h2>
            <p>{i18n.t(canManageProject ? "files.projectManagementDescription" : "files.projectManagementReadOnly")}</p>
            <div className="project-management-actions">
              <Button disabled={!canManageProject} icon="edit" small onClick={onRenameProject}>
                {i18n.t("files.renameProject")}
              </Button>
            </div>
          </section>
          {activePlatformProject ? <ProjectCadUnitsPanel project={activePlatformProject} canManage={canManageProject}
            onProjectChanged={onProjectChanged} onProjectContextChange={onProjectContextChange} /> : null}
        </>
      ) : null}
      {mode === "access" ? <section className="project-members-section">
        <div className="project-section-title">
          <h2>{i18n.t("files.projectMembers")}</h2>
          {activePlatformProject ? (
            <Button
              aria-label={i18n.t("files.refreshProjectMembers")}
              disabled={loadingMembers}
              icon="refresh"
              loading={loadingMembers}
              minimal
              small
              onClick={onRefreshMembers}
            />
          ) : null}
        </div>
        <p>{i18n.t(canManageMembers ? "files.projectMembersDescription" : "files.projectMembersReadOnlyDescription")}</p>
        <Callout icon="key" intent="primary">
          {i18n.t("files.projectOntologyCapabilitiesDescription")}
        </Callout>
        {canManageMembers ? (
          <>
            <ProjectOntologyAccessChecker
              busy={ontologyAccessBusy}
              projectId={activePlatformProject?.projectId ?? ""}
              notice={ontologyAccessNotice}
              principalId={ontologyAccessPrincipalId}
              principals={ontologyAccessPrincipalOptions}
              result={ontologyAccessResult}
              onCheck={onOntologyAccessCheck}
              onPrincipalChange={onOntologyAccessPrincipalChange}
            />
            {activePlatformProject ? (
              <ProjectOntologyResourceAccessManager
                principals={ontologyResourcePrincipalOptions}
                projectId={activePlatformProject.projectId}
              />
            ) : null}
          </>
        ) : null}
        {activePlatformProject ? (
          <>
            <div className="project-member-list">
              {activeProjectMembers.length ? activeProjectMembers.map((member) => {
                const memberName = projectMemberDisplayName(member);
                const isCreatorOwner = member.role === "owner"
                  && member.principalId.toLowerCase() === activePlatformProject.createdBy.toLowerCase();
                return (
                  <div className="project-member-row" key={member.principalId}>
                    <div className="project-member-avatar" aria-hidden="true">{memberName.slice(0, 1).toUpperCase()}</div>
                    <div className="project-member-main">
                      <strong>{memberName}</strong>
                      <small>{member.principalId}</small>
                      <div className="project-member-capabilities">
                        {PLATFORM_PROJECT_ONTOLOGY_CAPABILITIES.map((capability) => (
                          <Checkbox
                            checked={member.role === "owner" || (member.capabilities ?? []).includes(capability)}
                            disabled={!canManageMembers || memberBusy || member.role === "owner"}
                            key={capability}
                            label={i18n.t(projectOntologyCapabilityLabelKey(capability))}
                            onChange={() => onMemberCapabilitiesChange(
                              member,
                              toggleProjectCapability(member.capabilities ?? [], capability)
                            )}
                          />
                        ))}
                      </div>
                    </div>
                    <div className="project-member-actions">
                      <Tag minimal>{i18n.t(projectRoleLabelKey(member.role))}</Tag>
                      {isCreatorOwner ? <Tag minimal>{i18n.t("files.projectMemberCreatorOwner")}</Tag> : null}
                      {canManageMembers ? (
                        <Button
                          aria-label={i18n.t("files.removeProjectMember")}
                          disabled={memberBusy || isCreatorOwner}
                          icon="trash"
                          minimal
                          small
                          title={i18n.t("files.removeProjectMember")}
                          onClick={() => onRemoveMember(member)}
                        />
                      ) : null}
                    </div>
                  </div>
                );
              }) : (
                <div className="project-member-empty">{i18n.t("files.noProjectMembers")}</div>
              )}
            </div>
            {canManageMembers ? (
              <form className="project-member-form" onSubmit={onAddMember}>
                {hasPrincipalDirectory ? (
                  <>
                    <div className="project-member-principal-search">
                      <InputGroup
                        aria-label={i18n.t("common.search")}
                        disabled={memberBusy || loadingPrincipals}
                        leftIcon="search"
                        value={principalSearch}
                        onChange={(event) => onPrincipalSearchChange(event.currentTarget.value)}
                      />
                      <Button disabled={memberBusy || loadingPrincipals} icon="search" type="button" onClick={onSearchPrincipals}>
                        {i18n.t("common.search")}
                      </Button>
                    </div>
                    <HTMLSelect
                      aria-label={i18n.t("files.projectMemberPrincipal")}
                      disabled={memberBusy || loadingPrincipals || !availableProjectPrincipalOptions.length}
                      fill
                      value={newMember.principalId}
                      onChange={(event) => onPrincipalChange(event.currentTarget.value)}
                    >
                      <option value="">{i18n.t(availableProjectPrincipalOptions.length ? "files.projectMemberPrincipalSelect" : "files.noProjectPrincipalOptions")}</option>
                      {availableProjectPrincipalOptions.map((principal) => (
                        <option key={`${principal.principalType}:${principal.principalId}`} value={principal.principalId}>
                          {principal.displayName} - {i18n.t(principal.principalType === "group" ? "files.projectPrincipalGroup" : "files.projectPrincipalUser")} - {principal.principalId}
                        </option>
                      ))}
                    </HTMLSelect>
                    {loadMorePrincipals ? (
                      <Button disabled={memberBusy || loadingPrincipals} loading={loadingPrincipals} type="button" onClick={loadMorePrincipals}>
                        {i18n.t("account.sessions.loadMore")}
                      </Button>
                    ) : null}
                  </>
                ) : (
                  <>
                    <InputGroup
                      aria-label={i18n.t("files.projectMemberPrincipal")}
                      disabled={memberBusy || loadingPrincipals}
                      placeholder={loadingPrincipals ? i18n.t("common.loading") : i18n.t("files.projectMemberPrincipal")}
                      value={newMember.principalId}
                      onChange={(event) => onPrincipalIdChange(event.currentTarget.value)}
                    />
                    <InputGroup
                      aria-label={i18n.t("files.projectMemberDisplayName")}
                      disabled={memberBusy || loadingPrincipals}
                      placeholder={i18n.t("files.projectMemberDisplayName")}
                      value={newMember.displayName}
                      onChange={(event) => onDisplayNameChange(event.currentTarget.value)}
                    />
                  </>
                )}
                <HTMLSelect
                  aria-label={i18n.t("files.projectMemberRole")}
                  disabled={memberBusy || loadingPrincipals}
                  value={newMember.role}
                  onChange={(event) => onRoleChange(event.currentTarget.value as PlatformProjectMemberRecord["role"])}
                >
                  <option value="viewer">{i18n.t("files.viewer")}</option>
                  <option value="member">{i18n.t("files.member")}</option>
                  <option value="owner">{i18n.t("files.owner")}</option>
                </HTMLSelect>
                <div className="project-member-capabilities project-member-capabilities--new">
                  {PLATFORM_PROJECT_ONTOLOGY_CAPABILITIES.map((capability) => (
                    <Checkbox
                      checked={newMember.role === "owner" || newMember.capabilities.includes(capability)}
                      disabled={memberBusy || loadingPrincipals || newMember.role === "owner"}
                      key={capability}
                      label={i18n.t(projectOntologyCapabilityLabelKey(capability))}
                      onChange={() => onNewMemberCapabilitiesChange(
                        toggleProjectCapability(newMember.capabilities, capability)
                      )}
                    />
                  ))}
                </div>
                <Button
                  disabled={memberBusy || loadingPrincipals || !newMember.principalId.trim()}
                  icon="new-person"
                  intent="primary"
                  loading={memberBusy}
                  type="submit"
                >
                  {i18n.t("files.addProjectMember")}
                </Button>
              </form>
            ) : null}
          </>
        ) : (
          <Callout icon="lock" intent="none">{i18n.t("files.projectMembersUnavailable")}</Callout>
        )}
        {memberNotice ? <Callout icon="info-sign" intent="primary">{memberNotice}</Callout> : null}
      </section> : null}
      {mode === "overview" ? (
        <>
          <section>
            <h2>{i18n.t("files.metadata")}</h2>
            <dl className="project-metadata">
              <div>
                <dt>{i18n.t("files.rid")}</dt>
                <dd>{activeProject.id}</dd>
              </div>
              <div>
                <dt>{i18n.t("files.location")}</dt>
                <dd>{projectLocationLabelFromRecord(activeProject, activeProjectDisplayName)}</dd>
              </div>

              <div>
                <dt>{i18n.t("files.created")}</dt>
                <dd>{activePlatformProject ? formatDate(activePlatformProject.createdAt) : i18n.t("common.notReported")}</dd>
              </div>
              <div>
                <dt>{i18n.t("files.lastModified")}</dt>
                <dd>{activePlatformProject ? formatDate(activePlatformProject.updatedAt) : i18n.t("common.notReported")}</dd>
              </div>
            </dl>
          </section>
          <section className="project-danger-section">
            <h2>{i18n.t("files.projectDangerZone")}</h2>
            <p>{i18n.t("files.projectDangerZoneDescription")}</p>
            <div className="project-management-actions">
              <Button disabled={!canManageProject} icon="trash" intent="danger" small onClick={onMoveProjectToTrash}>
                {i18n.t("files.moveProjectToTrash")}
              </Button>
            </div>
          </section>
        </>
      ) : null}
    </>
  );
}

function toggleProjectCapability(
  capabilities: PlatformProjectOntologyCapability[],
  capability: PlatformProjectOntologyCapability
): PlatformProjectOntologyCapability[] {
  return capabilities.includes(capability)
    ? capabilities.filter((candidate) => candidate !== capability)
    : [...capabilities, capability];
}

function projectOntologyCapabilityLabelKey(capability: PlatformProjectOntologyCapability) {
  if (capability === "ontology.edit") return "account.authorization.permission.ontologyEdit" as const;
  if (capability === "ontology.review") return "account.authorization.permission.ontologyReview" as const;
  if (capability === "ontology.publish") return "account.authorization.permission.ontologyPublish" as const;
  return "account.authorization.permission.ontologyObjectSecurityManage" as const;
}
