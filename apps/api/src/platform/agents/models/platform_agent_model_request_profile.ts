import type {ChatMessage,LlmToolDefinition} from "#agent";
import {estimatePlatformAgentTextTokens} from "../context/platform_agent_conversation_compaction.js";

/** Counts only; never retains prompt contents, credentials, media URLs or blobs. */
export function profileAgentModelRequest(messages:ChatMessage[],definitions:LlmToolDefinition[],toolChoice:"auto"|"none",responseFormat?:unknown){
  const textCharacters={system:0,user:0,assistant:0,tool:0};
  let toolCallArgumentCharacters=0,reasoningCharacters=0,mediaParts=0,duplicateMessageCharacters=0;
  const seen=new Set<string>();let estimatedTextTokens=0;
  for(const message of messages){
    const text=message.contentParts?.length?message.contentParts.filter(part=>part.type==="text").map(part=>part.type==="text"?part.text:"").join("\n"):message.content;
    textCharacters[message.role]+=text.length;estimatedTextTokens+=8+estimatePlatformAgentTextTokens(text);
    reasoningCharacters+=(message.reasoningContent??"").length;
    estimatedTextTokens+=estimatePlatformAgentTextTokens(message.reasoningContent??"");
    mediaParts+=(message.contentParts??[]).filter(part=>part.type!=="text").length;
    for(const call of message.tool_calls??[]){toolCallArgumentCharacters+=call.function.arguments.length;estimatedTextTokens+=estimatePlatformAgentTextTokens(call.function.arguments);}
    const key=message.role+"\0"+text;
    if(text&&seen.has(key))duplicateMessageCharacters+=text.length;seen.add(key);
  }
  const tools=toolChoice==="none"?[]:definitions;
  const toolDefinitionCharacters=tools.length?JSON.stringify(tools).length:0;
  const responseFormatCharacters=responseFormat?JSON.stringify(responseFormat).length:0;
  estimatedTextTokens+=tools.length?estimatePlatformAgentTextTokens(JSON.stringify(tools)):0;
  estimatedTextTokens+=responseFormat?estimatePlatformAgentTextTokens(JSON.stringify(responseFormat)):0;
  return {measurement:"canonical_text_characters_and_utf8_estimate",messageCount:messages.length,textCharacters,
    toolCount:tools.length,toolDefinitionCharacters,toolCallArgumentCharacters,responseFormatCharacters,reasoningCharacters,
    duplicateMessageCharacters,mediaParts,estimatedTextTokens,mediaTokensEstimated:false};
}
