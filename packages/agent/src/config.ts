export type ProviderKind =
  | "openai"
  | "openai_compatible"
  | "openai_mimo"
  | "azure_openai"
  | "anthropic"
  | "google"
  | "local";

export interface ProviderConfig {
  name: string;
  provider: ProviderKind;
  model: string;
  apiBase: string;
  apiKey: string;
  authMode?: "api_key" | "api_key_header" | "none";
  apiVersion?: string;
  temperature: number;
  maxTokens: number;
  timeoutMs: number;
  maxRetries: number;
  trustEnv: boolean;
  thinkingMode?: "enabled" | "disabled";
  chatTemplateThinkingControl?: boolean;
  /** In-process authority supplied by the hosting service; JSON configuration cannot provide this hook. */
  authorizeRequest?: () => Promise<void>;
}

export interface AgentConfig {
  provider: ProviderConfig;
}

export function loadAgentConfig(): AgentConfig {
  return {
    provider: {
      name: "unconfigured",
      provider: "openai_compatible",
      model: "",
      apiBase: "",
      apiKey: "",
      authMode: "api_key",
      temperature: 0.7,
      maxTokens: 30_000,
      timeoutMs: 60_000,
      maxRetries: 3,
      trustEnv: false
    }
  };
}
