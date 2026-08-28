import {
  parseOntologySqlFunctionSource,
  type OntologySqlFunctionSource
} from "#shared";
import type { SqlStudioWorksheet } from "#shared/sql-studio";

export interface SqlStudioOntologyFunctionReadiness {
  ready: boolean;
  reason: "ready" | "object_mode" | "project_worksheet" | "unsaved" | "syntax";
  source?: OntologySqlFunctionSource;
  message?: string;
}

export function sqlStudioOntologyFunctionReadiness(input: {
  sourceMode: "datasources" | "objectTypes";
  worksheet: SqlStudioWorksheet | null;
  worksheetDirty: boolean;
}): SqlStudioOntologyFunctionReadiness {
  if (input.sourceMode !== "objectTypes") {
    return { ready: false, reason: "object_mode" };
  }
  if (!input.worksheet || input.worksheet.scope !== "project") {
    return { ready: false, reason: "project_worksheet" };
  }
  if (input.worksheetDirty) {
    return { ready: false, reason: "unsaved" };
  }
  try {
    return {
      ready: true,
      reason: "ready",
      source: parseOntologySqlFunctionSource(input.worksheet.sql)
    };
  } catch (error) {
    return {
      ready: false,
      reason: "syntax",
      message: error instanceof Error ? error.message : String(error)
    };
  }
}

export function sqlStudioOntologyFunctionApiName(name: string): string {
  const words = name.trim().split(/[^A-Za-z0-9]+/u).filter(Boolean);
  if (!words.length) return "";
  const [first, ...rest] = words;
  const normalizedFirst = first!.replace(/^[^A-Za-z]+/u, "");
  if (!normalizedFirst) return "";
  return normalizedFirst.charAt(0).toLowerCase()
    + normalizedFirst.slice(1)
    + rest.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join("");
}

export function isValidOntologyFunctionApiName(value: string): boolean {
  return /^[a-z][A-Za-z0-9]{0,98}$/u.test(value);
}
