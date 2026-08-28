import type { ReactNode } from "react";

type AgentRunAnswerBlock =
  | { kind: "code"; code: string; language?: string }
  | { kind: "heading"; level: number; text: string }
  | { kind: "list"; items: string[]; ordered: boolean }
  | { kind: "paragraph"; lines: string[] }
  | { kind: "quote"; lines: string[] }
  | { kind: "rule" }
  | { kind: "table"; headers: string[]; rows: string[][] };

function isTableSeparator(line: string): boolean {
  const cells = splitTableRow(line);
  return cells.length > 1 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim();
  if (!trimmed.includes("|")) return [];
  const withoutEdgePipes = trimmed.replace(/^\|/, "").replace(/\|$/, "");
  return withoutEdgePipes.split("|").map((cell) => cell.trim());
}

function isTableStart(lines: string[], index: number): boolean {
  return Boolean(
    lines[index]?.includes("|") &&
    lines[index + 1]?.includes("|") &&
    isTableSeparator(lines[index + 1]),
  );
}

function parseAgentRunAnswer(content: string): AgentRunAnswerBlock[] {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: AgentRunAnswerBlock[] = [];
  let index = 0;

  const isBlockStart = (line: string, lineIndex: number) =>
    /^```/.test(line.trim()) ||
    /^#{1,4}\s+/.test(line) ||
    /^>\s?/.test(line) ||
    /^(\s*)([-*])\s+/.test(line) ||
    /^(\s*)\d+[.)]\s+/.test(line) ||
    /^(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line.trim()) ||
    isTableStart(lines, lineIndex);

  while (index < lines.length) {
    const line = lines[index] ?? "";
    if (!line.trim()) {
      index += 1;
      continue;
    }

    const fence = line.trim().match(/^```(\w+)?/);
    if (fence) {
      const language = fence[1];
      const codeLines: string[] = [];
      index += 1;
      while (index < lines.length && !/^```/.test(lines[index]?.trim() ?? "")) {
        codeLines.push(lines[index] ?? "");
        index += 1;
      }
      if (index < lines.length) index += 1;
      blocks.push({ kind: "code", code: codeLines.join("\n"), language });
      continue;
    }

    const heading = line.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      blocks.push({
        kind: "heading",
        level: heading[1].length,
        text: heading[2].trim(),
      });
      index += 1;
      continue;
    }

    if (/^(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line.trim())) {
      blocks.push({ kind: "rule" });
      index += 1;
      continue;
    }

    if (isTableStart(lines, index)) {
      const headers = splitTableRow(lines[index] ?? "");
      const rows: string[][] = [];
      index += 2;
      while (index < lines.length) {
        const row = lines[index] ?? "";
        if (!row.trim() || !row.includes("|")) break;
        rows.push(splitTableRow(row));
        index += 1;
      }
      blocks.push({ kind: "table", headers, rows });
      continue;
    }

    if (/^>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (index < lines.length && /^>\s?/.test(lines[index] ?? "")) {
        quoteLines.push((lines[index] ?? "").replace(/^>\s?/, ""));
        index += 1;
      }
      blocks.push({ kind: "quote", lines: quoteLines });
      continue;
    }

    const listMatch = line.match(/^(\s*)([-*]|\d+[.)])\s+(.+)$/);
    if (listMatch) {
      const ordered = /\d/.test(listMatch[2]);
      const items: string[] = [];
      while (index < lines.length) {
        const itemMatch = (lines[index] ?? "").match(
          /^(\s*)([-*]|\d+[.)])\s+(.+)$/,
        );
        if (!itemMatch || /\d/.test(itemMatch[2]) !== ordered) break;
        items.push(itemMatch[3].trim());
        index += 1;
      }
      blocks.push({ kind: "list", items, ordered });
      continue;
    }

    const paragraphLines: string[] = [];
    while (index < lines.length) {
      const paragraphLine = lines[index] ?? "";
      if (!paragraphLine.trim()) break;
      if (paragraphLines.length && isBlockStart(paragraphLine, index)) break;
      paragraphLines.push(paragraphLine);
      index += 1;
    }
    blocks.push({ kind: "paragraph", lines: paragraphLines });
  }

  return blocks;
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return parts.filter(Boolean).map((part, index) => {
    const key = `${keyPrefix}-${index}`;
    if (part.startsWith("`") && part.endsWith("`")) {
      return <code key={key}>{part.slice(1, -1)}</code>;
    }
    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={key}>{part.slice(2, -2)}</strong>;
    }
    return <span key={key}>{part}</span>;
  });
}

function renderLines(lines: string[], keyPrefix: string) {
  return lines.map((line, index) => (
    <span key={`${keyPrefix}-line-${index}`}>
      {renderInline(line, `${keyPrefix}-inline-${index}`)}
      {index < lines.length - 1 ? <br /> : null}
    </span>
  ));
}

function codeBlockIsVegaSpec(code: string): boolean {
  const trimmed = code.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return false;
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    const schema = typeof parsed.$schema === "string" ? parsed.$schema : "";
    return /vega(?:-lite)?/iu.test(schema) || Boolean(parsed.mark && parsed.encoding && parsed.data);
  } catch {
    return false;
  }
}

export function AgentRunAnswer({
  className,
  content,
  error = false,
  hideVegaSpecs = false,
  pending = false,
}: {
  className?: string;
  content: string;
  error?: boolean;
  hideVegaSpecs?: boolean;
  pending?: boolean;
}) {
  const blocks = parseAgentRunAnswer(content).filter((block) =>
    !(hideVegaSpecs && block.kind === "code" && codeBlockIsVegaSpec(block.code)),
  );

  return (
    <div
      className={[
        "agent-studio-editor__final-answer",
        className,
        pending ? "pending" : "",
        error ? "error" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {blocks.map((block, index) => {
        const key = `answer-block-${index}`;
        if (block.kind === "heading") {
          const HeadingTag = block.level <= 2 ? "h3" : "h4";
          return (
            <HeadingTag key={key}>{renderInline(block.text, key)}</HeadingTag>
          );
        }
        if (block.kind === "table") {
          return (
            <div className="agent-studio-editor__answer-table-wrap" key={key}>
              <table className="agent-studio-editor__answer-table">
                <thead>
                  <tr>
                    {block.headers.map((header, headerIndex) => (
                      <th key={`${key}-header-${headerIndex}`}>
                        {renderInline(header, `${key}-header-${headerIndex}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((row, rowIndex) => (
                    <tr key={`${key}-row-${rowIndex}`}>
                      {block.headers.map((_, cellIndex) => (
                        <td key={`${key}-cell-${rowIndex}-${cellIndex}`}>
                          {renderInline(
                            row[cellIndex] ?? "",
                            `${key}-cell-${rowIndex}-${cellIndex}`,
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        if (block.kind === "list") {
          const ListTag = block.ordered ? "ol" : "ul";
          return (
            <ListTag key={key}>
              {block.items.map((item, itemIndex) => (
                <li key={`${key}-item-${itemIndex}`}>
                  {renderInline(item, `${key}-item-${itemIndex}`)}
                </li>
              ))}
            </ListTag>
          );
        }
        if (block.kind === "quote") {
          return (
            <blockquote key={key}>{renderLines(block.lines, key)}</blockquote>
          );
        }
        if (block.kind === "code") {
          return (
            <pre className="agent-studio-editor__answer-code" key={key}>
              <code data-language={block.language}>{block.code}</code>
            </pre>
          );
        }
        if (block.kind === "rule") {
          return <hr key={key} />;
        }
        return <p key={key}>{renderLines(block.lines, key)}</p>;
      })}
    </div>
  );
}
