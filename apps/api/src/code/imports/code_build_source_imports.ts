import type { CodeBuildResourceImports, CodeBuildSourceImports, CodeDiagnostic } from "#shared/code";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";

const API_NAME = /^[a-z][A-Za-z0-9]{0,127}$/;
const WEBHOOK_API_NAME = /^[A-Za-z_$][A-Za-z0-9_$]{0,127}$/;

export function resolveCodeBuildSourceImports(
  imports?: CodeBuildResourceImports,
  registry?: DataConnectionRegistryResponse
): { imports?: CodeBuildSourceImports; diagnostics: CodeDiagnostic[] } {
  const requested = imports?.sources ?? [];
  if (!requested.length) return { diagnostics: [] };
  if (!registry) return failure("Data Connection registry is required to import sources.");
  const diagnostics: CodeDiagnostic[] = [];
  const apiNames = new Set<string>();
  const sources = requested.flatMap((item) => {
    const source = registry.sources.find((candidate) =>
      candidate.rid === item.rid || candidate.id === item.rid
    );
    if (!source) {
      diagnostics.push(error(`Imported source ${item.rid} was not found in the tenant Data Connection registry.`));
      return [];
    }
    const codeImport = source.codeImport;
    if (
      source.status !== "ready"
      || !source.capabilities.includes("use_in_code")
      || !codeImport?.allowImport
      || !codeImport.enableExports
    ) {
      diagnostics.push(error(`Imported source ${item.rid} is not enabled for exports and Code Repository imports.`));
      return [];
    }
    if (!codeImport.certificateChainConfigured) {
      diagnostics.push(error(`Imported source ${item.rid} does not have a complete certificate chain.`));
      return [];
    }
    if (!source.endpoint || !/^https:\/\//i.test(source.endpoint)) {
      diagnostics.push(error(`Imported source ${item.rid} must expose an HTTPS endpoint.`));
      return [];
    }
    if (!API_NAME.test(codeImport.apiName)) {
      diagnostics.push(error(`Imported source ${item.rid} has an invalid Code API name.`));
      return [];
    }
    if (apiNames.has(codeImport.apiName)) {
      diagnostics.push(error(`Imported source API name ${codeImport.apiName} is not unique.`));
      return [];
    }
    apiNames.add(codeImport.apiName);
    const webhooks = registry.webhooks
      .filter((webhook) =>
        webhook.sourceId === source.id
        && webhook.direction === "outbound"
        && webhook.status === "ready"
        && Boolean(webhook.execution)
      )
      .map((webhook) => ({ id: webhook.id, apiName: webhook.name }));
    const invalidWebhook = webhooks.find((webhook) => !WEBHOOK_API_NAME.test(webhook.apiName));
    if (invalidWebhook) {
      diagnostics.push(error(
        `Imported source ${item.rid} webhook ${invalidWebhook.id} has an invalid Code API name.`
      ));
      return [];
    }
    if (new Set(webhooks.map((webhook) => webhook.apiName)).size !== webhooks.length) {
      diagnostics.push(error(`Imported source ${item.rid} has duplicate webhook Code API names.`));
      return [];
    }
    return [{
      rid: item.rid,
      sourceId: source.id,
      apiName: codeImport.apiName,
      endpoint: source.endpoint,
      authMode: source.authMode,
      secretNames: [...new Set(codeImport.secretNames ?? [])].sort(),
      webhooks
    }];
  });
  return diagnostics.length
    ? { diagnostics }
    : { imports: { formatVersion: 1, sources }, diagnostics };
}

function failure(message: string): { diagnostics: CodeDiagnostic[] } {
  return { diagnostics: [error(message)] };
}

function error(message: string): CodeDiagnostic {
  return { severity: "error", path: "resources.json", message };
}
