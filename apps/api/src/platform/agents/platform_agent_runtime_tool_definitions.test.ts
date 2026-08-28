import assert from "node:assert/strict";
import { it } from "node:test";
import type { RegisteredToolDescriptor } from "#shared";
import type { PlatformToolService } from "../../core/runtime/platform_runtime_services.js";
import { toolDefinitionsForBindings } from "./platform_agent_runtime_tool_definitions.js";

it("publishes governed connection aliases to the model without exposing physical dataset ids", () => {
  const descriptor: RegisteredToolDescriptor = {
    name: "agent.query_connection_records",
    description: "Read governed connection records.",
    permission: "read",
    category: "data",
    toolboxId: "agent-studio",
    inputSchema: {
      type: "object",
      properties: { connectionId: { type: "string" }, query: { type: "string" } }
    },
    outputHint: "Governed records."
  };
  const tools = { describe: (name: string) => name === descriptor.name ? descriptor : null } as PlatformToolService;
  const { definitions } = toolDefinitionsForBindings([{
    toolName: descriptor.name,
    config: {
      defaultConnectionId: "mailbox",
      connections: [{
        id: "mailbox",
        label: "Parent mail",
        sourceId: "secret-mail-source",
        targetDatasetId: "secret-mail-dataset"
      }, {
        id: "applications",
        label: "Admissions applications",
        sourceId: "secret-app-source",
        targetDatasetId: "secret-app-dataset"
      }]
    }
  }], tools);
  const description = definitions[0]?.function.description ?? "";

  assert.match(description, /mailbox \(Parent mail\)/u);
  assert.match(description, /applications \(Admissions applications\)/u);
  assert.doesNotMatch(description, /secret-(?:mail|app)-(?:source|dataset)/u);
});
