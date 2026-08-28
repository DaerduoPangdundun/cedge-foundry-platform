import type { DeveloperApplicationRecord, PlatformSdkOperationId } from "#shared/developer-applications";
import { Button, Card, HTMLSelect, Icon, Tag } from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../i18n/context";
import { developerApplicationRid } from "../DeveloperConsoleModel";

type DocumentationLanguage = "typescript" | "python" | "java" | "curl";

export function DeveloperApplicationPlatformDocumentation({ application }: { application: DeveloperApplicationRecord }) {
  const i18n = useI18n();
  const [language, setLanguage] = useState<DocumentationLanguage>("typescript");
  const [selectedOperation, setSelectedOperation] = useState<PlatformSdkOperationId | null>(() => application.resourceSelection.platformOperations[0] ?? null);
  const operations = application.resourceSelection.platformOperations;
  return (
    <section className="developer-console-platform-docs">
      <aside>
        <header><strong>{i18n.t("developerConsole.platformDocumentation.title")}</strong></header>
        <small>{i18n.t("developerConsole.platformDocumentation.operations")}</small>
        {operations.map((operation) => <Button active={selectedOperation === operation} alignText="left" fill icon={platformOperationIcon(operation)} key={operation} minimal onClick={() => setSelectedOperation(operation)} text={operation} />)}
        {!operations.length ? <p>{i18n.t("developerConsole.platformDocumentation.noOperations")}</p> : null}
      </aside>
      <article>
        <header><div><h1>{i18n.t("developerConsole.platformDocumentation.title")}</h1><p>{i18n.t("developerConsole.platformDocumentation.description")}</p></div><HTMLSelect aria-label={i18n.t("developerConsole.startDeveloping.language")} onChange={(event) => setLanguage(event.currentTarget.value as DocumentationLanguage)} options={[{label:"TypeScript",value:"typescript"},{label:"Python",value:"python"},{label:"Java",value:"java"},{label:"cURL",value:"curl"}]} value={language} /></header>
        <Card elevation={0}>
          <h2>{i18n.t("developerConsole.platformDocumentation.authentication")}</h2>
          <p>{i18n.t("developerConsole.platformDocumentation.authenticationDescription")}</p>
          <dl><div><dt>{i18n.t("developerConsole.applicationRid")}</dt><dd><code>{developerApplicationRid(application)}</code></dd></div><div><dt>{i18n.t("developerConsole.project")}</dt><dd><code>{application.projectId}</code></dd></div></dl>
        </Card>
        <Card elevation={0}>
          <header><div><h2>{selectedOperation ?? i18n.t("developerConsole.platformDocumentation.selectOperation")}</h2>{selectedOperation ? <Tag minimal>{i18n.t("developerConsole.scoped")}</Tag> : null}</div></header>
          {selectedOperation ? <pre><code>{platformOperationExample(language, selectedOperation, application.projectId)}</code></pre> : <p>{i18n.t("developerConsole.platformDocumentation.noOperationsDescription")}</p>}
        </Card>
      </article>
    </section>
  );
}

function platformOperationIcon(operation: PlatformSdkOperationId): "cube" | "endorsed" | "function" {
  return operation.startsWith("objects.") ? "cube" : operation.startsWith("actions.") ? "endorsed" : "function";
}

function platformOperationExample(language: DocumentationLanguage, operation: PlatformSdkOperationId, projectId: string): string {
  const path = `/api/platform/${operation.replace(".", "/")}?projectId=${encodeURIComponent(projectId)}`;
  if (language === "python") return `import requests\n\nresponse = requests.get(\n    f"{FOUNDRY_URL}${path}",\n    headers={"Authorization": f"Bearer {APPLICATION_TOKEN}"},\n)\nresponse.raise_for_status()`;
  if (language === "java") return `var request = HttpRequest.newBuilder()\n    .uri(URI.create(foundryUrl + "${path}"))\n    .header("Authorization", "Bearer " + applicationToken)\n    .GET()\n    .build();\nvar response = httpClient.send(request, BodyHandlers.ofString());`;
  if (language === "curl") return `curl --request GET \\\n  --url "${path}" \\\n  --header "Authorization: Bearer $APPLICATION_TOKEN"`;
  return `const response = await platformClient.request({\n  method: "GET",\n  path: "${path}",\n});`;
}
