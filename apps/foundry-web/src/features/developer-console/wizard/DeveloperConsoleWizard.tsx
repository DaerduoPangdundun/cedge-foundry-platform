import type {
  DeveloperApplicationAuthorizationProfile,
  DeveloperApplicationRecord,
  DeveloperApplicationResourceSelection,
  DeveloperApplicationType,
} from "#shared/developer-applications";
import type { PlatformProjectRecord } from "#shared/projects";
import { Button, Callout, Card, type IconName } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { useI18n } from "../../../i18n/context";
import {
  archiveDeveloperApplication,
  createDeveloperApplication,
  createDeveloperApplicationAuthorizationClient,
  replaceDeveloperApplicationResources,
} from "../developerConsoleClient";
import {
  applicationIconColors,
  DeveloperConsoleWizardBasicStep,
} from "./DeveloperConsoleWizardBasicStep";
import {
  DeveloperConsoleWizardPermissionsStep,
  DeveloperConsoleWizardReviewStep,
  DeveloperConsoleWizardResourcesStep,
  DeveloperConsoleWizardTypeStep,
  type SelectableApplicationType,
} from "./DeveloperConsoleWizardSteps";

export type WizardStep =
  "basic" | "type" | "permissions" | "resources" | "review";

export type DraftApplication = {
  applicationType: DeveloperApplicationType;
  authorizationMode: DeveloperApplicationAuthorizationProfile["mode"];
  authorizationModes: DeveloperApplicationAuthorizationProfile["mode"][];
  description: string;
  displayName: string;
  projectId: string;
  redirectUris: string[];
  resourceSelection: DeveloperApplicationResourceSelection;
  useOntologySdk: boolean | null;
};

const wizardSteps: WizardStep[] = [
  "basic",
  "type",
  "permissions",
  "resources",
  "review",
];

export function DeveloperConsoleWizard({
  actor,
  initialProjectId,
  projects,
  step,
  onCancel,
  onCreated,
  onStepChange,
}: {
  actor: string;
  initialProjectId?: string;
  projects: PlatformProjectRecord[];
  step: WizardStep;
  onCancel: () => void;
  onCreated: (application: DeveloperApplicationRecord) => void;
  onStepChange: (step: WizardStep) => void;
}) {
  const i18n = useI18n();
  const [draft, setDraft] = useState<DraftApplication>(() => ({
    applicationType: "client",
    authorizationMode: "user_delegated",
    authorizationModes: ["user_delegated"],
    description: "",
    displayName: "",
    projectId: projects.some(
      (project) => project.projectId === initialProjectId,
    )
      ? initialProjectId!
      : (projects[0]?.projectId ?? ""),
    redirectUris: [],
    resourceSelection: emptyResourceSelection(),
    useOntologySdk: null,
  }));
  const [selectedApplicationTypes, setSelectedApplicationTypes] = useState<
    SelectableApplicationType[]
  >([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [logoVisible, setLogoVisible] = useState(true);
  const [selectedIcon, setSelectedIcon] = useState<IconName>("media");
  const [selectedIconColor, setSelectedIconColor] = useState(
    applicationIconColors[0],
  );
  const stepIndex = wizardSteps.indexOf(step);
  const basicStepComplete = Boolean(
    draft.displayName.trim() && draft.projectId,
  );
  const typeStepComplete = selectedApplicationTypes.length > 0;
  const permissionStepComplete = typeStepComplete;
  const resourceStepComplete =
    draft.useOntologySdk !== null &&
    (!draft.useOntologySdk ||
      resourceSelectionCount(draft.resourceSelection) > 0);
  const canContinue =
    step === "basic"
      ? basicStepComplete
      : step === "type"
        ? typeStepComplete
        : step === "resources"
          ? resourceStepComplete
          : true;
  const project = projects.find(
    (candidate) => candidate.projectId === draft.projectId,
  );

  useEffect(() => {
    if (draft.projectId) return;
    const defaultProjectId = projects.some(
      (candidate) => candidate.projectId === initialProjectId,
    )
      ? initialProjectId
      : projects[0]?.projectId;
    if (defaultProjectId)
      setDraft((current) =>
        current.projectId
          ? current
          : { ...current, projectId: defaultProjectId },
      );
  }, [draft.projectId, initialProjectId, projects]);

  async function submit() {
    setSubmitting(true);
    setError(null);
    let createdApplication: DeveloperApplicationRecord | undefined;
    try {
      let application = await createDeveloperApplication({
        applicationType: draft.applicationType,
        authorizationProfile: {
          mode: draft.authorizationMode,
          modes: draft.authorizationModes,
          restrictionMode: "restricted",
          redirectUris: draft.redirectUris,
          corsOrigins: [],
        },
        description: draft.description.trim(),
        displayName: draft.displayName.trim(),
        icon: logoVisible ? selectedIcon : "application",
        iconColor: selectedIconColor,
        projectId: draft.projectId,
      });
      createdApplication = application;
      if (
        draft.useOntologySdk &&
        resourceSelectionCount(draft.resourceSelection)
      ) {
        application = await replaceDeveloperApplicationResources(
          application,
          withRequiredOperations(draft.resourceSelection),
        );
        createdApplication = application;
      }
      for (const authorizationMode of draft.authorizationModes) {
        const confidentialClient = authorizationMode === "service_principal";
        await createDeveloperApplicationAuthorizationClient(application, {
          displayName: `${application.displayName} ${
            confidentialClient ? "confidential" : "public"
          } client`,
          authorizationMode,
          ...(confidentialClient ? { principalId: actor } : {}),
          redirectUris: application.authorizationProfile.redirectUris,
          corsOrigins: application.authorizationProfile.corsOrigins,
        });
      }
      await onCreated(application);
    } catch (reason) {
      if (createdApplication) {
        await archiveDeveloperApplication(createdApplication).catch(
          () => undefined,
        );
      }
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main
      className="developer-console developer-console--wizard"
      aria-label={i18n.t("developerConsole.createApplication")}
    >
      <section className="developer-console__workspace developer-console-wizard">
        <nav
          className="developer-console-wizard__steps"
          aria-label={i18n.t("developerConsole.createSteps")}
        >
          {wizardSteps.map((candidate, index) => {
            const complete =
              index < stepIndex ||
              (candidate === "basic" && basicStepComplete) ||
              (candidate === "type" && typeStepComplete) ||
              (candidate === "permissions" && permissionStepComplete) ||
              (candidate === "resources" && resourceStepComplete);
            return (
              <Button
                active={candidate === step}
                className={complete ? "is-complete" : undefined}
                disabled={index > stepIndex + (canContinue ? 1 : 0)}
                icon={complete ? "tick-circle" : undefined}
                key={candidate}
                minimal
                onClick={() =>
                  index <= stepIndex + (canContinue ? 1 : 0) &&
                  onStepChange(candidate)
                }
                text={
                  <>
                    <span>{index + 1}</span>
                    {i18n.t(`developerConsole.step.${candidate}`)}
                  </>
                }
              />
            );
          })}
        </nav>
        <section className="developer-console-wizard__body" key={step}>
          {error ? (
            <Callout
              icon="error"
              intent="danger"
              title={i18n.t("developerConsole.createFailed")}
            >
              {error}
            </Callout>
          ) : null}
          <Card
            className={`developer-console-wizard__card${step === "review" ? " developer-console-wizard__card--review" : ""}`}
          >
            {step === "basic" ? (
              <DeveloperConsoleWizardBasicStep
                draft={draft}
                logoVisible={logoVisible}
                onDraftChange={setDraft}
                onLogoVisibleChange={setLogoVisible}
                onSelectedIconChange={setSelectedIcon}
                onSelectedIconColorChange={setSelectedIconColor}
                projects={projects}
                selectedIcon={selectedIcon}
                selectedIconColor={selectedIconColor}
              />
            ) : null}
            {step === "type" ? (
              <DeveloperConsoleWizardTypeStep
                draft={draft}
                onDraftChange={setDraft}
                onSelectedApplicationTypesChange={setSelectedApplicationTypes}
                selectedApplicationTypes={selectedApplicationTypes}
              />
            ) : null}
            {step === "permissions" ? (
              <DeveloperConsoleWizardPermissionsStep
                draft={draft}
                onDraftChange={setDraft}
              />
            ) : null}
            {step === "resources" ? (
              <DeveloperConsoleWizardResourcesStep
                draft={draft}
                onDraftChange={setDraft}
              />
            ) : null}
            {step === "review" ? (
              <DeveloperConsoleWizardReviewStep
                draft={draft}
                logoVisible={logoVisible}
                onStepChange={onStepChange}
                project={project}
                selectedIcon={selectedIcon}
                selectedIconColor={selectedIconColor}
              />
            ) : null}
          </Card>
        </section>
        <footer>
          {step === "review" ? (
            <Button
              disabled={submitting}
              onClick={() => onStepChange("resources")}
              text={i18n.t("developerConsole.back")}
            />
          ) : (
            <Button
              icon="cross"
              minimal
              onClick={onCancel}
              text={i18n.t("common.cancel")}
            />
          )}
          <span>
            {stepIndex > 0 && step !== "review" ? (
              <Button
                disabled={submitting}
                onClick={() => onStepChange(wizardSteps[stepIndex - 1])}
                text={i18n.t("developerConsole.back")}
              />
            ) : null}
            <Button
              disabled={!canContinue}
              intent="primary"
              loading={submitting}
              onClick={() =>
                stepIndex === wizardSteps.length - 1
                  ? void submit()
                  : onStepChange(wizardSteps[stepIndex + 1])
              }
              rightIcon={
                stepIndex === wizardSteps.length - 1 ? "tick" : "arrow-right"
              }
              text={
                stepIndex === wizardSteps.length - 1
                  ? i18n.t("developerConsole.create")
                  : i18n.t("developerConsole.continue")
              }
            />
          </span>
        </footer>
      </section>
    </main>
  );
}

function emptyResourceSelection(): DeveloperApplicationResourceSelection {
  return {
    scope: "project",
    objectTypeIds: [],
    interfaceTypeIds: [],
    linkTypeIds: [],
    actionTypeIds: [],
    logicFunctionIds: [],
    platformOperations: [],
  };
}

function resourceSelectionCount(
  selection: DeveloperApplicationResourceSelection,
): number {
  return (
    selection.objectTypeIds.length +
    selection.interfaceTypeIds.length +
    selection.linkTypeIds.length +
    selection.actionTypeIds.length +
    selection.logicFunctionIds.length
  );
}

function withRequiredOperations(
  selection: DeveloperApplicationResourceSelection,
): DeveloperApplicationResourceSelection {
  const platformOperations = new Set(selection.platformOperations);
  if (selection.objectTypeIds.length || selection.interfaceTypeIds.length) {
    platformOperations.add("objects.query");
    platformOperations.add("objects.read");
  }
  if (selection.linkTypeIds.length) platformOperations.add("objects.traverse");
  if (selection.actionTypeIds.length) {
    platformOperations.add("actions.validate");
    platformOperations.add("actions.propose");
  }
  if (selection.logicFunctionIds.length) platformOperations.add("logic.run");
  return { ...selection, platformOperations: [...platformOperations] };
}
