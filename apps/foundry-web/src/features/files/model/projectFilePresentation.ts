import type { PlatformProjectResourceRecord } from "../../../shared/types";

const fileExtensionsByType = {
  image: ["png", "jpg", "jpeg", "jpe", "jfif", "gif", "webp", "bmp", "svg", "avif", "tif", "tiff", "ico", "heic", "heif", "psd", "ai", "eps"],
  cad: ["dwg", "dxf", "dwt", "dws", "dgn", "rvt", "rfa", "rte", "ifc", "ifczip"],
  pdf: ["pdf"],
  word: ["doc", "docx", "docm", "dot", "dotx", "odt", "rtf", "pages"],
  spreadsheet: ["xls", "xlsx", "xlsm", "xlsb", "xlt", "xltx", "ods", "numbers"],
  csv: ["csv"],
  tsv: ["tsv"],
  presentation: ["ppt", "pptx", "pptm", "pps", "ppsx", "odp", "key"],
  json: ["json", "jsonl", "ndjson", "geojson"],
  xml: ["xml", "xsd", "xsl", "xslt", "kml", "gpx", "rss", "atom"],
  html: ["html", "htm", "xhtml"],
  markdown: ["md", "markdown", "mdx", "rst", "adoc"],
  text: ["txt", "log", "out", "tex", "srt", "vtt"],
  config: ["yaml", "yml", "toml", "ini", "cfg", "conf", "config", "env", "properties", "editorconfig"],
  c: ["c", "h"],
  cpp: ["cpp", "cxx", "cc", "hpp", "hxx", "hh"],
  java: ["java", "class", "jar"],
  python: ["py", "pyw", "pyi", "pyc"],
  r: ["r", "rmd", "rdata", "rds"],
  code: ["js", "jsx", "mjs", "cjs", "ts", "tsx", "mts", "cts", "css", "scss", "sass", "less", "cs", "fs", "vb", "go", "rs", "php", "rb", "swift", "kt", "kts", "scala", "vue", "svelte", "lua", "dart", "graphql", "gql", "proto"],
  script: ["sh", "bash", "zsh", "fish", "ps1", "psm1", "psd1", "bat", "cmd"],
  sql: ["sql"],
  notebook: ["ipynb"],
  archive: ["zip", "7z", "rar", "tar", "gz", "bz2", "xz", "tgz", "zst", "cab", "tar.gz", "tar.bz2", "tar.xz", "tar.zst"],
  audio: ["wav", "flac", "aac", "ogg", "oga", "m4a", "aiff", "aif", "opus", "mid", "midi", "wma"],
  mp3: ["mp3"],
  video: ["avi", "mkv", "webm", "flv", "m4v", "vob", "ogv"],
  mp4: ["mp4"],
  mov: ["mov"],
  mpeg: ["mpeg", "mpg"],
  wmv: ["wmv"],
  font: ["ttf", "otf", "woff", "woff2", "eot"],
  model: ["step", "stp", "stl", "obj", "fbx", "gltf", "glb", "3ds", "blend", "iges", "igs", "3mf", "ply", "dae", "sldprt", "sldasm"],
  data: ["parquet", "arrow", "feather", "avro", "orc", "h5", "hdf5", "npy", "npz", "mat"],
  database: ["db", "sqlite", "sqlite3", "duckdb", "mdb", "accdb"],
  executable: ["exe", "msi", "msix", "dll", "so", "dylib", "app", "apk", "deb", "rpm", "wasm"],
  certificate: ["pem", "crt", "cer", "p12", "pfx", "der"],
  disk: ["iso", "img", "dmg", "vhd", "vhdx", "vmdk", "qcow2"]
} as const;

export type ProjectFileType = keyof typeof fileExtensionsByType | "multiple" | "unknown";

const extensionTypes = new Map<string, ProjectFileType>(
  Object.entries(fileExtensionsByType).flatMap(([type, extensions]) =>
    extensions.map((extension) => [extension, type as ProjectFileType] as const)
  )
);
const compoundExtensions = [...extensionTypes.keys()].filter((extension) => extension.includes("."));

type ResourceFile = { fileName: string; mimeType?: string };
export type ProjectFilePresentationSource = {
  kind?: PlatformProjectResourceRecord["kind"];
  resourceType?: string;
  name?: string;
  fileNames?: readonly string[];
  files?: readonly ResourceFile[];
  fileCount?: number;
};

function isPhysicalFileResource(resource: ProjectFilePresentationSource): boolean {
  if (resource.kind === "folder") return false;
  if (resource.resourceType === "data-connection-source") return true;
  return (!resource.kind || resource.kind === "file")
    && (!resource.resourceType || resource.resourceType === "upload-files");
}

export function projectFileExtension(fileName: string): string {
  const leaf = fileName.trim().split(/[\\/]/u).at(-1) ?? "";
  const lower = leaf.toLowerCase();
  const compound = compoundExtensions.find((extension) => lower.endsWith(`.${extension}`));
  if (compound) return leaf.slice(-compound.length - 1);
  return leaf.match(/\.[a-z\d]+$/iu)?.[0] ?? "";
}

export function projectFileType(fileName: string, mimeType?: string): ProjectFileType {
  const extension = projectFileExtension(fileName).slice(1).toLowerCase();
  const type = extensionTypes.get(extension);
  if (type) return type;
  const mime = mimeType?.split(";", 1)[0].trim().toLowerCase() ?? "";
  if (/^(?:application|image)\/(?:vnd\.|x-)?(?:dwg|dxf|acad|autocad)$/u.test(mime)) return "cad";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("video/")) return "video";
  if (mime === "application/pdf") return "pdf";
  if (mime === "text/csv") return "csv";
  if (mime === "text/tab-separated-values") return "tsv";
  if (mime.includes("wordprocessingml") || mime.includes("opendocument.text") || mime === "application/msword") return "word";
  if (mime.includes("spreadsheet") || mime === "application/vnd.ms-excel") return "spreadsheet";
  if (mime.includes("presentation") || mime === "application/vnd.ms-powerpoint") return "presentation";
  if (mime === "text/html") return "html";
  if (mime === "text/markdown") return "markdown";
  if (mime.includes("json")) return "json";
  if (mime.includes("xml")) return "xml";
  if (/yaml|toml/u.test(mime)) return "config";
  if (/zip|compressed|x-tar/u.test(mime)) return "archive";
  if (mime.startsWith("font/")) return "font";
  if (mime.startsWith("model/")) return "model";
  if (mime.startsWith("text/")) return "text";
  return "unknown";
}

export function projectResourceFileNames(resource: ProjectFilePresentationSource): string[] {
  return [...new Set([
    ...(resource.files?.map((file) => file.fileName) ?? []),
    ...(resource.fileNames ?? [])
  ].map((name) => name.trim()).filter(Boolean))];
}

export function projectResourceFileType(resource: ProjectFilePresentationSource): ProjectFileType | null {
  if (!isPhysicalFileResource(resource)) return null;
  const sourceNames = projectResourceFileNames(resource);
  const names = sourceNames.length ? sourceNames : resource.name ? [resource.name] : [];
  if (!names.length) return null;
  const types = names.map((name) => projectFileType(name, resource.files?.find((file) => file.fileName.trim() === name)?.mimeType));
  const type = types[0];
  if (types.some((candidate) => candidate !== type)) return "multiple";
  if (!sourceNames.length && (resource.fileCount ?? 0) > 1) return "multiple";
  return type === "unknown" && resource.resourceType !== "upload-files" && !sourceNames.length && !projectFileExtension(names[0]) ? null : type;
}

export function projectResourceDisplayName(resource: ProjectFilePresentationSource & { name: string }): string {
  if (!isPhysicalFileResource(resource)) return resource.name;
  const names = projectResourceFileNames(resource);
  if (names.length !== 1 || (resource.fileCount ?? 0) > 1) return resource.name;
  const extension = projectFileExtension(names[0]);
  const name = resource.name.trim();
  if (!extension || name.toLowerCase().endsWith(extension.toLowerCase())) return resource.name;
  const oldExtension = projectFileExtension(name);
  const base = extensionTypes.has(oldExtension.slice(1).toLowerCase()) ? name.slice(0, -oldExtension.length) : name;
  return `${base}${extension}`;
}

export function projectResourceGroupExtensions(resource: ProjectFilePresentationSource): string[] {
  if (!isPhysicalFileResource(resource)) return [];
  const names = projectResourceFileNames(resource);
  if (names.length < 2 && (resource.fileCount ?? 0) < 2) return [];
  return [...new Set(names.map(projectFileExtension).map((extension) => extension.toLowerCase()).filter(Boolean))];
}

const logicalExtensions: Record<string, string> = {
  "runtime-free-application": ".app", "runtime-workshop": ".app", "dataset": ".dataset",
  "pipeline-output": ".dataset", "virtual-table": ".dataset", "data-connection-source": ".dataconnection",
  "data-connection-sync-configuration": ".sync", "data-pipeline": ".pipeline", "runtime-agent": ".agent",
  "runtime-notepad": ".note", "runtime-logic": ".logic", "runtime-analysis": ".analysis",
  "runtime-map": ".map", "code-repository": ".repository", "model": ".model", "model-training-job": ".training"
};

export function projectResourceTypeExtensions(resource: ProjectFilePresentationSource): string[] {
  if (resource.kind === "folder") return [];
  const extension = logicalExtensions[resource.resourceType ?? ""];
  return extension ? [extension] : projectResourceGroupExtensions(resource);
}
