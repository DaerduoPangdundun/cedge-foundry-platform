import { readFile, stat } from "node:fs/promises";

export type SimulationServiceApiKeySource =
  | { kind: "environment"; value: string }
  | { kind: "file"; path: string };

export function simulationServiceApiKeySource(input: {
  environmentValue?: string;
  fileValue?: string;
  environmentName: string;
  fileName: string;
}): SimulationServiceApiKeySource {
  const value = input.environmentValue?.trim();
  const path = input.fileValue?.trim();
  if (value && path) {
    throw new Error(`${input.environmentName} and ${input.fileName} are mutually exclusive`);
  }
  if (path) return { kind: "file", path };
  if (value) return { kind: "environment", value };
  throw new Error(`${input.environmentName} or ${input.fileName} is required`);
}

export async function loadSimulationServiceApiKey(source: SimulationServiceApiKeySource): Promise<string> {
  if (source.kind === "environment") return validatedApiKey(source.value);
  const metadata = await stat(source.path);
  if (!metadata.isFile() || metadata.size < 1 || metadata.size > 4_096) {
    throw new Error("simulation service API key file must be a regular file between 1 and 4096 bytes");
  }
  return validatedApiKey(await readFile(source.path, "utf8"));
}

function validatedApiKey(value: string): string {
  const token = value.trim();
  if (!token || token.length > 4_096 || /\s/u.test(token)) {
    throw new Error("simulation service API key is empty, oversized, or contains whitespace");
  }
  return token;
}
