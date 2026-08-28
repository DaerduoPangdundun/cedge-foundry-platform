import type {
  PermissionLevel,
  RegisteredToolDescriptor,
  ToolCallRecord,
  ToolboxDescriptor,
  ToolboxId
} from "#shared";

export interface AgentToolDefinition<TInput, TResult> extends RegisteredToolDescriptor {
  execute(input: TInput): TResult | Promise<TResult>;
}

export type AgentToolResultSummarizer = (result: unknown) => string;

export type AgentToolboxDefinition = Pick<ToolboxDescriptor, "id" | "title" | "summary" | "keywords">;

export interface AgentToolRegistryConfig {
  toolboxDefinitions?: Partial<Record<ToolboxId, AgentToolboxDefinition>>;
  toolboxOrder?: ToolboxId[];
  summarizeResult?: AgentToolResultSummarizer;
}

export class UnknownToolError extends Error {
  constructor(name: string) {
    super(`Unknown tool: ${name}`);
    this.name = "UnknownToolError";
  }
}

export class AgentToolRegistry {
  private tools = new Map<string, AgentToolDefinition<unknown, unknown>>();

  constructor(private readonly config: AgentToolRegistryConfig = {}) {}

  register<TInput, TResult>(tool: AgentToolDefinition<TInput, TResult>): void {
    this.tools.set(tool.name, tool as AgentToolDefinition<unknown, unknown>);
  }

  list(): RegisteredToolDescriptor[] {
    return Array.from(this.tools.values()).map((tool) => this.describe(tool));
  }

  listToolboxes(): ToolboxDescriptor[] {
    const descriptors = this.list();
    const order = this.config.toolboxOrder ?? Array.from(new Set(descriptors.map((tool) => tool.toolboxId)));
    return order.map((id) => {
      const tools = descriptors.filter((tool) => tool.toolboxId === id);
      if (!tools.length) return null;
      const definition = this.config.toolboxDefinitions?.[id] ?? {
        id,
        title: id,
        summary: "",
        keywords: []
      };
      const categories = Array.from(new Set(tools.map((tool) => tool.category)));
      const permission: PermissionLevel = tools.some((tool) => tool.permission === "write") ? "write" : "read";
      return {
        ...definition,
        permission,
        categories,
        toolCount: tools.length,
        toolNames: tools.map((tool) => tool.name)
      };
    }).filter((item): item is ToolboxDescriptor => Boolean(item));
  }

  listByToolbox(id: ToolboxId): RegisteredToolDescriptor[] {
    return this.list().filter((tool) => tool.toolboxId === id);
  }

  describeByName(name: string): RegisteredToolDescriptor | null {
    const tool = this.tools.get(name);
    return tool ? this.describe(tool) : null;
  }

  async run<TResult = unknown>(
    name: string,
    input: unknown = {}
  ): Promise<{ result: TResult; call: ToolCallRecord; tool: RegisteredToolDescriptor }> {
    const tool = this.tools.get(name);
    if (!tool) throw new UnknownToolError(name);
    const result = await tool.execute(input);
    return {
      result: result as TResult,
      tool: this.describe(tool),
      call: {
        name: tool.name,
        permission: tool.permission,
        input,
        resultSummary: (this.config.summarizeResult ?? defaultSummarizeResult)(result)
      }
    };
  }

  private describe(tool: AgentToolDefinition<unknown, unknown>): RegisteredToolDescriptor {
    return {
      name: tool.name,
      description: tool.description,
      permission: tool.permission,
      category: tool.category,
      toolboxId: tool.toolboxId,
      inputSchema: tool.inputSchema,
      outputHint: tool.outputHint
    };
  }
}

function defaultSummarizeResult(result: unknown): string {
  if (Array.isArray(result)) return `${result.length} rows`;
  if (result && typeof result === "object") return `${Object.keys(result).length} fields`;
  return String(result);
}
