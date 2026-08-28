import { Button, Callout, HTMLSelect, Tag } from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../i18n/context";

export function DeveloperApplicationDeployGuide() {
  const i18n = useI18n();
  const [method, setMethod] = useState("workspace");
  const methods = [
    { id: "workspace", icon: "lightning", title: "developerConsole.deploy.workspace", description: "developerConsole.deploy.workspaceDescription", tag: "developerConsole.deploy.foundryHosting" },
    { id: "terminal", icon: "console", title: "developerConsole.deploy.terminal", description: "developerConsole.deploy.terminalDescription", tag: "developerConsole.deploy.foundryHosting" },
    { id: "upload", icon: "upload", title: "developerConsole.deploy.upload", description: "developerConsole.deploy.uploadDescription", tag: "developerConsole.deploy.foundryHosting" },
    { id: "external", icon: "cloud", title: "developerConsole.deploy.external", description: "developerConsole.deploy.externalDescription", tag: "developerConsole.deploy.externalTag" }
  ] as const;
  return (
    <section className="developer-console-deploy-guide" aria-labelledby="developer-console-deploy-guide-title">
      <header>
        <div><h1 id="developer-console-deploy-guide-title">{i18n.t("developerConsole.deploy.title")}</h1><p>{i18n.t("developerConsole.deploy.description")}</p></div>
        <div className="developer-console-deploy-guide__selectors">
          <HTMLSelect aria-label={i18n.t("developerConsole.deploy.language")} minimal options={["TypeScript", "Python"]} value="TypeScript" />
          <HTMLSelect aria-label={i18n.t("developerConsole.deploy.version")} minimal options={["2.0", "1.0"]} value="2.0" />
        </div>
      </header>
      <div className="developer-console-deploy-guide__methods">
        {methods.map((item) => (
          <Button
            active={method === item.id}
            alignText="left"
            className="developer-console-deploy-guide__method"
            fill
            icon={item.icon}
            key={item.id}
            onClick={() => setMethod(item.id)}
            text={<span><strong>{i18n.t(item.title)}</strong><Tag minimal>{i18n.t(item.tag)}</Tag><small>{i18n.t(item.description)}</small></span>}
          />
        ))}
      </div>
      <section className="developer-console-deploy-guide__prerequisites">
        <h2>{i18n.t("developerConsole.deploy.prerequisites")}</h2>
        <h3>1. {i18n.t("developerConsole.deploy.createRepository")}</h3>
        <p>{i18n.t("developerConsole.deploy.createRepositoryDescription")}</p>
      </section>
      <section className="developer-console-deploy-guide__instructions">
        <h2>{i18n.t("developerConsole.deploy.workspace")}</h2>
        <p>{i18n.t("developerConsole.deploy.instructions")}</p>
        <pre aria-label={i18n.t("developerConsole.deploy.terminalCommands")}><code>git tag 0.1.0 -m &quot;0.1.0&quot;{"\n"}git push origin tag 0.1.0</code></pre>
        <Callout icon="lightbulb" intent="primary">{i18n.t("developerConsole.deploy.domainHint")}</Callout>
      </section>
    </section>
  );
}

export function isWebsiteSubdomainValid(value: string): boolean {
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(value.trim().toLowerCase());
}
