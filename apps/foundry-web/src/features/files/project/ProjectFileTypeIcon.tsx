import {
  C, CPlusPlus, Cad, Certificate, Code, Cube, Csv, DataBase, DataTable, Doc,
  DocumentAudio, DocumentMultiple_01, DocumentUnknown, DocumentVideo,
  ExecutableProgram, Html, Image, Java, Json, LogoPython, LogoRScript,
  Mov, Mp3, Mp4, Mpeg, Notebook, Pdf, Ppt, Script, Settings, Sql,
  StoragePool, TextFont, TextLongParagraph, Tsv, Txt, Wmv, Xls, Xml, Zip
} from "@carbon/icons-react";
import type { ProjectFileType } from "../model/projectFilePresentation";
import { projectFileIconTone } from "../model/projectIconColors";
import "./ProjectAssetIcons.css";

const fileTypeIcons: Record<ProjectFileType, typeof Image> = {
  image: Image,
  cad: Cad,
  pdf: Pdf,
  word: Doc,
  spreadsheet: Xls,
  csv: Csv,
  tsv: Tsv,
  presentation: Ppt,
  json: Json,
  xml: Xml,
  html: Html,
  markdown: TextLongParagraph,
  text: Txt,
  config: Settings,
  c: C,
  cpp: CPlusPlus,
  java: Java,
  python: LogoPython,
  r: LogoRScript,
  code: Code,
  script: Script,
  sql: Sql,
  notebook: Notebook,
  archive: Zip,
  audio: DocumentAudio,
  mp3: Mp3,
  video: DocumentVideo,
  mp4: Mp4,
  mov: Mov,
  mpeg: Mpeg,
  wmv: Wmv,
  font: TextFont,
  model: Cube,
  data: DataTable,
  database: DataBase,
  executable: ExecutableProgram,
  certificate: Certificate,
  disk: StoragePool,
  multiple: DocumentMultiple_01,
  unknown: DocumentUnknown
};

export function ProjectFileTypeIcon({ type, className }: { type: ProjectFileType; className?: string }) {
  const FileIcon = fileTypeIcons[type];
  return <FileIcon className={className} aria-hidden data-file-type={type} data-project-icon-tone={projectFileIconTone(type)} />;
}
