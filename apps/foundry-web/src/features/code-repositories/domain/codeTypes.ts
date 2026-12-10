import type { MessageKey } from "../../../i18n";
import type { FoundryCodeFile } from "../../../shared/types";

export type CodePrimaryMode = "code" | "branches" | "pullRequests" | "checks" | "settings";
export type CodeAuxiliaryMode = "lineage" | "repositoryActivity";
export type CodeMode = CodePrimaryMode | CodeAuxiliaryMode;
export type CodeCreateOpenTarget = "repository" | "download";
export type CodeNewRepositoryTemplateId = "standard" | "spark";
export type CodeActivityView =
  | "files"
  | "search"
  | "libraries"
  | "sourceControl"
  | "resourceImports"
  | "externalSystems";
export type ChecksRunnerStatus = "starting" | "complete" | "failed";
export type ChecksRunnerTab = "preview" | "details" | "output" | "foundryObject";

export type OpenFileBuffer = {
  file: FoundryCodeFile;
  content: string;
  originalContent: string;
};

export type CodeSourceControlFileRow = {
  path: string;
  saved: boolean;
  selected: boolean;
  status: string;
};

export type CodeNewRepositoryTemplate = {
  id: CodeNewRepositoryTemplateId;
  titleKey: MessageKey;
  descriptionKey: MessageKey;
  recommended?: boolean;
  filePath: string;
};

export type CodeLibraryPackage = {
  id: string;
  name: string;
  spec: string;
  descriptionKey: MessageKey;
  installed?: boolean;
  locked?: boolean;
  builtin?: boolean;
  resolvedVersion?: string;
};
