import { Button, Icon, Tag } from "@blueprintjs/core";
import type { I18nApi } from "../../../../i18n";
import type { FoundryCodeRepositoryTemplate } from "../../../../shared/types";
import { codeHomeCards, type CodeHomeCard } from "../domain/codeHomeModel";
import type { CodeCreateOpenTarget } from "../../domain/codeTypes";

export function CodeCreateBuildingStep({
  i18n,
  onSelectCard
}: {
  i18n: I18nApi;
  onSelectCard: (card: CodeHomeCard) => void;
}) {
  return (
    <section className="code-create-flow-panel">
      <div className="code-home-toolbar">
        <nav aria-label={i18n.t("code.home.repositoryTypesAria")} className="code-home-tabs">
          <button className="active" type="button">{i18n.t("code.home.all")}</button>
          <button type="button">{i18n.t("code.home.vsCode")}</button>
          <button type="button">{i18n.t("code.home.learnMore")}</button>
        </nav>
        <label className="code-home-search">
          <span className="code-home-visually-hidden">{i18n.t("code.home.searchLabel")}</span>
          <input placeholder={i18n.t("code.home.searchPlaceholder")} type="search" />
          <Icon icon="search" />
        </label>
      </div>
      <div className="code-home-heading-row">
        <h1>{i18n.t("code.home.whatBuilding")}</h1>
      </div>
      <div className="code-home-card-grid">
        {codeHomeCards.map((card) => (
          <button className="code-home-card" key={card.id} onClick={() => onSelectCard(card)} type="button">
            <span className="code-home-card__copy">
              <strong>{i18n.t(card.titleKey)}</strong>
              <small>{i18n.t(card.descriptionKey)}</small>
            </span>
            <span className="code-home-card__art"><Icon icon={card.icon as never} /></span>
          </button>
        ))}
      </div>
      <button className="code-home-else" type="button">{i18n.t("code.home.buildingElse")}</button>
    </section>
  );
}

export function CodeCreateLanguageStep({
  i18n,
  languages,
  selectedLanguage,
  onBack,
  onCuratedExample,
  onSelectLanguage
}: {
  i18n: I18nApi;
  languages: string[];
  selectedLanguage: string;
  onBack: () => void;
  onCuratedExample: () => void;
  onSelectLanguage: (language: string) => void;
}) {
  return (
    <section className="code-create-flow-panel">
      <button className="code-create-flow-back" onClick={onBack} type="button">
        <Icon icon="arrow-left" /> {i18n.t("common.back")}
      </button>
      <h1>{i18n.t("code.home.chooseLanguage")}</h1>
      <div className="code-create-language-grid">
        {(languages.length ? languages : ["python", "java", "web"]).map((language) => (
          <button
            className={selectedLanguage === language ? "active" : ""}
            key={language}
            onClick={() => onSelectLanguage(language)}
            type="button"
          >
            <Icon icon="code" />
            <span>{language}</span>
          </button>
        ))}
      </div>
      <button className="code-home-else" onClick={onCuratedExample} type="button">
        {i18n.t("code.home.orCuratedExample")}
      </button>
    </section>
  );
}

export function CodeCreateExampleStep({
  i18n,
  templates,
  onBack,
  onNoCode,
  onSelectTemplate
}: {
  i18n: I18nApi;
  templates: FoundryCodeRepositoryTemplate[];
  onBack: () => void;
  onNoCode: () => void;
  onSelectTemplate: (template: FoundryCodeRepositoryTemplate) => void;
}) {
  return (
    <section className="code-create-flow-panel">
      <button className="code-create-flow-back" onClick={onBack} type="button">
        <Icon icon="arrow-left" /> {i18n.t("common.back")}
      </button>
      <h1>{i18n.t("code.home.orCuratedExample")}</h1>
      <div className="code-create-example-strip">
        {templates.map((template) => (
          <button key={template.templateId} onClick={() => onSelectTemplate(template)} type="button">
            <strong>{template.name}</strong>
            <p>{template.description}</p>
            <span>{template.languages.join(", ")}</span>
          </button>
        ))}
      </div>
      <button className="code-home-else" onClick={onNoCode} type="button">
        {i18n.t("code.home.orNoCode")}
      </button>
    </section>
  );
}

export function CodeCreateDetailsStep({
  creatingRepository,
  i18n,
  initialized,
  location,
  name,
  openTarget,
  onBack,
  onInitialize,
  onLocationOpen,
  onNameChange,
  onOpenTargetChange
}: {
  creatingRepository: boolean;
  i18n: I18nApi;
  initialized: boolean;
  location: string;
  name: string;
  openTarget: CodeCreateOpenTarget;
  onBack: () => void;
  onInitialize: () => void;
  onLocationOpen: () => void;
  onNameChange: (name: string) => void;
  onOpenTargetChange: (target: CodeCreateOpenTarget) => void;
}) {
  const locationSegments = location.split("/").filter(Boolean);
  const locationName = locationSegments[locationSegments.length - 1] ?? location;
  const locationParent = locationSegments.length > 1
    ? `/${locationSegments.slice(0, -1).join("/")}`
    : location;

  return (
    <section className="code-create-flow-panel code-create-details-panel">
      <button className="code-create-flow-back" onClick={onBack} type="button">
        <Icon icon="arrow-left" /> {i18n.t("common.back")}
      </button>
      <h1>{i18n.t("code.home.nameAndLocation")}</h1>
      <label className="code-create-field">
        <span>{i18n.t("code.home.repositoryName")}</span>
        <input value={name} onChange={(event) => onNameChange(event.currentTarget.value)} />
      </label>
      <label className="code-create-field">
        <span>{i18n.t("code.home.location")}</span>
        <span className="code-create-location-card">
          <span>
            <Icon icon="folder-close" />
            <span>
              <strong>{locationName}</strong>
              <small>{locationParent}</small>
            </span>
          </span>
          <Button onClick={onLocationOpen}>{i18n.t("code.home.selectLocation")}</Button>
        </span>
      </label>
      <div className="code-create-location-options">
        <p><Icon icon="clean" /> {i18n.t("code.home.vscodeUpgradeMessage")}</p>
        <label>
          <input
            checked={openTarget === "vscode"}
            name="code-create-open-target"
            type="radio"
            onChange={() => onOpenTargetChange("vscode")}
          />
          {i18n.t("code.home.openWithVSCode")}
          <Tag minimal>{i18n.t("code.home.recommended")}</Tag>
        </label>
        <label>
          <input
            checked={openTarget === "repository"}
            name="code-create-open-target"
            type="radio"
            onChange={() => onOpenTargetChange("repository")}
          />
          {i18n.t("code.home.openWithCodeRepository")}
        </label>
      </div>
      <Button
        disabled={!name.trim() || initialized}
        intent="success"
        loading={creatingRepository}
        onClick={onInitialize}
      >
        {i18n.t("code.home.initializeRepository")}
      </Button>
    </section>
  );
}
