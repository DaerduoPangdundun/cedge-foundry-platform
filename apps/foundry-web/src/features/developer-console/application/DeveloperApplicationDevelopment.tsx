import type { DeveloperApplicationRecord } from "#shared/developer-applications";
import {
  Button,
  Callout,
  Card,
  Dialog,
  DialogBody,
  DialogFooter,
  FormGroup,
  HTMLSelect,
  Icon,
  InputGroup,
  Menu,
  MenuItem,
  Popover,
  Radio,
  Tag,
  Tooltip
} from "@blueprintjs/core";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../../i18n/context";
import {
  createDeveloperApplicationCodeRepository,
  type DeveloperApplicationOperations
} from "../developerConsoleClient";


export function DeveloperApplicationOntologySdkStart({ onSelect }: { onSelect: () => void }) {
  const i18n = useI18n();
  return (
    <section className="developer-console-ontology-sdk" aria-labelledby="developer-console-ontology-sdk-title">
      <header><h1 id="developer-console-ontology-sdk-title">{i18n.t("developerConsole.ontologySdk")}</h1><Tag minimal>{i18n.t("developerConsole.scoped")}</Tag></header>
      <Card className="developer-console-ontology-sdk__empty" elevation={0}>
        <div className="developer-console-ontology-sdk__visual" aria-hidden="true">
          <Icon icon="cube" />
          <Icon icon="data-lineage" />
          <Icon icon="function" />
        </div>
        <h2>{i18n.t("developerConsole.addOntologySdk")} <span>{i18n.t("developerConsole.optional")}</span></h2>
        <p>{i18n.t("developerConsole.addOntologySdkDescription")}</p>
        <div className="developer-console-ontology-sdk__select-row">
          <Icon icon="cube" />
          <strong>{i18n.t("developerConsole.selectOntologyPrompt")}</strong>
          <Button intent="primary" onClick={onSelect} text={i18n.t("developerConsole.selectEllipsis")} />
        </div>
      </Card>
    </section>
  );
}

export function DeveloperApplicationStartDevelopingGuide({ application, generationNotice: retainedGenerationNotice, hasVersion, initialMethod = "foundry", onGenerate, onLoadData, onRepositoryCreated, operations, projectName }: {
  application: DeveloperApplicationRecord;
  generationNotice: boolean;
  hasVersion: boolean;
  initialMethod?: "foundry" | "local" | "existing" | "generate";
  onGenerate: () => Promise<void>;
  onLoadData: () => void;
  onRepositoryCreated: () => void;
  operations: DeveloperApplicationOperations;
  projectName: string;
}) {
  const i18n = useI18n();
  const [method, setMethod] = useState(initialMethod);
  const [language, setLanguage] = useState("TypeScript");
  const [languageMenuOpen, setLanguageMenuOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [generated, setGenerated] = useState(false);
  const [generationPhase, setGenerationPhase] = useState<"idle" | "generating" | "finishing" | "generated">(
    () => retainedGenerationNotice ? "generating" : "idle"
  );
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [repositoryDialogOpen, setRepositoryDialogOpen] = useState(false);
  const [repositoryTemplate, setRepositoryTemplate] = useState("application-typescript");
  const [repositoryName, setRepositoryName] = useState(() => `${application.displayName} application`);
  const [repositoryCreating, setRepositoryCreating] = useState(false);
  const [repositoryError, setRepositoryError] = useState<string | null>(null);
  const [repositoryCreated, setRepositoryCreated] = useState<{ name: string; repoId: string } | null>(null);
  const [deployMode, setDeployMode] = useState<"production" | "upload">("production");
  const generationTimers = useRef<number[]>([]);
  const guideRef = useRef<HTMLElement | null>(null);
  const sdkReady = hasVersion || generated;
  const readyVersion = operations.versions
    .filter((version) => version.status === "ready")
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0];
  const activeClient = operations.clients.find((client) => client.status === "active") ?? operations.clients[0];
  const sdkPackage = developerRepositorySdkPackage(application.slug);
  const generationActive = generationPhase === "generating" || generationPhase === "finishing";
  const methods = [
    { id: "foundry", icon: "office", title: "developerConsole.startDeveloping.bootstrapFoundry", description: "developerConsole.startDeveloping.bootstrapFoundryDescription", tag: "developerConsole.startDeveloping.recommended", disabledReason: null },
    { id: "local", icon: "desktop", title: "developerConsole.startDeveloping.bootstrapLocal", description: "developerConsole.startDeveloping.bootstrapLocalDescription", tag: null, disabledReason: sdkReady ? null : "developerConsole.startDeveloping.localUnavailable" },
    { id: "existing", icon: "code", title: "developerConsole.startDeveloping.addExisting", description: "developerConsole.startDeveloping.addExistingDescription", tag: null, disabledReason: null },
    { id: "generate", icon: "build", title: "developerConsole.startDeveloping.generateLocally", description: "developerConsole.startDeveloping.generateLocallyDescription", tag: "developerConsole.startDeveloping.advanced", disabledReason: sdkReady ? null : "developerConsole.startDeveloping.generateUnavailable" }
  ] as const;

  useEffect(() => () => {
    generationTimers.current.forEach((timer) => window.clearTimeout(timer));
  }, []);

  async function generateFirstVersion() {
    setGenerating(true);
    setGenerationPhase("generating");
    setGenerationError(null);
    window.setTimeout(() => guideRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 180);
    try {
      await Promise.all([onGenerate(), new Promise((resolve) => window.setTimeout(resolve, 900))]);
      setGenerated(true);
      generationTimers.current.push(window.setTimeout(() => setGenerationPhase("finishing"), 12_500));
      generationTimers.current.push(window.setTimeout(() => {
        setGenerationPhase("generated");
        setLanguageMenuOpen(false);
      }, 14_000));
    } catch (reason) {
      setGenerationError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setGenerating(false);
    }
  }

  async function createRepository() {
    setRepositoryCreating(true);
    setRepositoryError(null);
    try {
      const result = await createDeveloperApplicationCodeRepository(application, {
        name: repositoryName.trim(),
        templateId: repositoryTemplate,
        projectContext: {
          projectId: application.projectId,
          name: projectName,
          portfolio: "Runtime Workspace",
          location: `/Runtime Workspace/${projectName}`,
          pathSegments: ["Runtime Workspace", projectName]
        }
      });
      setRepositoryCreated({ name: result.repository.name, repoId: result.repository.repoId });
      onRepositoryCreated();
    } catch (reason) {
      setRepositoryError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setRepositoryCreating(false);
    }
  }

  return (
    <section className="developer-console-start-guide" aria-labelledby="developer-console-start-guide-title" ref={guideRef}>
      {generationActive ? (
        <Callout className="developer-console-start-guide__generation-notice" icon="info-sign" intent="warning">
          {i18n.t("developerConsole.startDeveloping.generationNotice")}
        </Callout>
      ) : generationPhase === "generated" ? (
        <Callout className="developer-console-start-guide__generation-notice developer-console-start-guide__generation-notice--complete" icon="info-sign" intent="primary">
          <span>{i18n.t("developerConsole.startDeveloping.generationCompleteNotice")}</span>
          <Button minimal onClick={() => window.location.reload()} text={i18n.t("developerConsole.startDeveloping.reloadPage")} />
        </Callout>
      ) : null}
      {generationError ? <Callout icon="error" intent="danger" title={i18n.t("developerConsole.startDeveloping.generationFailed")}>{generationError}</Callout> : null}
      <header>
        <div><h1 id="developer-console-start-guide-title">{i18n.t("developerConsole.startDeveloping.title")}</h1><p>{i18n.t("developerConsole.startDeveloping.description")}</p></div>
        <div className="developer-console-deploy-guide__selectors">
          <Popover
            content={(
              <Menu className="developer-console-start-guide__language-menu">
                <MenuItem active={language === "TypeScript"} icon="code" onClick={() => setLanguage("TypeScript")} text="TypeScript" />
                <MenuItem active={language === "Python"} icon="console" onClick={() => setLanguage("Python")} text="Python" />
                <MenuItem active={language === "Java"} icon="code-block" onClick={() => setLanguage("Java")} text="Java" />
                {(["cURL"] as const).map((option) => (
                  <Tooltip content={i18n.t("developerConsole.startDeveloping.languageUnavailable")} hoverOpenDelay={250} key={option} placement="left">
                    <span className="developer-console-start-guide__unavailable-language" tabIndex={0}>
                      <MenuItem disabled icon="console" text={option} />
                    </span>
                  </Tooltip>
                ))}
              </Menu>
            )}
            isOpen={languageMenuOpen}
            onInteraction={setLanguageMenuOpen}
            placement="bottom-start"
          >
            <Button aria-label={i18n.t("developerConsole.startDeveloping.language")} icon="code" minimal rightIcon="caret-down" text={language} />
          </Popover>
          <HTMLSelect aria-label={i18n.t("developerConsole.startDeveloping.version")} minimal options={["2.7", "2.0"]} value="2.7" />
        </div>
      </header>
      <div className="developer-console-deploy-guide__methods">
        {methods.map((item) => {
          const button = (
            <Button
              active={method === item.id}
              alignText="left"
              className="developer-console-deploy-guide__method"
              disabled={Boolean(item.disabledReason)}
              icon={item.icon}
              onClick={() => setMethod(item.id)}
              text={<span><strong>{i18n.t(item.title)}</strong>{item.tag ? <Tag minimal>{i18n.t(item.tag)}</Tag> : null}<small>{i18n.t(item.description)}</small></span>}
            />
          );
          return item.disabledReason ? (
            <Tooltip content={i18n.t(item.disabledReason)} hoverOpenDelay={250} key={item.id} placement="top">
              <span
                aria-label={`${i18n.t(item.title)}. ${i18n.t(item.disabledReason)}`}
                className="developer-console-start-guide__disabled-method"
                tabIndex={0}
              >
                {button}
              </span>
            </Tooltip>
          ) : <span className="developer-console-start-guide__method" key={item.id}>{button}</span>;
        })}
      </div>
      {method === "foundry" ? (
        <section className="developer-console-start-guide__foundry">
          <h2>{i18n.t("developerConsole.startDeveloping.bootstrapFoundry")}</h2>
          <div>
            <Card><Icon icon="git-repo" /><strong>{i18n.t("developerConsole.startDeveloping.codeRepositories")}</strong><small>{i18n.t("developerConsole.startDeveloping.codeRepositoriesDescription")}</small></Card>
            <Card><Icon icon="application" /><strong>{i18n.t("developerConsole.startDeveloping.workspaces")}</strong><small>{i18n.t("developerConsole.startDeveloping.workspacesDescription")}</small></Card>
          </div>
          <p>{i18n.t("developerConsole.startDeveloping.foundryDescription")}</p>
          <ul>
            <li><strong>{i18n.t("developerConsole.startDeveloping.infrastructure")}</strong> — {i18n.t("developerConsole.startDeveloping.infrastructureDescription")}</li>
            <li><strong>{i18n.t("developerConsole.startDeveloping.compatibility")}</strong> — {i18n.t("developerConsole.startDeveloping.compatibilityDescription")}</li>
            <li><strong>{i18n.t("developerConsole.startDeveloping.versionControl")}</strong> — {i18n.t("developerConsole.startDeveloping.versionControlDescription")}</li>
            <li><strong>{i18n.t("developerConsole.startDeveloping.easyDeployment")}</strong> — {i18n.t("developerConsole.startDeveloping.easyDeploymentDescription")}</li>
          </ul>
          {sdkReady ? <Button className="developer-console-start-guide__create-repository" icon="plus" intent="success" loading={generationPhase === "finishing"} onClick={() => setRepositoryDialogOpen(true)} text={i18n.t("developerConsole.startDeveloping.createCodeRepository")} /> : null}
        </section>
      ) : null}
      {!sdkReady ? (
        <section className="developer-console-start-guide__generate">
          <p>{i18n.t("developerConsole.startDeveloping.generatePrompt")}</p>
          <Card className="developer-console-start-guide__empty" elevation={0}>
            <Icon icon="cube" size={34} />
            <h2>{i18n.t("developerConsole.startDeveloping.noSdk")}</h2>
            <p>{i18n.t(generating ? "developerConsole.startDeveloping.generatingDescription" : "developerConsole.startDeveloping.noSdkDescription")}</p>
            <Button className="developer-console-start-guide__generate-button" loading={generating} onClick={() => void generateFirstVersion()} text={i18n.t("developerConsole.startDeveloping.generateFirstVersion")} />
          </Card>
        </section>
      ) : null}
      <footer className="developer-console-start-guide__footer">
        <Button onClick={onLoadData} rightIcon="arrow-right" text={i18n.t("developerConsole.startDeveloping.nextLoadData")} />
      </footer>
      <Dialog
        className="developer-console-repository-dialog"
        isOpen={repositoryDialogOpen}
        onClose={() => setRepositoryDialogOpen(false)}
        title={i18n.t("developerConsole.repositoryDialog.title")}
      >
        <DialogBody>
          {repositoryError ? <Callout icon="error" intent="danger" title={i18n.t("developerConsole.repositoryDialog.createFailed")}>{repositoryError}</Callout> : null}
          {repositoryCreated ? <Callout icon="tick-circle" intent="success" title={i18n.t("developerConsole.repositoryDialog.created")}>{repositoryCreated.name} · {repositoryCreated.repoId}</Callout> : null}
          <FormGroup label={i18n.t("developerConsole.repositoryDialog.name")}>
            <InputGroup disabled={Boolean(repositoryCreated)} onChange={(event) => setRepositoryName(event.currentTarget.value)} value={repositoryName} />
          </FormGroup>
          <FormGroup label={i18n.t("developerConsole.repositoryDialog.template")}>
            <HTMLSelect
              aria-label={i18n.t("developerConsole.repositoryDialog.template")}
              fill
              onChange={(event) => setRepositoryTemplate(event.currentTarget.value)}
              options={[{ label: "React + TypeScript", value: "application-typescript" }]}
              disabled={Boolean(repositoryCreated)}
              value={repositoryTemplate}
            />
          </FormGroup>
          <section className="developer-console-repository-dialog__field">
            <h3>{i18n.t("developerConsole.repositoryDialog.sdkPackage")}</h3>
            <p>{i18n.t("developerConsole.repositoryDialog.sdkPackageDescription")}</p>
            <div className="developer-console-repository-dialog__value"><Icon icon="code" /><code>{sdkPackage}</code><span>{readyVersion?.semver ?? "0.1.0"}</span></div>
          </section>
          <section className="developer-console-repository-dialog__field">
            <h3>{i18n.t("developerConsole.repositoryDialog.clientId")}</h3>
            <p>{i18n.t("developerConsole.repositoryDialog.clientIdDescription")}</p>
            <div className="developer-console-repository-dialog__value"><code>{activeClient?.clientId ?? i18n.t("developerConsole.notAvailable")}</code><Tag minimal>{i18n.t("developerConsole.repositoryDialog.publicClient")}</Tag></div>
          </section>
          <section className="developer-console-repository-dialog__field">
            <h3>{i18n.t("developerConsole.repositoryDialog.subdomain")}</h3>
            <div className="developer-console-repository-dialog__value developer-console-repository-dialog__value--empty"><em>{i18n.t("developerConsole.repositoryDialog.subdomainEmpty")}</em></div>
            <p>{i18n.t("developerConsole.repositoryDialog.subdomainDescription")}</p>
          </section>
          <section className="developer-console-repository-dialog__field">
            <h3>{i18n.t("developerConsole.repositoryDialog.cicd")}</h3>
            <p>{i18n.t("developerConsole.repositoryDialog.cicdDescription")}</p>
            <div className="developer-console-repository-dialog__radios" role="radiogroup" aria-label={i18n.t("developerConsole.repositoryDialog.cicd")}>
              <Radio checked={deployMode === "production"} label={i18n.t("developerConsole.repositoryDialog.deployProduction")} onChange={() => setDeployMode("production")} />
              <Radio checked={deployMode === "upload"} label={i18n.t("developerConsole.repositoryDialog.uploadOnly")} onChange={() => setDeployMode("upload")} />
            </div>
            <p>{i18n.t("developerConsole.repositoryDialog.cicdHelp")}</p>
          </section>
        </DialogBody>
        <DialogFooter actions={repositoryCreated
          ? <Button intent="primary" onClick={() => setRepositoryDialogOpen(false)} text={i18n.t("common.close")} />
          : <Button disabled={!repositoryName.trim()} intent="primary" loading={repositoryCreating} onClick={() => void createRepository()} text={i18n.t("developerConsole.repositoryDialog.create")} />} />
      </Dialog>
    </section>
  );
}

export function developerRepositorySdkPackage(slug: string): string {
  return `@${slug}/sdk`;
}
