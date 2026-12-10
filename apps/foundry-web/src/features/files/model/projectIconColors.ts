import type { SectionId } from "../../../shared/types";
import type { ProjectFileType } from "./projectFilePresentation";

export type ProjectIconTone = "neutral" | "blue" | "green" | "teal" | "purple" | "magenta" | "orange" | "red" | "violet";

const fileIconTones: Record<ProjectFileType, ProjectIconTone> = {
  image: "violet", cad: "orange", pdf: "red", word: "blue", spreadsheet: "green",
  csv: "green", tsv: "green", presentation: "orange", json: "teal", xml: "teal",
  html: "teal", markdown: "neutral", text: "neutral", config: "neutral", c: "teal",
  cpp: "teal", java: "teal", python: "teal", r: "teal", code: "teal", script: "teal",
  sql: "green", notebook: "teal", archive: "orange", audio: "magenta", mp3: "magenta",
  video: "purple", mp4: "purple", mov: "purple", mpeg: "purple", wmv: "purple",
  font: "neutral", model: "orange", data: "green", database: "green", executable: "blue",
  certificate: "teal", disk: "neutral", multiple: "teal", unknown: "neutral"
};

const sectionIconTones: Partial<Record<SectionId, ProjectIconTone>> = {
  agentStudio: "magenta", aipLogic: "magenta", analysis: "blue", code: "teal",
  developerConsole: "teal", dataConnection: "teal", datasetPreview: "green",
  files: "neutral", map: "teal", modelStudio: "purple", notepad: "neutral",
  objectExplorer: "teal", ontology: "purple", pipeline: "purple", resourceManagement: "green",
  sqlStudio: "green", workflowLineage: "purple", vertex: "purple", machinery: "orange", workshop: "blue"
};

export function projectFileIconTone(type: ProjectFileType): ProjectIconTone {
  return fileIconTones[type];
}

export function projectSectionIconTone(section?: SectionId): ProjectIconTone {
  return section ? sectionIconTones[section] ?? "neutral" : "neutral";
}
