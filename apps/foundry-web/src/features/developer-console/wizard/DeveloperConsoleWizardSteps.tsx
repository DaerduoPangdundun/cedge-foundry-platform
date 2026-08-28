import type { DeveloperApplicationType } from "#shared/developer-applications";
import type { PlatformProjectRecord } from "#shared/projects";
import {
  Button,
  Callout,
  Card,
  Checkbox,
  Collapse,
  Divider,
  Icon,
  InputGroup,
  NonIdealState,
  Spinner,
  Tag,
  Tooltip,
  type IconName,
} from "@blueprintjs/core";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useI18n } from "../../../i18n/context";
import { DeveloperApplicationResourcePicker } from "../application/management/DeveloperApplicationResourcePicker";
import {
  resourceCategories,
  resourceSelectionCount,
  selectedResourceIds,
  selectionWithResourceIds,
  type ResourceCategory,
} from "../application/management/DeveloperApplicationResourcesModel";
import {
  loadDeveloperApplicationResourceCatalogForProject,
  type DeveloperApplicationResourceCatalog,
} from "../developerConsoleClient";
import {
  hasValidRedirectUri,
  projectDisplayName,
} from "../DeveloperConsoleModel";
import type { DraftApplication, WizardStep } from "./DeveloperConsoleWizard";

export type SelectableApplicationType = Exclude<
  DeveloperApplicationType,
  "client_and_backend"
>;

export function DeveloperConsoleWizardTypeStep({
  draft,
  selectedApplicationTypes,
  onDraftChange,
  onSelectedApplicationTypesChange,
}: {
  draft: DraftApplication;
  selectedApplicationTypes: SelectableApplicationType[];
  onDraftChange: (draft: DraftApplication) => void;
  onSelectedApplicationTypesChange: (
    types: SelectableApplicationType[],
  ) => void;
}) {
  const i18n = useI18n();
  function toggleType(
    applicationType: SelectableApplicationType,
    checked: boolean,
  ) {
    const nextTypes = checked
      ? [...selectedApplicationTypes, applicationType]
      : selectedApplicationTypes.filter(
          (candidate) => candidate !== applicationType,
        );
    const primaryType: DeveloperApplicationType =
      nextTypes.length === 2
        ? "client_and_backend"
        : (nextTypes[0] ?? "client");
    onSelectedApplicationTypesChange(nextTypes);
    onDraftChange({
      ...draft,
      applicationType: primaryType,
      authorizationMode:
        primaryType === "client" ? "user_delegated" : "service_principal",
      authorizationModes:
        primaryType === "client"
          ? ["user_delegated"]
          : primaryType === "backend_service"
            ? ["service_principal"]
            : ["user_delegated", "service_principal"],
    });
  }
  return (
    <div className="developer-console-wizard__configuration">
      <section>
        <h2>{i18n.t("developerConsole.chooseApplicationType")}</h2>
        <p>
          {i18n.t("developerConsole.chooseApplicationTypeHelp")}{" "}
          <span>{i18n.t("developerConsole.selectAllThatApply")}</span>
        </p>
        <div className="developer-console-wizard__type-options">
          {(["client", "backend_service"] as SelectableApplicationType[]).map(
            (applicationType) => {
              const checked =
                selectedApplicationTypes.includes(applicationType);
              return (
                <Checkbox
                  checked={checked}
                  className="developer-console-wizard__type-option"
                  key={applicationType}
                  onChange={(event) =>
                    toggleType(applicationType, event.currentTarget.checked)
                  }
                >
                  <strong>
                    {i18n.t(
                      applicationType === "client"
                        ? "developerConsole.type.client"
                        : "developerConsole.type.service",
                    )}
                  </strong>
                  <span>
                    {i18n.t(
                      applicationType === "client"
                        ? "developerConsole.type.clientDescription"
                        : "developerConsole.type.serviceDescription",
                    )}
                  </span>
                  {checked ? (
                    <Icon
                      className="developer-console-wizard__selection-check"
                      icon="tick"
                    />
                  ) : null}
                </Checkbox>
              );
            },
          )}
        </div>
        {draft.applicationType === "client" ? (
          <p className="developer-console-wizard__type-note">
            {i18n.t("developerConsole.type.publicClientNote")}
          </p>
        ) : null}
      </section>
    </div>
  );
}

export function DeveloperConsoleWizardPermissionsStep({
  draft,
  onDraftChange,
}: {
  draft: DraftApplication;
  onDraftChange: (draft: DraftApplication) => void;
}) {
  const i18n = useI18n();
  const [helpOpen, setHelpOpen] = useState(false);
  const [applicationTooltipOpen, setApplicationTooltipOpen] = useState(false);
  const redirectUriConfigured = hasValidRedirectUri(draft.redirectUris);
  const combined = draft.applicationType === "client_and_backend";
  function toggleAuthorizationMode(
    mode: DraftApplication["authorizationMode"],
  ) {
    if (!combined) return;
    const selected = draft.authorizationModes.includes(mode);
    if (selected && draft.authorizationModes.length === 1) return;
    const authorizationModes = selected
      ? draft.authorizationModes.filter((candidate) => candidate !== mode)
      : [...draft.authorizationModes, mode];
    onDraftChange({
      ...draft,
      authorizationMode: authorizationModes[0]!,
      authorizationModes,
    });
  }
  return (
    <div className="developer-console-wizard__configuration developer-console-wizard__permissions">
      <Card
        className="developer-console-wizard__permissions-card"
        elevation={0}
      >
        <header>
          <h2>{i18n.t("developerConsole.dataPermissions")}</h2>
        </header>
        <Divider />
        <section>
          <p>
            {i18n.t("developerConsole.dataPermissionsQuestion")}{" "}
            <span>{i18n.t("developerConsole.selectAllThatApply")}</span>
          </p>
          <div className="developer-console-wizard__permission-options">
            <Button
              active={draft.authorizationModes.includes("user_delegated")}
              alignText="left"
              className="developer-console-wizard__permission-option"
              disabled={draft.applicationType === "backend_service"}
              icon="user"
              rightIcon={
                draft.authorizationModes.includes("user_delegated")
                  ? "tick"
                  : undefined
              }
              onClick={() => toggleAuthorizationMode("user_delegated")}
              text={
                <span>
                  <strong>{i18n.t("developerConsole.permission.user")}</strong>
                  <small>
                    {i18n.t("developerConsole.permission.userDescription")}
                  </small>
                </span>
              }
            />
            <Tooltip
              content={i18n.t(
                "developerConsole.permission.applicationDisabledReason",
              )}
              disabled={draft.applicationType !== "client"}
              isOpen={
                draft.applicationType === "client" && applicationTooltipOpen
              }
              placement="top"
            >
              <span
                aria-label={i18n.t(
                  "developerConsole.permission.applicationDisabledReason",
                )}
                className="developer-console-wizard__permission-option-tooltip-target"
                onBlur={() => setApplicationTooltipOpen(false)}
                onClick={() => setApplicationTooltipOpen(true)}
                onFocus={() => setApplicationTooltipOpen(true)}
                onMouseEnter={() => setApplicationTooltipOpen(true)}
                onMouseLeave={() => setApplicationTooltipOpen(false)}
                tabIndex={draft.applicationType === "client" ? 0 : -1}
              >
                <Button
                  active={draft.authorizationModes.includes(
                    "service_principal",
                  )}
                  alignText="left"
                  className="developer-console-wizard__permission-option"
                  disabled={draft.applicationType === "client"}
                  icon="application"
                  rightIcon={
                    draft.authorizationModes.includes("service_principal")
                      ? "tick"
                      : undefined
                  }
                  onClick={() => toggleAuthorizationMode("service_principal")}
                  text={
                    <span>
                      <strong>
                        {i18n.t("developerConsole.permission.application")}
                      </strong>
                      <small>
                        {i18n.t(
                          "developerConsole.permission.applicationDescription",
                        )}
                      </small>
                    </span>
                  }
                />
              </span>
            </Tooltip>
          </div>
          {draft.authorizationModes.includes("user_delegated") ? (
            <p className="developer-console-wizard__permission-note">
              {i18n.t("developerConsole.permission.publicClientConstraint")}
            </p>
          ) : null}
          <Button
            alignText="left"
            className="developer-console-wizard__permission-help"
            icon="help"
            onClick={() => setHelpOpen((open) => !open)}
            rightIcon={helpOpen ? "chevron-up" : "chevron-down"}
            text={i18n.t("developerConsole.permission.whatDoesThisMean")}
          />
          <Collapse isOpen={helpOpen}>
            <p className="developer-console-wizard__permission-help-copy">
              {i18n.t("developerConsole.permission.helpCopy")}
            </p>
          </Collapse>
        </section>
      </Card>
      {draft.authorizationModes.includes("user_delegated") ? (
        <Card
          className="developer-console-wizard__permissions-card developer-console-wizard__grant-card"
          elevation={0}
        >
          <header>
            <div>
              <h2>{i18n.t("developerConsole.authorizationCodeGrant")}</h2>
              <Tag minimal intent="primary">
                {i18n.t("developerConsole.enabled")}
              </Tag>
            </div>
            <p>{i18n.t("developerConsole.authorizationCodeGrantSubtitle")}</p>
          </header>
          <Divider />
          <section>
            <p>
              {i18n.t("developerConsole.authorizationCodeGrantDescription")}
            </p>
            <strong>{i18n.t("developerConsole.redirectUrls")}</strong>
            {draft.redirectUris.map((uri, index) => (
              <InputGroup
                key={index}
                leftIcon="link"
                onChange={(event) =>
                  onDraftChange({
                    ...draft,
                    redirectUris: draft.redirectUris.map(
                      (candidate, candidateIndex) =>
                        candidateIndex === index
                          ? event.currentTarget.value
                          : candidate,
                    ),
                  })
                }
                placeholder="https://example.com/auth/callback"
                rightElement={
                  <Button
                    aria-label={i18n.t("developerConsole.removeRedirectUrl")}
                    icon="cross"
                    minimal
                    onClick={() =>
                      onDraftChange({
                        ...draft,
                        redirectUris: draft.redirectUris.filter(
                          (_, candidateIndex) => candidateIndex !== index,
                        ),
                      })
                    }
                  />
                }
                value={uri}
              />
            ))}
            <Button
              className="developer-console-wizard__add-redirect"
              icon="plus"
              onClick={() =>
                onDraftChange({
                  ...draft,
                  redirectUris: [...draft.redirectUris, ""],
                })
              }
              text={i18n.t("developerConsole.addAnother")}
            />
            {!redirectUriConfigured ? (
              <small>{i18n.t("developerConsole.redirectUrlsHelp")}</small>
            ) : null}
          </section>
        </Card>
      ) : null}
      {draft.authorizationModes.includes("service_principal") ? (
        <Callout
          icon="lock"
          title={i18n.t("developerConsole.permission.service")}
        >
          {i18n.t("developerConsole.permission.applicationDescription")}
        </Callout>
      ) : null}
    </div>
  );
}

export function DeveloperConsoleWizardResourcesStep({
  draft,
  onDraftChange,
}: {
  draft: DraftApplication;
  onDraftChange: (draft: DraftApplication) => void;
}) {
  const i18n = useI18n();
  const [catalog, setCatalog] =
    useState<DeveloperApplicationResourceCatalog | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pickerCategory, setPickerCategory] = useState<ResourceCategory | null>(
    null,
  );
  useEffect(() => {
    if (!draft.useOntologySdk || !draft.projectId) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void loadDeveloperApplicationResourceCatalogForProject(
      draft.projectId,
      controller.signal,
    )
      .then(setCatalog)
      .catch((reason) => {
        if (!controller.signal.aborted)
          setError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [draft.projectId, draft.useOntologySdk]);
  const categories = useMemo(
    () => (catalog ? resourceCategories(catalog, i18n.locale, i18n.t) : []),
    [catalog, i18n.locale, i18n.t],
  );
  const selectedCount = resourceSelectionCount(draft.resourceSelection);
  return (
    <div className="developer-console-wizard__configuration developer-console-wizard__resources">
      <section>
        <h2>{i18n.t("developerConsole.resourcesWizard.title")}</h2>
        <p>{i18n.t("developerConsole.resourcesWizard.description")}</p>
        <div className="developer-console-wizard__resource-choice">
          <Button
            active={draft.useOntologySdk === true}
            alignText="left"
            icon="cube-add"
            onClick={() => onDraftChange({ ...draft, useOntologySdk: true })}
            rightIcon={draft.useOntologySdk === true ? "tick" : undefined}
            text={
              <span>
                <strong>
                  {i18n.t("developerConsole.resourcesWizard.yes")}
                </strong>
                <small>
                  {i18n.t("developerConsole.resourcesWizard.yesDescription")}
                </small>
              </span>
            }
          />
          <Button
            active={draft.useOntologySdk === false}
            alignText="left"
            icon="disable"
            onClick={() => onDraftChange({ ...draft, useOntologySdk: false })}
            rightIcon={draft.useOntologySdk === false ? "tick" : undefined}
            text={
              <span>
                <strong>{i18n.t("developerConsole.resourcesWizard.no")}</strong>
                <small>
                  {i18n.t("developerConsole.resourcesWizard.noDescription")}
                </small>
              </span>
            }
          />
        </div>
      </section>
      {draft.useOntologySdk ? (
        <section className="developer-console-wizard__resource-catalog">
          <header>
            <div>
              <h3>
                {i18n.t("developerConsole.resourcesWizard.selectResources")}
              </h3>
              <p>
                {i18n.t(
                  "developerConsole.resourcesWizard.selectResourcesDescription",
                )}
              </p>
            </div>
            <Tag intent={selectedCount ? "primary" : "none"}>
              {i18n.t("developerConsole.resourcesWizard.selectedCount", {
                count: selectedCount,
              })}
            </Tag>
          </header>
          {error ? (
            <Callout
              icon="error"
              intent="danger"
              title={i18n.t("developerConsole.resourcesWizard.loadFailed")}
            >
              {error}
            </Callout>
          ) : null}
          {loading ? (
            <div className="developer-console-wizard__resource-loading">
              <Spinner size={28} />
              {i18n.t("developerConsole.resourcesWizard.loading")}
            </div>
          ) : null}
          {!loading && catalog ? (
            <div className="developer-console-wizard__resource-categories">
              {categories.map((category) => {
                const count = selectedResourceIds(
                  draft.resourceSelection,
                  category.id,
                ).length;
                return (
                  <Card
                    interactive
                    key={category.id}
                    onClick={() => setPickerCategory(category)}
                    elevation={0}
                  >
                    <Icon icon={category.icon} size={22} />
                    <span>
                      <strong>{category.label}</strong>
                      <small>
                        {i18n.t(
                          "developerConsole.resourcesWizard.availableCount",
                          { count: category.items.length },
                        )}
                      </small>
                    </span>
                    <Tag minimal intent={count ? "primary" : "none"}>
                      {count}
                    </Tag>
                    <Button
                      icon="plus"
                      minimal
                      text={i18n.t("developerConsole.resourcesWizard.choose")}
                    />
                  </Card>
                );
              })}
            </div>
          ) : null}
          {!loading &&
          catalog &&
          !categories.some((category) => category.items.length) ? (
            <NonIdealState
              icon="cube"
              title={i18n.t("developerConsole.resourcesWizard.empty")}
            />
          ) : null}
        </section>
      ) : null}
      {pickerCategory ? (
        <DeveloperApplicationResourcePicker
          category={pickerCategory}
          isOpen
          selectedIds={selectedResourceIds(
            draft.resourceSelection,
            pickerCategory.id,
          )}
          onClose={() => setPickerCategory(null)}
          onConfirm={(ids) => {
            onDraftChange({
              ...draft,
              resourceSelection: selectionWithResourceIds(
                draft.resourceSelection,
                pickerCategory.id,
                ids,
              ),
            });
            setPickerCategory(null);
          }}
        />
      ) : null}
    </div>
  );
}

export function DeveloperConsoleWizardReviewStep({
  draft,
  logoVisible,
  project,
  selectedIcon,
  selectedIconColor,
  onStepChange,
}: {
  draft: DraftApplication;
  logoVisible: boolean;
  project?: PlatformProjectRecord;
  selectedIcon: IconName;
  selectedIconColor: string;
  onStepChange: (step: WizardStep) => void;
}) {
  const i18n = useI18n();
  const applicationIcon = (
    <span
      className="developer-console-wizard__review-app-icon"
      style={
        { "--developer-console-icon-color": selectedIconColor } as CSSProperties
      }
    >
      <Icon icon={logoVisible ? selectedIcon : "application"} size={26} />
    </span>
  );
  return (
    <div className="developer-console-wizard__review">
      <header className="developer-console-wizard__review-heading">
        <h1>{i18n.t("developerConsole.reviewTitle")}</h1>
        <p>
          {i18n.t("developerConsole.reviewHelp")}{" "}
          <Tag minimal>{i18n.t("developerConsole.cannotChangeLater")}</Tag>
        </p>
      </header>
      <Card className="developer-console-wizard__review-card" elevation={0}>
        <header>
          <h2>{i18n.t("developerConsole.applicationSummary")}</h2>
        </header>
        <Divider />
        <section className="developer-console-wizard__review-section">
          <div className="developer-console-wizard__review-section-heading">
            <strong>{i18n.t("developerConsole.details")}</strong>
            <Button
              minimal
              onClick={() => onStepChange("basic")}
              small
              text={i18n.t("common.edit")}
            />
          </div>
          <div className="developer-console-wizard__review-application">
            {applicationIcon}
            <span>
              <strong>{draft.displayName}</strong>
              <small>
                {project
                  ? `${projectDisplayName(project)} / ${draft.displayName}`
                  : draft.projectId}
              </small>
              <em>
                {draft.description || i18n.t("developerConsole.noDescription")}
              </em>
            </span>
          </div>
          <div className="developer-console-wizard__consent-preview">
            <strong>{i18n.t("developerConsole.consentPreview")}</strong>
            <p>{i18n.t("developerConsole.consentPreviewHelp")}</p>
            <div>
              {applicationIcon}
              <Icon icon="exchange" size={28} />
              <span className="developer-console-wizard__foundry-mark">
                <Icon icon="polygon-filter" size={32} />
              </span>
              <p>
                <strong>{draft.displayName}</strong>{" "}
                {i18n.t("developerConsole.consentRequest")}
              </p>
            </div>
          </div>
          <div className="developer-console-wizard__review-section-heading">
            <span>
              <strong>{i18n.t("developerConsole.organization")}</strong>{" "}
              <Tag minimal>{i18n.t("developerConsole.cannotChangeLater")}</Tag>
            </span>
            <Button
              minimal
              onClick={() => onStepChange("basic")}
              small
              text={i18n.t("common.edit")}
            />
          </div>
          <div className="developer-console-wizard__review-organization">
            <Icon icon="office" />
            <strong>{i18n.t("developerConsole.defaultOrganization")}</strong>
          </div>
        </section>
      </Card>
      <Card className="developer-console-wizard__review-card" elevation={0}>
        <header>
          <h2>{i18n.t("developerConsole.permissionsSummary")}</h2>
        </header>
        <Divider />
        <section className="developer-console-wizard__review-section">
          <div className="developer-console-wizard__review-section-heading">
            <span>
              <strong>{i18n.t("developerConsole.clientType")}</strong>{" "}
              <Tag minimal>{i18n.t("developerConsole.cannotChange")}</Tag>
            </span>
            <Button
              minimal
              onClick={() => onStepChange("type")}
              small
              text={i18n.t("common.edit")}
            />
          </div>
          {draft.authorizationModes.map((mode) => (
            <div className="developer-console-wizard__review-value" key={mode}>
              <strong>
                {i18n.t(
                  mode === "user_delegated"
                    ? "developerConsole.publicClient"
                    : "developerConsole.confidentialClient",
                )}
              </strong>
              <span>
                {i18n.t(
                  mode === "user_delegated"
                    ? "developerConsole.publicClientDescription"
                    : "developerConsole.permission.applicationDescription",
                )}
              </span>
            </div>
          ))}
          <div className="developer-console-wizard__review-section-heading">
            <strong>
              {i18n.t("developerConsole.authorizationGrantTypes")}
            </strong>
            <Button
              minimal
              onClick={() => onStepChange("permissions")}
              small
              text={i18n.t("common.edit")}
            />
          </div>
          {draft.authorizationModes.map((mode) => (
            <div
              className="developer-console-wizard__review-value developer-console-wizard__review-value--grant"
              key={mode}
            >
              <span>
                <strong>
                  {i18n.t(
                    mode === "user_delegated"
                      ? "developerConsole.authorizationCodeGrant"
                      : "developerConsole.permission.service",
                  )}
                </strong>
                <small>
                  {i18n.t(
                    mode === "user_delegated"
                      ? "developerConsole.permission.userDescription"
                      : "developerConsole.permission.applicationDescription",
                  )}
                </small>
              </span>
              <Tag minimal intent="primary">
                {i18n.t("developerConsole.enabled")}
              </Tag>
            </div>
          ))}
          <p className="developer-console-wizard__organization-access">
            <Icon icon="office" />
            {i18n.t("developerConsole.organizationAccess", {
              organization: i18n.t("developerConsole.defaultOrganization"),
            })}
          </p>
        </section>
      </Card>
    </div>
  );
}
