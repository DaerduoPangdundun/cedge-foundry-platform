export interface SeparatedLeadingReasoning {
  content: string;
  reasoningContent?: string;
  incompleteReasoningBlock: boolean;
}

/** Separate only protocol blocks at the start of a model reply, never embedded examples. */
export function separateLeadingReasoning(
  content: string,
  reasoningContent?: string
): SeparatedLeadingReasoning {
  const opening = /^\s*(<think>|<thinking>|\[think\]|\[thinking\])/iu;
  // Some compatible servers mix a bracket opener with an XML closer.
  const closing = /<\/think>|<\/thinking>|\[\/think\]|\[\/thinking\]/iu;
  const extracted: string[] = [];
  let remaining = content;
  let incompleteReasoningBlock = false;
  for (;;) {
    const start = opening.exec(remaining);
    if (!start) break;
    const afterOpening = remaining.slice(start[0].length);
    // A leading Markdown link/definition is user-visible content, not a protocol opener.
    if (start[1]?.startsWith("[") && /^[ \t]*(?:\(|\[|:)/u.test(afterOpening)) break;
    const end = closing.exec(afterOpening);
    if (!end) {
      extracted.push(afterOpening);
      remaining = "";
      incompleteReasoningBlock = true;
      break;
    }
    extracted.push(afterOpening.slice(0, end.index));
    // Preserve the final body exactly, including its own whitespace.
    remaining = afterOpening.slice(end.index + end[0].length);
  }
  const parts = [reasoningContent, ...extracted].filter((part): part is string =>
    typeof part === "string" && part.length > 0);
  return {
    content: remaining,
    ...(parts.length ? { reasoningContent: parts.join("\n\n") } : {}),
    incompleteReasoningBlock
  };
}
