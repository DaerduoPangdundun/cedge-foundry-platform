import type {
  CodeProjectContext,
  CodeRepositoryKind,
  CodeRepositoryTemplate
} from "../core/domain.js";

export interface CodeRepositoryTemplateFile {
  path: string;
  content: string;
}

export interface CodeRepositoryTemplateDefinition extends CodeRepositoryTemplate {
  files: (context: CodeRepositoryTemplateContext) => CodeRepositoryTemplateFile[];
}

export interface CodeRepositoryTemplateContext {
  repoId: string;
  repoName: string;
  projectContext?: CodeProjectContext;
}

function slugValue(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "") || "runtime";
}

function projectLabel(context?: CodeProjectContext): string {
  return context?.name || "Runtime Workspace";
}

function readme(title: string, description: string, context: CodeRepositoryTemplateContext, details: string[]): string {
  return [
    `# ${title}`,
    "",
    description,
    "",
    `Project: ${projectLabel(context.projectContext)}`,
    `Repository: ${context.repoId}`,
    "",
    "## Contents",
    "",
    ...details.map((item) => `- ${item}`),
    ""
  ].join("\n");
}

export const codeRepositoryTemplates: CodeRepositoryTemplateDefinition[] = [
  {
    templateId: "pipeline-python",
    kind: "pipeline",
    name: "Python pipeline",
    description: "Starter transform repository for Python and SQL dataset pipelines.",
    defaultName: "Pipeline repository",
    languages: ["python", "sql", "yaml", "markdown"],
    capabilities: ["transforms", "dataset lineage", "preview"],
    tags: ["pipeline", "transform", "python", "sql"],
    entrypoint: "transforms/pipeline/main.py",
    files: (context) => {
      const dataset = slugValue(context.repoName);
      return [
        {
          path: "README.md",
          content: readme(context.repoName, "A governed pipeline starter with a Python transform and SQL quality check.", context, [
            "`transforms/pipeline/main.py` computes the curated output dataset.",
            "`transforms/pipeline/quality_check.sql` documents a validation query.",
            "`pipeline.yml` records input and output dataset contracts."
          ])
        },
        {
          path: "pipeline.yml",
          content: [
            "name: pipeline_starter",
            `project: ${projectLabel(context.projectContext)}`,
            "inputs:",
            "  - raw_source_records",
            "outputs:",
            `  - ${dataset}_curated`,
            "schedule: on_demand",
            ""
          ].join("\n")
        },
        {
          path: "transforms/pipeline/main.py",
          content: [
            "from pyspark.sql import functions as F",
            "from transforms.api import Input, Output, transform_df",
            "",
            "",
            "@transform_df(",
            `    Output("${dataset}_curated"),`,
            "    source_df=Input(\"raw_source_records\"),",
            ")",
            "def compute(source_df):",
            "    return (",
            "        source_df",
            "        .withColumn(\"ingested_at\", F.current_timestamp())",
            "        .withColumn(\"record_status\", F.coalesce(F.col(\"status\"), F.lit(\"new\")))",
            "    )",
            ""
          ].join("\n")
        },
        {
          path: "transforms/pipeline/quality_check.sql",
          content: [
            "-- Example data quality check used by build diagnostics.",
            `select count(*) as row_count from ${dataset}_curated;`,
            ""
          ].join("\n")
        }
      ];
    }
  },
  {
    templateId: "function-typescript-v1",
    kind: "function",
    name: "TypeScript v1 function",
    description: "Official legacy TypeScript v1 Functions repository with decorated exported classes and Git-tracked resource imports.",
    defaultName: "TypeScript v1 Function repository",
    languages: ["typescript", "json", "markdown"],
    capabilities: ["TypeScript v1", "decorators", "Ontology edits", "query publication", "resources.json"],
    tags: ["function", "typescript-v1", "legacy", "decorators"],
    entrypoint: "functions-typescript/src/index.ts",
    files: (context) => [
      {
        path: "README.md",
        content: readme(context.repoName, "An official-style TypeScript v1 Functions repository.", context, [
          "`functions-typescript/src/index.ts` exports decorated Function classes.",
          "`resources.json` tracks imported Ontology and Function resources with Git semantics.",
          "`functions.json` controls legacy repository capabilities.",
          "Prefer TypeScript v2 for new repositories; use this template for legacy compatibility and migration."
        ])
      },
      {
        path: "package.json",
        content: JSON.stringify({
          name: slugValue(context.repoName),
          private: true,
          version: "1.0.0",
          dependencies: {
            "@foundry/functions-api": "0.1.0",
            "@foundry/functions-utils": "0.1.0"
          }
        }, null, 2) + "\n"
      },
      {
        path: "functions.json",
        content: JSON.stringify({
          useOntologyApiNames: true,
          enableModelFunctions: false,
          enableModelGraphFunctions: false,
          enableDiscoverImproperOntologyAccess: false,
          enableQueries: true,
          enableModelMetadata: false,
          useDeploymentApiNames: true,
          enableVectorProperties: true,
          enableTimeSeriesProperties: false,
          enableExternalSystems: false,
          enableMediaReferenceProperties: false
        }, null, 2) + "\n"
      },
      {
        path: "resources.json",
        content: JSON.stringify({
          _comment: "Managed by the Resource imports workflow.",
          version: 1,
          objectTypes: [],
          linkTypes: [],
          sources: [],
          functions: [],
          valueTypes: [],
          functionInterfaces: []
        }, null, 2) + "\n"
      },
      {
        path: "functions-typescript/src/index.ts",
        content: [
          'import { Function, Integer } from "@foundry/functions-api";',
          "",
          "export class ExampleFunctions {",
          "  @Function()",
          "  public incrementNumber(value: Integer): Integer {",
          "    return value + 1;",
          "  }",
          "}",
          ""
        ].join("\n")
      },
      {
        path: "functions-typescript/src/__tests__/index.ts",
        content: [
          'import { ExampleFunctions } from "../index";',
          "",
          'describe("ExampleFunctions", () => {',
          '  test("increments a number", () => {',
          "    expect(new ExampleFunctions().incrementNumber(41)).toBe(42);",
          "  });",
          "});",
          ""
        ].join("\n")
      }
    ]
  },
  {
    templateId: "function-typescript",
    kind: "function",
    name: "TypeScript v2 function",
    description: "Official-style TypeScript v2 Functions repository with immutable build, deployment, and author-test contracts.",
    defaultName: "Function repository",
    languages: ["typescript", "json", "markdown"],
    capabilities: ["TypeScript v2", "function logic", "typed inputs", "unit test scaffold", "deployed runtime"],
    tags: ["function", "typescript-v2", "workshop", "osdk"],
    entrypoint: "src/index.ts",
    files: (context) => [
      {
        path: "README.md",
        content: readme(context.repoName, "A TypeScript v2 Functions repository with typed inputs and deterministic output.", context, [
          "`src/index.ts` contains the function entrypoint.",
          "`src/index.test.ts` contains a lightweight example test.",
          "`function.json` describes the immutable runtime and deployment contract.",
          "Build the repository, publish the exact build digest as a Function version, then choose Serverless or Deployed execution in Ontology Manager."
        ])
      },
      {
        path: "function.json",
        content: JSON.stringify({
          name: slugValue(context.repoName),
          project: projectLabel(context.projectContext),
          runtime: "typescript_v2",
          deployment: "serverless",
          entrypoint: "src/index.ts",
          inputs: [{ name: "records", type: "array" }],
          output: { type: "object" }
        }, null, 2) + "\n"
      },
      {
        path: "src/index.ts",
        content: [
          "export interface RuntimeRecord {",
          "  id: string;",
          "  status?: string;",
          "  score?: number;",
          "}",
          "",
          "export interface FunctionResult {",
          "  total: number;",
          "  open: number;",
          "  averageScore: number;",
          "}",
          "",
          "export function summarizeRecords(records: RuntimeRecord[]): FunctionResult {",
          "  const total = records.length;",
          "  const open = records.filter((record) => record.status !== \"closed\").length;",
          "  const scoreSum = records.reduce((sum, record) => sum + (record.score ?? 0), 0);",
          "  return {",
          "    total,",
          "    open,",
          "    averageScore: total ? scoreSum / total : 0",
          "  };",
          "}",
          "",
          "export default async function main(input: { records?: RuntimeRecord[] } | undefined): Promise<FunctionResult> {",
          "  return summarizeRecords(input?.records ?? []);",
          "}",
          ""
        ].join("\n")
      },
      {
        path: "src/index.test.ts",
        content: [
          "import { summarizeRecords } from \"./index\";",
          "",
          "describe(\"summarizeRecords\", () => {",
          "  test(\"summarizes records\", () => {",
          "    const result = summarizeRecords([",
          "      { id: \"one\", status: \"open\", score: 10 },",
          "      { id: \"two\", status: \"closed\", score: 4 }",
          "    ]);",
          "",
          "    expect(result).toEqual({ total: 2, open: 1, averageScore: 7 });",
          "  });",
          "});",
          ""
        ].join("\n")
      }
    ]
  },
  {
    templateId: "function-python",
    kind: "function",
    name: "Python function",
    description: "Official-style Python Functions repository with immutable build, deployment, and author-test contracts.",
    defaultName: "Python Function repository",
    languages: ["python", "json", "markdown"],
    capabilities: ["Python", "function logic", "typed inputs", "unit test scaffold", "deployed runtime"],
    tags: ["function", "python", "workshop", "osdk"],
    entrypoint: "src/main.py",
    files: (context) => [
      {
        path: "README.md",
        content: readme(context.repoName, "A Python Functions repository with a deterministic entrypoint and local tests.", context, [
          "`src/main.py` exposes the Function entrypoint.",
          "`tests/test_main.py` contains a standard-library unit test.",
          "`function.json` describes the immutable runtime and deployment contract.",
          "Build the repository, publish the exact build digest as a Function version, then choose Serverless or Deployed execution in Ontology Manager."
        ])
      },
      {
        path: "function.json",
        content: JSON.stringify({
          name: slugValue(context.repoName),
          project: projectLabel(context.projectContext),
          runtime: "python",
          deployment: "serverless",
          entrypoint: "src/main.py",
          inputs: [{ name: "records", type: "array" }],
          output: { type: "object" }
        }, null, 2) + "\n"
      },
      {
        path: "src/main.py",
        content: [
          "from __future__ import annotations",
          "",
          "from typing import Any",
          "",
          "",
          "def main(input_value: dict[str, Any] | None) -> dict[str, float | int]:",
          "    records = list((input_value or {}).get(\"records\", []))",
          "    total = len(records)",
          "    open_records = sum(1 for record in records if record.get(\"status\") != \"closed\")",
          "    score_sum = sum(float(record.get(\"score\", 0)) for record in records)",
          "    return {",
          "        \"total\": total,",
          "        \"open\": open_records,",
          "        \"averageScore\": score_sum / total if total else 0,",
          "    }",
          ""
        ].join("\n")
      },
      {
        path: "tests/test_main.py",
        content: [
          "from src.main import main",
          "",
          "",
          "def test_summarize_records() -> None:",
          "    result = main({\"records\": [",
          "        {\"id\": \"one\", \"status\": \"open\", \"score\": 10},",
          "        {\"id\": \"two\", \"status\": \"closed\", \"score\": 4},",
          "    ]})",
          "    assert result == {\"total\": 2, \"open\": 1, \"averageScore\": 7}",
          ""
        ].join("\n")
      }
    ]
  },
  {
    templateId: "analysis-python",
    kind: "analysis",
    name: "Python analysis",
    description: "Data science starter for profiling datasets and producing summary outputs.",
    defaultName: "Analysis repository",
    languages: ["python", "sql", "markdown"],
    capabilities: ["analysis", "profiling", "report output"],
    tags: ["analysis", "notebook", "python", "statistics"],
    entrypoint: "analysis/profile.py",
    files: (context) => [
      {
        path: "README.md",
        content: readme(context.repoName, "A compact analysis starter for dataset profiling and reporting.", context, [
          "`analysis/profile.py` computes simple profile metrics.",
          "`analysis/segment_summary.sql` sketches an aggregate query.",
          "`reports/notes.md` captures assumptions and next steps."
        ])
      },
      {
        path: "analysis/profile.py",
        content: [
          "from __future__ import annotations",
          "",
          "from dataclasses import dataclass",
          "",
          "",
          "@dataclass",
          "class ProfileMetric:",
          "    name: str",
          "    value: float",
          "",
          "",
          "def profile_numeric_values(values: list[float]) -> list[ProfileMetric]:",
          "    if not values:",
          "        return [ProfileMetric(\"count\", 0)]",
          "    return [",
          "        ProfileMetric(\"count\", float(len(values))),",
          "        ProfileMetric(\"minimum\", min(values)),",
          "        ProfileMetric(\"maximum\", max(values)),",
          "        ProfileMetric(\"average\", sum(values) / len(values)),",
          "    ]",
          ""
        ].join("\n")
      },
      {
        path: "analysis/segment_summary.sql",
        content: [
          "-- Replace source_table with a dataset from your project.",
          "select",
          "  segment,",
          "  count(*) as records,",
          "  avg(score) as average_score",
          "from source_table",
          "group by segment;",
          ""
        ].join("\n")
      },
      {
        path: "reports/notes.md",
        content: [
          "# Analysis notes",
          "",
          "- Define the source dataset.",
          "- Validate null handling and outlier policy.",
          "- Publish metrics to a dashboard or object type.",
          ""
        ].join("\n")
      }
    ]
  },
  {
    templateId: "model-python",
    kind: "model",
    name: "Python model",
    description: "Model training and inference starter for prediction and optimization workflows.",
    defaultName: "Model repository",
    languages: ["python", "yaml", "markdown"],
    capabilities: ["training", "inference", "model registry metadata"],
    tags: ["model", "machine learning", "forecast", "optimization"],
    entrypoint: "model/train.py",
    files: (context) => [
      {
        path: "README.md",
        content: readme(context.repoName, "A model starter with separate training and prediction modules.", context, [
          "`model/train.py` trains and serializes model artifacts.",
          "`model/predict.py` exposes a simple prediction function.",
          "`model.yml` records registry metadata."
        ])
      },
      {
        path: "model.yml",
        content: [
          `name: ${slugValue(context.repoName)}`,
          `project: ${projectLabel(context.projectContext)}`,
          "task: prediction",
          "runtime: python",
          "entrypoint: model/predict.py",
          ""
        ].join("\n")
      },
      {
        path: "model/train.py",
        content: [
          "from __future__ import annotations",
          "",
          "",
          "def train(rows: list[dict]) -> dict:",
          "    positive = [row for row in rows if row.get(\"label\") == 1]",
          "    return {",
          "        \"row_count\": len(rows),",
          "        \"positive_rate\": len(positive) / len(rows) if rows else 0,",
          "    }",
          ""
        ].join("\n")
      },
      {
        path: "model/predict.py",
        content: [
          "from __future__ import annotations",
          "",
          "",
          "def predict(features: dict, model: dict) -> dict:",
          "    baseline = float(model.get(\"positive_rate\", 0.5))",
          "    adjustment = float(features.get(\"signal\", 0)) * 0.05",
          "    score = max(0, min(1, baseline + adjustment))",
          "    return {\"score\": score, \"label\": int(score >= 0.5)}",
          ""
        ].join("\n")
      }
    ]
  },
  {
    templateId: "application-typescript",
    kind: "application",
    name: "TypeScript application",
    description: "Interactive application starter with an OSDK-style data access boundary.",
    defaultName: "Application repository",
    languages: ["typescript", "tsx", "json", "css", "markdown"],
    capabilities: ["application", "preview", "osdk boundary"],
    tags: ["application", "typescript", "react", "osdk"],
    entrypoint: "src/App.tsx",
    files: (context) => [
      {
        path: "README.md",
        content: readme(context.repoName, "A small application starter for project-specific operational views.", context, [
          "`src/App.tsx` contains the first screen.",
          "`src/osdk.ts` isolates platform data calls.",
          "`src/styles.css` keeps the app shell styling local."
        ])
      },
      {
        path: "package.json",
        content: JSON.stringify({
          name: slugValue(context.repoName).replace(/_/g, "-"),
          private: true,
          type: "module",
          scripts: {
            dev: "vite --host 127.0.0.1",
            build: "tsc --noEmit && vite build"
          },
          dependencies: {
            "@vitejs/plugin-react": "latest",
            vite: "latest",
            typescript: "latest",
            react: "latest",
            "react-dom": "latest"
          }
        }, null, 2) + "\n"
      },
      {
        path: "src/App.tsx",
        content: [
          "import { listOpenWorkItems } from \"./osdk\";",
          "import \"./styles.css\";",
          "",
          "export function App() {",
          "  const items = listOpenWorkItems();",
          "  return (",
          "    <main className=\"app-shell\">",
          "      <h1>Operational workspace</h1>",
          "      <section className=\"summary-row\">",
          "        <strong>{items.length}</strong>",
          "        <span>open work items</span>",
          "      </section>",
          "      <ul>",
          "        {items.map((item) => <li key={item.id}>{item.title}</li>)}",
          "      </ul>",
          "    </main>",
          "  );",
          "}",
          ""
        ].join("\n")
      },
      {
        path: "src/osdk.ts",
        content: [
          "export interface WorkItem {",
          "  id: string;",
          "  title: string;",
          "}",
          "",
          "export function listOpenWorkItems(): WorkItem[] {",
          "  return [",
          "    { id: \"one\", title: \"Connect project object set\" },",
          "    { id: \"two\", title: \"Add action writeback button\" }",
          "  ];",
          "}",
          ""
        ].join("\n")
      },
      {
        path: "src/styles.css",
        content: [
          ".app-shell {",
          "  font-family: Inter, system-ui, sans-serif;",
          "  padding: 24px;",
          "}",
          "",
          ".summary-row {",
          "  display: flex;",
          "  gap: 8px;",
          "  align-items: baseline;",
          "}",
          ""
        ].join("\n")
      }
    ]
  }
];

export function toCodeRepositoryTemplate({ files, ...template }: CodeRepositoryTemplateDefinition): CodeRepositoryTemplate {
  return {
    ...template,
    starterFiles: files({
      repoId: template.templateId,
      repoName: template.defaultName
    }).map((file) => file.path)
  };
}

export function listCodeRepositoryTemplates(): CodeRepositoryTemplate[] {
  return codeRepositoryTemplates.map(toCodeRepositoryTemplate);
}

export function findCodeRepositoryTemplate(templateId?: string, kind?: CodeRepositoryKind): CodeRepositoryTemplateDefinition | undefined {
  const byId = templateId ? codeRepositoryTemplates.find((template) => template.templateId === templateId) : undefined;
  if (byId) return byId;
  const byKind = kind ? codeRepositoryTemplates.find((template) => template.kind === kind) : undefined;
  return byKind ?? (templateId || kind ? undefined : codeRepositoryTemplates[0]);
}
