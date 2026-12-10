import type { DeveloperApplicationRecord } from "#shared/developer-applications";
import { Button, Callout, Card } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import { platformMcpEndpoint } from "../../../shared/platform-mcp";
import { PlatformMcpTools } from "./PlatformMcpTools";
import { copyToClipboard } from "../DeveloperConsoleModel";

export function DeveloperApplicationMcp({ application }: { application: DeveloperApplicationRecord }) {
  const i18n = useI18n();
  const serverUrl = platformMcpEndpoint(typeof window === "undefined" ? "http://localhost" : window.location.origin, application.projectId);
  const clientConfig = JSON.stringify({ mcpServers: { [application.slug]: { url: serverUrl, transport: "streamable-http" } } }, null, 2);

  return (
    <section className="developer-console-mcp">
      <header><div><h1>{i18n.t("developerConsole.mcp.title")}</h1><p>{i18n.t("developerConsole.mcp.description")}</p></div></header>
      <Card className="developer-console-mcp__endpoint" elevation={0}>
        <h2>{i18n.t("developerConsole.mcp.endpoint")}</h2>
        <div><code>{serverUrl}</code><Button icon="clipboard" minimal onClick={() => void copyToClipboard(serverUrl)} text={i18n.t("common.copy")} /></div>
        <Callout icon="lock" intent="primary">{i18n.t("developerConsole.mcp.authDescription")}</Callout>
      </Card>
      <Card className="developer-console-mcp__config" elevation={0}>
        <header><h2>{i18n.t("developerConsole.mcp.clientConfig")}</h2><Button icon="clipboard" minimal onClick={() => void copyToClipboard(clientConfig)} text={i18n.t("common.copy")} /></header>
        <pre><code>{clientConfig}</code></pre>
      </Card>
      <PlatformMcpTools projectId={application.projectId} identityScope={JSON.stringify([application.applicationId, application.revision])} />
    </section>
  );
}
