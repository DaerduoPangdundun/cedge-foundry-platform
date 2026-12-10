import { Callout } from "@blueprintjs/core";
import { useState } from "react";
import type { I18nApi } from "../../../../i18n";
import type { FileExplorerRecord, FoundryCodeRepositoryTemplate } from "../../../../shared/types";
import { codeHomeTemplatesForCard, selectCodeHomeCard, selectInitialCodeHomeTemplate, type CodeHomeCard, type CodeHomeCardId } from "../domain/codeHomeModel";
import type { CodeCreateOpenTarget } from "../../domain/codeTypes";
import { CodeCreateFlowShell, type CodeCreateFlowStep } from "../CodeCreateFlowShell";
import { CodeCreateLocationDialog } from "../CodeCreateLocationDialog";
import {
  CodeCreateBuildingStep,
  CodeCreateDetailsStep,
  CodeCreateExampleStep,
  CodeCreateLanguageStep
} from "./CodeCreateFlowStages";

export function CodeRepositoryCreateFlow({
  creatingRepository,
  i18n,
  notice,
  projectContext,
  repositoryTemplates,
  onClose,
  onCreateRepository,
  onCreateFreeApplication
}: {
  creatingRepository: boolean;
  i18n: I18nApi;
  notice: string | null;
  projectContext: FileExplorerRecord | null;
  repositoryTemplates: FoundryCodeRepositoryTemplate[];
  onClose: () => void;
  onCreateFreeApplication?: () => void;
  onCreateRepository: (
    card: CodeHomeCard,
    template: FoundryCodeRepositoryTemplate,
    name: string,
    openTarget: CodeCreateOpenTarget
  ) => Promise<boolean>;
}) {
  const defaultCreateLocation = projectContext ? `/${projectContext.name}` : "/";
  const createLocationOptions = [defaultCreateLocation];
  const [step, setStep] = useState<CodeCreateFlowStep>("building");
  const [cardId, setCardId] = useState<CodeHomeCardId | null>(null);
  const [language, setLanguage] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [name, setName] = useState("");
  const [location, setLocation] = useState(defaultCreateLocation);
  const [openTarget, setOpenTarget] = useState<CodeCreateOpenTarget>("repository");
  const [locationDialogOpen, setLocationDialogOpen] = useState(false);
  const [pendingLocation, setPendingLocation] = useState(defaultCreateLocation);
  const [submitStatus, setSubmitStatus] = useState<"idle" | "created" | "failed">("idle");
  const card = selectCodeHomeCard(cardId);
  const templates = codeHomeTemplatesForCard(repositoryTemplates, card);
  const selectedTemplate = templates.find((template) => template.templateId === templateId) ?? templates[0];
  const languages = Array.from(new Set(templates.flatMap((template) => template.languages))).slice(0, 4);
  const visibleTemplates = language
    ? templates.filter((template) => template.languages.includes(language))
    : templates;

  function selectCard(nextCard: CodeHomeCard) {
    const template = selectInitialCodeHomeTemplate(repositoryTemplates, nextCard);
    setCardId(nextCard.id);
    setTemplateId(template?.templateId ?? "");
    setName(template?.defaultName ?? `${i18n.t(nextCard.titleKey)} repository`);
    setLanguage(template?.languages[0] ?? "");
    setStep("language");
  }

  function selectTemplate(template: FoundryCodeRepositoryTemplate) {
    setTemplateId(template.templateId);
    setName(template.defaultName);
    setStep("details");
  }

  async function initializeRepository() {
    if (!card || !selectedTemplate || !name.trim()) return;
    const created = await onCreateRepository(card, selectedTemplate, name, openTarget);
    setSubmitStatus(created ? "created" : "failed");
  }

  return (
    <CodeCreateFlowShell activeStep={step} i18n={i18n} onClose={onClose}>
      {notice && submitStatus !== "idle" ? (
        <Callout
          className="code-home-notice code-create-flow-notice"
          icon={submitStatus === "created" ? "tick-circle" : "error"}
          intent={submitStatus === "created" ? "success" : "danger"}
        >
          {notice}
        </Callout>
      ) : null}
      {step === "building" ? (
        <CodeCreateBuildingStep i18n={i18n} onSelectCard={selectCard} onCreateFreeApplication={onCreateFreeApplication} />
      ) : null}

      {step === "language" && card ? (
        <CodeCreateLanguageStep
          i18n={i18n}
          languages={languages}
          selectedLanguage={language}
          onBack={() => setStep("building")}
          onCuratedExample={() => setStep("example")}
          onSelectLanguage={(nextLanguage) => {
            setLanguage(nextLanguage);
            setStep("example");
          }}
        />
      ) : null}

      {step === "example" && card ? (
        <CodeCreateExampleStep
          i18n={i18n}
          templates={visibleTemplates.length ? visibleTemplates : templates}
          onBack={() => setStep("language")}
          onNoCode={() => setStep("details")}
          onSelectTemplate={selectTemplate}
        />
      ) : null}

      {step === "details" && card && selectedTemplate ? (
        <CodeCreateDetailsStep
          creatingRepository={creatingRepository}
          i18n={i18n}
          location={location}
          name={name}
          initialized={submitStatus === "created"}
          openTarget={openTarget}
          onBack={() => setStep("example")}
          onInitialize={() => void initializeRepository()}
          onLocationOpen={() => {
            setPendingLocation(location);
            setLocationDialogOpen(true);
          }}
          onNameChange={setName}
          onOpenTargetChange={setOpenTarget}
        />
      ) : null}

      {locationDialogOpen ? (
        <CodeCreateLocationDialog
          i18n={i18n}
          locationOptions={createLocationOptions}
          pendingLocation={pendingLocation}
          onClose={() => setLocationDialogOpen(false)}
          onPendingLocationChange={setPendingLocation}
          onSave={() => {
            setLocation(pendingLocation);
            setLocationDialogOpen(false);
          }}
        />
      ) : null}
    </CodeCreateFlowShell>
  );
}
