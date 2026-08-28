import assert from "node:assert/strict";
import test from "node:test";
import { platformLogicFunctionInterfaces } from "./platform_logic_function_interfaces.js";

test("publishes the versioned Function interface contracts", () => {
  const interfaces = platformLogicFunctionInterfaces();
  assert.equal(interfaces.length, 2);
  assert.deepEqual(interfaces[0], {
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
  });
  assert.deepEqual(interfaces[1], {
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
  });
});
