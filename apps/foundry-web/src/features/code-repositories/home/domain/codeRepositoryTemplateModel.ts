import type { CodeNewRepositoryTemplate, CodeNewRepositoryTemplateId } from "../../domain/codeTypes";

export const codeNewRepositoryTemplates: CodeNewRepositoryTemplate[] = [
  {
    id: "standard",
    titleKey: "code.newRepo.standardTransform",
    descriptionKey: "code.newRepo.standardTransformDescription",
    recommended: true,
    filePath: "transforms/pipeline/rest_api_calls.py"
  },
  {
    id: "spark",
    titleKey: "code.newRepo.sparkTransform",
    descriptionKey: "code.newRepo.sparkTransformDescription",
    filePath: "transforms/pipeline/rest_api_calls_spark.py"
  }
];

export function codeDatasetReference(value?: string): string {
  const slug = (value || "rest_api_calls_clean")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    || "rest_api_calls_clean";
  return `ri.foundry.main.dataset.${slug}`;
}

export function codeNewRepositoryTemplateContent(templateId: CodeNewRepositoryTemplateId, outputDataset?: string): string {
  const output = codeDatasetReference(outputDataset);
  if (templateId === "spark") {
    return [
      "from transforms.api import Input, Output, transform",
      "",
      "",
      "@transform(",
      `    output=Output(\"${output}\"),`,
      "    source=Input(\"ri.foundry.main.dataset.rest_api_calls_raw\"),",
      ")",
      "def compute(ctx, source, output):",
      "    source_df = source.dataframe()",
      "    output.write_dataframe(source_df.dropDuplicates())",
      ""
    ].join("\n");
  }
  return [
    "from transforms.api import Input, Output, transform_df",
    "",
    "",
    "@transform_df(",
    `    Output(\"${output}\"),`,
    "    source=Input(\"ri.foundry.main.dataset.rest_api_calls_raw\"),",
    ")",
    "def compute(source):",
    "    return source",
    ""
  ].join("\n");
}

export function codeNewRepositoryScaffoldFiles(primaryPath: string): Array<{ path: string; content: string }> {
  const segments = primaryPath.split("/");
  const directory = segments.slice(0, -1).join("/");
  const moduleName = (segments[segments.length - 1] ?? "rest_api_calls.py").replace(/\.py$/i, "");
  const prefix = directory ? `${directory}/` : "";
  return [
    { path: `${prefix}__init__.py`, content: "" },
    {
      path: `${prefix}examples.py`,
      content: [
        `from .${moduleName} import compute`,
        "",
        "",
        "def test_compute_accepts_source_dataframe():",
        "    assert callable(compute)",
        ""
      ].join("\n")
    }
  ].filter((file) => file.path !== primaryPath);
}
