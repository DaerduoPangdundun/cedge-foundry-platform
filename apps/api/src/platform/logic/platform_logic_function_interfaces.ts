import type { LogicFunctionInterfaceDefinition } from "#shared/logic";

const CHAT_COMPLETION_INTERFACE: LogicFunctionInterfaceDefinition = {
  id: "platform.chat-completion",
  rid: "ri.function-interface.platform.chat-completion",
  apiName: "ChatCompletion",
  version: "1.0.0",
  title: { default: "Chat completion" },
  description: {
    default: "Generate a contextually relevant response from multi-turn chat messages."
  },
  decorator: "ChatCompletion",
  contractPackage: "@palantir/languagemodelservice/contracts",
  apiPackage: "@palantir/languagemodelservice/api",
  inputs: [
    {
      id: "messages",
      type: "FunctionsGenericChatCompletionRequestMessages",
      required: true
    },
    {
      id: "params",
      type: "GenericCompletionParams",
      required: true
    }
  ],
  output: {
    id: "response",
    type: "FunctionsGenericChatCompletionResponse",
    required: true
  },
  errors: [],
  valueTypeDependencies: []
};

const AGENTS_CONTEXT_RETRIEVAL_INTERFACE: LogicFunctionInterfaceDefinition = {
  id: "platform.aip-agents-context-retrieval",
  rid: "ri.function-interface.platform.aip-agents-context-retrieval",
  apiName: "AipAgentsContextRetrieval",
  version: "1.0.0",
  title: { default: "AIP Agents context retrieval" },
  description: {
    default: "Return governed retrieval context before each new Agent Studio message."
  },
  decorator: "AipAgentsContextRetrieval",
  contractPackage: "@palantir/aip-agents/contracts",
  apiPackage: "@palantir/aip-agents/api",
  inputs: [{
    id: "messages",
    type: "AipAgentsContextRetrievalMessages",
    required: true
  }],
  output: {
    id: "retrievedPrompt",
    type: "string",
    required: true
  },
  errors: [],
  valueTypeDependencies: []
};

export function platformLogicFunctionInterfaces(): LogicFunctionInterfaceDefinition[] {
  return [CHAT_COMPLETION_INTERFACE, AGENTS_CONTEXT_RETRIEVAL_INTERFACE].map((definition) => ({
    ...definition,
    title: definition.title,
    description: definition.description,
    inputs: definition.inputs.map((input) => ({ ...input })),
    output: { ...definition.output },
    errors: definition.errors.map((error) => ({ ...error })),
    valueTypeDependencies: definition.valueTypeDependencies.map((dependency) => ({ ...dependency }))
  }));
}
